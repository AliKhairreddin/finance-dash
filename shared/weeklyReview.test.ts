import test from "node:test";
import { accountIdentity, activityPartner } from "./weeklyIncome";
import assert from "node:assert/strict";
import {
  approvedCoverage,
  sourceLabels,
  sourceTotals,
} from "./projectWorksheet";
import { advance } from "./financeClose";
import {
  coveredWagnerWeek,
  datedProjectTotals,
  teamSourceStatus,
} from "./weeklyReview";
import type { WagnerSpendResponse } from "./wagnerSpend";
import { automationHour, isLebanonIncomeAutomationTime } from "./income";
test("Weekly day coverage requires all seven dates, including reported zero, and cross-checks spend and fee", () => {
  const fromDate = "2026-12-21",
    toDate = advance(fromDate, 6);
  const rows = Array.from({ length: 7 }, (_, i) => ({
    key: advance(fromDate, i),
    label: "",
    accountId: null,
    campaignId: null,
    spend: i === 6 ? 0 : 100,
    commission: 2,
    total: i === 6 ? 2 : 102,
  }));
  const report: WagnerSpendResponse = {
    rows,
    groupBy: "date",
    fromDate,
    toDate,
    dataThrough: toDate,
    generatedAt: "",
    currency: "USD",
    totals: { spend: 600, commission: 14, total: 614 },
  };
  const agency = { ...report, groupBy: "agency" as const };
  assert.ok(coveredWagnerWeek(agency, report));
  assert.ok(!coveredWagnerWeek(agency, { ...report, rows: rows.slice(0, 6) }));
  assert.ok(
    !coveredWagnerWeek(agency, {
      ...report,
      rows: rows.map((r) => ({ ...r, commission: 3 })),
    }),
  );
  assert.equal(
    teamSourceStatus(
      fromDate,
      rows.slice(0, 6).map((r) => r.key),
    )[6].present,
    false,
  );
});
test("approved year stops at the first missing month and a boundary week is not assigned in full", () => {
  assert.deepEqual(
    approvedCoverage("2027", "YTD", ["2027-01-31", "2027-03-31"]),
    { included: [1], missing: [2] },
  );
  const t = datedProjectTotals("2026-12-01", "2026-12-31", [
    { from: "2026-12-28", to: "2027-01-03", amount: 100 },
  ]);
  assert.equal(t.value, 0);
  assert.equal(t.boundary.length, 1);
});
test("buyers once, half share once, cashback and documented overlap once", () => {
  const entries: Record<string, number> = {
    "YAN leads": 80,
    "Minerva clicks": 200,
    "QuinStreet leads": 340,
    "Agency commission": 20,
    Cashback: 8,
    Meta: 350,
    "Confirmed Data Grande spend in ACP": 30,
  };
  const calc = (name: string) =>
    sourceTotals(
      name,
      sourceLabels(name).map((s) => entries[s] ?? 0),
    );
  assert.deepEqual(calc("ACP"), {
    revenue: 200,
    spend: 320,
    fees: 12,
    expenses: 3500,
  });
  assert.deepEqual(calc("HCP"), {
    revenue: 240,
    spend: 350,
    fees: 12,
    expenses: 0,
  });
  assert.equal(calc("Data Grande").revenue, 0);
  entries["Confirmed Data Grande spend in ACP"] = 360;
  assert.throws(() => calc("ACP"));
});
test("weekly automation hour is bounded and local to Beirut", () => {
  assert.equal(automationHour("24"), 9);
  assert.equal(automationHour("08"), 8);
  assert.ok(isLebanonIncomeAutomationTime(new Date("2026-12-28T06:00:00Z"), 8));
});

