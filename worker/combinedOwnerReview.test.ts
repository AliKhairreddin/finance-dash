import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { buildManagementReport } from "../shared/managementReport";
import { syntheticManagementReportSheets } from "../shared/testFixtures/managementReport";
import { sendOwnerReviewAdminNotice, sendOwnerReviewEmail } from "./ownerReview";

const auth = { serviceToken: "combined-review-fixture" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;
const period = "2026-05-31";
const distribution = { asOf: "2026-11-30", revision: 1, owed: 1234.5678 };
const expectedBalance = { asOf: distribution.asOf, revision: distribution.revision };

async function fixture() {
  const db = convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/ownerReviews.ts": () => import("../convex/ownerReviews"),
    "../convex/ownerReviewMail.ts": () => import("../convex/ownerReviewMail")
  });
  const { dashboard } = buildManagementReport(syntheticManagementReportSheets(), { asOf: period, importedAt: period });
  const partners = (["Amin", "Ben"] as const).map(name => ({
    name, opening: 0, movement: 0, salaryRemaining: 0, distributionRemaining: 0, crypto: 0,
    owed: name === "Amin" ? distribution.owed : 5400, paid: { Salary: 0, Expenses: 0, Distributions: 0 }, payments: []
  }));
  const { previousId, snapshot, sourceId } = await db.run(async ctx => {
    const sourceId = await ctx.db.insert("managementReportImports", {
      importId: "fixture", importedAt: period, contentHash: "fixture", parserVersion: "5", attemptId: "fixture", leaseExpiresAt: "",
      sourceName: "fixture", reportingThrough: period, status: "complete", sheetSummaries: [], sourceRowCount: 0, bankEntryCount: 0,
      factCount: 0, dashboard: JSON.parse(JSON.stringify(dashboard))
    });
    const previousId = await ctx.db.insert("ownerReviews", { period, revision: 1, current: true, importId: "fixture",
      publishedAt: 1, publishedBy: "Ali", signOffSource: "historical-confirmation", decisions: [], mail: [] });
    const snapshot = await ctx.db.insert("partnerBalanceSnapshots", { asOf: distribution.asOf, coverage: "November", openingPeriod: "2025",
      total: partners.reduce((total, p) => total + p.owed, 0), partners });
    return { previousId, snapshot, sourceId };
  });
  const contacts = () => db.mutation(api.ownerReviews.saveContacts, { ...auth, addresses: {
    Amin: "amin@example.com", Ben: "ben@example.com", Sanjin: "sanjin@example.com"
  } });
  const reopen = (balance = distribution) => db.mutation(internal.ownerReviews.reopenLatestForAmin, { previousId, distribution: balance });
  return { db, previousId, snapshot, sourceId, contacts, reopen };
}

test("reopen preserves historical approval, queues one combined invitation and atomically signs both records", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, previousId, contacts, reopen } = await fixture();
  await assert.rejects(reopen({ ...distribution, owed: 1234.57 }), /differs/);
  await assert.rejects(reopen(), /email address/);
  assert.equal((await db.run(ctx => ctx.db.get(previousId)))?.current, true);
  await contacts();
  const [id, repeat] = await Promise.all([reopen(), reopen()]);
  assert.equal(id, repeat);
  const original = await db.run(ctx => ctx.db.get(previousId));
  assert.equal(original?.current, false);
  assert.equal(original?.signOffSource, "historical-confirmation");
  assert.equal(original?.publishedBy, "Ali");
  const review = await db.run(ctx => ctx.db.get(id));
  assert.equal(review?.revision, 2);
  assert.equal(review?.reopenedFrom, previousId);
  assert.deepEqual(review?.mail.map(m => m.owner), ["Amin"]);
  const deliveries = await db.run(ctx => ctx.db.system.query("_scheduled_functions").take(10));
  assert.deepEqual(deliveries.map(job => job.name), ["ownerReviewMail:deliver"]);
  const job = await db.mutation(internal.ownerReviews.claimMail, { id, owner: "Amin", attempt: 1 });
  assert.deepEqual(job?.distribution, distribution);
  assert.equal(await db.mutation(internal.ownerReviews.claimMail, { id, owner: "Amin", attempt: 1 }), null);
  const approve = { ...auth, id, owner: "Amin" as const, state: "approved" as const, comment: "" };
  await assert.rejects(db.mutation(api.ownerReviews.decide, approve), /linked Distribution/);
  await assert.rejects(db.mutation(api.ownerReviews.decide, { ...approve, expectedBalance: { ...expectedBalance, revision: 2 } }), /linked Distribution/);
  await Promise.all([1, 2].map(() => db.mutation(api.ownerReviews.decide, { ...approve, expectedBalance })));
  const decisions = (await db.run(ctx => ctx.db.get(id)))!.decisions;
  const receipts = await db.run(ctx => ctx.db.query("partnerBalanceSignOffs").take(5));
  assert.equal(decisions.length, 1);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].reviewId, id);
  assert.equal(receipts[0].signedAt, decisions[0].at);
  assert.equal(receipts[0].statement.owed, distribution.owed);
  assert.equal(await reopen(), id);
  await assert.rejects(reopen({ ...distribution, revision: 2 }), /superseded/);
});

