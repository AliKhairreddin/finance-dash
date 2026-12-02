import { bankLegalEntities } from "./bankLegalEntities";
import { revolutLabel } from "./revolutBalances";
import { wiseEntities, wiseEntityFromAccountName } from "./wiseEntities";
import type { AccountBalance, DataSource, Transaction } from "./types";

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

type BankOwnerFields = Pick<Transaction, "source" | "revolutEntity" | "wiseEntity" | "mercuryEntity" | "slashEntity" | "accountId">;

function bankCompany(row: BankOwnerFields) {
  switch (row.source) {
    case "wise": return wiseEntities.find(entity => entity.id === row.wiseEntity) ?? unverifiedEntity;
    case "revolut": return wiseEntities.find(entity => entity.id === row.revolutEntity) ?? unverifiedEntity;
    case "slash":
    case "mercury":
    case "flex": {
      const id = row.source === "slash" ? row.slashEntity : row.source === "mercury" ? row.mercuryEntity : "mojo";
      return legalEntityLabels.find(entity => entity.id === id) ?? unverifiedEntity;
    }
  }
}

type WalletAccount = BankOwnerFields & Pick<AccountBalance, "id" | "name"> & { currency?: string };

function walletLabel(account: WalletAccount) {
  const bank = bankSourceLabel(account.source);
  const company = bankCompany(account);
  const prefix = company ? `${bank} ${company.shortLabel}` : bank;
  let wallet = account.name.trim();
  if (account.source === "revolut" && account.revolutEntity) {
    const storedPrefix = revolutLabel(account.revolutEntity) + " · ";
    if (wallet.startsWith(storedPrefix)) wallet = wallet.slice(storedPrefix.length);
  } else if (account.source === "wise") {
    const [profile, ...parts] = wallet.split(" · ");
    if (parts.length && account.wiseEntity && wiseEntityFromAccountName(profile) === account.wiseEntity) wallet = parts.join(" · ");
    wallet = wallet.replace(/^Wise (?=[A-Z]{3}$)/, "");
  } else if (account.source === "amex") {
    wallet = wallet.replace(/^Amex(?:\s+·)?(?:\s+|$)/i, "");
  } else if (company && wallet.startsWith(company.label + " · ")) {
    wallet = wallet.slice(company.label.length + 3);
  }
  return wallet ? `${prefix} · ${wallet}` : prefix;
}

export function bankWalletOptions(accounts: readonly WalletAccount[]) {
  const unique = new Map(accounts.map(account => [account.id, account]));
  const options = [...unique.values()].flatMap(account => isBankSource(account.source)
    ? [{ id: account.id, source: account.source, name: walletLabel(account), currency: account.currency }]
    : []);
  const counts = new Map<string, number>();
  for (const option of options) counts.set(option.name, (counts.get(option.name) ?? 0) + 1);
  return options.map(({ id, source, name, currency }) => ({
    id, source, name: counts.get(name)! > 1 && currency ? `${name} · ${currency}` : name
  })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function transactionSourceEntity(row: Transaction) {
  if (row.source !== "amex") return bankCompany(row);
  const account = row.accountName.trim();
  return account && account.toLowerCase() !== "amex"
    ? { id: "account", label: account, shortLabel: account.replace(/^Amex\s+(?=•)/i, "") }
    : unverifiedEntity;
}

export function transactionSourceLabel(row: Transaction): string {
  return [bankSourceLabel(row.source), transactionSourceEntity(row)?.shortLabel].filter(Boolean).join(" ");
}

type AmexFilterAccount = Pick<AccountBalance, "source" | "id" | "name" | "currency">;
export interface BankSourceOption { bank: BankSource; value: string; label: string }

const companiesByBank = {
  wise: [...wiseEntities, unverifiedEntity],
  revolut: [...wiseEntities, unverifiedEntity],
  slash: [...legalEntityLabels, unverifiedEntity],
  mercury: [...legalEntityLabels, unverifiedEntity],
  flex: legalEntityLabels.filter(entity => entity.id === "mojo"),
  amex: []
};

export function bankSourceOptions(accounts: readonly AmexFilterAccount[]): BankSourceOption[] {
  const amex = new Map(accounts.filter(account => account.source === "amex").map(account => [account.id, account]));
  return bankSources.flatMap(bank => {
    const children = bank.id === "amex"
      ? [...amex.values()].map(account => ({
          id: encodeURIComponent(account.id),
          shortLabel: [account.name.replace(/^Amex(?:\s+|$)/i, ""), account.currency].filter(Boolean).join(" ")
        }))
      : companiesByBank[bank.id];
    return [
      { bank: bank.id, value: bank.id, label: bank.label },
      ...children.map(child => ({ bank: bank.id, value: `${bank.id}:${child.id}`, label: `${bank.label} · ${child.shortLabel}` }))
    ];
  });
}

const companyOptions = new Set(bankSourceOptions([]).map(option => option.value));

function validBankChoice(value: string): boolean {
  if (companyOptions.has(value)) return true;
  if (!value.startsWith("amex:") || value.length <= 5 || value.length > 2400) return false;
  const id = value.slice(5);
  try {
    return encodeURIComponent(decodeURIComponent(id)) === id;
  } catch {
    return false;
  }
}

export function isBankSourceFilter(value: string): boolean {
  return value === "all" || value.split(",").every(validBankChoice);
}

export function selectedBankChoices(value: string): string[] {
  if (!isBankSourceFilter(value)) throw new Error("Transaction source is invalid");
  const choices = new Set(value === "all" ? [] : value.split(","));
  return [...choices].filter(choice => !choice.includes(":") || !choices.has(choice.split(":")[0]));
}

export function selectedBankSources(value: string): BankSource[] {
  const selected = new Set(selectedBankChoices(value).map(choice => choice.split(":")[0]));
  return bankSources.filter(source => selected.has(source.id)).map(source => source.id);
}

export function bankSourceMatches(filter: string, source: DataSource): boolean {
  return filter === "all" || filter.split(",").some(choice => choice.split(":")[0] === source);
}

export function toggleBankChoice(current: readonly string[], value: string): string {
  if (current.includes(value)) return current.filter(choice => choice !== value).join(",") || "all";
  const bank = value.split(":")[0];
  const retained = current.filter(choice => value === bank ? !choice.startsWith(bank + ":") : choice !== bank);
  return [...retained, value].join(",");
}

export function matchesBankChoices(choices: ReadonlySet<string>, row: BankOwnerFields): boolean {
  if (choices.size === 0 || choices.has(row.source)) return true;
  const owner = row.source === "amex" ? row.accountId && encodeURIComponent(row.accountId) : bankCompany(row)?.id;
  return Boolean(owner && choices.has(`${row.source}:${owner}`));
}
