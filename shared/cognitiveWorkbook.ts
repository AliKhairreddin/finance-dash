import type { Cell, Worksheet } from "exceljs";
import type { CognitiveReport } from "../convex/mediaFundingSourceSchema";

type Account = CognitiveReport["rows"][number];
const clean = (s: string) => s.trim().replace(/\s+/g, " ");
const title = (s: string) => clean(s).replace(/\s*-\s*cognitive$/i, "").toLowerCase();
const cents = (amount: number) => Math.round(amount * 100);

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Check the provider tabs, dates and workbook totals");
}

function value(cell: Cell) {
  if (cell.formula) {
    // ExcelJS omits cached zeroes from .value on formula cells.
    check(cell.result !== undefined && cell.result !== null);
    return cell.result;
  }
  return cell.value;
}

function numeric(cell: Cell, optional = false) {
  const n = value(cell);
  if (optional && (n == null || (typeof n === "string" && ["", "-"].includes(n.trim())))) return undefined;
  check(typeof n === "number" && Number.isFinite(n));
  return n;
}

function amount(cell: Cell) {
  return numeric(cell)!;
}

function date(cell: Cell) {
  const raw = value(cell);
  if (raw == null || raw === "" || raw === "Open Bal") return undefined;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === "number" && raw > 30000 && raw < 80000) return new Date((raw - 25569) * 86400000).toISOString().slice(0, 10);
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(raw).trim());
  check(match);
  const iso = [match[3], match[2].padStart(2, "0"), match[1].padStart(2, "0")].join("-");
  check(new Date(iso).toISOString().startsWith(iso));
  return iso;
}

