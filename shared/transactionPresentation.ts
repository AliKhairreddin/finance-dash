import type { Transaction } from "./types";
import { transactionBusinessCategory } from "./categories";

export function isInternalTransferTransaction(transaction: Transaction): boolean {
  const category = transactionBusinessCategory(transaction.category);
  return category === "Internal transfer" || category === "Currency conversion";
}

export function isNonOperatingMovementTransaction(transaction: Transaction): boolean {
  if (transaction.status === "voided") return true;
  const category = transactionBusinessCategory(transaction.category);
  return isInternalTransferTransaction(transaction) || category === "Capital movement" || category === "Intercompany transfer";
}

export function isSlashDailyCardPayment(transaction: Transaction): boolean {
  return transaction.source === "slash"
    && /daily credit card payment|payment from platinum account/i.test(
      `${transaction.counterparty} ${transaction.description}`
    );
}

export function isCardMovement(tx: Transaction) {
  return Boolean(tx.cardId?.trim() || tx.cardLastFour?.trim() || tx.cardHolderName?.trim()
    || isSlashDailyCardPayment(tx) || (tx.source === "amex" && tx.direction === "out")
    || /^(card[_ -]?(purchase|payment|refund|transaction|authorization)|authorization)$/i.test(tx.flex?.type ?? "")
    || /^(?:debit |credit |virtual )?card (?:purchase|payment|refund|transaction)\b/i.test(tx.description.trim()));
}

export function transactionCounterpartyLabel(transaction: Transaction): string {
  return isSlashDailyCardPayment(transaction)
    ? "Slash card payment"
    : transaction.merchantName ?? transaction.counterparty;
}

export function transactionDescriptionLabel(transaction: Transaction): string {
  const descriptions: string[] = [];
  const seen = new Set<string>();

  for (const value of [transaction.rawName, transaction.counterparty, transaction.description]) {
    const description = value.trim();
    const key = description.toLowerCase().replace(/\s+/g, " ");
    if (!description || seen.has(key)) continue;
    seen.add(key);
    descriptions.push(description);
  }

  return descriptions.join(" · ");
}

export function transactionMovementLabel(transaction: Transaction): string {
  if (transaction.status === "voided") return "Voided";
  if (transaction.source !== "slash") return transaction.direction === "in" ? "In" : "Out";

  if (isSlashDailyCardPayment(transaction)) {
    if (transaction.slashAccountSubtype === "credit") {
      return transaction.direction === "in" ? "Card paid" : "Payment reversed";
    }
    return transaction.direction === "out" ? "Cash sent" : "Cash returned";
  }

  if (transaction.slashAccountSubtype === "credit") {
    return transaction.direction === "out" ? "Card spend" : "Card credit";
  }
  return transaction.direction === "in" ? "Cash in" : "Cash out";
}