test("combined amounts stay private, a change request leaves the balance unsigned, and stale figures cannot be approved", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, snapshot, sourceId, contacts, reopen } = await fixture();
  await contacts();
  const id = await reopen();
  await db.mutation(api.ownerReviews.invite, { ...auth, id, recipients: ["Ben"] });
  const list = async (viewer: "Ben" | "Amin" | undefined, finance: boolean) =>
    (await db.query(api.ownerReviews.list, { ...auth, finance, viewer, cursor: null })).rows.find(r => r.id === id)!;
  const expectedBen = { ...distribution, owed: 5400 };
  assert.deepEqual((await list("Amin", false)).combinedBalances, { Amin: distribution });
  assert.deepEqual((await list("Ben", false)).combinedBalances, { Ben: expectedBen });
  assert.equal((await list(undefined, false)).combinedBalances, undefined);
  assert.deepEqual((await list(undefined, true)).combinedBalances, { Amin: distribution, Ben: expectedBen });
  const detail = await db.query(api.ownerReviews.report, { ...auth, id, owner: "Ben" });
  assert.deepEqual(detail.review?.combinedBalances, { Ben: expectedBen });
  await db.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Ben", state: "changes", comment: "Please check my balance." });
  const approve = { ...auth, id, owner: "Amin" as const, state: "approved" as const, expectedBalance, comment: "" };
  await db.run(ctx => ctx.db.patch(sourceId, { importId: "new-workbook" }));
  await assert.rejects(db.mutation(api.ownerReviews.decide, approve), /changed/);
  await db.run(ctx => ctx.db.patch(sourceId, { importId: "fixture" }));
  await db.run(ctx => ctx.db.patch(snapshot, { revisions: { Amin: 2 } }));
  await assert.rejects(db.mutation(api.ownerReviews.decide, approve), /changed/);
  assert.deepEqual(await db.run(ctx => ctx.db.query("partnerBalanceSignOffs").take(5)), []);
  assert.deepEqual((await list("Amin", false)).decisions.map(d => d.state), ["changes"]);
  assert.equal(await db.mutation(internal.ownerReviews.claimMail, { id, owner: "Amin", attempt: 1 }), null);
  assert.equal((await list(undefined, true)).mail?.find(m => m.owner === "Amin")?.state, "failed");
  assert.equal((await list(undefined, true)).balanceUpdateAvailable, true);
  const republish = () => db.mutation(api.ownerReviews.publish, { ...auth, period, importId: "fixture", expectedRevision: 2, actor: "Ali M", recipients: ["Amin"] });
  const next = await republish();
  assert.notEqual(next, id);
  assert.equal(await republish(), next);
  const updated = await db.run(ctx => ctx.db.get(next));
  assert.equal(updated?.revision, 3);
  assert.deepEqual(updated?.mail[0].distribution, { ...distribution, revision: 2 });
  assert.equal((await db.run(ctx => ctx.db.get(id)))?.current, false);
});

