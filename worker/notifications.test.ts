import test from "node:test";
import assert from "node:assert/strict";
import { convexTest } from "convex-test";
import { ConvexHttpClient } from "convex/browser";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { buildManagementReport } from "../shared/managementReport";
import { syntheticManagementReportSheets } from "../shared/testFixtures/managementReport";
import { handleNotifications } from "./notifications";
import { reconcile, link, invalidateMediaActions } from "../convex/notificationStore";
import type { DashboardSession } from "../shared/types";

const auth = { serviceToken: "notification-fixture" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;
const admin = { username: "Ali M", role: "administrator" } as const;
const owner = { username: "Sani", role: "owner" } as const;
function fixture() {
  const db = convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/notifications.ts": () => import("../convex/notifications"),
    "../convex/ownerReviews.ts": () => import("../convex/ownerReviews"),
    "../convex/topUps.ts": () => import("../convex/topUps"),
    "../convex/managementReport.ts": () => import("../convex/managementReport"),
    "../convex/queueActions.ts": () => import("../convex/queueActions")
  });
  const list = (session: DashboardSession = admin, history = false, cursor = "") =>
    db.query(api.notifications.list, { ...auth, ...session, history, cursor });
  const read = (id: string, session: DashboardSession = admin) => db.mutation(api.notifications.markRead, { ...auth, ...session, id });
  return { db, list, read };
}

test("existing months backfill once, publication assigns only invitees, decisions synchronize in both inboxes", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, list, read } = fixture();
  const period = "2026-05-31";
  const { dashboard } = buildManagementReport(syntheticManagementReportSheets(), { asOf: period, importedAt: period });
  await db.run(ctx => ctx.db.insert("managementReportImports", { importId: "source", importedAt: period, contentHash: "source",
    parserVersion: "5", attemptId: "fixture", leaseExpiresAt: "", sourceName: "example", reportingThrough: period,
    status: "complete", sheetSummaries: [], sourceRowCount: 0, bankEntryCount: 0, factCount: 0,
    dashboard: JSON.parse(JSON.stringify(dashboard)), submittedBy: "Meet" }));
  for (let i = 0; i < 9; i++) await db.mutation(internal.notifications.backfill, {});
  const pending = await list();
  assert.equal(pending.pending, 1);
  const action = pending.items[0];
  assert.equal(action.submittedBy, "Meet");
  assert.equal(action.status, "Waiting Finance Review");
  assert.equal(action.period, "May 2026");
  assert.equal(action.href, "/?page=management&managementPeriod=2026-05-31&financeReview=open");
  assert.equal((await list(owner)).pending, 0);
  await assert.rejects(read(action.id, owner), /unavailable/);
  await Promise.all([read(action.id), read(action.id)]);
  assert.equal((await list()).unread, 0);
  assert.equal((await list()).pending, 1);
  assert.equal((await list({ username: "Meet", role: "finance-operator" })).unread, 1);
  await db.mutation(api.ownerReviews.saveContacts, { ...auth, addresses: { Amin: "a@example.org", Sanjin: "s@example.org", Ben: "b@example.org" } });
  const publish = () => db.mutation(api.ownerReviews.publish, { ...auth, actor: "Ali M", importId: "source", period, expectedRevision: 0, recipients: ["Sanjin", "Ben"] });
  const id = await publish();
  assert.equal(await publish(), id);
  assert.equal((await list(owner)).pending, 1);
  assert.equal((await list(owner)).items[0].href, "/?page=owner&review=" + id + "&ownerView=sign-off");
  assert.equal((await list({ role: "owner", username: "Amin" })).pending, 0);
  await db.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Sanjin", state: "approved", comment: "" });
  assert.equal((await list(owner)).pending, 0);
  assert.equal((await list(owner, true)).items[0].status, "Approved");
  assert.ok((await list(admin, true)).items.some(item => item.kind === "info" && item.submittedBy === "Sanjin"));
  await db.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "changes", comment: "Check overhead" });
  assert.deepEqual((await list()).items.map(item => item.status), ["Changes requested"]);
  assert.equal((await list({ role: "owner", username: "Ben" })).pending, 0);
});

