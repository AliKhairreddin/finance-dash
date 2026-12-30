import test from "node:test";
import assert from "node:assert/strict";
import {
  readAgencySheet,
  weeklyPosition,
  agencyReview,
  sheetCoversClose,
} from "./agencyComparison";
import type { Agency } from "./fundingClose";
const end = "2026-12-27";
const parse = (text: string) =>
  readAgencySheet(text, end, end, "2026-12-28", "2026-12-30");
const row: Agency = {
  agency: "Test",
  date: "2026-12-13",
  opening: 500,
  payments: 900,
  spend: 250,
  commission: 2,
  other: 4,
  balance: 1152,
  pending: [],
  movements: [
    {
      date: "2026-12-20",
      payment: 400,
      spend: 0,
      commission: 0,
      other: 0,
      source: "Trust",
      note: "",
    },
    {
      date: "2026-12-21",
      payment: 500,
      spend: 0,
      commission: 0,
      other: 4,
      source: "Bank",
      note: "",
    },
    {
      date: "2026-12-27",
      payment: 0,
      spend: 250,
      commission: 2,
      other: 0,
      source: "Ad",
      note: "",
    },
  ],
};
test("agency reconciliation uses the week opening and checks offsetting errors independently", () => {
  assert.deepEqual(weeklyPosition(row, end), {
    Opening: 900,
    Paid: 500,
    Spend: 250,
    Fees: 2,
    Other: 4,
    Balance: 1152,
  });
  const sheet = parse("Test\t900\t400\t150\t2\t4\t$1,152.00").get("test");
  const result = agencyReview(row, sheet, end);
  assert.equal(result.status, "Review · Paid, Spend");
  assert.equal(result.checks.length, 6);
  assert.equal(result.checks[5].difference, 0);
  assert.equal(
    agencyReview({ ...row, date: end }, sheet, end).status,
    "Pending",
  );
});
test("agency reconciliation flags absolute $100, leaves smaller amounts unchanged, handles signed USD", () => {
  assert.equal(
    agencyReview(row, { Balance: 1252 }, end).status,
    "Review · Balance",
  );
  const delta = agencyReview(row, parse("TEST\t1251.99").get("test"), end);
  assert.equal(delta.status, "Within tolerance");
  assert.equal(delta.checks[0].difference, -99.99);
  assert.equal(parse("Test\t($1,250.00)").get("test")?.Balance, -1250);
  assert.equal(agencyReview(row, undefined, end).status, "Not on sheet");
});
test("agency review rejects stale, ambiguous, duplicated and malformed rows", () => {
  for (const text of [
    "",
    "A\t100\na\t100",
    "A\t$20,01",
    "A\t9\t3",
    "A\t\t3\t3\t5\t0\t10",
    "A\t0\nB\t0\t0\t0\t0\t0\t0",
  ])
    assert.throws(() => parse(text));
  assert.throws(() => readAgencySheet("A\t1", end, "2026-12-20", end, end));
  assert.throws(() => readAgencySheet("A\t1", end, end, "2026-12-26", end));
  assert.equal(sheetCoversClose("2026-12-26T22:30:00Z", end), true);
  assert.equal(sheetCoversClose("2026-12-26T21:59:00Z", end), false);
  assert.equal(sheetCoversClose(undefined, end), false);
});
