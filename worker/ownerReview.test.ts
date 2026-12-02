import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { v } from "convex/values";
import type { Id } from "../convex/_generated/dataModel";
import type { DashboardSession } from "../shared/types";
import { ConvexHttpClient } from "convex/browser";
import { api, internal } from "../convex/_generated/api";
import { internalAction } from "../convex/_generated/server";
import schema from "../convex/schema";
import { owner as ownerValue } from "../convex/ownerReviewSchema";
import { buildManagementReport } from "../shared/managementReport";
import { syntheticManagementReportSheets } from "../shared/testFixtures/managementReport";
import { canPublishPeriod, needsOwnerReview, owners, ownerForLogin, reviewStatus } from "../shared/ownerReview";
import { dashboardHomePage, dashboardPageAllowed, ownerReviewAccess } from "../shared/dashboardAccess";
import { handleOwnerReview, sendOwnerReviewEmail, sendOwnerReviewTest } from "./ownerReview";

const auth = { serviceToken: "owner-review-test-token" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;
const period = "2026-05-31";
const modules = {
  "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
  "../convex/ownerReviews.ts": () => import("../convex/ownerReviews"),
  "../convex/ownerReviewMail.ts": async () => ({ deliver: internalAction({
    args: { id: v.id("ownerReviews"), owner: ownerValue, attempt: v.number() }, returns: v.null(), handler: async () => null
  }) })
};

test("publication pins the import, scopes partner data, and counts Ishan's approval when invited", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const t = convexTest(schema, modules);
  const { dashboard, bankEntries } = buildManagementReport(syntheticManagementReportSheets(), { asOf: period, importedAt: "2026-06-01" });
  assert.equal(canPublishPeriod(dashboard, period), true);
  async function addImport(importId: string, importedAt: string) {
    await t.run(async ctx => {
      await ctx.db.insert("managementReportImports", { importId, importedAt, contentHash: importId, parserVersion: "4", attemptId: importId, leaseExpiresAt: "", sourceName: "test", reportingThrough: period, status: "complete", sheetSummaries: [], sourceRowCount: 0, bankEntryCount: bankEntries.length, factCount: 0, dashboard: JSON.parse(JSON.stringify(dashboard)) });
      for (const b of bankEntries) await ctx.db.insert("managementReportBankEntries", { importId, entryId: b.entryId, date: b.date, bankName: b.bankName, segment: b.segment, amountUsd: b.amountUsd, sourceRow: b.sourceRow, payload: JSON.parse(JSON.stringify(b)) });
    });
  }
  await addImport("first", "2026-06-01");
  const draft = { importId: "first", period };
  assert.deepEqual(await t.query(api.ownerReviews.imported, auth), { importId: "first", periods: [period] });
  for (const owner of owners) {
    const result = await t.query(api.ownerReviews.report, { ...auth, id: draft, owner });
    assert.equal(result.review, null);
    assert.equal(result.report.balance, owner === "Amin" ? 200 : owner === "Ishan" ? 100 : null);
  }
  const draftLedger = await t.query(api.ownerReviews.transactions, { ...auth, id: draft, cursor: null });
  assert.equal(draftLedger.rows.length, 2);
  assert.doesNotMatch(JSON.stringify(draftLedger), /POST_CLOSE|SECRET_|reference|userName/);
  await assert.rejects(t.query(api.ownerReviews.report, { ...auth, id: { ...draft, period: "2026-06-30" }, owner: "Amin" }));
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id: draft.importId as Id<"ownerReviews">, owner: "Amin", state: "approved", comment: "" }));
  assert.deepEqual((await t.query(api.ownerReviews.list, { ...auth, finance: true, cursor: null })).rows, []);
  const publish = { ...auth, importId: "first", period, actor: "Finance", expectedRevision: 0, recipients: ["Amin" as const] };
  await assert.rejects(t.mutation(api.ownerReviews.publish, publish), /email/);
  const addresses = { Amin: "amin@example.com", Sanjin: "sanjin@example.com", Ben: "ben@example.com" };
  await t.mutation(api.ownerReviews.saveContacts, { ...auth, addresses });
  await assert.rejects(t.mutation(api.ownerReviews.publish, { ...publish, period: "2026-10-31" }));
  await assert.rejects(t.mutation(api.ownerReviews.publish, { ...publish, recipients: [] }), /Select at least one/);
  const id = await t.mutation(api.ownerReviews.publish, publish);
  await assert.rejects(t.mutation(api.ownerReviews.invite, { ...auth, id, recipients: ["Ben", "Ishan"] }), /email address for Ishan/);
  await assert.rejects(t.mutation(api.ownerReviews.saveContacts, { ...auth, addresses: { Ishan: addresses.Ben } }), /separate email/);
  const ishanEmail = "ishan@example.com";
  await t.mutation(api.ownerReviews.saveContacts, { ...auth, addresses: { Ishan: ishanEmail } });
  assert.deepEqual(await t.query(api.ownerReviews.contacts, auth), { ...addresses, Ishan: ishanEmail });
  assert.equal(await t.mutation(api.ownerReviews.publish, publish), id);
  const first = await t.query(api.ownerReviews.report, { ...auth, id, owner: "Amin" });
  assert.equal(first.report.balance, 200);
  assert.equal(first.report.units.find((u: { id: string }) => u.id === "acp")?.metrics[0].value, 30);
  assert.ok(first.review);
  assert.equal(first.review.mail, undefined);
  assert.deepEqual(first.review.invitedOwners, ["Amin"]);
  assert.equal(needsOwnerReview(first.review, "Sanjin"), false);
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "approved", comment: "" }), /not invited/);
  const scheduledOwners = async () => (await t.run(ctx => ctx.db.system.query("_scheduled_functions").take(25)))
    .filter(job => job.name === "ownerReviewMail:deliver").map(job => job.args[0].owner).sort();
  assert.deepEqual(await scheduledOwners(), ["Amin"]);
  assert.doesNotMatch(JSON.stringify(first), /Ishan|@example|SECRET_REFERENCE/);
  const ledger = await t.query(api.ownerReviews.transactions, { ...auth, id, cursor: null });
  assert.equal(ledger.rows.length, 2);
  assert.doesNotMatch(JSON.stringify(ledger), /POST_CLOSE|SECRET_|reference|userName/);
  await t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Amin", state: "approved", comment: "" });
  const firstMail = { id, owner: "Amin" as const, attempt: 1 };
  assert.equal((await t.mutation(internal.ownerReviews.claimMail, firstMail))?.email, addresses.Amin);
  await t.mutation(internal.ownerReviews.finishMail, { ...firstMail, state: "sent", error: "" });
  await addImport("revised", "2026-06-02");
  const originalSigners = ["Amin", "Sanjin", "Ben"] as const;
  const invite = { ...auth, id, recipients: [...originalSigners, "Ben" as const] };
  const added = await Promise.all([t.mutation(api.ownerReviews.invite, invite), t.mutation(api.ownerReviews.invite, invite)]);
  assert.deepEqual(added.flat().sort(), ["Ben", "Sanjin"]);
  assert.deepEqual(await scheduledOwners(), ["Amin", "Ben", "Sanjin"]);
  const { rows } = await t.query(api.ownerReviews.list, { ...auth, cursor: null, finance: true });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].id, rows[0].revision, rows[0].importId], [id, 1, "first"]);
  assert.deepEqual(rows[0].decisions.map((d: { owner: string }) => d.owner), ["Amin"]);
  assert.deepEqual(rows[0].mail?.find(m => m.owner === "Amin"), { owner: "Amin", state: "sent", error: "" });
  for (const owner of originalSigners) {
    await t.mutation(api.ownerReviews.decide, { ...auth, id, owner, state: "approved", comment: "" });
    const { review } = await t.query(api.ownerReviews.report, { ...auth, id, owner });
    assert.ok(review);
    assert.equal(reviewStatus(review), owner === "Ben" ? "Signed off" : "Awaiting approval");
  }
  await t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "approved", comment: "" });
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "changes", comment: "Edit" }));
  await assert.rejects(t.query(api.ownerReviews.report, { ...auth, id: draft, owner: "Amin" }), /unavailable/);
  const revised = await t.mutation(api.ownerReviews.publish, { ...publish, importId: "revised", expectedRevision: 1 });
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id: revised, owner: "Ishan", state: "approved", comment: "" }), /not invited/);
  const revisedInvites = { ...auth, id: revised, recipients: [...owners] };
  assert.deepEqual(await t.mutation(api.ownerReviews.invite, revisedInvites), ["Sanjin", "Ben", "Ishan"]);
  assert.deepEqual(await t.mutation(api.ownerReviews.invite, revisedInvites), []);
  assert.equal((await t.mutation(internal.ownerReviews.claimMail, { id: revised, owner: "Ishan", attempt: 1 }))?.email, ishanEmail);
  const { review: fourPartnerReview } = await t.query(api.ownerReviews.report, { ...auth, id: revised, owner: "Ishan" });
  assert.ok(fourPartnerReview && needsOwnerReview(fourPartnerReview, "Ishan"));
  const threeApprovals = originalSigners.map(owner => ({ owner, state: "approved" as const, comment: "", at: 1 }));
  assert.equal(reviewStatus({ ...fourPartnerReview, decisions: threeApprovals }), "Awaiting approval");
  await t.mutation(api.ownerReviews.decide, { ...auth, id: revised, owner: "Ishan", state: "approved", comment: "" });
  const { review: ishanSigned } = await t.query(api.ownerReviews.report, { ...auth, id: revised, owner: "Ishan" });
  assert.ok(ishanSigned);
  assert.equal(reviewStatus({ ...ishanSigned, decisions: [...threeApprovals, ...ishanSigned.decisions] }), "Signed off");
  await assert.rejects(t.mutation(api.ownerReviews.invite, invite), /current report/);
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Amin", state: "approved", comment: "" }), /newer/);
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id: revised, owner: "Ben", state: "changes", comment: " " }));
  await t.mutation(api.ownerReviews.decide, { ...auth, id: revised, owner: "Sanjin", state: "changes", comment: "Please reconcile subscriptions." });
  const finance = await t.query(api.ownerReviews.list, { ...auth, finance: true, cursor: null });
  assert.equal(finance.rows[0].decisions.length, 2);
  assert.equal(reviewStatus(finance.rows[0]), "Changes requested");
  assert.equal(finance.rows[1].decisions.length, 3);
  const mail = { id: revised, owner: "Amin" as const, attempt: 1 };
  assert.equal((await t.mutation(internal.ownerReviews.claimMail, mail))?.email, addresses.Amin);
  assert.equal(await t.mutation(internal.ownerReviews.claimMail, mail), null);
  await t.mutation(internal.ownerReviews.finishMail, { ...mail, state: "failed", error: "Unavailable" });
  assert.deepEqual(await t.mutation(api.ownerReviews.invite, { ...auth, id: revised, recipients: ["Amin"] }), []);
  await t.mutation(api.ownerReviews.retryEmail, { ...auth, id: revised, owner: "Amin" });
  assert.equal(await t.mutation(internal.ownerReviews.claimMail, mail), null);
  assert.equal((await t.mutation(internal.ownerReviews.claimMail, { ...mail, attempt: 2 }))?.email, addresses.Amin);
});

