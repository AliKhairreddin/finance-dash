import assert from "node:assert/strict";
import test from "node:test";
import { readLeadPierUsers } from "./leadPierUsers";
import { leadPierUsersHeader } from "../shared/leadPier";
import { prepareProjects } from "../shared/projectReports";
import {
  coreProjects,
  validateEntry,
  type Project,
  type Month,
} from "../shared/financeClose";
import { sourceLabels, sourceTotals } from "../shared/projectWorksheet";

const from = "2024-01-01",
  through = "2024-01-28";
function users(rows: string[], total: string) {
  return {
    source: "LeadPier",
    from,
    through,
    usersTsv: [
      leadPierUsersHeader,
      ...rows.map((row) => {
        const [id, name, amount] = row.split("|");
        return [
          id,
          name,
          10,
          5,
          "50%",
          2,
          "40%",
          amount,
          "$0.00",
          "$0.00",
        ].join("\t");
      }),
      [
        "",
        "Total:",
        10 * rows.length,
        5 * rows.length,
        "50%",
        2 * rows.length,
        "40%",
        total,
        "$0.00",
        "$0.00",
      ].join("\t"),
    ].join("\r\n"),
  };
}
const blank = () =>
  coreProjects.map(
    (project): Project => ({
      project,
      mode: "pending",
      spend: 0,
      net: 0,
      note: "",
      fees: 0,
      expenses: 0,
      revenue: 0,
    }),
  );
const email = "26111|Inch Dig Home Data Email|$1.10";
const other = "25891|Inch Dig  LMR Home Email|$3,000.00";
const full = users(
  [
    email,
    other,
    "23927|Inch Dig  LMR Email|$1.20",
    "23928|INCH DIG LMR SMS|$1.30",
    "26110|Inch Dig Home Data SMS|$0.00",
  ],
  "$3,003.61",
);
test("Users copy maps four exact IDs with matching names and keeps only channel revenue", () => {
  const r = readLeadPierUsers(full);
  assert.deepEqual(
    r.lines.map((l) => [l.project, l.label, l.amount]),
    [
      ["ACP", "LeadPier email", 1.2],
      ["ACP", "LeadPier SMS", 1.3],
      ["HCP", "LeadPier email", 1.1],
      ["HCP", "LeadPier SMS", 0],
    ],
  );
  assert.doesNotMatch(JSON.stringify(r), /3000|3003|25891|LMR Home|Visitors/);
  const rows = prepareProjects(blank(), r, through);
  assert.equal(rows[2].revenue, 2.5);
  assert.equal(rows[3].revenue, 1.1);
  assert.deepEqual(prepareProjects(rows, r, through), rows);
  assert.throws(
    () =>
      prepareProjects(
        rows,
        readLeadPierUsers(users([email], "$1.10")),
        through,
      ),
    /previously/,
  );
});
test("A missing channel never replaces manual figures or becomes an imported zero", () => {
  const rows = blank(),
    labels = sourceLabels("HCP"),
    values = labels.map((l) =>
      l === "LeadPier SMS" ? 9 : l === "Meta" ? 4 : 0,
    );
  rows[3] = {
    ...rows[3],
    mode: "detail",
    ...sourceTotals("HCP", values),
    worksheet: { values, through, checked: true },
  };
  const r = readLeadPierUsers(users([email, other], "$3,001.10"));
  const next = prepareProjects(rows, r, through);
  assert.equal(next[2], rows[2]);
  assert.equal(next[4], rows[4]);
  assert.equal(next[3].spend, 4);
  assert.equal(next[3].revenue, 10.1);
  assert.equal(next[3].worksheet?.checked, false);
  assert.deepEqual(next[3].worksheet?.checks?.[0].fields, [
    labels.indexOf("LeadPier email"),
  ]);
  const month: Month = {
    kind: "month",
    status: "draft",
    date: "2024-01-31",
    salaryEUR: 8000,
    rate: 0,
    cpPct: 25,
    projects: next,
    note: "",
    splits: [],
  };
  assert.doesNotThrow(() => validateEntry(month));
  next[3].worksheet!.checks![0].fields = [labels.indexOf("Meta")];
  assert.throws(() => validateEntry(month), /report references/);
  assert.throws(
    () =>
      prepareProjects(
        rows,
        {
          ...r,
          lines: [{ project: "Data Grande", label: "LeadPier SMS", amount: 5 }],
        },
        through,
      ),
    /channel/,
  );
});
test("Users rejects wrong IDs, duplicates, missing or conflicting totals, changed headers, other periods and currencies", () => {
  for (const data of [
    users([other], "$3,000.00"),
    users([email, email], "$2.20"),
    users([email.replace("26111", "25891")], "$1.10"),
    users([email.replace("Data Email", "Email")], "$1.10"),
    users([email], "$1.12"),
    users([email.replace("$", "€")], "$1.10"),
    { ...full, usersTsv: full.usersTsv.split("\r\n").slice(0, -1).join("\n") },
    { ...full, usersTsv: full.usersTsv.replace("Total:\t50", "Total:\t49") },
    { ...full, usersTsv: full.usersTsv.replace("Revenue", "EPL") },
    { ...full, from: "2024-01-22" },
    { ...full, through: "2024-02-04" },
    { ...full, usersTsv: full.usersTsv.replace("$1.20", "") },
    { ...full, usersTsv: full.usersTsv.replace("$1.20", "$1.204") },
    { ...full, usersTsv: "x".repeat(100001) },
    null,
  ])
    assert.throws(() => readLeadPierUsers(data));
});
