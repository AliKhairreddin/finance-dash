import type { AccountBalance, FxRate, IntegrationStatus } from "./types";
import { sumCurrencyTotals, convertCurrencyTotalsToUsd } from "./currencyTotals";
import { bankSourceLabel, isActiveBalanceSource } from "./banks";
import { bankLegalEntities } from "./bankLegalEntities";
import { isCashCurrency, revolutEntities, revolutLabel } from "./revolutBalances";
import { wiseEntityLabel } from "./wiseEntities";

type BalanceKind = "Cash" | "Crypto" | "Available credit" | "Card debt";

function accountCompany(account: AccountBalance) {
  if (account.source === "revolut" && account.revolutEntity) {
    return { id: account.revolutEntity, name: wiseEntityLabel(account.revolutEntity) };
  }
  const entity = account.source === "mercury" ? account.mercuryEntity
    : account.source === "slash" ? account.slashEntity
    : account.source === "flex" ? "mojo" : undefined;
  const legalEntity = bankLegalEntities.find(item => item.id === entity);
  return { id: legalEntity?.id, name: legalEntity?.legalName ?? "Company unverified" };
}

export function accountBalanceRow(account: AccountBalance) {
  const company = accountCompany(account).name;
  const prefix = account.source === "revolut" && account.revolutEntity ? revolutLabel(account.revolutEntity) : company;
  const name = account.name.startsWith(prefix + " · ") ? account.name.slice(prefix.length + 3) : account.name;
  return { id: account.id, name, title: account.name, source: bankSourceLabel(account.source), company, amount: account.balance, currency: account.currency };
}

export function slashVirtualBalanceRows(accounts: AccountBalance[]) {
  const rows = new Map<string, Omit<ReturnType<typeof accountBalanceRow>, "amount"> & { amount: number | null }>();
  for (const account of accounts) {
    if (account.source !== "slash") continue;
    for (const virtual of account.slashVirtualAccounts ?? []) {
      if (virtual.closedAt) continue;
      const company = accountCompany(account).name;
      const existing = rows.get(virtual.id);
      if (existing && (existing.company !== company || existing.amount !== virtual.balance)) {
        existing.amount = null;
      } else if (!existing) {
        rows.set(virtual.id, { id: virtual.id, name: virtual.name, title: virtual.name,
          company, source: "Slash", amount: virtual.balance ?? null, currency: "USD" });
      }
    }
  }
  return [...rows.values()];
}

function balanceKind(account: AccountBalance): BalanceKind {
  if (account.source === "revolut" && !isCashCurrency(account.currency)) return "Crypto";
  if (account.slashAccountSubtype === "credit") return "Available credit";
  if (account.flex?.type === "rewardCard" || account.source === "amex") return "Card debt";
  return "Cash";
}

export function accountBalanceGroups(accounts: AccountBalance[], rates: FxRate[]) {
  const groups = new Map<string, { id: string; name: string; companyLabel: string; kind: BalanceKind; accounts: AccountBalance[] }>();
  for (const account of accounts.filter(account => isActiveBalanceSource(account.source))) {
    const company = accountCompany(account);
    const companyLabel = bankSourceLabel(account.source) + " · " + company.name;
    const companyId = [account.source, company.id].filter(Boolean).join("-");
    const kind = balanceKind(account);
    const suffix = kind === "Crypto" ? "-crypto" : kind === "Cash" ? "" : "-credit";
    const id = companyId + suffix;
    const group = groups.get(id) ?? {
      id, companyLabel, kind, name: kind === "Cash" ? companyLabel : companyLabel + " · " + kind, accounts: []
    };
    group.accounts.push(account);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.companyLabel.localeCompare(b.companyLabel)
    || Number(b.kind === "Cash") - Number(a.kind === "Cash") || a.kind.localeCompare(b.kind)).map(group => {
    const native = sumCurrencyTotals(group.accounts, account => account.balance);
    return { ...group, native, ...convertCurrencyTotalsToUsd(native, rates) };
  });
}

export function companyBalanceCards(groups: ReturnType<typeof accountBalanceGroups>) {
  const cards = new Map<string, typeof groups>();
  for (const group of groups) {
    const card = cards.get(group.companyLabel) ?? [];
    card.push(group);
    cards.set(group.companyLabel, card);
  }
  return [...cards.entries()];
}

export function pendingBalanceCompanies(accounts: AccountBalance[], configured: readonly IntegrationStatus["id"][]) {
  const pending: string[] = [];
  if (configured.includes("revolut")) {
    for (const entity of revolutEntities) {
      if (!accounts.some(a => a.source === "revolut" && a.revolutEntity === entity)) pending.push("Revolut · " + wiseEntityLabel(entity));
    }
  }
  for (const source of ["slash", "mercury"] as const) {
    if (!configured.includes(source)) continue;
    for (const entity of bankLegalEntities) {
      if (!accounts.some(a => a.source === source && accountCompany(a).id === entity.id)) pending.push(bankSourceLabel(source) + " · " + entity.legalName);
    }
  }
  if (configured.includes("flex") && !accounts.some(a => a.source === "flex")) pending.push("Flex · Mojo Labs LLC");
  if (configured.includes("amex") && !accounts.some(a => a.source === "amex")) pending.push("Amex");
  return pending;
}