test("owner access and decisions use the authenticated login across configured aliases", async t => {
  assert.equal(dashboardHomePage("owner"), "owner");
  assert.equal(dashboardPageAllowed("owner", "banks"), false);
  assert.equal(dashboardPageAllowed("finance-operator", "management"), true);
  assert.equal(ownerReviewAccess(new Request("https://finance.example/api/dashboard")), false);
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken };
  const route = (name: string, data: unknown) => new Request("https://finance.example/api/monthly-review/" + name, { method: "POST", body: JSON.stringify(data) });
  const calls: { owner?: string; recipients?: string[] }[] = [];
  t.mock.method(ConvexHttpClient.prototype, "mutation", async (_fn: unknown, input: { owner: string }) => { calls.push(input); return null; });
  for (const username of ["Amin", "Sani", "Sanjin", "Beno", "Ben", "Ishan"]) {
    const session = { role: "owner" as const, username };
    assert.equal((await handleOwnerReview(route("decision", { id: "test", owner: "Amin", state: "approved" }), env, session)).status, 200);
    assert.equal(calls.at(-1)?.owner, ownerForLogin(username));
    assert.equal((await handleOwnerReview(route("publish", {}), env, session)).status, 403);
  }
  const admin = { role: "administrator" as const, username: "Ali" };
  assert.equal((await handleOwnerReview(route("decision", {}), env, admin)).status, 403);
  for (const action of ["publish", "invite"]) {
    assert.equal((await handleOwnerReview(route(action, { recipients: ["Amin"] }), env, { role: "owner", username: "Ben" })).status, 403);
    for (const recipients of [undefined, [], ["Unknown"]]) assert.equal((await handleOwnerReview(route(action, { recipients }), env, admin)).status, 400);
    const recipients = action === "publish" ? ["Amin"] : ["Sanjin", "Ben"];
    assert.equal((await handleOwnerReview(route(action, { id: "review", recipients }), env, admin)).status, 200);
    assert.deepEqual(calls.at(-1)?.recipients, recipients);
  }
});

