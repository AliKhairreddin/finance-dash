import type { Invoice, PaymentAllocation } from "./types";
export type MeritBank = {
  source: string;
  accountName: string;
  currency: string;
  bankId: string;
  iban: string;
};
export type ReceiptInput = {
  invoice: Invoice;
  payment: PaymentAllocation;
  preceding: PaymentAllocation[];
  expected: number;
  code: string;
};
export function receiptInput(
  invoices: Invoice[],
  payments: PaymentAllocation[],
  allocationId: string,
): ReceiptInput {
  const payment = payments.find((a) => a.id === allocationId);
  const invoice = invoices.find((i) => i.id === payment?.invoiceId);
  if (
    !payment ||
    !invoice ||
    !invoice.externalId ||
    invoice.documentType !== "sales_invoice" ||
    !["open", "paid"].includes(invoice.status) ||
    invoice.meritReplacementId ||
    !invoice.invoiceNumber ||
    !invoice.customerName
  )
    throw Error("Select an issued Merit invoice.");
  const allocations = payments
    .filter((a) => a.invoiceId === invoice.id)
    .sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
  const preceding = allocations.slice(0, allocations.indexOf(payment));
  if (
    allocations.some(
      (a) =>
        a.currency !== invoice.currency ||
        !Number.isFinite(a.amount) ||
        a.amount <= 0 ||
        a.settlementAdjustment ||
        Math.round(a.amount * 100) / 100 !== a.amount,
    ) ||
    !/^\d{4}-\d{2}-\d{2}/.test(payment.paidAt)
  )
    throw Error("Review fees, dates and currency before posting in Merit.");
  const expected = preceding.reduce(
    (s, a) => s + Math.round(a.amount * 100),
    0,
  );
  if (
    expected + Math.round(payment.amount * 100) >
    Math.round(invoice.amount * 100)
  )
    throw Error("Payment exceeds invoice total.");
  const code = JSON.stringify([
    invoice.externalId,
    invoice.invoiceNumber,
    invoice.customerName,
    invoice.amount,
    invoice.currency,
    payment.id,
    payment.amount,
    payment.paidAt,
    payment.source,
    payment.accountName,
    payment.transactionId,
    expected,
  ]);
  return { invoice, payment, preceding, expected, code };
}
export function bankForReceipt(
  { payment: p }: ReceiptInput,
  banks: MeritBank[],
) {
  const choices = banks.filter(
    (b) =>
      b.source === p.source &&
      b.currency === p.currency &&
      b.accountName === (p.accountName ?? "") &&
      b.bankId &&
      b.iban,
  );
  if (choices.length !== 1)
    throw Error(
      "Map one Merit bank account for this payment source, account and currency.",
    );
  return choices[0];
}
export function meritReceiptPayload(
  input: ReceiptInput,
  bank: MeritBank,
  ref: string,
) {
  const { invoice: i, payment: p } = input;
  return {
    BankId: bank.bankId,
    IBAN: bank.iban,
    InvoiceNo: i.invoiceNumber,
    CustomerName: i.customerName,
    PaymentDate: p.paidAt.slice(0, 10).replaceAll("-", ""),
    CurrencyCode: p.currency,
    Amount: p.amount,
    RefNo: ref,
  };
}
type Detail = {
  Header: {
    SIHId: string;
    InvoiceNo: string;
    TotalSum: number;
    PaidAmount: number;
    CurrencyCode: string;
    CustomerName: string;
    Paid: boolean;
  };
  Payments: { PaymentId: string; Amount: number; PaymDate: string }[];
};
function sameReceipt(
  row: Detail["Payments"][number],
  payment: PaymentAllocation,
) {
  const date = String(row.PaymDate ?? "").match(
    /^(\d{4})-?(\d{2})-?(\d{2})(?:$|T| )/,
  );
  return (
    !!date &&
    date.slice(1).join("-") === payment.paidAt.slice(0, 10) &&
    row.Amount === payment.amount
  );
}
export function inspectRemote(
  input: ReceiptInput,
  detail: Detail,
  priorIds: string[],
  verify: boolean,
) {
  const { invoice: i, payment: p, expected } = input;
  const head = detail?.Header,
    rows = detail?.Payments;
  if (
    !head ||
    head.SIHId !== i.externalId ||
    head.InvoiceNo !== i.invoiceNumber ||
    head.CurrencyCode !== i.currency ||
    head.CustomerName !== i.customerName ||
    head.TotalSum !== i.amount ||
    !Array.isArray(rows) ||
    priorIds.length !== input.preceding.length ||
    new Set(priorIds).size !== priorIds.length ||
    !priorIds.every((id, k) =>
      rows.some(
        (row) => row.PaymentId === id && sameReceipt(row, input.preceding[k]),
      ),
    )
  )
    throw Error(
      "Verify invoice identity, currency and previous payments in Merit.",
    );
  const cents = expected + (verify ? Math.round(p.amount * 100) : 0);
  if (
    head.PaidAmount !== cents / 100 ||
    head.Paid !== (head.TotalSum === cents / 100) ||
    rows.length !== priorIds.length + Number(verify)
  )
    throw Error("Merit payment history differs. Review before retrying.");
  if (verify) {
    const added = rows.find((row) => !priorIds.includes(row.PaymentId));
    if (!added?.PaymentId || !sameReceipt(added, p))
      throw Error("Check the new payment in Merit.");
    return added.PaymentId;
  }
}
