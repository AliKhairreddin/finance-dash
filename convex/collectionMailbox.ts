import { v } from "convex/values";
import { action, internalAction, internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { authorize, recordReply } from "./collections";
import { trackerReject } from "./receivablesCore";
import { collectionCallback, financeMailbox, gmailHistory, incomingHeader, metadataPermission, type MailHeader } from "../shared/collectionMailbox";
import { mailTokenUrl, mailboxJson, mailboxDecrypt, mailboxEncrypt, MailboxHttpError } from "../shared/mailboxHttp";

const auth = { serviceToken: v.string(), actor: v.string() };
const purpose = "finance-collections-v1";
const base = "https://gmail.googleapis.com/gmail/v1/users/me";
const current = (ctx: QueryCtx) => ctx.db.query("collectionMailbox").withIndex("by_email", q => q.eq("email", financeMailbox)).unique();
const configured = () => Boolean(process.env.COLLECTIONS_GOOGLE_CLIENT_ID && process.env.COLLECTIONS_GOOGLE_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/i.test(process.env.MAILBOX_ENCRYPTION_KEY ?? ""));
const initial = { email: financeMailbox, actor: "", attempt: "", verifier: "", expires: 0, encrypted: "", cursor: "", page: "",
  nextCheck: 0, lastSuccess: 0, lease: "", failures: 0, issue: "", reconnect: false };

export const status = query({
  args: auth, returns: v.object({ configured: v.boolean(), connected: v.boolean(), lastSuccess: v.number(), issue: v.string(), reconnect: v.boolean() }),
  handler: async (ctx, args) => {
    authorize(args);
    const m = await current(ctx);
    return { configured: configured(), connected: !!m?.encrypted, lastSuccess: m?.lastSuccess ?? 0, reconnect: !!m?.reconnect,
      issue: m?.issue || (m?.encrypted && Date.now() - m.lastSuccess > 15 * 60000 ? "Reply check overdue" : "") };
  }
});

export const begin = mutation({
  args: { ...auth, attempt: v.string(), verifier: v.string() }, returns: v.string(),
  handler: async (ctx, args) => {
    authorize(args);
    if (!configured() || ![args.attempt, args.verifier].every(s => /^[0-9a-f]{64}$/.test(s))) trackerReject("Google app setup required.");
    const m = await current(ctx);
    const values = { actor: args.actor, attempt: args.attempt, verifier: args.verifier, expires: Date.now() + 600000 };
    if (m) await ctx.db.patch(m._id, values);
    else await ctx.db.insert("collectionMailbox", { ...initial, ...values });
    return process.env.COLLECTIONS_GOOGLE_CLIENT_ID!;
  }
});
export const disconnect = mutation({
  args: auth, returns: v.null(), handler: async (ctx, args) => {
    authorize(args);
    const m = await current(ctx);
    if (m) await ctx.db.delete(m._id);
    return null;
  }
});
export const consume = internalMutation({
  args: { ...auth, attempt: v.string() }, returns: v.string(), handler: async (ctx, args) => {
    authorize(args);
    const m = await current(ctx);
    if (!m || !m.verifier || m.expires <= Date.now() || m.actor !== args.actor || m.attempt !== args.attempt) trackerReject("Authorization expired.");
    await ctx.db.patch(m._id, { verifier: "" });
    return m.verifier;
  }
});
export const connect = internalMutation({
  args: { attempt: v.string(), encrypted: v.string(), cursor: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const m = await current(ctx);
    if (!m || m.verifier || m.attempt !== args.attempt || !m.attempt || m.expires <= Date.now()) trackerReject("Authorization expired.");
    await ctx.db.replace(m._id, { ...initial, actor: m.actor, encrypted: args.encrypted, cursor: args.cursor, lastSuccess: Date.now() });
    return null;
  }
});

async function exchange(grant: Record<string, string>) {
  if (!configured()) throw new Error("Google app is not configured");
  const json = await mailboxJson(mailTokenUrl("gmail"), null, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.COLLECTIONS_GOOGLE_CLIENT_ID!, client_secret: process.env.COLLECTIONS_GOOGLE_CLIENT_SECRET!, ...grant })
  });
  const refresh = json.refresh_token ?? grant.refresh_token;
  if (typeof json.access_token !== "string" || !json.access_token || typeof refresh !== "string" || !refresh ||
    typeof json.expires_in !== "number" || json.expires_in <= 0 ||
    ((!grant.refresh_token || json.scope !== undefined) && json.scope !== metadataPermission)) throw new Error("Verify Google access.");
  return { access: json.access_token, refresh, expires: Date.now() + json.expires_in * 1000 };
}
const seal = (tokens: Awaited<ReturnType<typeof exchange>>) => mailboxEncrypt(JSON.stringify(tokens), process.env.MAILBOX_ENCRYPTION_KEY!, purpose);
export const finish = action({
  args: { ...auth, attempt: v.string(), code: v.string() }, returns: v.null(),
  handler: async (ctx, { code, ...input }): Promise<null> => {
    const verifier = await ctx.runMutation(internal.collectionMailbox.consume, input);
    const tokens = await exchange({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: collectionCallback });
    const profile = await mailboxJson(base + "/profile", tokens.access);
    if (profile.emailAddress !== financeMailbox || typeof profile.historyId !== "string" || !/^\d+$/.test(profile.historyId))
      throw new Error("Choose the Finance mailbox.");
    await ctx.runMutation(internal.collectionMailbox.connect, { attempt: input.attempt, encrypted: await seal(tokens), cursor: profile.historyId });
    return null;
  }
});

