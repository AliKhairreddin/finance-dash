import { reconcile, link, timestamp, type Task } from "./notificationStore";
import { v, type Infer } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { contact, change, event, policy, record } from "./collectionsSchema";
import { addresses, expectedPayment, validateTiming, termsDate, validateTerms, canManageCollections, collectionDraft, collectionSchedule, defaultPolicy, invoiceIdentity, validatePolicy, validateRecipients } from "../shared/collections";
import { invoiceOutstanding, invoicePaymentIdentityMatched } from "../shared/income";
import { trackerClock, validTrackerDate } from "../shared/receivablesTracker";
import { plain, trackerAudit, trackerAuth, trackerItems, trackerNow, trackerReject, trackerSettings, trackerState } from "./receivablesCore";
import type { Invoice, Provider } from "../shared/types";

const auth = { serviceToken: v.string(), actor: v.string() };
export function authorize(args: { serviceToken: string; actor: string }) {
  trackerAuth(args.serviceToken);
  if (!canManageCollections(args.actor, "administrator")) trackerReject("Collections access required.");
}
const clientRecord = v.object({ providerId: v.string(), name: v.string(), terms: v.optional(v.number()), revision: v.number(), value: contact });
const feed = v.object({ source: v.string(), issue: v.string(), through: v.string(), synced: v.string() });
const row = v.object({
  ...record.fields, name: v.string(), number: v.string(), providerId: v.string(), currency: v.string(),
  outstanding: v.number(), due: v.string(), expected: v.string(), dateSource: v.string(), delivered: v.boolean(),
  hasOverride: v.boolean(), next: v.string(), time: v.string(), escalated: v.boolean(), issues: v.array(v.string()), status: v.string()
});
const config = v.object({ value: policy, revision: v.number() });
type Context = QueryCtx | MutationCtx;
type Case = Infer<typeof record>;
type Client = Infer<typeof clientRecord>;
type State = Doc<"dashboardState">;
const key = "default";
const policyRow = (ctx: Context) => ctx.db.query("collectionPolicy").withIndex("by_key", q => q.eq("key", key)).unique();
const contactRow = (ctx: Context, id: string) => ctx.db.query("collectionContacts").withIndex("by_provider", q => q.eq("providerId", id)).unique();
const caseRow = (ctx: Context, id: string) => ctx.db.query("collectionCases").withIndex("by_invoice", q => q.eq("invoiceId", id)).unique();

async function settings(ctx: Context) {
  const stored = await policyRow(ctx);
  return { value: stored?.value ?? defaultPolicy, revision: stored?.revision ?? 0 };
}
function client(p: Provider, stored?: Doc<"collectionContacts"> | null): Client {
  return {
    providerId: p.id, name: p.name, terms: p.paymentTermsDays, revision: stored?.revision ?? 0,
    value: stored?.value ?? { to: addresses(p.email ?? ""), cc: [], verified: false, timing: { kind: "history" }, terms: { kind: "invoice" }, paused: false, override: null }
  };
}

async function bankStatus(ctx: Context) {
  const bindings = await ctx.db.query("bankConnectionBindings").take(20);
  const today = new Date().toISOString().slice(0, 10);
  const sources = new Set<Doc<"bankConnectionBindings">["source"]>(["revolut", "mercury", "slash"]);
  for (const b of bindings) if (b.source !== "wise") sources.add(b.source);
  const feeds = await Promise.all([...sources].map(async source => {
    const binding = bindings.find(b => b.source === source);
    const connectionKey = binding?.connectionKey ?? "";
    const health = await ctx.db.query("bankSyncHealth").withIndex("by_source_connection", q => q.eq("source", source).eq("connectionKey", connectionKey)).unique();
    const sync = await ctx.db.query("bankSyncState").withIndex("by_source_connection", q => q.eq("source", source).eq("connectionKey", connectionKey)).unique();
    // Statement-only imports do not provide live receipt coverage.
    if (source === "amex" && !health) return null;
    const through = sync?.coveredRanges.map(r => r.toDate).sort().at(-1) ?? "";
    const synced = sync?.lastSyncedAt ?? "";
    const cutoff = Date.now() - 15 * 60_000;
    const issue = !binding || !health || !sync ? "Missing coverage"
      : health.status === "failed" ? "Sync failed"
      : !health.lastSuccessAt || !(Date.parse(health.lastSuccessAt) >= cutoff && Date.parse(synced) >= cutoff) ? "Stale"
      : !sync.coveredRanges.some(r => r.fromDate <= today && r.toDate >= today) ? "Incomplete" : "";
    return { source, issue, through, synced, connectionKey, ranges: sync?.coveredRanges ?? [] };
  }));
  return feeds.filter(f => f !== null);
}
type Banks = Awaited<ReturnType<typeof bankStatus>>;

