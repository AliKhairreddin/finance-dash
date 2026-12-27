import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import Excel from "exceljs";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { providerCashFlowLines } from "../shared/providerCashFlow";

const auth = { serviceToken: "provider-fixture" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;

function fixture() {
  return convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/cognitiveSync.ts": () => import("../convex/cognitiveSync"),
    "../convex/mediaFunding.ts": () => import("../convex/mediaFunding")
  });
}

const report = {
  spreadsheetId: "exampleCognitiveWorkbookForTests",
  modifiedAt: "2025-07-03T10:20:30.000Z",
  rows: [
    { sheetId: 1, account: "VSL", topUps: 160, commission: 8, paid: 168, spend: 30, cardSpend: 95, balance: 130 },
    { sheetId: 2, account: "Auto", topUps: 60, commission: 3, paid: 63, spend: 80, spendCommission: 4, balance: -21 },
    { sheetId: 3, account: "Settled", topUps: 100, commission: 0, paid: 100, spend: 20, settlement: 80, balance: 0 }
  ]
};
const input = { ...auth, expectedModifiedAt: null, report, sourceTabIds: [1, 2, 3] };
const { importOpenBalances, listOverview } = api.mediaFunding;

test("open balances are atomic, idempotent, opt-in and excluded from live funding and cash flow", async () => {
  const db = fixture();
  const before = await db.query(listOverview, auth);
  await assert.rejects(db.mutation(importOpenBalances, { ...input, serviceToken: "invalid" }));
  assert.equal(await db.mutation(importOpenBalances, input), true);
  assert.equal(await db.mutation(importOpenBalances, input), false);
  assert.equal(await db.run(async ctx => (await ctx.db.query("mediaFundingOpenBalances").collect()).length), 1);
  assert.deepEqual(await db.query(listOverview, auth), before);
  const { cognitive, cognitiveSync, ...ledger } = await db.query(listOverview, { ...auth, includeOpenBalances: true });
  assert.equal(cognitiveSync?.failed, false);
  assert.deepEqual(cognitive, report);
  assert.deepEqual(ledger, before);
  assert.deepEqual(providerCashFlowLines(ledger), providerCashFlowLines(before));
});

test("duplicate, incomplete, unreconciled and stale worksheet imports retain the prior revision", async () => {
  const db = fixture();
  await db.mutation(importOpenBalances, input);
  const next = { ...input, expectedModifiedAt: report.modifiedAt, report: { ...report, modifiedAt: "2025-07-04T00:00:00.000Z" } };
  const [first, second, third] = report.rows;
  for (const rows of [[first, second], [first, second, second], [{ ...first, balance: 35 }, second, third],
    [{ ...first, paid: 120 }, second, third], [{ ...first, topUps: NaN }, second, third]]) {
    await assert.rejects(db.mutation(importOpenBalances, { ...next, report: { ...next.report, rows } }));
  }
  await assert.rejects(db.mutation(importOpenBalances, { ...next, sourceTabIds: [1, 2], report: { ...next.report, rows: [first, second] } }));
  await assert.rejects(db.mutation(importOpenBalances, { ...next, expectedModifiedAt: null }));
  assert.deepEqual((await db.query(listOverview, { ...auth, includeOpenBalances: true })).cognitive, report);
  assert.equal(await db.mutation(importOpenBalances, next), true);
  await assert.rejects(db.mutation(importOpenBalances, { ...input, expectedModifiedAt: next.report.modifiedAt }));
  assert.deepEqual((await db.query(listOverview, { ...auth, includeOpenBalances: true })).cognitive, next.report);
});

async function exportResponse(spend: number, balance: number, omit = false) {
  const book = new Excel.Workbook();
  book.addWorksheet("Central").addRow(["Summary only"]);
  if (!omit) {
    const tab = book.addWorksheet("VSL - Cognitive");
    tab.addRows([
      ["VSL"], ["Top-up payments", "Payment Date", "TopupAmount ($)", "Commission %", "Commission ($)", "Total Paid ($)"],
      ["First", "01/07/2025", 160, 0.05, 8, 168], ["Total Topups →", null, 160, null, 8, 168],
      ["📅  WEEKLY SPEND", "Start", "End", "Provider Spend ($)", "Card Spend ($)"],
      ["Week 1", null, "07/07/2025", spend, 95], ["Total Spend →", null, null, spend, 95],
      ["⚖ Open Balance", null, null, "Total Topups ($)", 160, "Open Balance ($)", { formula: "E8-D7", result: balance }]
    ]);
  }
  return new Response(await book.xlsx.writeBuffer(), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", etag: '"v2"' }
  });
}