test("only Ali and Ali M can preview Amin’s imported and published data, with owner-level reads and no review writes", async t => {
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken };
  const request = (action: string, preview = "Amin", method = "GET") =>
    new Request("https://finance.example/api/monthly-review/" + action + "?id=version&preview=" + preview, { method });
  const reads = t.mock.method(ConvexHttpClient.prototype, "query", async (_fn: unknown, args: Record<string, unknown>) => args);
  const writes = t.mock.method(ConvexHttpClient.prototype, "mutation", async () => null);
  for (const username of ["Ali", " Ali  M "]) {
    const session = { role: "administrator" as const, username };
    assert.equal(dashboardPageAllowed(session.role, "preview", username), true);
    assert.equal(dashboardPageAllowed(session.role, "amin-preview", username), true);
    assert.equal((await (await handleOwnerReview(request("list"), env, session)).json()).finance, false);
    assert.equal((await (await handleOwnerReview(request("report"), env, session)).json()).owner, "Amin");
    assert.equal((await handleOwnerReview(request("transactions"), env, session)).status, 200);
    assert.equal((await handleOwnerReview(request("imported"), env, session)).status, 200);
    for (const action of ["decision", "publish", "contacts", "retry-email"]) {
      assert.equal((await handleOwnerReview(request(action, "Amin", "POST"), env, session)).status, 403);
    }
    assert.equal((await handleOwnerReview(request("contacts"), env, session)).status, 403);
    assert.equal((await handleOwnerReview(request("report", "Ben"), env, session)).status, 403);
  }
  for (const session of [
    { role: "administrator", username: "Alaa" }, { role: "administrator", username: "Ali M2" },
    { role: "finance-operator", username: "Ali" }, { role: "owner", username: "Ben" }
  ] satisfies DashboardSession[]) {
    assert.equal(dashboardPageAllowed(session.role, "preview", session.username), false);
    assert.equal(dashboardPageAllowed(session.role, "amin-preview", session.username), false);
    assert.equal((await handleOwnerReview(request("report"), env, session)).status, 403);
  }
  assert.equal(reads.mock.callCount(), 8);
  assert.equal(writes.mock.callCount(), 0);
});