type ReceiptCache = Map<string, Doc<"bankTransactions">[]>;
async function paymentIssue(ctx: Context, state: State, i: Invoice, banks: Banks, cache: ReceiptCache, provider?: Provider) {
  const today = new Date().toISOString().slice(0, 10);
  if (banks.some(b => !b.ranges.some(r => r.fromDate <= i.issueDate && r.toDate >= today))) return "Review bank history gaps";
  if (!cache.has(i.currency)) {
    if (cache.size >= 5) return "Receipt search incomplete";
    const first = state.invoices.filter(other => other.currency === i.currency && other.status === "open")
      .reduce((d, other) => other.issueDate < d ? other.issueDate : d, i.issueDate);
    cache.set(i.currency, await ctx.db.query("bankTransactions").withIndex("by_direction_currency_date_id", q =>
      q.eq("direction", "in").eq("currency", i.currency).gte("date", first)).order("desc").take(501));
  }
  const result = cache.get(i.currency)!;
  if (result.length > 500 && result[500].date >= i.issueDate) return "Receipt search incomplete";
  for (const t of result) {
    if (t.date < i.issueDate || !banks.some(b => b.source === t.source && b.connectionKey === t.connectionKey) ||
        !["posted", "settled", "pending"].includes(t.status) || t.amount <= .01 ||
        !invoicePaymentIdentityMatched(t, i, provider, false)) continue;
    const allocated = state.paymentAllocations.filter(a => a.transactionId === t.id).reduce((sum, a) => sum + a.amount, 0);
    if (Math.round((t.amount - allocated) * 100) > 0) return "Check possible payment";
  }
  return "";
}

function open(i: Invoice, state: State) {
  return i.documentType === "sales_invoice" && i.status === "open" && invoiceOutstanding(i, state.paymentAllocations) > 0;
}
function blank(i: Invoice): Case {
  return { invoiceId: i.id, identity: invoiceIdentity(i), revision: 0, proof: "", deliveredOn: "", promised: "", hold: "", attempts: 0,
    lastContact: "", closed: false, draft: { subject: "", body: "" }, draftBasis: "", basis: "", reviewedBy: "", edited: false, updatedAt: "" };
}
async function evaluate(ctx: Context, state: State, i: Invoice, current: Case | null, cfg: Infer<typeof config>,
    c: Client | undefined, items: Doc<"receivableItems">[], banks: Banks, cache: ReceiptCache = new Map()) {
  const stored = current && current.identity === invoiceIdentity(i) && !current.closed ? current : blank(i);
  const item = items.find(t => t.invoiceId === i.id && t.kind !== "monthly");
  const payment = expectedPayment(i, c?.value, item, stored);
  const delivered = Boolean(stored.proof || (i.meritDeliveryStatus === "delivered" && i.sentAt));
  const policy = c?.value.override ?? cfg.value;
  const outstanding = invoiceOutstanding(i, state.paymentAllocations);
  const terms = c?.value.terms;
  const expected = payment?.date ?? "";
  const sentDate = stored.deliveredOn || (i.sentAt && delivered ? trackerClock(new Date(i.sentAt)).date : "");
  const minimum = terms && termsDate(terms, i.issueDate, i.dueDate, sentDate)?.date;
  const due = [i.dueDate, minimum ?? "", sentDate].sort().at(-1)!;
  const issues: string[] = [];
  if (cfg.value.paused || c?.value.paused || policy.paused) issues.push("Policy paused");
  if (stored.hold) issues.push(stored.hold);
  if (!payment) issues.push("Confirm expected date");
  if (!delivered) issues.push(i.meritDeliveryStatus === "delivery-failed" ? "Invoice delivery failed" : "Confirm invoice delivery");
  if (!c?.value.verified || !c.value.to.length) issues.push("Confirm billing contacts");
  if (!validTrackerDate(i.dueDate) || !validTrackerDate(i.issueDate) || i.dueDate < i.issueDate) issues.push("Check invoice dates");
  if (i.meritReplacementId || i.meritStatus === "paid" || item?.review || item?.payerSent) issues.push("Review invoice or receipt");
  if (banks.some(b => b.issue)) issues.push("Bank coverage incomplete");
  const schedule = validTrackerDate(due) && validTrackerDate(expected)
    ? collectionSchedule(policy, { due, expected, promised: stored.promised, attempts: stored.attempts, lastContact: stored.lastContact })
    : { next: "", dueNow: false, escalated: false };
  if (!issues.length && schedule.dueNow) {
    const problem = await paymentIssue(ctx, state, i, banks, cache, state.providers.find(p => p.id === i.providerId));
    if (problem) issues.push(problem);
  }
  const generated = collectionDraft(i, outstanding, expected, stored.attempts, policy);
  const basis = JSON.stringify([invoiceIdentity(i), outstanding, expected, stored.promised, stored.attempts,
    cfg.revision, c?.revision, delivered, schedule.next, item?.revision, issues]);
  const draftBasis = JSON.stringify([invoiceIdentity(i), outstanding, expected, stored.attempts]);
  const keepEdits = stored.edited && draftBasis === stored.draftBasis;
  const reviewedBy = stored.basis === basis ? stored.reviewedBy : "";
  const status = stored.hold || (issues.length ? "Needs review" : reviewedBy ? "Reviewed" : !schedule.dueNow ? "Scheduled" : schedule.escalated ? "Escalated" : "Ready for review");
  const nextCase: Case = { ...stored, revision: current?.revision ?? 0, basis, reviewedBy,
    draftBasis, draft: keepEdits ? stored.draft : generated, edited: keepEdits };
  const view: Infer<typeof row> = {
    ...nextCase, name: i.customerName, number: i.invoiceNumber, providerId: i.providerId ?? "", currency: i.currency,
    outstanding, due: i.dueDate, expected, dateSource: payment?.label ?? "No estimate",
    delivered, hasOverride: !!item?.dateOverride, next: schedule.next, time: policy.time, escalated: schedule.escalated, issues, status
  };
  return { view, nextCase, item };
}

