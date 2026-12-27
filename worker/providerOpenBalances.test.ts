import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { providerCashFlowLines } from "../shared/providerCashFlow";

const auth = { serviceToken: "provider-fixture" };
process.env.CONVEX_SERVICE_TOKEN = auth.serviceToken;

function fixture() {
  return convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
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
  const { cognitive, ...ledger } = await db.query(listOverview, { ...auth, includeOpenBalances: true });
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
