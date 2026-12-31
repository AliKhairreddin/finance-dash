import {
  openReportingDay,
  sourceLabels,
  sourceTotals,
} from "./projectWorksheet";
import { leadPierChannel } from "./leadPier";
import { v, type Infer } from "convex/values";

export const partners = ["Ishan", "Ben", "Sanjin", "Amin"] as const;
export const coreProjects = [
  "Cognitive",
  "Wagner",
  "ACP",
  "HCP",
  "Data Grande",
  "Other",
] as const;
export const person = v.union(
  v.literal("Ishan"),
  v.literal("Ben"),
  v.literal("Sanjin"),
  v.literal("Amin"),
);
const four = v.array(v.number());
const projectInput = v.object({
  worksheet: v.optional(
    v.object({
      through: v.string(),
      values: v.array(v.number()),
      checked: v.boolean(),
      checks: v.optional(
        v.array(
          v.object({
            source: v.string(),
            through: v.string(),
            at: v.string(),
            method: v.string(),
            leads: v.optional(v.number()),
            fields: v.array(v.number()),
            amounts: v.array(v.number()),
          }),
        ),
      ),
    }),
  ),
  project: v.string(),
  mode: v.union(
    v.literal("pending"),
    v.literal("net"),
    v.literal("detail"),
    v.literal("inactive"),
  ),
  revenue: v.number(),
  spend: v.number(),
  fees: v.number(),
  expenses: v.number(),
  net: v.number(),
  note: v.string(),
});
const ledgerLine = v.object({
  id: v.string(),
  name: v.string(),
  amount: v.number(),
  currency: v.string(),
  notes: v.optional(v.string()),
  dueDate: v.optional(v.string()),
});
const pre = { date: v.string(), note: v.string() };
export const archiveOperation = v.union(
  v.object({
    ...pre,
    kind: v.literal("treasury"),
    ledger: v.optional(
      v.object({
        receivables: v.array(ledgerLine),
        payables: v.array(ledgerLine),
      }),
    ),
    at: v.string(),
    accounts: v.array(v.object({ name: v.string(), usd: v.number() })),
    crypto: v.union(v.number(), v.null()),
    quotes: v.array(
      v.object({ asset: v.string(), rate: v.number(), at: v.string() }),
    ),
  }),
  v.object({
    ...pre,
    kind: v.literal("week"),
    team: v.string(),
    lines: v.array(
      v.object({
        agency: v.string(),
        spend: v.number(),
        commission: v.number(),
      }),
    ),
  }),
);
export const operation = v.union(
  archiveOperation,
  v.object({ ...pre, kind: v.literal("incomeSchedule"), hour: v.number() }),
  v.object({
    ...pre,
    kind: v.literal("agencyFee"),
    team: v.string(),
    agency: v.string(),
    basis: v.union(
      v.literal("Source"),
      v.literal("Spend"),
      v.literal("Funding"),
      v.literal("Included"),
    ),
    percent: v.number(),
  }),
  v.object({
    ...pre,
    kind: v.literal("categoryRule"),
    category: v.string(),
    project: v.string(),
    enabled: v.boolean(),
  }),
  v.object({ ...pre, kind: v.literal("opening"), balances: four }),
  v.object({ ...pre, kind: v.literal("crypto"), usd: v.number() }),
  v.object({
    ...pre,
    kind: v.literal("rule"),
    project: v.string(),
    shares: four,
  }),
  v.object({
    ...pre,
    kind: v.literal("payment"),
    who: person,
    purpose: v.union(
      v.literal("Salary"),
      v.literal("Distribution"),
      v.literal("CP operation cost"),
    ),
    recipient: v.string(),
    method: v.string(),
    currency: v.string(),
    amount: v.number(),
    rate: v.number(),
    bankId: v.optional(v.string()),
  }),
  v.object({
    ...pre,
    kind: v.literal("month"),
    projects: v.array(projectInput),
    salaryEUR: v.number(),
    rate: v.number(),
    cpPct: v.number(),
    negativeCP: v.optional(v.union(v.literal("signed"), v.literal("zero"))),
    inactiveSalary: v.optional(
      v.union(v.literal("include"), v.literal("skip")),
    ),
    status: v.union(v.literal("draft"), v.literal("approved")),
    splits: v.array(v.object({ project: v.string(), shares: four })),
  }),
  v.object({
    ...pre,
    kind: v.literal("agency"),
    team: v.string(),
    agency: v.string(),
    action: v.union(
      v.literal("Opening"),
      v.literal("Spend"),
      v.literal("Bonus"),
      v.literal("Adjustment"),
      v.literal("Refund"),
    ),
    usd: v.number(),
    commission: v.number(),
  }),
  v.object({
    ...pre,
    kind: v.literal("allocation"),
    requestId: v.string(),
    bankId: v.string(),
    fee: v.number(),
    exclude: v.boolean(),
    purpose: v.optional(
      v.union(
        v.literal("Ad funding"),
        v.literal("Commission only"),
        v.literal("Asset purchase"),
        v.literal("Other payment"),
      ),
    ),
    parts: v.array(v.object({ team: v.string(), amount: v.number() })),
    rate: v.number(),
    method: v.string(),
  }),
  v.object({
    ...pre,
    kind: v.literal("contract"),
    documentId: v.string(),
    entity: v.string(),
    expires: v.string(),
    noExpiry: v.optional(v.boolean()),
  }),
  v.object({
    ...pre,
    kind: v.literal("earning"),
    partner: v.string(),
    account: v.string(),
    team: v.string(),
    leads: v.number(),
    clicks: v.number(),
    cycle: v.union(v.literal("weekly"), v.literal("monthly")),
    payer: v.string(),
    fee: v.number(),
    due: v.string(),
    source: v.string(),
  }),
  v.object({
    ...pre,
    kind: v.literal("expense"),
    transactionId: v.string(),
    project: v.string(),
    category: v.string(),
    entity: v.string(),
    usd: v.number(),
  }),
);
export type Entry = Infer<typeof operation>;
export type EventOf<T extends Entry["kind"]> = Extract<Entry, { kind: T }>;
export type Partner = (typeof partners)[number];
export type Month = EventOf<"month">;
export type Project = Month["projects"][number];
export type RecordRow = {
  key: string;
  version: number;
  by: string;
  at: string;
  item: Entry;
};
export const entries = <K extends Entry["kind"]>(rows: RecordRow[], kind: K) =>
  rows.map((r) => r.item).filter((e): e is EventOf<K> => e.kind === kind);
