import { recordReply } from "../convex/collections";
import test from "node:test";
import assert from "node:assert/strict";
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { canManageCollections, collectionSchedule, defaultPolicy, scheduledPayment, netDays, termsDate, validateRecipients, validatePolicy } from "../shared/collections";
import { handleCollections } from "./collections";

const auth = { serviceToken: "collection-test", actor: "ali" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;
const modules = {
  "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
  "../convex/collectionMailbox.ts": () => import("../convex/collectionMailbox"),
  "../convex/collections.ts": () => import("../convex/collections"),
  "../convex/receivables.ts": () => import("../convex/receivables"),
  "../convex/paymentForecasts.ts": () => import("../convex/paymentForecasts")
};
const now = "2026-12-18T10:30:00Z";
const invoice = {
  id: "i", providerId: "p", documentType: "sales_invoice", origin: "merit", externalId: "id",
  customerName: "Sample", amount: 1250, currency: "USD", status: "open", meritDeliveryStatus: "saved",
  invoiceNumber: "INV-123", issueDate: "2026-11-02", dueDate: "2026-11-06", source: "merit",
  description: "Sales", revenueRunIds: [], createdAt: now, updatedAt: now
} as const;
async function setup() {
  const db = convexTest(schema, modules);
  const stateId = await db.run(async ctx => {
    const id = await ctx.db.insert("dashboardState", {
      key: "default", providers: [{ id: "p", name: "Sample", type: "client", email: "ap@example.com", aliases: [], tags: [], source: "merit", createdAt: now }],
      invoices: [{ ...invoice, revenueRunIds: [] }], expenses: [], manualReceivables: [], teams: [], transactionCategoryRules: [], revenuePartners: [],
      wiseCardHolderTeamAssignments: [], wiseStatementImports: [], revenueRuns: [], revenueAccruals: [], paymentAllocations: [], holdings: [], fxRates: [],
      automationRuns: [], profitDistributionAdjustments: [], updatedAt: now
    });
    for (const source of ["wise", "mercury", "revolut", "slash", "flex"] as const) {
      await ctx.db.insert("bankConnectionBindings", { source, connectionKey: source, boundAt: now });
      await ctx.db.insert("bankSyncHealth", { source, connectionKey: source, key: source, status: source === "wise" ? "failed" : "healthy",
        lastAttemptAt: now, lastSuccessAt: now, updatedAt: now, consecutiveFailures: 0 });
      await ctx.db.insert("bankSyncState", { source, connectionKey: source, lastSyncedAt: now, coveredRanges: [{ fromDate: "2026-01-01", toDate: "2026-12-18" }] });
    }
    await ctx.db.insert("receivableSettings", { key: "default", recipients: ["ali", "alaa"], reminderTime: "09:00", enabledAt: now, rules: [], updatedAt: now });
    return id;
  });
  await db.mutation(api.receivables.maintain, { serviceToken: auth.serviceToken, forecasts: [{ invoiceId: "i", date: "2026-11-05", basis: "Matched invoice history" }] });
  const list = () => db.query(api.collections.list, auth);
  const row = async () => (await list()).rows[0];
  const save = (change: FunctionArgs<typeof api.collections.save>["change"]) => db.mutation(api.collections.save, { ...auth, change });
  const contact = (await list()).clients[0];
  const verify = () => save({ kind: "contact", revision: 0, providerId: "p", value: { ...contact.value, verified: true, timing: { kind: "after", days: 14 } } });
  const act = async (action: Extract<FunctionArgs<typeof api.collections.save>["change"], { kind: "invoice" }>["action"], date = "", note = "") => {
    const { revision, basis } = await row();
    return save({ kind: "invoice", invoiceId: "i", revision, basis, action, date, note });
  };
  return { db, stateId, list, row, act, verify, save };
}

test("weekday, interval, fixed cycle and month-end schedules use the first date strictly after sending", () => {
  const day = "2026-11-02";
  assert.equal(scheduledPayment({ kind: "weekly", day: 1 }, day)?.date, "2026-11-09");
  assert.equal(scheduledPayment({ kind: "after", days: 14 }, "2026-11-05")?.date, "2026-11-19");
  assert.equal(scheduledPayment({ kind: "cycle", days: 14, start: day }, "2026-11-05")?.date, "2026-11-16");
  assert.equal(scheduledPayment({ kind: "cycle", days: 14, start: day }, "2026-11-16")?.date, "2026-11-30");
  assert.equal(scheduledPayment({ kind: "monthly", day: 31 }, "2028-02-05")?.date, "2028-02-29");
  assert.equal(scheduledPayment({ kind: "monthly", day: 31 }, "2026-12-31")?.date, "2027-01-31");
  assert.throws(() => scheduledPayment({ kind: "cycle", days: 0, start: day }, day));
  assert.throws(() => validatePolicy({ ...defaultPolicy, subject: "{untrusted}" }));
  assert.throws(() => validateRecipients(["a@b.co"], ["A@b.co"], true));
  assert.throws(() => validateRecipients(["a@b.co\nBcc:x@y.co"], [], true));
});
test("terms, promises, morning, business days and escalation", () => {
  const base = { due: "2026-12-11", expected: "2026-12-10", promised: "", attempts: 0, lastContact: "" };
  const schedule = (options: Partial<typeof base>, time = "09:00") => collectionSchedule(defaultPolicy, { ...base, ...options }, { date: "2026-12-14", time });
  assert.deepEqual(schedule({}), { next: "2026-12-14", dueNow: true, escalated: false });
  assert.equal(schedule({}, "08:59").dueNow, false);
  assert.equal(schedule({ promised: "2026-12-18" }).next, "2026-12-21");
  assert.equal(schedule({ lastContact: "2026-12-17", attempts: 2 }).next, "2026-12-22");
  assert.equal(schedule({ lastContact: "2026-12-17", attempts: 3 }).next, "2026-12-24");
});
test("only the three Finance admins can manage collections and there is no email action", async () => {
  for (const name of ["Ali", "Ali M", "ALAA"]) assert.equal(canManageCollections(name, "administrator"), true);
  const env = { CONVEX_URL: "https://example.convex.cloud", CONVEX_SERVICE_TOKEN: "fixture" };
  for (const [username, role] of [["Other","administrator"], ["Ali","owner"], ["Ali M","transaction-reviewer"]]) {
    assert.equal((await handleCollections(new Request("https://test/api/collections"), env, { username, role })).status, 403);
  }
  assert.equal((await handleCollections(new Request("https://test/api/collections", { method: "POST" }), env, { username: "Ali", role: "administrator" })).status, 403);
  const t = await setup();
  await assert.rejects(t.db.query(api.collections.list, { ...auth, actor: "other" }), /access/);
  await assert.rejects(t.db.query(api.collections.list, { ...auth, serviceToken: "bad" }), /Unauthorized/);
  await assert.rejects(t.save({ kind: "send" } as never));
  await assert.rejects(t.save({ kind: "policy", revision: 0, value: { ...defaultPolicy, sendEnabled: true } } as never));
});
test("saved is not sent, date overrides propagate, review never advances cadence and a reply holds the case", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, list, row, act, verify, save } = await setup();
  assert.equal((await list()).mode, "review-only");
  assert.equal((await row()).expected, "2026-11-05");
  assert.equal((await row()).next, "2026-11-09");
  await assert.rejects(act("review"), /Resolve/);
  await verify();
  await assert.rejects(verify(), /changed/);
  assert.equal((await row()).delivered, false);
  await act("delivery", "2026-11-04", "Sent by Finance");
  assert.equal((await row()).expected, "2026-11-18");
  const tracker = await db.query(api.receivables.list, { serviceToken: auth.serviceToken });
  assert.equal(tracker.items.find(i => i.invoiceId === "i")?.expectedDate, "2026-11-18");
  await act("date", "2026-11-20");
  assert.equal((await db.query(api.paymentForecasts.get, { serviceToken: auth.serviceToken, includeCollectionDates: true })).predictions[0].predictedDate, "2026-11-20");
  const { revision, basis } = await row();
  await save({ kind: "invoice", action: "edit", invoiceId: "i", revision, basis, draft: { subject: "Reminder", body: "Edited" }, date: "", note: "" });
  await act("review");
  assert.equal((await row()).draft.body, "Edited");
  assert.equal((await row()).attempts, 0);
  assert.equal((await row()).status, "Reviewed");
  await act("reply", "", "Please wait");
  assert.equal((await row()).status, "Reply received");
  await act("promise", "2026-12-21");
  assert.equal((await row()).next, "2026-12-22");
  await act("resume");
  assert.equal((await row()).status, "Scheduled");
  const alerts = await db.run(ctx => ctx.db.query("receivableDeliveries").take(10));
  assert.deepEqual(alerts.map(a => a.recipient), ["ali"]);
});
test("scheduled drafts are idempotent, partial receipts invalidate old edits, stale feeds block and settlement stops", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, row, act, stateId, verify } = await setup();
  await verify();
  await act("delivery", "2026-11-04", "Sent by Finance");
  for (const d of ["02", "07", "10"]) await act("contact", "2026-12-" + d, "External follow-up");
  assert.equal((await row()).status, "Escalated");
  const refresh = () => db.mutation(internal.collections.refresh, {});
  await refresh(); await refresh();
  assert.equal((await db.run(ctx => ctx.db.query("collectionCases").take(2))).length, 1);
  const old = await row();
  const pay = async (amount: number) => db.run(ctx => ctx.db.patch(stateId, {
    paymentAllocations: [{ id: "payment", invoiceId: "i", amount, source: "slash", mode: "manual", currency: "USD", createdAt: now, paidAt: now }]
  }));
  await pay(200);
  assert.equal((await row()).outstanding, 1050);
  assert.match((await row()).draft.body, /USD 1,050.00/);
  await assert.rejects(db.mutation(api.collections.save, { ...auth, change: { kind: "invoice", action: "review", invoiceId: "i", revision: old.revision, basis: old.basis, date: "", note: "" } }), /changed/);
  t.mock.timers.tick(16 * 60000);
  assert.ok((await row()).issues.includes("Bank coverage incomplete"));
  await pay(1250);
  await refresh();
  assert.equal(await row(), undefined);
  assert.equal((await db.run(ctx => ctx.db.query("collectionCases").unique()))?.closed, true);
  assert.equal((await db.query(api.collections.closed, auth))[0].invoiceId, "i");
});