test("review emails link to the precise signed-in version and require the processor credential", async () => {
  let mail: { text: string; to: string } | null = null;
  const env = { CONVEX_URL: "", CONVEX_SERVICE_TOKEN: auth.serviceToken, OWNER_REVIEW_EMAIL: { send: async (input: { text: string; to: string }) => { mail = input; return { messageId: "accepted" }; } } };
  const request = (token: string) => new Request("https://finance.example/api/internal/owner-review/email", { method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ owner: "Ben", id: "review01", email: "ben@example.com", period, revision: 2 }) });
  assert.equal((await sendOwnerReviewEmail(request("wrong"), env)).status, 401);
  assert.equal(mail, null);
  assert.equal((await sendOwnerReviewEmail(request(auth.serviceToken), env)).status, 200);
  assert.match(JSON.stringify(mail), /page=owner&review=review01/);
  assert.match(JSON.stringify(mail), /May 2026 \(version 2\)/);
});

test("sign-off tests send private previews only to the two configured admins", async () => {
  const env = { CONVEX_SERVICE_TOKEN: auth.serviceToken, CONVEX_URL: "https://fixture.convex.cloud", TELEGRAM_BOT_TOKEN: "test",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "101", "Ali M": "202", Amin: "303" }) };
  const request = (recipient: string, token = auth.serviceToken) => new Request("https://finance.test/api/internal/owner-review/test", {
    method: "POST", headers: { Authorization: "Bearer " + token }, body: JSON.stringify({ recipient })
  });
  const original = globalThis.fetch;
  const deliveries: string[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      const payload = JSON.parse(String(init?.body));
      if (String(input).startsWith(env.CONVEX_URL)) {
        assert.equal(payload.path, "ownerReviews:list");
        return Response.json({ status: "success", value: { rows: [{ id: "abc", current: true, period, revision: 2 }], next: null } });
      }
      assert.equal(String(input), "https://api.telegram.org/bottest/sendMessage");
      assert.match(payload.text, /^\[TEST\]/);
      assert.match(payload.text, /May 2026 is ready for your sign-off/);
      assert.match(payload.text, /page=amin-preview&testReview=abc/);
      deliveries.push(payload.chat_id);
      return Response.json({ ok: true, result: { chat: { id: Number(payload.chat_id), type: "private" }, message_id: 7 } });
    };
    assert.equal((await sendOwnerReviewTest(request("Ali", "wrong"), env)).status, 401);
    assert.equal((await sendOwnerReviewTest(request("Amin"), env)).status, 400);
    for (const name of ["Ali", "Ali M"]) {
      const response = await sendOwnerReviewTest(request(name), env);
      assert.equal(response.status, 200);
      assert.equal((await response.json() as { messageId: number }).messageId, 7);
    }
    assert.deepEqual(deliveries, ["101", "202"]);
  } finally { globalThis.fetch = original; }
});