async function workspace(ctx: Context) {
  const [state, cfg, contacts, items, banks, active] = await Promise.all([
    trackerState(ctx), settings(ctx), ctx.db.query("collectionContacts").take(1001), trackerItems(ctx), bankStatus(ctx),
    ctx.db.query("collectionCases").withIndex("by_closed", q => q.eq("closed", false)).take(501)
  ]);
  const invoices = state.invoices.filter(i => open(i, state));
  if (active.length > 500 || invoices.length > 500 || contacts.length > 1000) trackerReject("Collections limit exceeded. Review saved records.");
  const clients = state.providers.filter(p => p.type === "client").map(p => client(p, contacts.find(c => c.providerId === p.id)));
  const results = [];
  const cache: ReceiptCache = new Map();
  for (const i of invoices) {
    const saved = active.find(a => a.invoiceId === i.id) ?? await caseRow(ctx, i.id);
    results.push(await evaluate(ctx, state, i, saved ? plain(saved) : null, cfg, clients.find(c => c.providerId === i.providerId), items, banks, cache));
  }
  return { cfg, clients, results, banks, active };
}

export const list = query({
  args: auth,
  returns: v.object({ mode: v.literal("review-only"), cfg: config, clients: v.array(clientRecord), rows: v.array(row), banks: v.array(feed) }),
  handler: async (ctx, args) => {
    authorize(args);
    const { cfg, clients, results, banks } = await workspace(ctx);
    return { mode: "review-only" as const, cfg, clients, rows: results.map(r => r.view),
      banks: banks.map(({ source, issue, through, synced }) => ({ source, issue, through, synced })) };
  }
});

export const closed = query({
  args: auth, returns: v.array(v.object({ invoiceId: v.string(), label: v.string() })),
  handler: async (ctx, args) => {
    authorize(args);
    const state = await trackerState(ctx);
    const cases = await ctx.db.query("collectionCases").withIndex("by_closed", q => q.eq("closed", true)).order("desc").take(200);
    return cases.map(r => {
      const invoice = state.invoices.find(i => i.id === r.invoiceId);
      return { invoiceId: r.invoiceId, label: invoice ? invoice.customerName + " · " + invoice.invoiceNumber : r.draft.subject };
    });
  }
});

