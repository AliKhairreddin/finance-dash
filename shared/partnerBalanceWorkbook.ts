import Excel, { type Cell, type Worksheet } from "exceljs";
import { partnerNames, type BalancePartner, type BalanceSnapshot, type PartnerStatement, type PaymentKind } from "./partnerBalances";

function requireSource(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function numberAt(cell: Cell): number {
  const value = cell.type === Excel.ValueType.Formula ? cell.result : cell.value;
  requireSource(typeof value === "number" && Number.isFinite(value), "Missing numeric value at " + cell.fullAddress.sheetName + "!" + cell.address);
  return value;
}
function reconcile(actual: number, expected: number, label: string) {
  requireSource(Math.abs(actual - expected) < 0.011, label + " does not reconcile");
}
function label(cell: Cell) { return cell.text.trim(); }
function note(cell: Cell) {
  return (typeof cell.note === "string" ? cell.note : cell.note?.texts?.map(run => run.text).join("") ?? "").trim();
}
function rowWith(sheet: Worksheet, column: number, value: string, start = 1): number {
  const last = sheet.rowCount;
  for (let row = start; row <= last; row++) {
    if (label(sheet.getCell(row, column)).toLowerCase() === value.toLowerCase()) return row;
  }
  throw new Error("Missing " + value + " in " + sheet.name);
}
function monthNumber(value: string): number {
  return ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(value.toLowerCase().slice(0, 3)) + 1;
}
function paymentDate(cell: Cell, year: number) {
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  const text = label(cell);
  const month = /^[a-z]{3,9}$/i.test(text) && monthNumber(text);
  return month ? year + "-" + String(month).padStart(2, "0") : text;
}
function readPayments(sheet: Worksheet, name: BalancePartner, year: number): Pick<PartnerStatement, "payments" | "paid"> {
  const col = ["Sanjin", "Ben", "Amin", "Ishan"].indexOf(name) * 4 + 1;
  const distribution = rowWith(sheet, col, name);
  const distributionTotal = rowWith(sheet, col, "Total Distributions paid", distribution + 1);
  const expense = rowWith(sheet, col, name, distributionTotal + 1);
  const expenseTotal = rowWith(sheet, col, "Total Expenses", expense + 1);
  const salary = rowWith(sheet, col, "salaries", expenseTotal + 1);
  const salaryTotal = rowWith(sheet, col, "Total Salaries paid", salary + 1);
  const end = rowWith(sheet, col, "Total " + name, salaryTotal + 1);
  const payments: PartnerStatement["payments"] = [];
  const paid = { Salary: 0, Expenses: 0, Distributions: 0 };
  function readGroup(kind: PaymentKind, start: number, end: number) {
    const euro = (name === "Amin" || name === "Ben") && kind !== "Expenses";
    const currency = euro ? "EUR" : "USD";
    const blockNote = note(sheet.getCell(start, col));
    let sum = 0;
    let nativeSubtotal: number | undefined;
    for (let r = start + 1; r < end; r++) {
      const date = sheet.getCell(r, col), amount = sheet.getCell(r, col + 1), memo = sheet.getCell(r, col + 2);
      if (amount.value == null && date.value == null && memo.type === Excel.ValueType.Formula) {
        nativeSubtotal = numberAt(memo);
        continue;
      }
      if ([date, amount, memo].every(c => c.value == null && !note(c))) continue;
      const value = amount.value == null ? null : numberAt(amount);
      if (value !== null) {
        if (amount.numFmt?.includes("€")) requireSource(euro, "Unexpected EUR amount for " + name);
        if (amount.numFmt?.includes('"$"')) requireSource(!euro, "Unexpected USD amount for " + name);
        sum += value;
      }
      let dateText = paymentDate(date, year);
      const text = [label(memo), note(date), note(amount), note(memo), blockNote].filter(Boolean);
      // Some source rows have a payer in the date column.
      if (dateText && !/\d/.test(dateText)) { text.unshift(dateText); dateText = ""; }
      payments.push({ id: kind + "-" + r, kind, date: dateText, amount: value, currency, note: [...new Set(text)].join("\n") });
    }
    paid[kind] = numberAt(sheet.getCell(end, col + 2));
    if (euro) requireSource(nativeSubtotal !== undefined && (sum === 0 ? paid[kind] === 0 : paid[kind] / sum > 0), name + " " + kind + " converted total is missing or inconsistent");
    reconcile(sum, euro ? nativeSubtotal! : paid[kind], name + " " + kind);
  }
  readGroup("Distributions", distribution, distributionTotal);
  readGroup("Expenses", expense, expenseTotal);
  readGroup("Salary", salary, salaryTotal);
  reconcile(Object.values(paid).reduce((a,b) => a+b, 0), numberAt(sheet.getCell(end, col + 2)), name + " paid");
  return { paid, payments };
}

export function readPartnerBalances(partners: Worksheet, balance: Worksheet, payments: Worksheet): BalanceSnapshot {
  requireSource(partners.name === "Partners" && balance.name === "Balance 26" && payments.name === "Par - payments", "Wrong partner workbook tabs");
  const year = numberAt(payments.getCell("A1"));
  const top = rowWith(partners, 14, "Ali");
  const field = (offset: number, col = 14) => partners.getCell(top + offset, col);
  requireSource(label(field(1)) === "Balance" && label(field(5)) === "Rest" && label(field(8)).toLowerCase() === "total"
    && field(1).border?.left?.style === "thick" && field(1, 19).border?.right?.style === "thick"
    && field(8, 15).border?.bottom?.style === "thick", "Bordered Ali balance table changed");
  const coverage = label(field(3)), openingPeriod = label(field(2));
  const cryptoDate = /^Crypto\s+(\d{1,2})\s+([a-z]+)$/i.exec(label(field(4)));
  requireSource(year === 2026 && coverage.startsWith(String(year)) && /^\d{4}-\d{4}$/.test(openingPeriod) && cryptoDate, "Unrecognized balance coverage");
  const day = Number(cryptoDate[1]), month = monthNumber(cryptoDate[2]);
  const cutoff = new Date(Date.UTC(year, month - 1, day));
  requireSource(month && cutoff.getUTCDate() === day, "Invalid crypto valuation date");
  const summary = rowWith(balance, 32, "Total Payable balance " + year);
  requireSource(label(balance.getCell(summary, 30)) === "Remaining Salaries " + year && label(balance.getCell(summary, 31)) === "Remaining Dis " + year, "Balance 26 columns changed");
  const statements = partnerNames.map(name => {
    const col = [16,17,18,19].find(c => label(field(1, c)) === name);
    const row = rowWith(balance, 28, name, summary + 1);
    requireSource(col !== undefined && row <= summary + 4, "Missing partner in balance tables");
    const opening = numberAt(field(2,col)), movement = numberAt(field(3,col)), crypto = numberAt(field(4,col)), owed = numberAt(field(5,col));
    const salaryRemaining = numberAt(balance.getCell(row,30)), distributionRemaining = numberAt(balance.getCell(row,31));
    reconcile(salaryRemaining + distributionRemaining, numberAt(balance.getCell(row,32)), name + " net movement");
    reconcile(numberAt(balance.getCell(row,32)), movement, name + " Balance 26");
    reconcile(opening + movement + crypto, owed, name + " amount owed");
    return { name, opening, movement, crypto, owed, salaryRemaining, distributionRemaining, ...readPayments(payments, name, year) };
  });
  const total = numberAt(field(8,15));
  reconcile(statements.reduce((s,p) => s + p.owed, 0), total, "Ali total");
  reconcile(statements.reduce((s,p) => s + p.crypto, 0), numberAt(field(4,15)), "Crypto allocation");
  return { asOf: cutoff.toISOString().slice(0,10), coverage, openingPeriod, total, partners: statements };
}