test("historical sign-off records only the confirmed workbook atomically without owner decisions or email", async () => {
  const t = convexTest(schema, modules);
  const record = () => t.mutation(internal.ownerReviews.recordConfirmedMonthsThroughOctober2026, {});
  const confirmedImport = "management-c4de092aded41763e3d2d34d";
  const periods = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2026, i + 1, 0)).toISOString().slice(0, 10));
  const { dashboard } = buildManagementReport(syntheticManagementReportSheets(), { asOf: periods[9], importedAt: "2026-11-01" });
  const col = dashboard.consolidated.columns.find(c => c.kind === "month")!;
  dashboard.consolidated.columns = periods.map(period => ({ ...col, period, key: period }));
  for (const line of dashboard.consolidated.lines) {
    if (line.values[col.key] !== undefined) for (const period of periods) line.values[period] = line.values[col.key];
  }
  const trend = periods.map(period => ({ ...dashboard.trend[0], period }));
  dashboard.trend = trend.slice(0, 9);
  const source = await t.run(ctx => ctx.db.insert("managementReportImports", {
    importId: "other", importedAt: "2026-11-01", contentHash: "test", parserVersion: "5", attemptId: "test", leaseExpiresAt: "",
    sourceName: "test", reportingThrough: periods[9], status: "complete", sheetSummaries: [], sourceRowCount: 0, bankEntryCount: 0,
    factCount: 0, dashboard: JSON.parse(JSON.stringify(dashboard))
  }));
  await assert.rejects(record(), /differs/);
  await t.run(ctx => ctx.db.patch(source, { importId: confirmedImport }));
  await assert.rejects(record(), /Missing confirmed figures/);
  const list = () => t.query(api.ownerReviews.list, { ...auth, finance: true, cursor: null });
  assert.equal((await list()).rows.length, 0);
  dashboard.trend = trend;
  await t.run(ctx => ctx.db.patch(source, { dashboard: JSON.parse(JSON.stringify(dashboard)) }));
  assert.equal(await record(), 10);
  const rows = (await list()).rows;
  assert.deepEqual(rows.map(r => r.period), [...periods].reverse());
  for (const row of rows) {
    assert.equal(reviewStatus(row), "Signed off");
    assert.deepEqual(row.priorConfirmation, { by: "Ali", at: row.publishedAt });
    assert.deepEqual(row.decisions, []);
    assert.deepEqual(row.mail, []);
    for (const owner of owners) assert.equal(needsOwnerReview(row, owner), false);
  }
  const id = rows[0].id;
  await assert.rejects(t.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "approved", comment: "" }), /already signed off/);
  assert.equal(await t.mutation(api.ownerReviews.retryEmail, { ...auth, id, owner: "Ben" }), null);
  assert.equal(await t.mutation(api.ownerReviews.publish, { ...auth, importId: confirmedImport, period: periods[9], actor: "Ali", expectedRevision: 1, recipients: ["Amin"] }), id);
  await assert.rejects(t.mutation(api.ownerReviews.invite, { ...auth, id, recipients: ["Ben"] }), /already signed off/);
  assert.equal(await record(), 0);
  assert.deepEqual((await list()).rows, rows);
  assert.deepEqual(await t.run(ctx => ctx.db.system.query("_scheduled_functions").take(1)), []);
});

