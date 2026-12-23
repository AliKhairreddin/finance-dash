"use node";

// Exact's OAuth endpoint requires the Node HTTP transport: the default Convex
// runtime receives an empty 503 response for the same token request.
import { v } from "convex/values";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { exactOrigin, exactRedirectUri, exactResources, exactRows, exactInitialUrl, exactSafeUrl, exactCleanRow, exactCursor, exactWritePaths, type ExactWriteKind, exactDate } from "../shared/exact";
import { exactHttp, ExactHttpError, exactEncrypt, exactDecrypt } from "../shared/exactHttp";

type Tokens = { access_token: string; refresh_token: string; expires_in: number };
type Work = { type: "none" } | { type: "discover"; connection: Doc<"exactConnections"> } | { type: "dataset"; dataset: Doc<"exactDatasets"> } | { type: "operation"; operation: Doc<"exactOperations"> };
function encryptionKey() { const key = process.env.EXACT_ENCRYPTION_KEY; if (!key) throw new Error("Exact credential encryption is not configured"); return key; }
function tokens(value: unknown): Tokens {
  const row = value as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } | null;
  // Exact returns expires_in as decimal text; persist a validated numeric duration.
  const expiresIn = typeof row?.expires_in === "string" && /^[1-9]\d*$/.test(row.expires_in) ? Number(row.expires_in) : row?.expires_in;
  if (!row || typeof row.access_token !== "string" || !row.access_token || typeof row.refresh_token !== "string" || !row.refresh_token || typeof expiresIn !== "number" || !Number.isSafeInteger(expiresIn) || expiresIn < 1 || row.access_token.length > 10000 || row.refresh_token.length > 10000) {
    console.error("exact_token_response_invalid", { accessTokenType: typeof row?.access_token, refreshTokenType: typeof row?.refresh_token, expiresInType: typeof row?.expires_in });
    throw new Error("Exact returned invalid authorization credentials");
  }
  return { access_token: row.access_token, refresh_token: row.refresh_token, expires_in: expiresIn };
}
async function exchange(params: Record<string, string>) {
  const clientId = process.env.EXACT_CLIENT_ID, clientSecret = process.env.EXACT_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Exact app credentials have not been configured");
  return tokens((await exactHttp(`${exactOrigin}/api/oauth2/token`, null, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }) })).value);
}
type RefreshIssue = NonNullable<Doc<"exactConnections">["lastRefreshIssue"]>;
type RefreshStage = "load" | "exchange" | "store";

