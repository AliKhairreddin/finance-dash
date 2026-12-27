import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import type { CognitiveReport } from "../convex/mediaFundingSourceSchema";
import { productionEnvironment, productionServiceEnvironment, productionUrl } from "./deploy-production";

// Reviewed account summaries only. Never book the workbook's payments as new bank transactions.
const [, , path, mode] = process.argv;
assert(path && (mode === undefined || mode === "--apply"), "Pass a reviewed JSON plan and optionally --apply");
const plan: { report: CognitiveReport; sourceTabIds: number[]; expectedModifiedAt: string | null } =
  JSON.parse(readFileSync(path, "utf8"));
const { rows } = plan.report;
const ids = new Set(plan.sourceTabIds);
assert(ids.size && ids.size === plan.sourceTabIds.length && rows.length === ids.size, "Incomplete source manifest");
for (const row of rows) {
  assert(ids.delete(row.sheetId), "Unrecognized or duplicate tab");
  const base = row.spendCommission === undefined ? row.topUps : row.paid;
  assert(Math.abs(base - row.spend - (row.spendCommission ?? 0) - (row.settlement ?? 0) - row.balance) <= 0.005001,
    "Open balance does not tie to the worksheet");
}
const local = Object.assign({}, ...[".env", ".env.local"].map(file => existsSync(file) ? parse(readFileSync(file)) : {}));
const env = productionServiceEnvironment(productionEnvironment({ ...local, ...process.env }));
const auth = { serviceToken: env.CONVEX_SERVICE_TOKEN! };
const client = new ConvexHttpClient(productionUrl);
const read = () => client.query(api.mediaFunding.listOverview, { ...auth, includeOpenBalances: true });
const before = await read();
const providerIds = new Set(before.providers.map(provider => provider.id));
assert(rows.every(row => !row.providerId || providerIds.has(row.providerId)), "A linked provider no longer exists");
console.log("Reviewed tabs", rows.length, "Unlinked", rows.filter(row => !row.providerId).length);
if (before.cognitive?.modifiedAt === plan.report.modifiedAt) {
  assert.deepEqual(before.cognitive, plan.report, "This workbook revision already has different values");
  console.log("Already imported and verified");
} else {
  assert.equal(before.cognitive?.modifiedAt ?? null, plan.expectedModifiedAt, "Review the latest stored revision first");
  if (mode === "--apply") {
    await client.mutation(api.mediaFunding.importOpenBalances, {
      ...auth, report: plan.report, expectedModifiedAt: plan.expectedModifiedAt, sourceTabIds: plan.sourceTabIds
    });
    const after = await read();
    assert.deepEqual(after.cognitive, plan.report, "Saved report differs from the reviewed accounts");
    const openings = (data: typeof before) => data.providers.map(p => [p.id, p.openingBalance, p.openingBalanceDate, p.balanceVerified, p.defaultFeePercent]);
    assert.deepEqual(openings(after), openings(before), "Provider openings changed during import");
    assert.equal((await client.query(api.mediaFunding.listOverview, auth)).cognitive, undefined);
    console.log("Verified all source fields, unchanged provider openings and restricted response");
  } else console.log("Dry run only");
}
