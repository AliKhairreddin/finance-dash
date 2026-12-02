import { bankSourceLabel, transactionSourceEntity } from "../../../shared/banks";
import type { Transaction } from "../../../shared/types";

export function TransactionSourceBadge({ transaction, showBank = false }: { transaction: Transaction; showBank?: boolean }) {
  const entity = transactionSourceEntity(transaction);
  const owner = entity && (
    <span className={`bank-entity-badge entity-${entity.id}`} title={entity.label}>{entity.shortLabel}</span>
  );
  if (!showBank) return owner ?? null;
  return (
    <div className="bank-source-labels">
      <span className={`bank-source-badge source-${transaction.source}`}>{bankSourceLabel(transaction.source)}</span>
      {owner}
    </div>
  );
}