test("mailbox intake requires an exact reference and verified sender, deduplicates replies and never settles", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, row, verify, act } = await setup();
  const message = { serviceToken: auth.serviceToken, subject: "Re: Payment follow-up for invoice INV-123", sender: "ap@example.com", messageId: "reply", text: "Checking." };
  const receive = (overrides = {}) => db.run(ctx => recordReply(ctx, { ...message, ...overrides }));
  await db.mutation(internal.collections.refresh, {});
  assert.equal(await receive(), false);
  await verify();
  await act("delivery", "2026-11-03", "External");
  assert.equal(await receive({ subject: "INV-1234" }), false);
  assert.equal(await receive({ sender: "unknown@example.org" }), false);
  assert.equal(await receive(), true);
  assert.equal(await receive(), true);
  assert.equal((await row()).hold, "Reply received");
  assert.equal((await row()).outstanding, invoice.amount);
  assert.equal((await db.run(ctx => ctx.db.query("receivableDeliveries").take(2))).length, 1);
});

test("a possible receipt blocks review without losing notes or custom text", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, row, save, verify, act } = await setup();
  await verify();
  await act("delivery", "2026-11-04", "Finance");
  const draft = { subject: "Custom subject", body: "Custom text" };
  const { revision, basis } = await row();
  await save({ kind: "invoice", invoiceId: "i", action: "edit", revision, basis, draft, note: "", date: "" });
  assert.equal((await row()).status, "Ready for review");
  await db.run(ctx => ctx.db.insert("bankTransactions", {
    id: "credit", connectionKey: "mercury", identityVersion: 2, source: "mercury", accountName: "Sample account",
    amount: 350, date: "2026-12-14", status: "pending", direction: "in", currency: "USD", category: "Media buying direct",
    description: "Invoice INV-123", rawName: "Sample", counterparty: "Sample", syncedAt: now
  }));
  await db.mutation(internal.collections.refresh, {});
  assert.ok((await row()).issues.includes("Check possible payment"));
  assert.deepEqual((await row()).draft, draft);
  await assert.rejects(act("review"), /Resolve/);
});