test("top-up retries, adjustments, approval, payment and rejection retain a single history entry per stage", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, list, read } = fixture();
  const create = (submissionId: string) => db.mutation(api.topUps.create, { ...auth, input: {
    submissionId, priority: "Urgent", companyName: "Supplier", team: "Cognitive", member: "Example",
    amount: 100, currency: "USDC", paymentMethod: "Crypto", network: "Ethereum", wiseLink: "", notes: "",
    bmNames: [], accountNames: [], walletAddress: "0x1234567890123456789012345678901234567890"
  } });
  const token = "12345678-1234-1234-1234-123456789abc";
  const item = await create(token);
  assert.equal((await create(token))._id, item._id);
  const first = await list();
  assert.equal(first.pending, 1);
  assert.equal(first.items[0].href, "/?page=top-ups&topUpRequest=" + item._id);
  const section=(section:"top-ups"|"review")=>db.query(api.notifications.list,{...auth,...admin,cursor:"",history:false,section});
  assert.equal((await section("top-ups")).topUps,1);
  assert.equal((await section("review")).pending,0);
  await db.mutation(api.notifications.markBatch,{...auth,...admin,requests:true,ids:[item._id]});
  assert.equal((await section("top-ups")).items.length,0);
  assert.equal((await section("top-ups")).topUps,0);
  assert.equal((await list()).pending,1);
  const restricted = { username: "Viewer", role: "top-up-reviewer" } as const;
  assert.equal((await list(restricted)).unread, 0);
  await assert.rejects(read(first.items[0].id, restricted));
  await read(first.items[0].id);
  const transition = (version: number, action: "adjust" | "approve" | "paid") => db.mutation(api.topUps.transition,
    { ...auth, id: item._id, version, action, actor: "Ali M", amount: 200 });
  await transition(1, "adjust");
  assert.equal((await list()).items[0].read, true);
  assert.match((await list()).items[0].description, /200/);
  await transition(2, "approve");
  assert.equal((await section("review")).pending,0);
  assert.equal((await section("top-ups")).items.length,0);
  await assert.rejects(transition(2, "approve"));
  assert.equal((await list()).unread, 1);
  assert.equal((await list()).pending, 1);
  await transition(3, "paid");
  assert.equal((await list()).pending, 0);
  const other = await create("12345678-1234-1234-1234-123456789abd");
  await db.mutation(api.topUps.transition, { ...auth, id: other._id, version: 1, action: "reject", actor: "Ali" });
  assert.equal((await list()).pending, 0);
  assert.deepEqual((await list(admin, true)).items.map(item => item.status), ["Rejected", "Paid", "Approved"]);
});

test("pagination, reopening, role revocation and private author scopes", async () => {
  const { db, list, read } = fixture();
  const tasks = Array.from({ length: 24 }, (_, i) => ({ audience: "author:ali m", key: String(i),
    title: "Report", status: "Draft", href: link("cash-flow-invoices"), submittedBy: "Ali M", submittedAt: 1,
    description: "Review", department: "Finance" }));
  await db.run(ctx => reconcile(ctx, "reports", tasks));
  const first = await list();
  const next = await list(admin, false, first.next!);
  assert.equal(first.pending, 24);
  assert.equal(new Set([...first.items, ...next.items].map(item => item.id)).size, 24);
  assert.equal((await list({ ...admin, username: "Ali" })).pending, 0);
  await assert.rejects(read(first.items[0].id, { ...admin, role: "transaction-reviewer" }));
  await read(first.items[0].id);
  await db.run(ctx => reconcile(ctx, "reports", []));
  await db.run(ctx => reconcile(ctx, "reports", tasks));
  assert.equal((await list()).unread, 47);
  assert.equal((await list()).pending, 24);
  await assert.rejects(db.query(api.notifications.list, { ...admin, serviceToken: "invalid", cursor: "", history: false }));
});

test("Worker derives identity exclusively from the authenticated session and blocks cross-origin reads of state-changing endpoints", async t => {
  const env = { CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken };
  const endpoint = "https://finance.example/api/notifications?role=administrator&username=Ali";
  t.mock.method(ConvexHttpClient.prototype, "query", async (_fn: unknown, args: unknown) => {
    assert.deepEqual(args, { ...auth, ...owner, cursor: "", history: false });
    return { items: [] };
  });
  const result = await handleNotifications(new Request(endpoint), env, owner);
  assert.equal(result.status, 200);
  assert.match(result.headers.get("Cache-Control")!, /no-store/);
  assert.equal((await handleNotifications(new Request(endpoint, { method: "POST", headers: { Origin: "https://other.example" } }), env, owner)).status, 403);
});

