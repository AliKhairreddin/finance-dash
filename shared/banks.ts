import { bankLegalEntities } from "./bankLegalEntities";
import { wiseEntities } from "./wiseEntities";
import type { DataSource, Transaction } from "./types";

export type BankSource = Extract<DataSource, "wise" | "revolut" | "slash" | "amex" | "mercury" | "flex">;

export const bankSources: Array<{ id: BankSource; label: string }> = [
  { id: "wise", label: "Wise" },
  { id: "revolut", label: "Revolut" },
  { id: "slash", label: "Slash" },
  { id: "amex", label: "Amex" },
  { id: "mercury", label: "Mercury" },
  { id: "flex", label: "Flex" }
];

const bankSourceIds = new Set<BankSource>(bankSources.map((source) => source.id));

export function isActiveBalanceSource(source: DataSource): boolean {
  return source !== "wise";
}

export function isBankSource(source: DataSource): source is BankSource {
  return bankSourceIds.has(source as BankSource);
}

export function bankSourceLabel(source: DataSource): string {
  return bankSources.find((item) => item.id === source)?.label ?? source.charAt(0).toUpperCase() + source.slice(1);
}

const legalEntityLabels = bankLegalEntities.map(({ id, legalName }) => ({ id, label: legalName, shortLabel: legalName }));
const unverifiedEntity = { id: "unverified", label: "Account ownership unverified", shortLabel: "Unverified" };

export function transactionSourceEntity(row: Transaction) {
  switch (row.source) {
    case "wise": return wiseEntities.find(entity => entity.id === row.wiseEntity) ?? unverifiedEntity;
    case "revolut": return wiseEntities.find(entity => entity.id === row.revolutEntity) ?? unverifiedEntity;
    case "slash":
    case "mercury":
    case "flex": {
      const id = row.source === "slash" ? row.slashEntity : row.source === "mercury" ? row.mercuryEntity : "mojo";
      return legalEntityLabels.find(entity => entity.id === id) ?? unverifiedEntity;
    }
    case "amex": {
      const account = row.accountName.trim();
      return account && account.toLowerCase() !== "amex"
        ? { id: "account", label: account, shortLabel: account.replace(/^Amex\s+(?=•)/i, "") }
        : unverifiedEntity;
    }
  }
}

export function transactionSourceLabel(row: Transaction): string {
  return [bankSourceLabel(row.source), transactionSourceEntity(row)?.shortLabel].filter(Boolean).join(" ");
}

export function isBankSourceFilter(value: string): boolean {
  return value === "all" || value.split(",").every(source => bankSourceIds.has(source as BankSource));
}

export function selectedBankSources(value: string): BankSource[] {
  if (!isBankSourceFilter(value)) throw new Error("Transaction source is invalid");
  return value === "all" ? [] : bankSources.filter(source => value.split(",").includes(source.id)).map(source => source.id);
}

export function bankSourceMatches(filter: string, source: DataSource): boolean {
  return filter === "all" || filter.split(",").includes(source);
}