export const history = query({
  args: { ...auth, invoiceId: v.string() }, returns: v.array(event),
  handler: async (ctx, args) => {
    authorize(args);
    return (await ctx.db.query("collectionEvents").withIndex("by_invoice", q => q.eq("invoiceId", args.invoiceId)).order("desc").take(100)).map(plain);
  }
});

async function log(ctx: MutationCtx, invoiceId: string, actor: string, action: string, note = "") {
  return ctx.db.insert("collectionEvents", { invoiceId, actor, at: trackerNow(), action, note });
}

function reminderTime(date: string, time: string) {
  const utc = Date.parse(date + "T" + time + ":00Z");
  const local = trackerClock(new Date(utc));
  return utc + (utc - Date.parse(local.date + "T" + local.time + ":00Z"));
}

async function updateCollectionAction(ctx: MutationCtx, view: Pick<Infer<typeof row>,
  "invoiceId" | "status" | "number" | "name" | "escalated" | "issues" | "next" | "time" | "updatedAt">) {
  const tasks: Task[] = [];
  const held = ["Disputed", "Reply received"].includes(view.status);
  if (held || ["Ready for review", "Escalated", "Needs review"].includes(view.status) && !view.issues.includes("Policy paused")) {
    const submittedAt = timestamp(view.updatedAt, Date.now());
    tasks.push({ audience: "collections", key: held ? view.status : "review",
      title: "Invoice " + view.number, company: view.name, department: "Collections", priority: held || view.escalated ? 1 : 3,
      description: held ? "Review the hold before resuming follow-ups." : view.issues.join(" · ") || "Review the payment reminder draft.",
      submittedAt, submittedBy: "Collections", status: view.status,
      ...(!held && view.next && { dueAt: reminderTime(view.next, view.time) }),
      href: link("cash-flow-invoices", { receivablesView: "collections", collectionInvoice: view.invoiceId }) });
  }
  await reconcile(ctx, "collection:" + view.invoiceId, tasks, view.status);
}

export const refresh = internalMutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    if (!await ctx.db.query("dashboardState").withIndex("by_key", q => q.eq("key", key)).unique()) return null;
    const { results, active } = await workspace(ctx);
    for (const { nextCase, view } of results) {
      await updateCollectionAction(ctx, view);
      const existing = active.find(a => a.invoiceId === nextCase.invoiceId) ?? await caseRow(ctx, nextCase.invoiceId);
      if (existing?.basis === nextCase.basis && !existing.closed) continue;
      const data = { ...nextCase, updatedAt: trackerNow() };
      if (existing) await ctx.db.replace(existing._id, data);
      else await ctx.db.insert("collectionCases", data);
      if (!existing || existing.closed || nextCase.draftBasis !== existing.draftBasis || nextCase.draft.body !== existing.draft.body)
        await log(ctx, nextCase.invoiceId, "System", "Draft prepared", nextCase.draft.subject);
    }
    for (const existing of active) {
      if (results.some(r => r.nextCase.invoiceId === existing.invoiceId)) continue;
      await ctx.db.patch(existing._id, { closed: true, reviewedBy: "", updatedAt: trackerNow(), revision: existing.revision + 1 });
      await reconcile(ctx, "collection:" + existing.invoiceId, [], "Closed");
      await log(ctx, existing.invoiceId, "System", "Follow-up stopped", "Invoice is no longer outstanding.");
    }
    return null;
  }
});

async function alertAli(ctx: MutationCtx, id: string, text: string) {
  const settings = await trackerSettings(ctx);
  if (!settings?.enabledAt || !settings.recipients.includes("ali")) return;
  await ctx.db.insert("receivableDeliveries", {
    key: "collections:" + id, event: "collections:" + id, recipient: "ali", text,
    state: "pending", attempts: 0, nextAt: Date.now(), createdAt: trackerNow()
  });
}

function checkRevision(requested: number, revision = 0) {
  if (requested !== revision) trackerReject("This record changed. Reload before saving.");
}
function validateText(text: string, required = false, limit = 4000) {
  if ((required && !text.trim()) || text.length > limit) trackerReject("Check the required text and its length.");
}
const labels = {
  review: "Draft reviewed", edit: "Draft edited", reset: "Draft restored", pause: "Paused",
  resume: "Resumed", dispute: "Disputed", reply: "Reply received", contact: "External reminder logged",
  clearDate: "Restored client timing", unconfirm: "Delivery confirmation withdrawn",
  promise: "Payment promise updated", date: "Expected date confirmed", delivery: "Invoice delivery confirmed", note: "Note added"
};