function account(sheet: Worksheet, prior: Account): Account {
  const cell = (r: number, c: number) => sheet.getCell(r, c);
  check(sheet.rowCount <= 5000 && sheet.columnCount <= 100);
  const labels = new Map<string, number>();
  sheet.eachRow((row, index) => {
    const text = clean(row.getCell(1).text).toLowerCase();
    if (!/^(?:total topups|total spend|📅 weekly spend|⚖ open balance|balance settled|balance adjustment|confirmed balance|ledger difference|refund difference)/u.test(text)) return;
    check(!labels.has(text));
    labels.set(text, index);
  });
  function find(prefix: string) {
    const matches = [...labels].filter(([key]) => key.startsWith(prefix));
    check(matches.length === 1);
    return matches[0][1];
  }
  const paidAt = find("total topups"), start = find("📅 weekly spend"), spentAt = find("total spend"), open = find("⚖ open balance");
  check(paidAt > 2 && start > paidAt && spentAt > start && open > spentAt);
  check(/topupamount/i.test(cell(2, 3).text) && /total paid/i.test(cell(2, 6).text)
    && /spend/i.test(cell(start, 4).text) && /open balance/i.test(cell(open, 6).text));
  const total = (first: number, last: number, column: number) => {
    let sum = 0;
    for (let r = first; r < last; r++) {
      // Some rows annotate a refund in the card column beside provider spend.
      if (first === start + 1 && column === 5 && /^refund\b|^refunded\b/i.test(cell(r, column).text)
        && numeric(cell(r, 4), true) !== undefined) continue;
      sum += numeric(cell(r, column), true) ?? 0;
    }
    const result = amount(cell(last, column));
    check(Math.abs(sum - result) <= 0.005001);
    return result;
  };
  const topUps = total(3, paidAt, 3), commission = total(3, paidAt, 5), paid = total(3, paidAt, 6);
  const spend = total(start + 1, spentAt, 4);
  const cardSpend = /card spend/i.test(cell(start, 5).text) ? total(start + 1, spentAt, 5) : undefined;
  const spendCommission = /commission/i.test(cell(start, 5).text) ? total(start + 1, spentAt, 6) : undefined;
  check((prior.cardSpend === undefined || cardSpend !== undefined) && (prior.spendCommission === undefined || spendCommission !== undefined));
  if (spendCommission !== undefined) check(Math.abs(total(start + 1, spentAt, 7) - spend - spendCommission) < 0.005001);
  const balance = amount(cell(open, 7));
  const funding = spendCommission === undefined ? topUps : paid;
  check(Math.abs(amount(cell(open, 5)) - funding) < 0.005001);
  const payments: string[] = [], periods: string[] = [];
  let refund = false, fee = false, negative = false;
  for (let r = 3; r < paidAt; r++) {
    const n = numeric(cell(r, 3), true);
    if (n === undefined) continue;
    negative ||= n < 0;
    const day = date(cell(r, 2));
    if (day) payments.push(day);
  }
  for (let r = start + 1; r < spentAt; r++) {
    if (numeric(cell(r, 4), true) === undefined && (cardSpend === undefined || numeric(cell(r, 5), true) === undefined)) continue;
    const day = date(cell(r, 3));
    if (day) periods.push(day);
    const note = cell(r, 5).text;
    refund ||= /refund/i.test(note);
    fee ||= !day && /fees?/i.test(note);
  }
  const lastPayment = payments.sort().at(-1), spendThrough = periods.sort().at(-1);
  check((lastPayment ?? "") >= (prior.lastPayment ?? "") && (spendThrough ?? "") >= (prior.spendThrough ?? ""));
  // A cleared section can still have intact SUM formulas returning zero.
  check(!(prior.topUps && !topUps && !negative) && !(prior.spend && !spend) && !(prior.cardSpend && !cardSpend));
  const settled = labels.get("balance settled") ?? labels.get("balance adjustment") ?? labels.get("ledger difference");
  const settlement = settled ? amount(cell(settled, 2)) : undefined;
  check(Math.abs(funding - spend - (spendCommission ?? 0) - (settlement ?? 0) - balance) <= 0.005001);
  const discrepancy = topUps + commission - paid;
  const notes: string[] = [];
  // Keep only reviewed payment differences. A new discrepancy invalidates the refresh.
  if (Math.abs(discrepancy) > 0.011) {
    check(cents(discrepancy) === cents(prior.topUps + prior.commission - prior.paid) && prior.note);
    notes.push(prior.note);
  }
  if (!prior.providerId && prior.note?.startsWith("Tab says ") && title(cell(1, 1).text) !== title(prior.account)) notes.push(prior.note);
  if (spendCommission !== undefined) notes.push("Open balance includes commission on both payments and spend.");
  if (fee) notes.push("Spend includes an undated fee.");
  else if (refund) notes.push("Spend includes a refund entry.");
  if (topUps < 0) notes.push("Top-ups include a negative entry.");
  const differenceRow = labels.get("refund difference");
  const difference = differenceRow ? amount(cell(differenceRow, 2)) : 0;
  if (difference > 0) notes.push(`Refund exceeds settled amount by $${difference.toFixed(2)}.`);
  if (difference < 0) notes.push(`Refund is below the settled amount by $${(-difference).toFixed(2)}.`);
  if (labels.has("ledger difference") && settlement !== undefined) {
    check(labels.has("confirmed balance") && amount(cell(find("confirmed balance"), 2)) === balance);
    notes.push(`Sheet confirms settlement. Ledger difference $${settlement.toFixed(2)}.`);
  }
  if (labels.has("balance adjustment") && !balance) notes.push("Sheet confirms zero after an adjustment.");
  const result: Account = { account: prior.account, sheetId: prior.sheetId, topUps, commission, paid, spend, balance,
    ...(prior.providerId ? { providerId: prior.providerId } : {}),
    ...(lastPayment ? { lastPayment } : {}), ...(spendThrough ? { spendThrough } : {}),
    ...(cardSpend !== undefined ? { cardSpend } : {}), ...(settlement !== undefined ? { settlement } : {}),
    ...(spendCommission !== undefined ? { spendCommission } : {}), ...(notes.length ? { note: notes.join(" ") } : {}) };
  // Preserve the reviewed precision when the XLSX export only rounded sub-cent digits.
  for (const k of ["topUps", "commission", "paid", "spend", "balance", "cardSpend", "spendCommission", "settlement"] as const) {
    const old = prior[k], next = result[k];
    if (old !== undefined && next !== undefined && cents(old) === cents(next) && Math.abs(old - next) < 0.00051) result[k] = old;
  }
  return result;
}

export function readCognitiveWorkbook(sheets: Worksheet[], prior: CognitiveReport) {
  const tabs = new Map<string, Worksheet>();
  for (const sheet of sheets) {
    const name = title(sheet.name);
    if (name === "central" || name === "crypto payment") continue;
    check(name && !tabs.has(name));
    tabs.set(name, sheet);
  }
  const rows = prior.rows.map(row => {
    // Exported workbook IDs are sequential and change when tabs move. Join by
    // reviewed name, accounting for the XLSX 31-character title limit.
    const name = title(row.account);
    const matches = [...tabs].filter(([key, sheet]) => key === name ||
      (sheet.name.length === 31 && key.startsWith(name + " - cog") && (name + " - cognitive").startsWith(key)));
    check(matches.length === 1);
    const [key, sheet] = matches[0];
    tabs.delete(key);
    return account(sheet, row);
  });
  return { rows, extraTabs: tabs.size };
}