test("owners and the Amin preview receive saved balances only, with debt outside the cash total", async t => {
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken, SLASH_BASE_URL: "https://example.com", SLASH_CONNECTION_ID: "fixture" };
  const cash = { source: "slash", name: "Settlement", id: "raw-bank-id", currency: "USD", balance: 85, updatedAt: "2026-11-24T07:00:00Z",
    slashVirtualAccounts: [{ accountNumber: "private-routing" }] };
  const reads = t.mock.method(ConvexHttpClient.prototype, "query", async (_fn: unknown, args: { connections?: unknown[] }) =>
    args.connections ? [cash, { ...cash, id: "raw-credit-id", name: "Card", slashAccountSubtype: "credit", balance: 45 }] : []);
  const url = "https://finance.example/api/monthly-review/bank-balances";
  for (const username of ["Amin", "Sani", "Ben", "Ali", "Ali M"]) {
    const preview = username.startsWith("Ali");
    const response = await handleOwnerReview(new Request(url + (preview ? "?preview=Amin" : "")), env, { username, role: preview ? "administrator" : "owner" });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.cashUsd, 85);
    assert.equal(result.groups.find((g: { debt: boolean }) => g.debt)?.usd, 45);
    assert.doesNotMatch(JSON.stringify(result), /raw-bank-id|raw-credit-id|private-routing|slashVirtualAccounts/);
  }
  assert.equal((await handleOwnerReview(new Request(url + "?preview=Amin"), env, { username: "Other", role: "administrator" })).status, 403);
  assert.equal((await handleOwnerReview(new Request(url, { method: "POST" }), env, { username: "Ben", role: "owner" })).status, 403);
  assert.equal(reads.mock.callCount(), 10);
});