export const save = mutation({
  args: { ...auth, change }, returns: v.null(),
  handler: async (ctx, args) => {
    authorize(args);
    const x = args.change;
    if (x.kind === "policy") {
      const old = await policyRow(ctx);
      checkRevision(x.revision, old?.revision);
      validatePolicy(x.value);
      const data = { value: x.value, key, revision: x.revision + 1 };
      if (old) await ctx.db.replace(old._id, data);
      else await ctx.db.insert("collectionPolicy", data);
      await log(ctx, "settings", args.actor, "Default policy updated", JSON.stringify(x.value));
      return null;
    }
    const state = await trackerState(ctx);
    if (x.kind === "contact") {
      const old = await contactRow(ctx, x.providerId);
      checkRevision(x.revision, old?.revision);
      if (!state.providers.some(p => p.id === x.providerId && p.type === "client")) trackerReject("Select a current client.");
      const { to, cc, terms, verified, override } = x.value;
      validateTerms(terms);
      validateRecipients(to, cc, verified);
      validateTiming(x.value.timing);
      if (override) validatePolicy(override);
      const data = { providerId: x.providerId, value: x.value, revision: x.revision + 1 };
      if (old) await ctx.db.replace(old._id, data);
      else await ctx.db.insert("collectionContacts", data);
      await log(ctx, "client:" + x.providerId, args.actor, "Collection settings updated", JSON.stringify(x.value));
      return null;
    }
    const i = state.invoices.find(i => i.id === x.invoiceId);
    if (!i || !open(i, state)) trackerReject("This invoice is no longer open.");
    const saved = await caseRow(ctx, i.id);
    checkRevision(x.revision, saved?.revision);
    const p = state.providers.find(p => p.type === "client" && p.id === i.providerId);
    const c = p ? client(p, await contactRow(ctx, p.id)) : undefined;
    const cfg = await settings(ctx);
    const { view, nextCase: data, item } = await evaluate(ctx, state, i, saved ? plain(saved) : null, cfg, c, await trackerItems(ctx), await bankStatus(ctx));
    if (x.basis !== data.basis) trackerReject("Invoice, payment or settings changed. Reload the draft.");
    const today = trackerClock().date;
    validateText(x.note, ["delivery", "reply", "dispute", "contact", "note"].includes(x.action));
    let detail = x.note.trim();
    switch (x.action) {
      case "delivery":
        if (i.meritReplacementId || view.delivered) trackerReject("Check the current invoice and delivery state.");
        if (!validTrackerDate(x.date) || x.date > today || x.date < i.issueDate) trackerReject("Check the date this invoice was sent.");
        data.proof = detail;
        data.deliveredOn = x.date;
        detail = x.date + " · " + detail;
        break;
      case "unconfirm":
        data.proof = "";
        data.deliveredOn = "";
        break;
      case "clearDate":
        if (!item || !item.dateOverride) trackerReject("No manual date override to clear.");
        await ctx.db.patch(item._id, { expectedDate: undefined, dateOverride: false, dateBasis: undefined, dateConfidence: undefined,
          updatedAt: trackerNow(), revision: item.revision + 1 });
        await trackerAudit(ctx, item.key, args.actor, "Restored client timing", item.expectedDate ?? "");
        break;
      case "date":
        if (!item || !validTrackerDate(x.date) || x.date < i.issueDate) trackerReject("Choose a valid date from the issue date onward.");
        await ctx.db.patch(item._id, { expectedDate: x.date, dateBasis: "Manual confirmation", dateConfidence: "confirmed", dateOverride: true,
          updatedAt: trackerNow(), revision: item.revision + 1 });
        await trackerAudit(ctx, item.key, args.actor, "Collection date confirmed", JSON.stringify({ from: item.expectedDate, to: x.date }));
        detail = x.date;
        break;
      case "promise":
        if (x.date && (!validTrackerDate(x.date) || x.date < today)) trackerReject("Select today or a future date.");
        data.promised = x.date;
        detail = [x.date || "Cleared", detail].join(" ").trim();
        break;
      case "pause": data.hold = "Paused"; break;
      case "reply": data.hold = "Reply received"; break;
      case "dispute": data.hold = "Disputed"; break;
      case "resume": data.hold = ""; break;
      case "note": break;
      case "contact":
        if (!view.delivered || !validTrackerDate(x.date) || x.date > today || x.date < (data.deliveredOn || i.issueDate) || x.date <= data.lastContact)
          trackerReject("Confirm original delivery and choose a later contact date, no later than today.");
        data.attempts++;
        data.lastContact = x.date;
        detail = x.date + " · " + detail;
        break;
      case "edit":
        if (!x.draft || /[\r\n]/.test(x.draft.subject)) trackerReject("Check the draft subject.");
        validateText(x.draft.subject, true, 240);
        validateText(x.draft.body, true, 5000);
        data.draft = x.draft;
        data.edited = true;
        detail = x.draft.subject + "\n" + x.draft.body;
        break;
      case "reset":
        data.draft = collectionDraft(i, view.outstanding, data.promised || view.expected || i.dueDate, data.attempts, c?.value.override ?? cfg.value);
        data.edited = false;
        break;
      case "review":
        if (!["Ready for review", "Escalated"].includes(view.status)) trackerReject("Resolve holds and wait until the reminder is due.");
        data.reviewedBy = args.actor;
        detail = data.draft.subject + "\n" + data.draft.body;
        break;
    }
    if (x.action !== "review" && x.action !== "note") data.reviewedBy = "";
    data.revision++;
    data.updatedAt = trackerNow();
    if (saved) await ctx.db.replace(saved._id, data);
    else await ctx.db.insert("collectionCases", data);
    const updated = await evaluate(ctx, state, i, data, cfg, c, await trackerItems(ctx), await bankStatus(ctx));
    await updateCollectionAction(ctx, updated.view);
    const eventId = await log(ctx, i.id, args.actor, labels[x.action], detail);
    const threshold = (c?.value.override ?? cfg.value).escalateAfter;
    if (x.action === "reply" || x.action === "dispute" || (x.action === "contact" && data.attempts === threshold)) {
      const reason = x.action === "contact" ? "Escalated after " + threshold + " reminders" : labels[x.action];
      await alertAli(ctx, eventId, reason + " · " + i.customerName + " · " + i.invoiceNumber + "\nReview in Cash Flow → Open invoices → Collections.");
    }
    return null;
  }
});

