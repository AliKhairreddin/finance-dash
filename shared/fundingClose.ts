import {
  entries,
  beirutDay,
  cents,
  dollars,
  advance,
  monday,
  type RecordRow,
  type EventOf,
} from "./financeClose";
import { isCryptoTopUp, type TopUpRequest } from "./topUps";
import {
  groupMediaSpendByFundingProvider,
  type MediaSpendAssignmentsResponse,
} from "./mediaFunding";
import type { MediaSpendApiResponse } from "./mediaSpend";
import type { WagnerSpendResponse } from "./wagnerSpend";
export const teamName = (s: string) =>
  /^cognitive( pixel)?$/i.test(s.trim())
    ? "Cognitive"
    : /^wagner$/i.test(s.trim())
      ? "Wagner"
      : s.trim();
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
type Line = EventOf<"week">["lines"][number];
export function cognitiveLines(
  data: MediaSpendApiResponse,
  map: MediaSpendAssignmentsResponse,
) {
  if (
    data.missingDates.length ||
    data.sync.status !== "healthy" ||
    !data.sync.coveredThrough ||
    data.sync.coveredThrough < data.toDate ||
    data.rows.some((r) => r.currency !== "USD") ||
    cents(data.rows.reduce((s, r) => s + r.spend, 0)) !==
      cents(data.summary.totalSpend)
  )
    return null;
  const lines: Line[] = [];
  for (const g of groupMediaSpendByFundingProvider(
    data.rows,
    map.assignments,
    map.providers,
  )) {
    if (!g.spend) continue;
    if (g.provider)
      lines.push({
        agency: g.provider.name,
        spend: dollars(g.spend),
        commission: 0,
      });
    else
      for (const r of g.rows) {
        if (!r.spend) continue;
        const agency = r.agencyName?.trim();
        if (!agency || /^(unknown|unassigned|n\/a)$/i.test(agency)) return null;
        const existing = lines.find((l) => norm(l.agency) === norm(agency));
        if (existing) existing.spend += r.spend;
        else lines.push({ agency, spend: r.spend, commission: 0 });
      }
  }
  return lines.map((l) => ({ ...l, spend: dollars(l.spend) }));
}
export function wagnerLines(data: WagnerSpendResponse) {
  if (
    !data.dataThrough ||
    data.dataThrough < data.toDate ||
    data.currency !== "USD" ||
    data.groupBy !== "agency" ||
    data.rows.some((r) => !r.label.trim() || r.key === "unknown")
  )
    return null;
  for (const k of ["spend", "commission"] as const)
    if (
      cents(data.rows.reduce((s, r) => s + r[k], 0)) !== cents(data.totals[k])
    )
      return null;
  return data.rows.map((r) => ({
    agency: r.label.trim(),
    spend: dollars(r.spend),
    commission: dollars(r.commission),
  }));
}
// The request's explicit funding percentage is distinct from spend commissions.
// Other terms are preserved for the operator to verify.
export function fundingFee(terms: string | undefined, amount: number) {
  const text = terms?.trim() ?? "";
  if (!text || /^(0(\.0+)?|none|included|n\/a|no fee)$/i.test(text)) return 0;
  const match = /^(\d+(?:\.\d{1,4})?)\s*%$/.exec(text);
  return match && Number(match[1]) <= 100
    ? dollars((amount * Number(match[1])) / 100)
    : null;
}
export const paidOn = (r: TopUpRequest) => {
  const at = [...r.events].reverse().find((e) => e.action === "paid")?.at;
  return at && Number.isFinite(Date.parse(at)) ? beirutDay(new Date(at)) : null;
};
export type Movement = {
  date: string;
  source: string;
  payment: number;
  spend: number;
  commission: number;
  other: number;
  note: string;
};
export type Agency = {
  agency: string;
  opening: number | null;
  date: string;
  payments: number;
  spend: number;
  commission: number;
  other: number;
  balance: number | null;
  movements: Movement[];
  pending: string[];
};
export function feePolicy(
  rows: RecordRow[],
  team: string,
  agency: string,
  date: string,
) {
  return entries(rows, "agencyFee")
    .filter(
      (rule) =>
        rule.team === team &&
        norm(rule.agency) === norm(agency) &&
        rule.date <= date,
    )
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}
export function spendCommission(
  rows: RecordRow[],
  team: string,
  line: Line,
  date: string,
) {
  const rule = feePolicy(rows, team, line.agency, date);
  return !rule || rule.basis === "Source"
    ? line.commission
    : rule.basis === "Spend"
      ? dollars((line.spend * rule.percent) / 100)
      : 0;
}
export function fundingClose(
  rows: RecordRow[],
  requests: TopUpRequest[],
  team: string,
  through: string,
  projected?: { to: string; lines: Line[] },
) {
  const data = new Map<string, Agency>();
  const weeks = entries(rows, "week").filter(
    (w) => w.team === team && advance(w.date, 6) <= through,
  );
  const lastSunday = advance(monday(advance(through, 1)), -1);
  function get(name: string) {
    const key = norm(name);
    let r = data.get(key);
    if (!r) {
      r = {
        agency: name,
        opening: null,
        date: "",
        payments: 0,
        spend: 0,
        commission: 0,
        other: 0,
        balance: null,
        movements: [],
        pending: [],
      };
      data.set(key, r);
    }
    return r;
  }
  function movement(
    name: string,
    date: string,
    source: string,
    patch: Partial<Movement>,
  ) {
    const r = get(name);
    if (date <= r.date || date > through) return;
    r.movements.push({
      date,
      source,
      spend: 0,
      payment: 0,
      other: 0,
      commission: 0,
      note: "",
      ...patch,
    });
  }
  const manual = entries(rows, "agency").filter(
    (a) => a.team === team && a.date <= through,
  );
  for (const a of manual.filter((a) => a.action === "Opening"))
    Object.assign(get(a.agency), { date: a.date, opening: a.usd });
  for (const a of manual.filter((a) => a.action !== "Opening"))
    movement(a.agency, a.date, a.action, {
      spend: a.action === "Spend" ? a.usd : 0,
      other: a.action === "Spend" ? 0 : a.action === "Refund" ? -a.usd : a.usd,
      commission: a.commission,
      note: a.note,
    });
  for (const w of weeks)
    for (const l of w.lines)
      movement(l.agency, advance(w.date, 6), "Media Spend", {
        spend: l.spend,
        commission: spendCommission(rows, team, l, w.date),
        note: [
          w.note,
          feePolicy(rows, team, l.agency, w.date)
            ? "Source fee $" + l.commission.toFixed(2) + " · agency policy"
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
  if (projected)
    for (const l of projected.lines)
      movement(l.agency, projected.to, "Estimate", {
        spend: l.spend,
        commission: spendCommission(rows, team, l, projected.to),
      });
  const allocations = new Map(
    entries(rows, "allocation").map((a) => [a.requestId, a]),
  );
  for (const r of requests) {
    if (r.status !== "paid" || r.deletedAt) continue;
    const a = allocations.get(r._id),
      part = a?.parts.find((p) => teamName(p.team) === team);
    if (a?.exclude || (!a && isCryptoTopUp(r.currency))) continue;
    if (a ? !part : teamName(r.team) !== team) continue;
    const date = paidOn(r);
    if (
      date &&
      (date > through || date <= (data.get(norm(r.companyName))?.date ?? ""))
    )
      continue;
    const amount = part?.amount ?? (r.currency === "USD" ? r.amount : null);
    if (!date || amount === null) {
      get(r.companyName).pending.push(
        "#" + r.number + (!date ? " · date" : " · FX"),
      );
      continue;
    }
    const policy = feePolicy(rows, team, r.companyName, date);
    const inferred =
      policy && policy.basis !== "Source"
        ? policy.basis === "Funding"
          ? dollars((amount * policy.percent) / 100)
          : 0
        : team === "Cognitive"
          ? fundingFee(r.commission, amount)
          : 0;
    if (!a && inferred === null)
      get(r.companyName).pending.push("#" + r.number + " · verify fee");
    const index = a && part ? a.parts.indexOf(part) : -1;
    const prorate = (v: number) =>
      a ? cents((a.fee * v) / dollars(r.amount * a.rate)) : 0;
    const fee = a
      ? (index === a.parts.length - 1
          ? cents(a.fee) -
            a.parts.slice(0, -1).reduce((s, p) => s + prorate(p.amount), 0)
          : prorate(amount)) / 100
      : (inferred ?? 0);
    movement(
      r.companyName,
      date,
      "#" + r.number + " · " + (a?.method || r.paymentMethod),
      {
        payment: amount,
        commission: fee,
        note: [
          a?.note || r.notes,
          a
            ? "Explicit fee allocation"
            : policy
              ? "Agency policy · " + policy.basis
              : "",
        ]
          .filter(Boolean)
          .join(" · "),
      },
    );
  }
  for (const r of data.values()) {
    if (r.opening === null) r.pending.push("Opening");
    else if (advance(r.date, 1) !== monday(advance(r.date, 1)))
      r.pending.push("Use Sunday opening");
    else
      for (
        let start = advance(r.date, 1);
        start <= lastSunday;
        start = advance(start, 7)
      ) {
        if (!weeks.some((w) => w.date === start)) {
          r.pending.push("Spend · " + start);
          break;
        }
      }
    for (const m of r.movements) {
      r.payments += m.payment;
      r.spend += m.spend;
      r.commission += m.commission;
      r.other += m.other;
    }
    if (!r.pending.length && r.opening !== null)
      r.balance = dollars(
        r.opening + r.payments - r.spend - r.commission + r.other,
      );
  }
  const lines = [...data.values()].sort((a, b) =>
    a.agency.localeCompare(b.agency),
  );
  const total =
    lines.length && !lines.some((l) => l.balance === null)
      ? dollars(lines.reduce((s, l) => s + l.balance!, 0))
      : null;
  return { lines, total };
}