function classifyRefreshFailure(error: unknown, stage: RefreshStage): RefreshIssue["reason"] {
  if (stage === "load") return "configuration";
  if (stage === "store") return "storage";
  if (error instanceof ExactHttpError) {
    if (error.status === 429) return "rate_limit";
    if (error.status >= 500 || error.oauthError === "temporarily_unavailable" || error.oauthError === "server_error") return "unavailable";
    if (error.oauthError === "invalid_client") return "configuration";
    if (error.oauthError === "invalid_grant") return "invalid_grant";
    return "rejected";
  }
  const code = error instanceof Error ? (error.cause as { code?: string } | undefined)?.code : undefined;
  if (["EAI_AGAIN", "ENOTFOUND", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"].includes(code ?? "")) return "unavailable";
  if (error instanceof Error && /^Exact (returned invalid authorization credentials|API returned|API response exceeded)/.test(error.message)) return "invalid_response";
  return "uncertain";
}

const refreshMessages: Record<RefreshIssue["reason"], string> = {
  rate_limit: "Exact limited renewal requests. Sync will resume automatically after the cooldown.",
  unavailable: "Exact renewal is temporarily unavailable. Statements will retry automatically.",
  configuration: "Check the Exact app credentials and encryption settings. Renewal will retry automatically.",
  invalid_grant: "Exact no longer accepts the saved authorization.",
  rejected: "Exact rejected the renewal request.",
  uncertain: "The connection ended before Exact confirmed the renewal.",
  invalid_response: "Exact returned an incomplete renewal response.",
  storage: "Statements could not confirm storage of the renewed authorization.",
  interrupted: "Exact renewal was interrupted before it was confirmed."
};

class RenewalFailure extends Error {
  constructor(readonly issue: RefreshIssue, readonly delay: number, readonly reconnect: boolean) {
    super(refreshMessages[issue.reason]);
  }
  async release(ctx: ActionCtx, token: string) {
    console.error("exact_refresh_failed", this.issue);
    await ctx.runMutation(internal.exact.release, {
      token, delay: this.delay, refreshIssue: this.issue, reconnect: this.reconnect, error: this.message
    });
  }
}

async function accessToken(ctx: ActionCtx, c: Doc<"exactConnections">, token: string): Promise<string> {
  let stage: RefreshStage = "load";
  try {
    const key = encryptionKey();
    if (!c.encryptedTokens || !process.env.EXACT_CLIENT_ID || !process.env.EXACT_CLIENT_SECRET) throw new Error("Exact is not configured");
    const saved = tokens(JSON.parse(await exactDecrypt(c.encryptedTokens, key)));
    if (c.expiresAt && c.expiresAt > Date.now() + 30_000) return saved.access_token;

    // Persist intent first. A worker that disappears after sending the request
    // must not leave a rotating grant available to a second worker.
    await ctx.runMutation(internal.exact.beginRefresh, { token });
    stage = "exchange";
    const fresh = await exchange({ grant_type: "refresh_token", refresh_token: saved.refresh_token });
    stage = "store";
    const update = { token, encryptedTokens: await exactEncrypt(JSON.stringify(fresh), key), expiresAt: Date.now() + fresh.expires_in * 1000 };
    try {
      await ctx.runMutation(internal.exact.saveConnection, update);
    } catch {
      // Only the idempotent local save may be repeated after a successful rotation.
      await ctx.runMutation(internal.exact.saveConnection, update);
    }
    return fresh.access_token;
  } catch (error) {
    const reason = classifyRefreshFailure(error, stage);
    const issue: RefreshIssue = { at: Date.now(), reason, ...(error instanceof ExactHttpError ? { httpStatus: error.status } : {}) };
    const backoff = [1, 5, 15, 60, 360][Math.min(c.refreshFailures ?? 0, 4)] * 60_000;
    const transient = ["rate_limit", "unavailable", "configuration"].includes(reason);
    const delay = Math.max(error instanceof ExactHttpError ? error.delay : 0, reason === "configuration" ? 6 * 3600_000 : backoff);
    const remaining = (c.lastRefreshAt ?? ((c.expiresAt ?? 0) - 600_000)) + 30 * 86400_000 - Date.now();
    const retry = transient && delay < remaining;
    throw new RenewalFailure(issue, retry ? delay : 60_000, !retry);
  }
}
export const finishAuthorization = action({ args: { serviceToken: v.string(), actor: v.string(), hash: v.string(), code: v.string() }, returns: v.null(), handler: async (ctx, args) => {
  await ctx.runMutation(internal.exact.consumeOAuthState, { serviceToken: args.serviceToken, actor: args.actor, hash: args.hash });
  const token = crypto.randomUUID();
  const claimed: string | null = await ctx.runMutation(internal.exact.claim, { token, connecting: true });
  if (!claimed) throw new Error("Exact is busy. Start the connection again in a moment");
  let stage = "token_exchange";
  try {
    if (!args.code || args.code.length > 2000) throw new Error("Invalid Exact authorization code");
    const saved = await exchange({ grant_type: "authorization_code", code: args.code, redirect_uri: exactRedirectUri });
    stage = "user_verification";
    const me = exactRows((await exactHttp(`${exactOrigin}/api/v1/current/Me?$select=UserID,FullName,CurrentDivision`, saved.access_token)).value).rows[0];
    if (!me || typeof me.UserID !== "string" || !Number.isSafeInteger(me.CurrentDivision)) throw new Error("Exact user identity could not be verified");
    stage = "credential_encryption";
    const encryptedTokens = await exactEncrypt(JSON.stringify(saved), encryptionKey());
    stage = "connection_save";
    await ctx.runMutation(internal.exact.saveConnection, { token, encryptedTokens, expiresAt: Date.now() + saved.expires_in * 1000, userId: me.UserID, user: String(me.FullName ?? "Exact user"), currentDivision: Number(me.CurrentDivision) });
    stage = "sync_schedule";
    await ctx.runMutation(internal.exact.release, { token, delay: 1300 });
  } catch (error) {
    // Never log the exception, provider body, code, tokens, or request arguments.
    const httpStatus = error instanceof ExactHttpError ? error.status : null;
    console.error("exact_authorization_failed", { stage, httpStatus });
    const message = stage === "token_exchange"
      ? httpStatus === 400 || httpStatus === 401
        ? "Exact rejected the connection credentials or approval code. Check the app credentials and callback URL, then start Connect Exact again."
        : httpStatus !== null && httpStatus >= 500
          ? "Exact's sign-in service is temporarily unavailable. Try Connect Exact again later."
        : "Exact could not complete the connection token exchange. Start Connect Exact again."
      : stage === "user_verification"
        ? "Exact approved the connection, but its user and company could not be verified. Start Connect Exact again."
        : "Exact approved the connection, but Statements could not save it. Contact the dashboard administrator before trying again.";
    const previous = JSON.parse(claimed) as Doc<"exactConnections">;
    const refused = stage === "token_exchange" && httpStatus !== null && httpStatus >= 400 && httpStatus < 500;
    await ctx.runMutation(internal.exact.release, { token, delay: Math.max(60_000, error instanceof ExactHttpError ? error.delay : 0),
      reconnect: !(previous.state === "connected" && refused), error: message });
    throw new Error(message);
  }
  return null;
} });
export const pump = internalAction({ args: {}, returns: v.null(), handler: async ctx => {
  const token = crypto.randomUUID();
  const claimed: string | null = await ctx.runMutation(internal.exact.claim, { token }); if (!claimed) return null;
  let work: Work = { type: "none" }, delay = 1300, startedWrite = false;
  try {
    const c: Doc<"exactConnections"> = JSON.parse(claimed);
    work = JSON.parse(await ctx.runQuery(internal.exact.work, {})) as Work;
    if (work.type === "none") {
      if (c.refreshFailures || (c.accessRejectedAt ?? 0) > (c.lastRefreshAt ?? 0)) await accessToken(ctx, c, token);
      // The five-minute cron wakes idle syncs. Leave the lease free for downloads and explicit requests.
      await ctx.runMutation(internal.exact.release, { token, delay: 0, idle: true });
      return null;
    }
    const bearer = await accessToken(ctx, c, token);
    if (work.type === "discover") {
      const co = work.connection;
      const path = `/api/v1/${co.currentDivision}/system/Divisions`, run = co.discoveryRun ?? Date.now();
      const url = co.discoveryPage ? exactSafeUrl(co.discoveryPage, path) : `${exactOrigin}${path}?$select=Code,Description,Hid,Currency,DivisionMoveDate,DivisionHRLinkUnlinkDate`;
      const response = await exactHttp(url, bearer); delay = response.delay;
      const page = exactRows(response.value);
      const rows = page.rows.map(row => {
        if (!Number.isSafeInteger(row.Code) || Number(row.Code) <= 0 || typeof row.Description !== "string") throw new Error("Exact returned an invalid company list");
        return { division: Number(row.Code), name: row.Description, code: String(row.Hid ?? row.Code), currency: String(row.Currency ?? ""), active: true, moveDate: [row.DivisionHRLinkUnlinkDate, row.DivisionMoveDate].map(exactDate).filter(Boolean).sort().at(-1) ?? "", discoveredAt: run };
      });
      await ctx.runMutation(internal.exact.discovered, { token, run, rows, next: page.next ? exactSafeUrl(page.next, path) : undefined });
    } else if (work.type === "dataset") {
      const ds = await ctx.runMutation(internal.exact.beginDataset, { token, id: work.dataset._id });
      const path = `/api/v1/${ds.division}/${exactResources[ds.kind].path}`;
      const url = ds.nextUrl ? exactSafeUrl(ds.nextUrl, path) : exactInitialUrl(ds.division, ds.kind, ds.cursor);
      const response = await exactHttp(url, bearer); delay = response.delay;
      const page = exactRows(response.value), rows = page.rows.map(row => exactCleanRow(ds.kind, row));
      let cursor = ds.cursor;
      if (exactResources[ds.kind].sync) for (const row of rows) { const value = exactCursor(row.Timestamp); if (BigInt(value) > BigInt(cursor)) cursor = value; }
      if (page.next && page.next === url) throw new Error("Exact returned a repeating page cursor");
      const next = page.next ? exactSafeUrl(page.next, path) : undefined, batchSize = ds.kind === "deleted" ? 20 : 200;
      // Checkpoint only after the whole provider page has been persisted. Interrupted
      // batches replay safely by provider ID instead of losing the uncommitted tail.
      for (let offset = 0; offset < Math.max(1, rows.length); offset += batchSize) await ctx.runMutation(internal.exact.applyPage, { token, id: ds._id, rows: rows.slice(offset, offset + batchSize), cursor, next, commitPage: offset + batchSize >= rows.length });
    } else {
      const op = work.operation;
      const path = `${exactOrigin}/api/v1/${op.division}/${op.kind === "attachment" ? "documents/DocumentAttachments" : exactWritePaths[op.kind as ExactWriteKind]}`;
      let payloadJson = op.payloadJson;
      if (op.kind === "attachment") {
        const saved = JSON.parse(op.payloadJson) as { storageId: Id<"_storage">; Document: string; FileName: string };
        const file = await ctx.storage.get(saved.storageId); if (!file || file.size > 3 * 1024 * 1024) throw new ExactHttpError("The saved attachment is unavailable or too large", 400);
        const bytes = new Uint8Array(await file.arrayBuffer()); let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        payloadJson = JSON.stringify({ Document: saved.Document, FileName: saved.FileName, Attachment: btoa(binary) });
      }
      if (op.method === "PUT") {
        const response = await exactHttp(`${path}(guid'${op.providerId}')?$select=Modified`, bearer); delay = response.delay;
        const envelope = response.value as { d?: { Modified?: string; results?: Array<{ Modified?: string }> } };
        const current = envelope.d?.results?.[0] ?? envelope.d;
        if (!current || String(current.Modified) !== op.expectedModified) throw new ExactHttpError("This record changed in Exact. Synchronize and review it again before editing", 409);
      }
      if (op.method === "PUT") {
        if (delay > 30_000) throw new ExactHttpError("Exact has reached its request limit. Update the records and try again later", 429, delay);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      await ctx.runMutation(internal.exact.operationState, { token, id: op._id, state: "running" }); startedWrite = true;
      const response = await exactHttp(op.method === "PUT" ? `${path}(guid'${op.providerId}')` : path, bearer, { method: op.method, headers: { "Content-Type": "application/json" }, body: payloadJson }); delay = response.delay;
      await ctx.runMutation(internal.exact.operationState, { token, id: op._id, state: "succeeded", message: "Saved in Exact. The synchronized view will update shortly." });
    }
    await ctx.runMutation(internal.exact.release, { token, delay });
  } catch (error) {
    if (error instanceof RenewalFailure) {
      // No dataset request or financial write has been sent yet.
      await error.release(ctx, token);
      return null;
    }
    const http = error instanceof ExactHttpError ? error : null;
    const validationErrors = ["Exact response is incomplete", "Exact returned an invalid page", "Invalid Exact page cursor", "Exact returned an invalid or imprecise timestamp", "Exact record has no reliable identifier", "Exact field exceeds supported size", "Exact returned a repeating page cursor", "Exact returned an unsafe continuation URL", "Exact API returned invalid JSON", "Exact API returned an empty response"];
    const validation = error instanceof Error && (validationErrors.includes(error.message) || /^Exact API response exceeded \d+ bytes$/.test(error.message)) ? error.message : null;
    console.error("exact_sync_failed", { work: work.type, kind: work.type === "dataset" ? work.dataset.kind : null, httpStatus: http?.status ?? null, validation });
    const message = http?.status === 401 ? "Exact rejected access to this request." :
      http?.message ?? "Exact synchronization could not be completed. Saved records have been preserved.";
    delay = Math.max(http?.delay ?? 60_000, 60_000);
    if (work.type === "dataset") await ctx.runMutation(internal.exact.datasetFailed, { token, id: work.dataset._id, message, delay, denied: http?.status === 403 });
    if (work.type === "operation") await ctx.runMutation(internal.exact.operationState, { token, id: work.operation._id, state: startedWrite && (!http || http.status >= 500 || http.status === 408) ? "uncertain" : "failed", message: startedWrite && !http ? "Exact may have saved this change. Check the synchronized records before creating another request." : message });
    await ctx.runMutation(internal.exact.release, { token, delay, error: message, accessRejected: http?.status === 401 });
  }
  return null;
} });
export const download = action({ args: { serviceToken: v.string(), actor: v.string(), division: v.number(), providerId: v.string() }, returns: v.object({ fileName: v.string(), base64: v.string() }), handler: async (ctx, args) => {
  const fileName: string = await ctx.runQuery(internal.exact.fileAccess, args), token = crypto.randomUUID();
  const claimed: string | null = await ctx.runMutation(internal.exact.claim, { token }); if (!claimed) throw new Error("Exact is synchronizing. Try the download again in a moment");
  try {
    const bearer = await accessToken(ctx, JSON.parse(claimed) as Doc<"exactConnections">, token);
    const response = await exactHttp(`${exactOrigin}/api/v1/${args.division}/documents/DocumentAttachments(guid'${args.providerId}')?$select=Attachment,FileName`, bearer);
    const envelope = response.value as { d?: { Attachment?: string; results?: Array<{ Attachment?: string }> } };
    const row = envelope.d?.results?.[0] ?? envelope.d;
    if (!row?.Attachment || typeof row.Attachment !== "string" || row.Attachment.length > 4 * 1024 * 1024 || !/^[A-Za-z0-9+/]*={0,2}$/.test(row.Attachment)) throw new Error("Exact returned an invalid or oversized attachment");
    await ctx.runMutation(internal.exact.release, { token, delay: response.delay });
    return { fileName, base64: row.Attachment };
  } catch (error) {
    if (error instanceof RenewalFailure) {
      await error.release(ctx, token);
      throw new Error(error.message);
    }
    const accessRejected = error instanceof ExactHttpError && error.status === 401;
    const message = accessRejected ? "Exact rejected the file request. Check the connection before trying again."
      : error instanceof ExactHttpError ? error.message : "The Exact attachment could not be downloaded";
    await ctx.runMutation(internal.exact.release, { token, delay: error instanceof ExactHttpError ? error.delay : 60_000, accessRejected, error: message });
    throw new Error(message);
  }
} });
