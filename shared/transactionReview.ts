import { bankWalletOptions } from "./banks";
import type { DashboardSnapshot, TransactionReviewBootstrap } from "./types";

export function transactionReviewBootstrap(snapshot: DashboardSnapshot): TransactionReviewBootstrap {
  return {
    accounts: bankWalletOptions(snapshot.accounts.filter(account => account.revolutEntity !== "lmd")),
    companies: snapshot.providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      type: provider.type,
      tags: provider.tags
    })),
    teams: snapshot.teams.map((team) => ({ ...team })),
    categories: snapshot.transactionCategories.map((category) => ({ ...category }))
  };
}
