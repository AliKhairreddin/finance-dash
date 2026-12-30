import test from "node:test";
import assert from "node:assert/strict";
import {
  beirutDay,
  cents,
  coreProjects,
  keyOf,
  monday,
  monthResult,
  partnerPosition,
  needsVarianceReview,
  sharesFor,
  splitUSD,
  validateEntry,
  type Entry,
  type Month,
  type RecordRow,
} from "./financeClose";
import { fundingClose, cognitiveLines, wagnerLines } from "./fundingClose";
import { checkedLines, cycleFor, emailEligible, identifyPartner, netEarning } from "./weeklyIncome";
import type { TopUpRequest } from "./topUps";
import { isCardMovement } from "./transactionPresentation";

const rows = (...items: Entry[]): RecordRow[] =>
  items.map((item, i) => ({ key: keyOf(item, String(i)), item, version: 1, by: "fixture", at: "" }));
const date = "2027-01-31";
const month: Month = {
  date,
  kind: "month",
  status: "approved",
  note: "",
  rate: 1.2,
  cpPct: 25,
  salaryEUR: 8000,
  projects: coreProjects.map((project) => ({
    project,
    mode: project === "Cognitive" ? "detail" : project === "Wagner" ? "net" : "inactive",
    net: 4000,
    revenue: 10000,
    spend: 3000,
    fees: 500,
    expenses: 500,
    note: "",
  })),
  splits: coreProjects.map((project) => ({ project, shares: sharesFor(project, date, []) })),
};