test("Net terms count from invoice date, runs respect the terms date, and EOM handles leap years", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const net = (days: number) => termsDate({ kind: "net", days }, "2026-11-02", "2026-11-06", "2026-11-05")!;
  assert.deepEqual(netDays, [7, 14, 15, 30, 45, 60, 75, 90]);
  assert.equal(net(7).date, "2026-11-09");
  assert.equal(net(14).date, "2026-11-16");
  assert.equal(net(30).date, "2026-12-02");
  assert.equal(scheduledPayment({ kind: "weekly", day: 1 }, "2026-11-05", net(14))?.date, "2026-11-16");
  assert.equal(scheduledPayment({ kind: "weekly", day: 1 }, "2026-11-05", net(15))?.date, "2026-11-23");
  assert.equal(termsDate({ kind: "eom", days: 0 }, "2028-02-01", "", "")?.date, "2028-02-29");
  assert.equal(termsDate({ kind: "eom", days: 15 }, "2026-12-09", "", "")?.date, "2027-01-15");
  const { db, list, row, save, act } = await setup();
  const value = (await list()).clients[0].value;
  await save({ kind: "contact", providerId: "p", revision: 0, value: { ...value, terms: { kind: "net", days: 14 }, timing: { kind: "terms" } } });
  assert.equal((await row()).expected, "2026-11-16");
  assert.equal((await row()).dateSource, "Net 14");
  assert.equal((await row()).due, "2026-11-06");
  await act("date", "2026-11-23");
  assert.equal((await row()).expected, "2026-11-23");
  await act("clearDate");
  assert.equal((await row()).expected, "2026-11-16");
  const tracker = await db.query(api.receivables.list, { serviceToken: auth.serviceToken });
  assert.equal(tracker.items.find(i => i.invoiceId === "i")?.dateBasis, "Net 14");
});