export const cents = (n: number) =>
  Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100);
export const dollars = (n: number) => cents(n) / 100;
export const needsVarianceReview = (diffUsd: number) =>
  !Number.isFinite(diffUsd) || Math.abs(cents(diffUsd)) >= 10000;
export const asDay = (d: Date) => d.toISOString().slice(0, 10);
export function beirutDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Beirut",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
export function advance(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return asDay(d);
}
export function monday(day: string) {
  return advance(day, -((new Date(day + "T12:00Z").getUTCDay() + 6) % 7));
}
export function validDay(s: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    asDay(new Date(s)) === s
  );
}
export function sharesFor(
  project: string,
  day: string,
  rules: EventOf<"rule">[],
) {
  const configured = rules
    .filter((r) => r.project === project && r.date <= day)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (configured) return configured.shares;
  if (project === "Cognitive") return [3, 1, 1, 1];
  if (["ACP", "HCP", "Data Grande"].includes(project) && day >= "2027-01-01")
    return [40, 20, 20, 20];
  if (["ACP", "HCP", "Data Grande", "Wagner"].includes(project))
    return [25, 25, 25, 25];
  return [];
}
// Allocate whole cents by largest remainder. Negative project returns follow the same split.
export function splitUSD(usd: number, weights: number[]) {
  const total = weights.reduce((s, v) => s + v, 0);
  if (
    weights.length !== 4 ||
    weights.some((x) => !Number.isFinite(x) || x < 0) ||
    !Number.isFinite(total) ||
    total <= 0
  )
    throw Error("Set all four partner shares.");
  const units = Math.abs(cents(usd)),
    ideal = weights.map((w) => (units * w) / total),
    out = ideal.map(Math.floor);
  const byFraction = [0, 1, 2, 3].sort(
    (a, b) => ideal[b] - out[b] - (ideal[a] - out[a]),
  );
  const rest = units - out.reduce((s, v) => s + v, 0);
  for (let j = 0; j < rest; j++) out[byFraction[j]]++;
  return out.map((x) => (x * Math.sign(usd)) / 100);
}
export function projectResult(p: Project) {
  if (p.mode === "inactive") return 0;
  return p.mode === "net"
    ? dollars(p.net)
    : dollars(p.revenue - p.spend - p.fees - p.expenses);
}
export function monthResult(m: Month) {
  const cp = m.projects.find((p) => p.project === "Cognitive");
  const base = cp ? projectResult(cp) : 0;
  const cpCost =
    base < 0 && m.negativeCP === "zero" ? 0 : dollars((base * m.cpPct) / 100);
  const salary =
    cp?.mode === "inactive" && m.inactiveSalary !== "include"
      ? 0
      : dollars(m.salaryEUR * m.rate);
  const detail = m.projects.map((p) => {
    const result = projectResult(p);
    const net =
      p.project === "Cognitive"
        ? dollars(result - cpCost - 3 * salary)
        : result;
    const weights = m.splits.find((s) => s.project === p.project)?.shares || [];
    return {
      ...p,
      result,
      net,
      portions: net === 0 ? [0, 0, 0, 0] : splitUSD(net, weights),
    };
  });
  return {
    detail,
    cpCost,
    salary,
    profit: dollars(detail.reduce((s, p) => s + p.net, 0)),
    payable: partners.map((who, i) => {
      const distribution = dollars(
        detail.reduce((s, p) => s + p.portions[i], 0),
      );
      const fixed = i === 0 ? cpCost : salary;
      return { who, fixed, distribution, total: dollars(fixed + distribution) };
    }),
  };
}
export function partnerPosition(rows: RecordRow[], asOf: string) {
  const start = entries(rows, "opening")[0];
  const after = start?.date ?? "";
  const months = entries(rows, "month")
    .filter((m) => m.status === "approved" && m.date > after && m.date <= asOf)
    .map(monthResult);
  const payments = entries(rows, "payment").filter(
    (p) => p.date > after && p.date <= asOf,
  );
  const quote = [
    ...entries(rows, "treasury").flatMap((t) =>
      t.crypto === null ? [] : [{ date: t.date, usd: t.crypto }],
    ),
    ...entries(rows, "crypto"),
  ]
    .filter((q) => q.date <= asOf)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const valuation = quote ? splitUSD(quote.usd, [1, 1, 1, 1]) : null;
  const lines = partners.map((who, i) => {
    const opening = start?.balances[i] ?? 0,
      paid = dollars(
        payments
          .filter((p) => p.who === who)
          .reduce((s, p) => s + dollars(p.amount * p.rate), 0),
      );
    const due = dollars(months.reduce((s, m) => s + m.payable[i].total, 0));
    const rest = start && after <= asOf ? dollars(opening + due - paid) : null,
      crypto = valuation?.[i] ?? null;
    return {
      who,
      opening,
      due,
      paid,
      rest,
      crypto,
      total: rest === null || crypto === null ? null : dollars(rest + crypto),
    };
  });
  return { lines, quote, start };
}
export function keyOf(e: Entry, id: string) {
  switch (e.kind) {
    case "agencyFee":
      return (
        "agencyFee:" +
        JSON.stringify([
          e.team,
          e.agency.toLowerCase().replace(/\s+/g, " "),
          e.date,
        ])
      );
    case "incomeSchedule":
      return "incomeSchedule";
    case "categoryRule":
      return "categoryRule:" + e.category.trim().toLowerCase();
    case "treasury":
      return "treasury:" + e.date;
    case "week":
      return "week:" + e.team + ":" + e.date;
    case "opening":
      return "opening";
    case "rule":
      return "rule:" + e.date + ":" + e.project;
    case "month":
      return "month:" + e.date.slice(0, 7);
    case "payment":
      return "payment:" + (e.bankId ? "bank:" + e.bankId : id);
    case "allocation":
      return "allocation:" + e.requestId;
    case "crypto":
      return "crypto:" + e.date;
    case "contract":
      return "contract:" + e.documentId;
    case "expense":
      return "expense:" + e.transactionId;
    case "agency":
      return (
        "agency:" +
        (e.action === "Opening"
          ? JSON.stringify([
              e.team,
              e.agency.trim().replace(/\s+/g, " ").toLowerCase(),
            ])
          : id)
      );
    case "earning":
      return (
        "earning:" +
        JSON.stringify(
          [e.date, e.partner, e.account, e.team].map((s) =>
            s.toLowerCase().trim(),
          ),
        )
      );
  }
}
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}
export function validateEntry(e: Entry) {
  check(validDay(e.date), "Select a valid date.");
  const amount = (n: number) =>
    Number.isFinite(n) &&
    Math.abs(n) <= 1e10 &&
    Math.abs(dollars(n) - n) < 1e-6;
  const rate = (n: number) => Number.isFinite(n) && n > 0 && n <= 1e7;
  const name = (s: string) => !!s && s.trim() === s && s.length < 180;
  check(
    e.note.length <= 1000 && JSON.stringify(e).length < 48000,
    "Shorten the entry.",
  );
  switch (e.kind) {
    case "treasury":
      check(
        e.date === monday(e.date) &&
          e.accounts.length &&
          e.accounts.every((a) => name(a.name) && amount(a.usd)) &&
          (e.crypto === null || amount(e.crypto)),
        "Incomplete bank snapshot.",
      );
      break;
    case "week":
      check(
        e.date === monday(e.date) &&
          e.lines.every(
            (l) => name(l.agency) && amount(l.spend) && amount(l.commission),
          ),
        "Invalid spending report.",
      );
      break;
    case "opening":
      check(
        e.balances.length === 4 && e.balances.every(amount),
        "Enter four opening balances.",
      );
      break;
    case "crypto":
      check(
        amount(e.usd) && e.usd >= 0 && e.date === monday(e.date),
        "Choose a Monday valuation.",
      );
      break;
    case "rule":
      check(
        name(e.project) &&
          e.shares.length === 4 &&
          e.shares.every((x) => amount(x) && x >= 0) &&
          e.shares.reduce((s, x) => s + cents(x), 0) === 10000 &&
          e.date.endsWith("-01"),
        "Shares must total 100% from the first of a month.",
      );
      break;
    case "payment":
      check(
        partners.includes(e.who) &&
          !!e.purpose &&
          name(e.recipient) &&
          name(e.method) &&
          /^[A-Z]{3,8}$/.test(e.currency) &&
          rate(e.rate) &&
          e.amount > 0 &&
          Number.isFinite(e.amount) &&
          e.amount < 1e10 &&
          amount(dollars(e.amount * e.rate)) &&
          cents(e.amount * e.rate) > 0 &&
          (e.currency !== "USD" || e.rate === 1),
        "Check the recipient, payment method, amount and dated FX.",
      );
      check(
        e.purpose !== "CP operation cost" || e.who === "Ishan",
        "CP operations belong to Ishan.",
      );
      break;
    case "month": {
      check(
        advance(e.date, 1).endsWith("-01") &&
          amount(e.salaryEUR) &&
          e.salaryEUR >= 0 &&
          (rate(e.rate) || (e.status === "draft" && e.rate === 0)) &&
          amount(e.cpPct) &&
          e.cpPct >= 0 &&
          e.cpPct <= 100,
        "Check the month end, salary, FX and CP percentage.",
      );
      const names = new Set(e.projects.map((p) => p.project.toLowerCase()));
      check(
        names.size === e.projects.length &&
          coreProjects.every((k) => e.projects.some((p) => p.project === k)),
        "Confirm each project once.",
      );
      for (const p of e.projects) {
        check(
          name(p.project) &&
            [p.revenue, p.spend, p.fees, p.expenses, p.net].every(amount),
          "Check amounts for " + p.project,
        );
        if (p.worksheet) {
          const w = p.worksheet,
            totals = sourceTotals(p.project, w.values);
          check(
            p.mode === "detail" &&
              validDay(w.through) &&
              w.through.slice(0, 7) === e.date.slice(0, 7) &&
              Object.entries(totals).every(
                ([k, n]) => p[k as keyof Project] === n,
              ),
            "Recalculate the worksheet for " + p.project,
          );
          const checks = w.checks ?? [];
          check(
            new Set(checks.map((c) => c.source)).size === checks.length &&
              checks.every(
                (c) =>
                  [
                    "Lead Prosper",
                    "QuinStreet",
                    "MediaAlpha",
                    "Data Grande",
                    "LeadPier",
                  ].includes(c.source) &&
                  (c.source === "Data Grande") ===
                    (p.project === "Data Grande") &&
                  c.method ===
                    (["Lead Prosper", "QuinStreet"].includes(c.source)
                      ? "API"
                      : "Report") &&
                  validDay(c.through) &&
                  c.through.slice(0, 7) === e.date.slice(0, 7) &&
                  Number.isFinite(Date.parse(c.at)) &&
                  !openReportingDay(c.source, c.through, c.at) &&
                  (c.leads === undefined ||
                    (c.source === "Lead Prosper" &&
                      Number.isSafeInteger(c.leads) &&
                      c.leads >= 0)) &&
                  c.fields.length > 0 &&
                  c.fields.length === c.amounts.length &&
                  new Set(c.fields).size === c.fields.length &&
                  c.fields.length <= w.values.length &&
                  c.fields.every(
                    (i) =>
                      Number.isInteger(i) &&
                      i >= 0 &&
                      i < w.values.length &&
                      (c.source !== "LeadPier" ||
                        !!leadPierChannel(
                          p.project,
                          sourceLabels(p.project)[i],
                        )),
                  ) &&
                  c.amounts.every((n) => amount(n) && n >= 0),
              ),
            "Check the project report references.",
          );
          if (e.status === "approved")
            check(
              checks.every((c) => c.through === e.date) &&
                w.checked &&
                w.through === e.date &&
                !!p.note.trim(),
              "Review all sources through month end for " + p.project,
            );
        }
        if (e.status === "approved")
          check(p.mode !== "pending", "Confirm " + p.project);
        if (
          e.status === "approved" &&
          p.mode !== "inactive" &&
          projectResult(p) !== 0
        )
          check(
            e.splits.some((s) => s.project === p.project),
            "Set shares for " + p.project,
          );
      }
      if (e.status === "approved") monthResult(e);
      break;
    }
    case "allocation":
      check(
        (!e.purpose || e.exclude === (e.purpose !== "Ad funding")) &&
          amount(e.fee) &&
          e.fee >= 0 &&
          name(e.requestId) &&
          rate(e.rate) &&
          e.parts.length > 0 &&
          e.parts.length <= 2 &&
          e.parts.every(
            (p) => name(p.team) && amount(p.amount) && p.amount > 0,
          ) &&
          new Set(e.parts.map((p) => p.team)).size === e.parts.length,
        "Check team allocations.",
      );
      break;
    case "agency":
      check(
        (e.action !== "Opening" ||
          monday(advance(e.date, 1)) === advance(e.date, 1)) &&
          name(e.agency) &&
          name(e.team) &&
          amount(e.usd) &&
          amount(e.commission) &&
          e.commission >= 0 &&
          (e.action === "Spend" || !e.commission) &&
          (!["Bonus", "Refund"].includes(e.action) || e.usd >= 0),
        "Check agency, team and funding amounts.",
      );
      break;
    case "agencyFee":
      check(
        e.date === monday(e.date) &&
          name(e.team) &&
          name(e.agency) &&
          amount(e.percent) &&
          e.percent >= 0 &&
          e.percent <= 100 &&
          (!["Included", "Source"].includes(e.basis) || e.percent === 0),
        "Choose an effective Monday and a valid commission basis.",
      );
      break;
    case "incomeSchedule":
      check(
        Number.isInteger(e.hour) && e.hour >= 0 && e.hour <= 23,
        "Choose a Beirut hour from 00 to 23.",
      );
      break;
    case "categoryRule":
      check(
        name(e.category) && name(e.project),
        "Choose category and project.",
      );
      break;
    case "contract":
      check(
        !(e.noExpiry && e.expires) &&
          name(e.documentId) &&
          name(e.entity) &&
          (!e.expires || validDay(e.expires)),
        "Select a company and a valid expiry date.",
      );
      break;
    case "expense":
      check(
        name(e.transactionId) &&
          name(e.entity) &&
          name(e.category) &&
          name(e.project) &&
          amount(e.usd),
        "Choose a transaction and its reporting classification.",
      );
      break;
    case "earning":
      check(
        monday(e.date) === e.date &&
          keyOf(e, "").length <= 290 &&
          !/red\s*track/i.test(e.source) &&
          name(e.partner) &&
          name(e.account) &&
          name(e.payer) &&
          name(e.team) &&
          name(e.source) &&
          [e.leads, e.clicks, e.fee].every(amount) &&
          e.fee >= 0 &&
          e.fee <= Math.max(0, e.leads + e.clicks) &&
          (!e.due || validDay(e.due)),
        "Check the account, source, earnings, deduction and date.",
      );
      break;
  }
}