test("partner statements use each partner’s signed-in identity, including Ishan", async t => {
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken };
  const request = new Request("https://finance.test/api/monthly-review/partner-balances?viewer=finance&owner=Ishan");
  t.mock.method(ConvexHttpClient.prototype, "query", async (_fn: unknown, args: { viewer: string }) => ({ viewer: args.viewer }));
  for (const [username, viewer] of [["Amin","Amin"],["Beno","Ben"],["Sani","Sanjin"],["Ishan","Ishan"]]) {
    assert.deepEqual(await (await handleOwnerReview(request, env, { username, role: "owner" })).json(), { viewer });
  }
  assert.equal((await handleOwnerReview(request, env, { username: "Unknown", role:"owner" })).status, 403);
  assert.deepEqual(await (await handleOwnerReview(request, env, { username: "Ali", role:"finance-operator" })).json(), { viewer: "finance" });
  const preview = new Request(request.url + "&preview=Amin");
  assert.deepEqual(await (await handleOwnerReview(preview, env, { username: "Ali", role:"administrator" })).json(), { viewer: "Amin" });
});

test("Convex scopes payment notes, serializes refreshes and preserves verified balances on failure", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T12:00Z") });
  const db = convexTest(schema, { ...modules, "../convex/partnerBalances.ts": () => import("../convex/partnerBalances") });
  const partners = (["Amin","Sanjin","Ben","Ishan"] as const).map(name => ({
    name, opening: 100, movement: -10, crypto: 20, owed: 110, salaryRemaining: 0, distributionRemaining: -10,
    paid: { Salary:10, Expenses:0, Distributions:0 }, payments:[{ id:"1",kind:"Salary" as const,date:"2026-01-12",amount:10,currency:"USD" as const,note:name + " private payment" }]
  }));
  const snapshot = { asOf:"2026-11-30",coverage:"2026 Includes October profit and Nov expenses",openingPeriod:"2024-2025",total:440,partners };
  const query = (viewer: "Amin" | "Ishan" | "finance") => db.query(api.partnerBalances.current, { ...auth, viewer });
  assert.equal((await query("Amin")).snapshot,null);
  assert.equal(await db.mutation(internal.partnerBalances.claim,{leaseId:"first"}),true);
  assert.equal(await db.mutation(internal.partnerBalances.claim,{leaseId:"second"}),false);
  await db.mutation(internal.partnerBalances.save,{leaseId:"first",snapshot});
  assert.deepEqual((await query("finance")).snapshot?.partners.map(p => p.name), ["Amin","Sanjin","Ben","Ishan"]);
  const own = (await query("Amin")).snapshot!;
  assert.equal(own.total,null);
  const reviewed = partners.map(p => ({ ...p, revision: 1, signedAt: null }));
  assert.deepEqual(own.partners,[reviewed[0]]);
  const ishan = (await query("Ishan")).snapshot!;
  assert.deepEqual(ishan.partners, [reviewed[3]]);
  assert.equal(ishan.total, null);
  assert.doesNotMatch(JSON.stringify(own), /Sanjin|Ishan|Ben/);
  t.mock.timers.tick(16*60_000);
  await db.mutation(internal.partnerBalances.claim,{leaseId:"second"});
  await db.mutation(internal.partnerBalances.failed,{leaseId:"second",retryAt:0});
  assert.equal((await query("finance")).failed,true);
  assert.deepEqual((await query("finance")).snapshot, { ...snapshot, partners: reviewed });
});