test("Losses use exactly the same split and keep every cent", () => {
  for (const n of [-999999.77, -27.13, 0, 0.01, 2.04, 1700.01]) {
    for (const w of [
      [3, 1, 1, 1],
      [40, 20, 20, 20],
      [25, 25, 25, 25],
    ]) {
      const amounts = splitUSD(n, w);
      assert.equal(
        amounts.reduce((s, v) => s + cents(v), 0),
        cents(n),
      );
    }
  }
  assert.deepEqual(sharesFor("HCP", "2026-12-31", []), [25, 25, 25, 25]);
  assert.deepEqual(sharesFor("HCP", date, []), [40, 20, 20, 20]);
  assert.deepEqual(
    sharesFor("New", date, [
      { kind: "rule", project: "New", date: "2027-02-01", shares: [100, 0, 0, 0], note: "" },
    ]),
    [],
  );
});
test("Wagner supplied net stays intact and CP costs plus West salaries are credited once", () => {
  validateEntry(month);
  const report = monthResult(month);
  assert.equal(report.detail[1].result, 4000);
  assert.equal(report.cpCost, 1500);
  assert.equal(report.salary, 9600);
  assert.deepEqual(report.detail[0].portions, [-12150, -4050, -4050, -4050]);
  assert.equal(
    report.payable.reduce((s, p) => s + p.total, 0),
    10000,
  );
  assert.throws(
    () => validateEntry({ ...month, projects: month.projects.map((p) => ({ ...p, mode: "pending" })) }),
    /Confirm/,
  );
});
test("A payment can exceed the cumulative claim and retains its own FX", () => {
  const pay: Entry = {
    kind: "payment",
    amount: 10000,
    rate: 1.1,
    currency: "EUR",
    method: "Trust",
    who: "Ben",
    recipient: "Example",
    purpose: "Salary",
    date,
    note: "",
  };
  const amounts = rows(
    { kind: "opening", balances: [0, 250, 0, 0], date: "2026-12-31", note: "" },
    pay,
    { ...pay, date: "2026-12-31" },
    { ...month, status: "draft" },
    { kind: "crypto", date: "2027-01-25", usd: 200, note: "" },
  );
  const position = partnerPosition(amounts, date).lines[1];
  assert.deepEqual(position, {
    who: "Ben",
    opening: 250,
    due: 0,
    paid: 11000,
    rest: -10750,
    crypto: 50,
    total: -10700,
  });
  assert.throws(() => validateEntry({ ...pay, currency: "USD" }), /FX/);
  assert.equal(partnerPosition(rows(pay), date).lines[0].total, null);
});
test("Beirut Sunday closing never includes Monday funding, even if Telegram marked paid first", () => {
  assert.equal(beirutDay(new Date("2026-12-27T22:05:00Z")), "2026-12-28");
  assert.equal(monday("2026-12-27"), "2026-12-21");
  const request = {
    _id: "a",
    companyName: "Test",
    team: "Cognitive Pixel",
    status: "paid",
    paymentMethod: "Trust",
    currency: "USD",
    amount: 300,
    events: [{ action: "paid", at: "2026-12-27T22:05:00Z" }],
  } as unknown as TopUpRequest;
  const opening: Entry = {
    kind: "agency",
    agency: "Test",
    team: "Cognitive",
    action: "Opening",
    date: "2026-12-20",
    usd: 100,
    commission: 0,
    note: "",
  };
  const week: Entry = {
    kind: "week",
    team: "Cognitive",
    date: "2026-12-21",
    lines: [{ agency: "TEST", spend: 30, commission: 4 }],
    note: "",
  };
  assert.equal(fundingClose(rows(opening), [request], "Cognitive", "2026-12-27").total, null);
  assert.equal(fundingClose(rows(opening, week), [request], "Cognitive", "2026-12-27").total, 66);
  assert.equal(fundingClose(rows(opening, week), [request], "Cognitive", "2026-12-28").total, 366);
  assert.equal(
    fundingClose(rows(opening, week), [{ ...request, status: "approved" }], "Cognitive", "2026-12-28").total,
    66,
  );
  const split: Entry = {
    kind: "allocation",
    date: "2026-12-28",
    requestId: "a",
    bankId: "",
    method: "Trust",
    rate: 1,
    fee: 3,
    parts: [
      { team: "Cognitive", amount: 100 },
      { team: "Wagner", amount: 200 },
    ],
    exclude: false,
    note: "",
  };
  assert.equal(fundingClose(rows(opening, week, split), [request], "Cognitive", "2026-12-28").total, 165);
  assert.equal(
    fundingClose(
      rows({ ...opening, team: "Wagner" }, { ...week, team: "Wagner" }, split),
      [request],
      "Wagner",
      "2026-12-28",
    ).total,
    264,
  );
});
test("Incomplete provider reports are unavailable, while confirmed zero is a valid total", () => {
  const data = {
    fromDate: "2026-12-21",
    toDate: "2026-12-27",
    sync: { status: "healthy", coveredThrough: "2026-12-27" },
    missingDates: [] as string[],
    summary: { totalSpend: 0 },
    rows: [],
  };
  const read = () => cognitiveLines(data as never, { assignments: [], providers: [] } as never);
  assert.deepEqual(read(), []);
  data.missingDates.push(data.toDate);
  assert.equal(read(), null);
  assert.equal(wagnerLines({ dataThrough: "2026-12-26", toDate: "2026-12-27" } as never), null);
});
test("The review threshold is symmetric and has no effect on actual money", () => {
  for (const n of [99.99, -99.99, 0]) assert.equal(needsVarianceReview(n), false);
  for (const n of [100, -100, 100.01, NaN]) assert.equal(needsVarianceReview(n), true);
});
test("Monthly exceptions apply at account level and only Kissterra is eligible to send", () => {
  for (const [provider, account] of [
    ["Madrivo", "Makar"],
    ["SF", "Ishan"],
    ["Smart Financial", "Sandra"],
    ["LeadPier", "OLM"],
    ["Motive Interactive", "x"],
    ["Cyclopps", "x"],
  ])
    assert.equal(cycleFor(provider, account), "monthly");
  assert.equal(cycleFor("Madrivo", "another"), "weekly");
  assert.equal(identifyPartner("Traffic SF Auto"), "SmartFinancial");
  assert.equal(emailEligible("Kissterra"), true);
  assert.equal(emailEligible("Other"), false);
  assert.equal(netEarning({ leads: 6000, clicks: 4000, fee: 300 } as never), 9700);
  const lines = [
    { description: "a", amount: 1.01 },
    { description: "b", amount: 2.02 },
  ];
  assert.deepEqual(checkedLines(lines, 3.03), lines);
  assert.throws(() => checkedLines(lines, 3.04));
});
import { fundingFee } from "./fundingClose";
test("Funding fees retain an explicit rate and flag ambiguous instructions", () => {
  assert.equal(fundingFee("2.5%", 200), 5);
  assert.equal(fundingFee("3% or 2%", 300), null);
  assert.equal(fundingFee("included", 75), 0);
});
test("Bank filters distinguish card activity from incoming receipts", () => {
  const tx = { source: "revolut", description: "Wire", direction: "in" };
  assert.equal(isCardMovement(tx as never), false);
  assert.equal(isCardMovement({ ...tx, cardLastFour: "1234" } as never), true);
  assert.equal(isCardMovement({ ...tx, source: "amex", direction: "out" } as never), true);
});

test("Salaries to the same legal recipient retain separate beneficiaries and exchange rates", () => {
  const salary: Entry = {kind:"payment",amount:8000,rate:1.10,currency:"EUR",method:"Bank",who:"Ben",recipient:"We Buy Media",purpose:"Salary",date,note:""};
  const amounts = rows(
    {kind:"opening",balances:[0,0,0,0],date:"2026-12-31",note:""},
    salary, {...salary,who:"Amin",rate:1.12},
  );
  assert.deepEqual(partnerPosition(amounts,date).lines.map(l=>l.rest),[0,-8800,0,-8960]);
});