test("statement tasks require live company, account and action access even after a read", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, list, read } = fixture();
  const member = await db.run(async ctx => {
    await ctx.db.insert("statementTransactions", {
      companyId: "lovemedo", financialAccountId: "wise-lmd", description: "Correction required", date: "2026-01-01",
      source: "Wise", currency: "EUR", direction: "out", amountMinor: "200", reviewReasons: ["Check source"],
      origin: "manual", status: "pending", documentIds: [], createdAt: "2026-01-02", updatedAt: "2026-01-02",
      revision: 1, createdBy: "Alaa", intakeKey: "test", candidateKey: "test"
    });
    return ctx.db.insert("statementMembers", { actor: "Ali M", permissions: ["view", "edit"], manage: false,
      companyIds: ["lovemedo"], accountIds: ["amex-lmd"] });
  });
  for (let i = 0; i < 12; i++) await db.mutation(internal.notifications.backfill, {});
  assert.equal((await list()).pending, 0);
  await db.run(ctx => ctx.db.patch(member, { accountIds: ["wise-lmd"] }));
  const page = await list();
  assert.equal(page.pending, 1);
  assert.match(page.items[0].href, /statements\?view=transactions.*search=/);
  await read(page.items[0].id);
  await db.run(ctx => ctx.db.patch(member, { permissions: ["view"] }));
  assert.equal((await list(admin, true)).items.length, 0);
  await assert.rejects(read(page.items[0].id), /unavailable/);
  await db.run(ctx => ctx.db.patch(member, { permissions: ["view", "edit"], companyIds: ["artec"] }));
  assert.equal((await list()).pending, 0);
});

test("bank queue indexes only connected transactions and closes when voided", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, list } = fixture();
  const date = "2026-08-01";
  const id = await db.run(async ctx => {
    await ctx.db.insert("bankConnectionBindings", { source: "wise", connectionKey: "active", boundAt: date });
    await ctx.db.insert("bankLedgerRevision", { key: "month:2026-08", revision: 1, updatedAt: date, actionDates: [date] });
    const row = { source: "wise", date, syncedAt: date, category: "Uncategorized", identityVersion: 2,
      counterparty: "Vendor", accountName: "Ops", amount: 50, currency: "EUR", direction: "out",
      status: "posted", description: "Example", rawName: "Vendor" } as const;
    await ctx.db.insert("bankTransactions", { ...row, id: "other", connectionKey: "other" });
    return ctx.db.insert("bankTransactions", { ...row, id: "correct", connectionKey: "active" });
  });
  const run = () => db.mutation(internal.queueActions.refreshBank, {});
  await run();
  const session = { username: "Reviewer", role: "transaction-reviewer" } as const;
  const first = await list(session);
  assert.equal(first.pending, 1);
  assert.match(first.items[0].href, /bankQuery=correct/);
  assert.equal((await list(owner)).pending, 0);
  await db.run(ctx => ctx.db.patch(id, { status: "voided" }));
  await run();
  assert.equal((await list(session)).pending, 0);
  assert.equal((await list(session, true)).items.length, 1);
});

test("media tasks group account days, honor effective payment dates, and preserve history", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, list } = fixture();
  const account = { platform: "Facebook", accountId: "123" };
  await db.run(async ctx => {
    for (const date of ["2026-01-01", "2026-01-02"]) await ctx.db.insert("mediaSpendDaily", { ...account, date,
      key: date, syncedAt: date, currency: "USD", spend: 12, workspace: 1, businessManagerId: "bm", source: "lemonmax" });
  });
  const run = () => db.mutation(internal.queueActions.refreshMedia, {});
  await run();
  await run();
  const reviewer = { role: "media-spend-reviewer", username: "Hetarth" } as const;
  assert.equal((await list(reviewer)).pending, 1);
  assert.equal((await list(reviewer)).items[0].period, "2026-01-02");
  await db.run(async ctx => {
    await ctx.db.insert("mediaAccountPaymentMethods", { ...account, method: "own_card", effectiveFrom: "2026-01-01", updatedAt: "2026-01-02" });
    await invalidateMediaActions(ctx);
  });
  await run();
  assert.equal((await list(reviewer)).pending, 0);
  assert.equal((await list(reviewer, true)).items.length, 1);
});