import { collectionCallback, financeMailbox, incomingHeader, metadataPermission } from "../shared/collectionMailbox";
import { collectionLanding, handleCollectionGmail } from "./collectionGmail";
import { ConvexHttpClient } from "convex/browser";

test("Google consent is bound to Finance, the exact account, metadata only and a one-use state cookie", async t => {
  const origin = new URL(collectionCallback).origin;
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: "fixture" };
  const session = { username: "Alaa", role: "administrator" };
  const begin = t.mock.method(ConvexHttpClient.prototype, "mutation", async () => "example");
  const request = new Request(origin + "/api/collections/gmail/connect", { method: "POST", headers: { Origin: origin } });
  assert.equal((await handleCollectionGmail(request, env, { ...session, username: "Other" })).status, 403);
  const start = await handleCollectionGmail(request, env, session);
  assert.equal(begin.mock.callCount(), 1);
  const url = new URL((await start.json() as { url: string }).url);
  assert.equal(url.searchParams.get("scope"), metadataPermission);
  assert.equal(url.searchParams.get("login_hint"), financeMailbox);
  assert.equal(url.searchParams.get("redirect_uri"), collectionCallback);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const cb = collectionCallback + "?state=" + url.searchParams.get("state") + "&code=fixture";
  assert.equal(collectionLanding(new Request(cb))?.status, 303);
  const cookie = start.headers.get("Set-Cookie")!.split(";")[0];
  assert.equal(collectionLanding(new Request(cb, { headers: { Cookie: cookie } }))?.status, 200);
});

