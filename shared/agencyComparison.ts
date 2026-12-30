import {
  advance,
  beirutDay,
  cents,
  dollars,
  monday,
  needsVarianceReview,
  validDay,
} from "./financeClose";
import type { Agency } from "./fundingClose";

export const agencyKey = (name: string) =>
  name.trim().replace(/\s+/g, " ").toLowerCase();
export const agencyFields = [
  "Opening",
  "Paid",
  "Spend",
  "Fees",
  "Other",
  "Balance",
] as const;
type WeeklyPosition = Record<(typeof agencyFields)[number], number>;
export type SheetPosition = WeeklyPosition | Pick<WeeklyPosition, "Balance">;

export function sheetCoversClose(modifiedAt: string | undefined, end: string) {
  if (!modifiedAt || !Number.isFinite(Date.parse(modifiedAt)) || !validDay(end))
    return false;
  return beirutDay(new Date(modifiedAt)) >= end;
}

export function readAgencySheet(
  input: string,
  sunday: string,
  selected: string,
  updated: string,
  today: string,
) {
  if (
    !validDay(sunday) ||
    selected !== sunday ||
    monday(advance(sunday, 1)) !== advance(sunday, 1)
  )
    throw Error("Select the source Sunday matching this close.");
  if (!validDay(updated) || updated < sunday || updated > today)
    throw Error(
      "Check the sheet update date. It must cover the selected Sunday.",
    );
  const amounts = new Map<string, SheetPosition>();
  let width = 0;
  for (const [index, line] of input.replace(/\r/g, "").split("\n").entries()) {
    if (!line.trim()) continue;
    const [label, ...cells] = line.split("\t");
    const key = agencyKey(label);
    const at = "Sheet row " + (index + 1) + " · ";
    if (!key || amounts.has(key))
      throw Error(at + "Use one unique agency per row.");
    width ||= cells.length;
    if ((width !== 1 && width !== 6) || cells.length !== width)
      throw Error(at + "Use two or seven columns consistently.");
    const values = cells.map((cell) => {
      const raw = cell
        .trim()
        .replace(/^\((.*)\)$/, "-$1")
        .replace(/^([+-]?)\$\s*/, "$1");
      if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw))
        throw Error(
          at +
            "Use USD amounts with up to two decimals. Missing values are not zero.",
        );
      const value = Number(raw.replace(/,/g, ""));
      if (!Number.isSafeInteger(cents(value)))
        throw Error(at + "Check the amount.");
      return value;
    });
    const [Opening, Paid, Spend, Fees, Other, Balance] = values;
    amounts.set(
      key,
      width === 1
        ? { Balance: Opening }
        : { Opening, Paid, Spend, Fees, Other, Balance },
    );
  }
  if (!amounts.size) throw Error("Paste at least one agency.");
  return amounts;
}

// The book stores movements since the original opening. Only compare the
// selected Monday–Sunday flows, including manual corrections in that week.
export function weeklyPosition(
  row: Agency,
  end: string,
): WeeklyPosition | null {
  const start = advance(end, -6);
  if (
    row.balance === null ||
    row.opening === null ||
    row.pending.length ||
    !row.date ||
    row.date >= start
  )
    return null;
  let opening = cents(row.opening),
    paid = 0,
    spend = 0,
    fees = 0,
    other = 0;
  for (const m of row.movements) {
    if (m.date > end) continue;
    if (m.date < start)
      opening +=
        cents(m.payment) -
        cents(m.spend) -
        cents(m.commission) +
        cents(m.other);
    else {
      paid += cents(m.payment);
      spend += cents(m.spend);
      fees += cents(m.commission);
      other += cents(m.other);
    }
  }
  return {
    Opening: opening / 100,
    Paid: paid / 100,
    Spend: spend / 100,
    Fees: fees / 100,
    Other: other / 100,
    Balance: row.balance,
  };
}
export function agencyReview(
  row: Agency,
  sheet: SheetPosition | undefined,
  end: string,
) {
  if (!sheet) return { status: "Not on sheet", checks: [] };
  const detailed = "Opening" in sheet;
  const position = detailed ? weeklyPosition(row, end) : null;
  if (row.balance === null || row.pending.length || (detailed && !position))
    return { status: "Pending", checks: [] };
  const checks = agencyFields.flatMap((field) => {
    if (field !== "Balance" && !detailed) return [];
    const book = field === "Balance" ? row.balance! : position![field];
    const expected =
      field === "Balance" ? sheet.Balance : (sheet as WeeklyPosition)[field];
    const difference = dollars(book - expected);
    return [
      {
        field,
        book,
        expected,
        difference,
        review: needsVarianceReview(difference),
      },
    ];
  });
  const flagged = checks.filter((c) => c.review);
  return {
    status: flagged.length
      ? "Review · " + flagged.map((c) => c.field).join(", ")
      : "Within tolerance",
    checks,
  };
}