import { fundingClose } from "./fundingClose";
import { validateEntry, type Entry, type RecordRow } from "./financeClose";
import type { TopUpRequest } from "./topUps";
test("Commission rules replace the basis from their effective week and preserve source amounts", () => {
  const team = "Cognitive",
    agency = "Example",
    date = "2026-12-21",
    note = "";
  const row = (item: Entry): RecordRow => ({
    key: "x",
    by: "test",
    version: 1,
    at: date,
    item,
  });
  const base = [
    row({
      kind: "agency",
      agency,
      date: "2026-12-20",
      team,
      action: "Opening",
      usd: 500,
      commission: 0,
      note,
    }),
    row({
      kind: "week",
      date,
      team,
      note,
      lines: [{ agency, spend: 100, commission: 3 }],
    }),
  ];
  const req = {
    _id: "req",
    team,
    status: "paid",
    companyName: agency,
    amount: 200,
    currency: "USD",
    commission: "2%",
    events: [{ at: "2026-12-22T11:00:00Z", action: "paid" }],
  } as unknown as TopUpRequest;
  const rule: Entry = {
    kind: "agencyFee",
    date,
    agency,
    team,
    basis: "Spend",
    percent: 5,
    note,
  };
  const total = (policy: Entry) =>
    fundingClose([...base, row(policy)], [req], team, "2026-12-27").total;
  assert.equal(total(rule), 595);
  assert.equal(total({ ...rule, basis: "Funding" }), 590);
  assert.equal(total({ ...rule, basis: "Included", percent: 0 }), 600);
  assert.equal(total({ ...rule, date: "2026-12-28" }), 593);
  assert.throws(() => validateEntry({ ...rule, date: "2026-12-26" }));
  assert.throws(() => validateEntry({ ...rule, percent: -5 }));
});

import { worksheetResult, kushayCommission } from "./projectWorksheet";
test("buyer numbers include Minerva. Only confirmed Auto overlaps are removed", () => {
  const calc = (k: string, v: Record<string, number>) =>
    worksheetResult(
      k,
      sourceLabels(k).map((s) => v[s] ?? 0),
    );
  for (const k of ["ACP", "HCP"]) {
    const v = calc(k, { "QuinStreet leads": 1000, "Minerva leads": 200 });
    assert.equal(v.totals.revenue, 900);
    assert.equal(v.commission, 90);
    assert.equal(v.net, k === "ACP" ? -2690 : 810);
    assert.throws(() => calc(k, { "Minerva clicks": 100 }));
  }
  const a = calc("ACP", {
    "QuinStreet leads": 1000,
    "YAN clicks": 100,
    "Confirmed Data Grande revenue in ACP": 200,
    Meta: 900,
    "Confirmed Data Grande spend in ACP": 50,
  });
  assert.equal(a.gross, -100);
  assert.equal(a.net, -3600);
  assert.equal(
    calc("Data Grande", { [sourceLabels("Data Grande")[0]]: 800 }).net,
    800,
  );
});
test("progressive costs after advertising, rounded once", () => {
  assert.deepEqual(
    [-1, 0, 1000000, 5000000, 15000000, 15000025].map(kushayCommission),
    [0, 0, 100000, 300000, 600000, 600001],
  );
});

test("Revenue deduplicates account aliases without merging different teams or accounts", () => {
  assert.equal(accountIdentity("SF", "Sandra", "Cognitive Pixel"), accountIdentity("SmartFinancial", "SF OLM", "Cognitive"));
  assert.equal(accountIdentity("Lead Pier", "DUDU", "Wagner"), accountIdentity("LeadPier", "OLM", "Wagner"));
  assert.notEqual(accountIdentity("SF", "Sandra", "Cognitive"), accountIdentity("SF", "OLM", "Wagner"));
  assert.notEqual(accountIdentity("SF", "Ishan", "Wagner"), accountIdentity("SF", "OLM", "Wagner"));
});
test("RedTrack offer signals distinguish Home, Auto and unresolved activity", () => {
  assert.equal(activityPartner("Insurance - Home Insurance", "ACP"), "HCP");
  assert.equal(activityPartner("Auto coverage pro", "HCP"), "ACP");
  assert.match(activityPartner("ACP + HCP", "ACP"), /^Review offer/);
  assert.equal(activityPartner("SF life cover", "Network"), "SmartFinancial");
});