test("Google profile verification, encrypted grants, incremental reply monitoring, throttling and disconnect", async t => {
  const vars = ["COLLECTIONS_GOOGLE_CLIENT_ID", "COLLECTIONS_GOOGLE_CLIENT_SECRET", "MAILBOX_ENCRYPTION_KEY"];
  const previous = vars.map(v => process.env[v]);
  t.after(() => vars.forEach((v, i) => { if (previous[i]) process.env[v] = previous[i]; else delete process.env[v]; }));
  vars.forEach(v => process.env[v] = "a".repeat(64));
  const { db, verify, act, row } = await setup();
  await verify(); await act("delivery", "2026-11-06", "Confirmed");
  const attempt = "b".repeat(64), verifier = "c".repeat(64);
  const begin = () => db.mutation(api.collectionMailbox.begin, { ...auth, attempt, verifier });
  const finish = () => db.action(api.collectionMailbox.finish, { ...auth, attempt, code: "example" });
  let account = "wrong@example.com", limited = false;
  const history: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.origin === "https://oauth2.googleapis.com") {
      assert.equal(url.pathname, "/token");
      return Response.json({ access_token: "test-access", refresh_token: "test-refresh", expires_in: 3600, scope: metadataPermission });
    }
    assert.equal(url.origin, "https://gmail.googleapis.com");
    assert.ok(!init?.method || init.method === "GET");
    if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: account, historyId: "5" });
    if (url.pathname.endsWith("/history")) {
      history.push(url.searchParams.get("startHistoryId")!);
      if (limited) return new Response(null, { status: 429, headers: { "Retry-After": "600" } });
      return Response.json({ historyId: "12", history: [{ messagesAdded: [{ message: { id: "reply1" } }] }] });
    }
    assert.equal(url.searchParams.get("format"), "metadata");
    assert.deepEqual(url.searchParams.getAll("metadataHeaders"), ["From", "Subject"]);
    return Response.json({ id: "reply1", labelIds: ["INBOX"], payload: { headers: [
      { name: "Subject", value: "Re: invoice INV-123" }, { name: "From", value: "AP <ap@example.com>" }
    ] } });
  });
  await begin();
  await assert.rejects(finish(), /Choose the Finance/);
  await assert.rejects(finish(), /expired/);
  await begin(); account = financeMailbox;
  await finish();
  const get = () => db.run(ctx => ctx.db.query("collectionMailbox").unique());
  assert.ok(!(await get())!.encrypted.includes("test-refresh"));
  await db.action(internal.collectionMailbox.poll, {});
  assert.deepEqual(history, ["5"]);
  assert.equal((await row()).hold, "Reply received");
  const m = (await get())!;
  assert.equal(m.cursor, "12");
  await db.run(ctx => ctx.db.patch(m._id, { nextCheck: 0 }));
  limited = true;
  await db.action(internal.collectionMailbox.poll, {});
  await db.action(internal.collectionMailbox.poll, {});
  assert.deepEqual(history, ["5", "12"]);
  assert.equal((await get())!.cursor, "12");
  assert.ok((await get())!.nextCheck > Date.now() + 500000);
  await db.mutation(api.collectionMailbox.disconnect, auth);
  assert.equal(await get(), null);
  assert.equal(incomingHeader("m", { id: "m", labelIds: ["SENT"] }), null);
});

test("Unbilled deposits move once into the tracker and preserve the original balance on replay", async()=>{
 const {db,stateId}=await setup();
 await db.run(ctx=>ctx.db.patch(stateId,{manualReceivables:[{id:"old",balance:400,currency:"USD",source:"manual",name:"OLM"}]}));
 const input={...auth,requestId:"manual-deposit-1",paidAt:"2026-04-04",reference:"review",bank:"Slash",lines:[{id:"old",amount:110,expected:400,currency:"USD",payer:"OLM"}]};
 const ledger=async()=>db.run(async ctx=>(await ctx.db.get(stateId))!.manualReceivables);
 await db.mutation(api.receivables.collectOpen,input);
 await db.mutation(api.receivables.collectOpen,input);
 assert.equal((await ledger()).length,1);
 const [row]=await ledger();
 assert.equal(row.balance,290);
 assert.match(row.id,/^tracker:/);
 await assert.rejects(db.mutation(api.receivables.collectOpen,{...input,requestId:"stale"}));
 await db.mutation(api.receivables.collectOpen,{...input,requestId:"manual-deposit-2",lines:[{...input.lines[0],id:row.id,expected:290,amount:290}]});
 assert.equal((await ledger()).length,0);
});