// Only the mail receiver can submit an inbound message. A reply can pause work,
// never settle an invoice or confirm delivery.
export async function recordReply(ctx: MutationCtx, args: { messageId: string; sender: string; subject: string }) {
    validateText(args.messageId, true, 500);
    validateText(args.subject, true, 500);
    validateRecipients([args.sender], [], true);
    const prior = await ctx.db.query("collectionReplies").withIndex("by_message", q => q.eq("messageId", args.messageId)).unique();
    if (prior) return true;
    const state = await trackerState(ctx);
    const subject = args.subject.toLowerCase();
    const matches = state.invoices.filter(i => {
      if (!open(i, state) || !i.providerId || !i.invoiceNumber.trim()) return false;
      const ref = i.invoiceNumber.trim().toLowerCase();
      const index = subject.indexOf(ref);
      return index >= 0 && !/[a-z0-9/_-]/.test(subject[index - 1] ?? "") && !/[a-z0-9/_-]/.test(subject[index + ref.length] ?? "");
    });
    if (matches.length !== 1) return false;
    const i = matches[0];
    const contact = (await contactRow(ctx, i.providerId!))?.value;
    if (!contact?.verified || ![...contact.to, ...contact.cc].some(email => email.toLowerCase() === args.sender.toLowerCase())) return false;
    const saved = await caseRow(ctx, i.id);
    if (!saved || saved.closed || saved.identity !== invoiceIdentity(i)) return false;
    await ctx.db.insert("collectionReplies", { invoiceId: i.id, messageId: args.messageId, at: trackerNow() });
    await ctx.db.patch(saved._id, {
      hold: saved.hold === "Disputed" ? "Disputed" : "Reply received", reviewedBy: "", revision: saved.revision + 1, updatedAt: trackerNow()
    });
    await updateCollectionAction(ctx, { invoiceId: i.id, name: i.customerName, number: i.invoiceNumber,
      next: "", time: "", escalated: false, issues: [], updatedAt: trackerNow(),
      status: saved.hold === "Disputed" ? "Disputed" : "Reply received" });
    const id = await log(ctx, i.id, "Mailbox", "Reply received", [args.sender, args.subject].join("\n"));
    await alertAli(ctx, id, "Reply received · " + i.customerName + " · " + i.invoiceNumber + "\nFollow-ups paused. Review in Collections.");
    return true;
}