export const claim = internalMutation({
  args: { lease: v.string() }, returns: v.union(v.null(), v.object({ encrypted: v.string(), cursor: v.string(), page: v.string() })),
  handler: async (ctx, { lease }) => {
    const m = await current(ctx);
    if (!configured() || !m?.encrypted || m.reconnect || m.nextCheck > Date.now()) return null;
    await ctx.db.patch(m._id, { lease, nextCheck: Date.now() + 8 * 60000 });
    return { encrypted: m.encrypted, cursor: m.cursor, page: m.page };
  }
});
export const complete = internalMutation({
  args: { lease: v.string(), encrypted: v.string(), cursor: v.string(), page: v.string(),
    headers: v.array(v.object({ messageId: v.string(), sender: v.string(), subject: v.string() })) },
  returns: v.null(), handler: async (ctx, args) => {
    const m = await current(ctx);
    if (!m || m.lease !== args.lease || m.nextCheck <= Date.now()) return null;
    for (const header of args.headers) await recordReply(ctx, header);
    await ctx.db.patch(m._id, { lease: "", encrypted: args.encrypted, cursor: args.page ? m.cursor : args.cursor,
      page: args.page, failures: 0, issue: "", nextCheck: Date.now() + (args.page ? 0 : 4 * 60000),
      lastSuccess: args.page ? m.lastSuccess : Date.now() });
    if (args.page) await ctx.scheduler.runAfter(1000, internal.collectionMailbox.poll, {});
    return null;
  }
});
export const fail = internalMutation({
  args: { lease: v.string(), delay: v.number(), expired: v.boolean() }, returns: v.null(),
  handler: async (ctx, args) => {
    const m = await current(ctx);
    if (!m || m.lease !== args.lease) return null;
    const failures = m.failures + 1;
    const reconnect = args.expired || failures >= 5;
    await ctx.db.patch(m._id, { failures, lease: "", reconnect,
      issue: reconnect ? "Check mailbox gaps and reconnect Gmail" : "Reply check delayed",
      nextCheck: Date.now() + Math.max(args.delay, 60000 * 2 ** failures) });
    return null;
  }
});
export const poll = internalAction({
  args: {}, returns: v.null(),
  handler: async ctx => {
    const lease = crypto.randomUUID();
    const job = await ctx.runMutation(internal.collectionMailbox.claim, { lease });
    if (!job) return null;
    try {
      let tokens = JSON.parse(await mailboxDecrypt(job.encrypted, process.env.MAILBOX_ENCRYPTION_KEY!, purpose)) as Awaited<ReturnType<typeof exchange>>;
      if (tokens.expires < Date.now() + 90000) tokens = await exchange({ grant_type: "refresh_token", refresh_token: tokens.refresh });
      const params = new URLSearchParams({ startHistoryId: job.cursor, historyTypes: "messageAdded", maxResults: "10",
        fields: "historyId,nextPageToken,history/messagesAdded/message/id", ...(job.page ? { pageToken: job.page } : {}) });
      const page = gmailHistory(await mailboxJson(base + "/history?" + params, tokens.access));
      if (page.page && page.page === job.page) throw new Error("Repeated Gmail page");
      const headers: MailHeader[] = [];
      for (const id of page.ids) {
        try {
          const data = await mailboxJson(base + "/messages/" + id + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&fields=id,labelIds,payload/headers", tokens.access);
          const header = incomingHeader(id, data);
          if (header) headers.push(header);
        } catch (error) {
          if (!(error instanceof MailboxHttpError && error.status === 404)) throw error;
        }
      }
      await ctx.runMutation(internal.collectionMailbox.complete, { lease, encrypted: await seal(tokens), cursor: page.cursor, page: page.page, headers });
    } catch (e) {
      const http = e instanceof MailboxHttpError ? e : undefined;
      await ctx.runMutation(internal.collectionMailbox.fail, { lease, delay: http?.delay ?? 60000, expired: !!http && [400,401,403,404].includes(http.status) });
    }
    return null;
  }
});