const single = { ...input, report: { ...report, rows: [report.rows[0]] }, sourceTabIds: [1] };
async function unlock(db: ReturnType<typeof fixture>) {
  await db.run(async ctx => {
    const job = await ctx.db.query("integrationSyncJobs").unique();
    await ctx.db.patch(job!._id, { nextAllowedAt: 0 });
  });
}
test("automatic checks apply new figures once, revalidate and retain the last good workbook after failures", async t => {
  const db = fixture();
  await db.mutation(importOpenBalances, single);
  const requests: Request[] = [];
  const responses = [
    await exportResponse(160, 0), new Response(null, { status: 304 }), await exportResponse(160, 0),
    await exportResponse(155, 45), await exportResponse(155, 5, true),
    new Response(null, { status: 429, headers: { "retry-after": "3600" } }), await exportResponse(155, 5)
  ];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    return responses.shift()!;
  });
  const run = () => db.action(internal.cognitiveSync.sync, {});
  const read = () => db.query(api.mediaFunding.openBalances, auth);
  assert.equal(await run(), "updated");
  assert.equal(await run(), "skipped");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "GET");
  const saved = await read();
  assert.equal(saved.cognitive?.rows[0].balance, 0);
  assert.equal(saved.cognitive?.rows[0].cardSpend, 95);
  assert.equal(saved.cognitive?.rows[0].sheetId, 1);
  assert.ok(saved.cognitiveSync?.checkedAt);
  for (let i = 0; i < 2; i++) {
    await unlock(db);
    assert.equal(await run(), "unchanged");
    assert.equal(requests.at(-1)!.headers.get("if-none-match"), '"v2"');
  }
  for (let i = 0; i < 3; i++) {
    await unlock(db);
    await assert.rejects(run(), /Previous balances retained/);
    const current = await read();
    assert.equal(current.cognitiveSync?.failed, true);
    assert.deepEqual(current.cognitive, saved.cognitive);
  }
  const job = await db.run(ctx => ctx.db.query("integrationSyncJobs").unique());
  assert.ok(job!.nextAllowedAt > Date.now() + 3500_000);
  assert.equal(await db.run(async ctx => (await ctx.db.query("mediaFundingOpenBalances").collect()).length), 2);
  await unlock(db);
  assert.equal(await run(), "updated");
  assert.equal((await read()).cognitive?.rows[0].balance, 5);
  assert.equal((await read()).cognitiveSync?.failed, false);
});

test("lease and source revision checks prevent racing imports and automatic supplier remapping", async () => {
  const db = fixture();
  await db.mutation(importOpenBalances, single);
  const { claimOpenBalanceSync, finishOpenBalanceSync } = internal.mediaFunding;
  assert.ok(await db.mutation(claimOpenBalanceSync, { leaseId: "one" }));
  assert.equal(await db.mutation(claimOpenBalanceSync, { leaseId: "two" }), null);
  const result = { kind: "downloaded" as const, rows: [{ ...report.rows[0], account: "Wrong" }], extraTabs: 0 };
  const args = { leaseId: "one", expectedVersion: report.modifiedAt, result };
  await assert.rejects(db.mutation(finishOpenBalanceSync, args), /mapping changed/);
  const newer = { ...single.report, modifiedAt: "2025-07-07T00:00:00.000Z" };
  await db.mutation(importOpenBalances, { ...single, expectedModifiedAt: report.modifiedAt, report: newer });
  assert.equal(await db.mutation(finishOpenBalanceSync, args), false);
  assert.deepEqual((await db.query(api.mediaFunding.openBalances, auth)).cognitive, newer);
});