test("only the authenticated partner can post a balance sign-off, including through an alias", async t => {
  const env = { CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: auth.serviceToken };
  const write = t.mock.method(ConvexHttpClient.prototype, "mutation", async () => null);
  const url = "https://finance.test/api/monthly-review/sign-balance";
  const body = { asOf: "2026-11-30", revision: 1, partner: "Ben", login: "Ishan" };
  const post = (session: DashboardSession, query = "", input = body) =>
    handleOwnerReview(new Request(url + query, { method: "POST", body: JSON.stringify(input) }), env, session);
  assert.equal(dashboardPageAllowed("owner", "distribution"), true);
  for (const role of ["administrator", "finance-operator", "transaction-reviewer", "media-spend-reviewer", "top-up-reviewer"] as const) {
    assert.equal((await post({ role, username: "Ben" })).status, 403);
  }
  assert.equal((await post({ role: "administrator", username: "Ali" }, "?preview=Amin")).status, 403);
  assert.equal((await post({ role: "owner", username: "Amin" })).status, 403);
  assert.equal((await post({ role: "owner", username: "Beno" }, "", { ...body, revision: 0 })).status, 400);
  assert.equal(write.mock.callCount(), 0);
  assert.equal((await post({ role: "owner", username: "Beno" })).status, 200);
  assert.deepEqual(write.mock.calls[0].arguments[1], { ...auth, asOf: body.asOf, revision: 1, partner: "Ben", login: "Beno" });
});

test("a balance receipt signs one exact statement and survives same-date corrections and new cutoffs", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-02T12:00Z") });
  const db = convexTest(schema, { ...modules, "../convex/partnerBalances.ts": () => import("../convex/partnerBalances") });
  const partners = owners.map(name => ({ name, opening: 100, movement: 0, salaryRemaining: 0, distributionRemaining: 0,
    crypto: 0, owed: 100, paid: { Salary: 0, Expenses: 0, Distributions: 0 }, payments: [] }));
  const snapshot = { asOf: "2026-11-30", coverage: "November", openingPeriod: "2024-2025", total: 400, partners };
  const sign = (revision = 1, asOf = snapshot.asOf) =>
    db.mutation(api.partnerBalances.sign, { ...auth, asOf, revision, login: "Amin", partner: "Amin" });
  const read = async () => (await db.query(api.partnerBalances.current, { ...auth, viewer: "Amin" })).snapshot!.partners[0];
  const receipts = () => db.run(ctx => ctx.db.query("partnerBalanceSignOffs").collect());
  async function sync(next = snapshot) {
    t.mock.timers.tick(16 * 60_000);
    const leaseId = String(Date.now());
    assert.ok(await db.mutation(internal.partnerBalances.claim, { leaseId }));
    await db.mutation(internal.partnerBalances.save, { leaseId, snapshot: next });
  }
  await assert.rejects(sign(), /statement has changed/);
  // Production snapshots saved before sign-off have no revision metadata.
  await db.run(ctx => ctx.db.insert("partnerBalanceSnapshots", snapshot));
  const signedAt = Date.now();
  await Promise.all([sign(), sign()]);
  assert.equal((await receipts()).length, 1);
  assert.equal((await read()).signedAt, signedAt);
  await assert.rejects(db.mutation(api.partnerBalances.sign, { ...auth, login: "Beno", partner: "Amin", asOf: snapshot.asOf, revision: 1 }), /own balance/);
  await assert.rejects(db.mutation(api.partnerBalances.sign, { serviceToken: "invalid", login: "Amin", partner: "Amin", asOf: snapshot.asOf, revision: 1 }), /Unauthorized/);
  await sync();
  snapshot.partners.find(p => p.name === "Ben")!.paid.Salary = 12;
  await sync();
  assert.equal((await read()).signedAt, signedAt);
  snapshot.partners.find(p => p.name === "Amin")!.paid.Distributions = 10;
  await sync();
  assert.equal((await read()).revision, 2);
  assert.equal((await read()).signedAt, null);
  await assert.rejects(sign(), /statement has changed/);
  await sign(2);
  const history = await receipts();
  assert.deepEqual(history.map(row => row.statement.paid.Distributions), [0, 10]);
  assert.ok(history.every(row => row.signedBy === "Amin" && row.statement.owed === 100));
  await sync({ ...snapshot, asOf: "2026-12-31" });
  await assert.rejects(sign(2), /statement has changed/);
  assert.equal((await read()).signedAt, null);
});
