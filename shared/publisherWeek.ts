import { advance, beirutDay, cents, monday, validDay } from "./financeClose";

export const publishers = [
  "LeadPier",
  "SmartFinancial",
  "Madrivo",
  "BuyGoods",
] as const;
export type Publisher = (typeof publishers)[number];
export type ReportLine = { label: string; amount: number };
export type PublisherWeek = {
  source: Publisher;
  account: string;
  start: string;
  end: string;
  basis: string;
  via: "API" | "Dashboard";
  rows: ReportLine[];
  amount: number;
  gross?: number;
  voided?: number;
  rounding: number;
  checkedAt: string;
};
export function closedWeek(start: string, now = new Date()) {
  if (
    !validDay(start) ||
    monday(start) !== start ||
    advance(start, 6) >= beirutDay(now)
  )
    throw Error("Choose a completed Monday–Sunday week.");
  return advance(start, 6);
}
export function moneyCents(val: unknown) {
  if (typeof val !== "number" && typeof val !== "string")
    throw Error("Missing amount.");
  const text = String(val).trim().replace(/^\$/, "");
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2}0*)?$/.test(text))
    throw Error("Check USD values and decimals.");
  const amount = cents(Number(text.replace(/,/g, "")));
  if (!Number.isSafeInteger(amount)) throw Error("Check the amount.");
  return amount;
}
export function daysForWeek(start: string, rows: ReportLine[]) {
  const keys = new Set(rows.map((r) => r.label));
  if (
    rows.length !== 7 ||
    Array.from({ length: 7 }, (_, i) => advance(start, i)).some(
      (k) => !keys.has(k),
    )
  )
    throw Error("Incomplete week. Seven distinct dates are required.");
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}
export function verifyTotal(
  rows: ReportLine[],
  amount: number,
  roundingLimit = 0,
) {
  const delta = cents(amount) - rows.reduce((s, r) => s + cents(r.amount), 0);
  if (!rows.length || Math.abs(delta) > roundingLimit)
    throw Error("Report rows do not reconcile with the total.");
  return delta / 100;
}
export function publisherName(name: unknown) {
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 62 ||
    /[<>\n\r]/.test(name)
  )
    throw Error("Enter a short account label.");
  return name.trim();
}
// Partner portals round each individual day. Always keep the supplied organization total.
export function readPortalReport(
  source: "LeadPier" | "SmartFinancial",
  account: string,
  start: string,
  through: string,
  raw: string,
  total: string,
): PublisherWeek {
  const end = closedWeek(start);
  if (through !== end)
    throw Error("Report dates must match the selected week.");
  const amount = moneyCents(total) / 100;
  const rows = raw
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((line) => {
      const parts = line.split("\t");
      if (parts.length !== 2)
        throw Error("Paste exactly two tab-separated columns.");
      const label = parts[0].trim();
      if (source === "SmartFinancial" && !/^.{1,140}\(\d+\)$/.test(label))
        throw Error("Keep the numeric campaign ID in parentheses.");
      return { label, amount: moneyCents(parts[1]) / 100 };
    });
  if (
    !rows.length ||
    rows.length > 1000 ||
    new Set(
      rows.map((r) =>
        source === "LeadPier" ? r.label : r.label.match(/\(\d+\)$/)?.[0],
      ),
    ).size !== rows.length
  )
    throw Error("Check missing or repeated rows.");
  if (source === "LeadPier") daysForWeek(start, rows);
  const rounding = verifyTotal(rows, amount, source === "LeadPier" ? 1 : 0);
  return {
    source,
    account: publisherName(account),
    start,
    end,
    basis:
      source === "LeadPier"
        ? "Organization revenue · all users"
        : "Campaign revenue · Eastern time",
    via: "Dashboard",
    rows,
    amount,
    rounding,
    checkedAt: new Date().toISOString(),
  };
}
export type PublisherState = {
  weeks: PublisherWeek[];
  connected: { source: Publisher; account: string; expiresAt: string }[];
};