test("combined production email has one signed-in sign-off link and both statement dates", async () => {
  const messages: { to: string; cc?: string[]; subject: string; text: string; html: string }[] = [];
  const env = { CONVEX_URL: "", CONVEX_SERVICE_TOKEN: auth.serviceToken,
    OWNER_REVIEW_EMAIL: { send: async (message: typeof messages[number]) => { messages.push(message); return { messageId: "accepted" }; } } };
  const send = (balance: unknown, email = "amin@example.com") => sendOwnerReviewEmail(new Request("https://example.org/api/internal/owner-review/email", {
    method: "POST", headers: { Authorization: "Bearer " + auth.serviceToken },
    body: JSON.stringify({ owner: "Amin", email, period, revision: 2, id: "review01", distribution: balance })
  }), env);
  assert.equal((await send({ ...distribution, owed: null })).status, 400);
  assert.equal((await send(distribution)).status, 200);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, "amin@example.com");
  assert.deepEqual(messages[0].cc, ["ali@inch-digital.com", "finance@digital-nudge.com"]);
  for (const body of [messages[0].text, messages[0].html.replaceAll("&amp;", "&")]) {
    assert.match(body, /May 31, 2026/);
    assert.match(body, /November 30, 2026/);
    assert.match(body, /\$1,234\.57 USD/);
    assert.deepEqual(body.match(/https?:\/\/[^\s"<]+/g), ["https://finance.thatcanadian.dev/?page=owner&review=review01&ownerView=sign-off"]);
  }
  assert.equal((await send(undefined, "ALI@INCH-DIGITAL.COM")).status, 200);
  assert.deepEqual(messages[1].cc, ["finance@digital-nudge.com"]);
  assert.doesNotMatch(messages[1].text, /Distribution/);
});

test("the tracked email is accepted once and each private Telegram notice can be retried independently", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, contacts, reopen } = await fixture();
  await contacts();
  const id = await reopen();
  const originalUrl = process.env.DOCUMENT_PROCESSOR_URL;
  process.env.DOCUMENT_PROCESSOR_URL = "https://processor.example";
  context.after(() => {
    if (originalUrl === undefined) delete process.env.DOCUMENT_PROCESSOR_URL;
    else process.env.DOCUMENT_PROCESSOR_URL = originalUrl;
  });
  let emails = 0;
  const chats: string[] = [];
  const env = { CONVEX_URL: "", CONVEX_SERVICE_TOKEN: auth.serviceToken, TELEGRAM_BOT_TOKEN: "fixture-only",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ "Ali": "101", "Ali M": "202", "Amin": "303" }),
    OWNER_REVIEW_EMAIL: { send: async () => { emails++; return { messageId: "mail-fixture-id" }; } } };
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url === "https://processor.example/api/internal/owner-review/email") return sendOwnerReviewEmail(request, env);
    if (request.url === "https://processor.example/api/internal/owner-review/admin-notice") return sendOwnerReviewAdminNotice(request, env);
    assert.equal(request.url, "https://api.telegram.org/botfixture-only/sendMessage");
    const { chat_id, text } = await request.json() as { chat_id: string; text: string };
    chats.push(chat_id);
    assert.match(text, /Amin.*May 2026.*version 2/);
    assert.match(text, /Distribution balance as of 2026-11-30/);
    if (chat_id === "202" && chats.filter(x => x === "202").length === 1) {
      return Response.json({ ok: false, error_code: 403 }, { status: 403 });
    }
    return Response.json({ ok: true, result: { message_id: 123, chat: { type: "private", id: Number(chat_id) } } });
  });
  const args = { id, owner: "Amin" as const, attempt: 1 };
  await db.action(internal.ownerReviewMail.deliver, args);
  await db.action(internal.ownerReviewMail.deliver, args);
  const status = async () => {
    const delivery = await db.query(internal.ownerReviewMail.deliveryStatus, { id });
    assert.ok(delivery);
    return delivery;
  };
  const accepted = await status();
  assert.equal(accepted.mail[0].state, "sent");
  assert.deepEqual(accepted.mail[0].receipt, { messageId: "mail-fixture-id", cc: ["ali@inch-digital.com", "finance@digital-nudge.com"] });
  assert.equal(accepted.telegram.length, 2);
  for (const notice of accepted.telegram) await db.action(internal.ownerReviewMail.notifyAdmin, { id: notice._id, attempt: 1 });
  const outcomes = (await status()).telegram;
  const ali = outcomes.find(n => n.admin === "Ali");
  const aliM = outcomes.find(n => n.admin === "Ali M");
  assert.ok(ali && aliM);
  assert.equal(ali.state, "sent");
  assert.equal(ali.messageId, 123);
  assert.equal(aliM.state, "failed");
  assert.equal(await db.mutation(internal.ownerReviewMail.retryNotice, { id: ali._id, attempt: 1 }), false);
  assert.equal(await db.mutation(internal.ownerReviewMail.retryNotice, { id: aliM._id, attempt: 1 }), true);
  assert.equal(await db.mutation(internal.ownerReviewMail.retryNotice, { id: aliM._id, attempt: 1 }), false);
  await db.action(internal.ownerReviewMail.notifyAdmin, { id: aliM._id, attempt: 2 });
  await db.action(internal.ownerReviewMail.notifyAdmin, { id: aliM._id, attempt: 2 });
  assert.equal(emails, 1);
  assert.deepEqual(chats.sort(), ["101", "202", "202"]);
  assert.ok((await status()).telegram.every(n => n.messageId === 123));
});

test("an earlier reporting month keeps its separate management-only approval", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { db, contacts, sourceId } = await fixture();
  await contacts();
  await db.run(async ctx => {
    const source = (await ctx.db.get(sourceId))!;
    const { _id, _creationTime, ...fields } = source;
    await ctx.db.insert("managementReportImports", { ...fields, importId: "later", reportingThrough: distribution.asOf });
  });
  const id = await db.mutation(api.ownerReviews.publish, { ...auth, period, importId: "later", expectedRevision: 1, actor: "Finance", recipients: ["Amin"] });
  const { mail } = (await db.run(ctx => ctx.db.get(id)))!;
  assert.equal(mail[0].distribution, undefined);
  await db.mutation(api.ownerReviews.decide, { ...auth, id, owner: "Amin", state: "approved", comment: "" });
  assert.equal((await db.run(ctx => ctx.db.query("partnerBalanceSignOffs").take(1))).length, 0);
});
