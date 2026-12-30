import { advance, cents, dollars, validDay } from "./financeClose";
import { invoiceOutstanding } from "./income";
import { expensePayables } from "./expenses";
import type {
  Invoice,
  PaymentAllocation,
  LedgerItem,
  ExpenseRecord,
} from "./types";
import type { WagnerSpendResponse } from "./wagnerSpend";

export function coveredWagnerWeek(
  agencies: WagnerSpendResponse,
  days: WagnerSpendResponse,
) {
  if (
    days.groupBy !== "date" ||
    days.fromDate !== agencies.fromDate ||
    days.toDate !== agencies.toDate ||
    days.currency !== "USD" ||
    !days.dataThrough ||
    days.dataThrough < days.toDate ||
    advance(days.fromDate, 6) !== days.toDate ||
    days.rows.length !== 7 ||
    days.rows.some(
      (r) => !validDay(r.key) || r.key < days.fromDate || r.key > days.toDate,
    ) ||
    new Set(days.rows.map((r) => r.key)).size !== 7
  )
    return false;
  return (["spend", "commission"] as const).every(
    (k) =>
      cents(days.totals[k]) === cents(agencies.totals[k]) &&
      cents(days.rows.reduce((s, r) => s + r[k], 0)) ===
        cents(agencies.totals[k]),
  );
}
export function lockLedger(state: {
  invoices: Invoice[];
  paymentAllocations: PaymentAllocation[];
  manualReceivables: LedgerItem[];
  expenses: ExpenseRecord[];
}) {
  const receivables = state.invoices.flatMap((i) => {
    if (i.status !== "open" || i.documentType !== "sales_invoice") return [];
    const amount = invoiceOutstanding(i, state.paymentAllocations);
    return amount > 0
      ? [
          {
            id: "ar-" + i.id,
            name: i.customerName,
            amount,
            currency: i.currency,
            notes: i.invoiceNumber,
            dueDate: i.dueDate,
          },
        ]
      : [];
  });
  for (const r of state.manualReceivables)
    receivables.push({
      id: "ar-" + r.id,
      name: r.name,
      amount: r.balance,
      currency: r.currency,
      notes: r.notes ?? "",
      dueDate: r.dueDate ?? "",
    });
  const payables = expensePayables(state.expenses).map((e) => ({
    id: "ap-" + e.id,
    name: e.supplier,
    amount: e.balance,
    currency: e.currency,
    notes: e.category,
  }));
  return { receivables, payables };
}
export function summarizeBills(bills: ExpenseRecord[]) {
  const counts = new Map<string, number>();
  for (const b of bills)
    if (b.transactionId)
      counts.set(b.transactionId, (counts.get(b.transactionId) ?? 0) + 1);
  return bills
    .filter((b) => b.paymentStatus === "unpaid" && b.transactionId)
    .map((b) => ({
      ...b,
      reason:
        counts.get(b.transactionId!)! > 1
          ? "Shared debit"
          : !b.documents.length
            ? "Missing document"
            : "Verify debit",
    }));
}
export function teamSourceStatus(start: string, saved: string[]) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = advance(start, i);
    return { date, present: saved.includes(date) };
  });
}
export function datedProjectTotals(
  start: string,
  end: string,
  items: { from: string; to: string; amount: number }[],
) {
  const included = items.filter((i) => i.from >= start && i.to <= end);
  const boundary = items.filter(
    (i) => i.from <= end && i.to >= start && !included.includes(i),
  );
  return {
    value: dollars(included.reduce((s, i) => s + i.amount, 0)),
    boundary,
  };
}
