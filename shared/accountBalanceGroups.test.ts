import assert from "node:assert/strict";
import test from "node:test";
import { accountBalanceGroups, accountBalanceRow, companyBalanceCards, pendingBalanceCompanies, slashVirtualBalanceRows } from "./accountBalanceGroups";
import { ownerBankBalances } from "./ownerBankBalances";
import type { AccountBalance } from "./types";

function account(id: string, source: AccountBalance["source"], balance: number, fields: Partial<AccountBalance>): AccountBalance {
  return { id, name: id, source, currency: "USD", status: "live", updatedAt: "2026-12-02", balance, ...fields };
}

test("bank and company cards include zero accounts and keep credit out of company cash", () => {
  const accounts = [
    account("checking", "mercury", 0, { mercuryEntity: "coveragebird", name: "CoverageBird LLC · Checking" }),
    account("business", "mercury", 50, { mercuryEntity: "coveragepro" }),
    account("cash", "slash", 0, { slashEntity: "coveragepro", slashAccountSubtype: "cash" }),
    account("credit", "slash", 250, { slashEntity: "coveragepro", slashAccountSubtype: "credit" }),
    account("savings", "slash", 20, { slashEntity: "mojo", slashAccountSubtype: "cash" }),
    account("main", "revolut", 10, { revolutEntity: "dn" }),
    account("wallet", "revolut", 1, { revolutEntity: "dn", currency: "BTC" }),
    account("retired", "wise", 123, { wiseEntity: "dn" })
  ];
  const cards = new Map(companyBalanceCards(accountBalanceGroups(accounts, [])));
  assert.deepEqual(cards.get("Slash · CoveragePro LLC")?.map(g => [g.kind, g.totalUsd]), [["Cash", 0], ["Available credit", 250]]);
  assert.equal(cards.get("Slash · Mojo Labs LLC")?.[0].totalUsd, 20);
  assert.equal(cards.get("Mercury · CoveragePro LLC")?.[0].totalUsd, 50);
  assert.equal(cards.get("Mercury · CoverageBird LLC")?.[0].totalUsd, 0);
  assert.deepEqual(cards.get("Revolut · Digital Nudge")?.[1].excludedCurrencies, ["BTC"]);
  assert.equal(cards.size, 5);
  assert.equal(accountBalanceRow(accounts[0]).name, "Checking");
  assert.equal(accountBalanceRow(accounts[0]).company, "CoverageBird LLC");
  const expectedPending = ["Revolut · Love Me Do", "Slash · CoverageBird LLC", "Mercury · Mojo Labs LLC"];
  assert.deepEqual(pendingBalanceCompanies(accounts, ["revolut", "slash", "mercury"]), expectedPending);
  const owner = ownerBankBalances(accounts, [], ["revolut", "slash", "mercury"]);
  assert.equal(owner.groups.find(g => g.name === "Mercury · CoverageBird LLC")?.accounts[0].balance, 0);
  assert.deepEqual(owner.pending, expectedPending);
  assert.equal(owner.cashUsd, 80);
  assert.equal(owner.partial, true);
});

test("virtual accounts shared by cash and credit parents appear once, separately from their parents' totals", () => {
  const virtual = { id: "v", name: "Payroll", accountId: "parent", accountType: "primary" as const, balance: 25 };
  const cash = account("cash", "slash", 25, { slashEntity: "mojo", slashAccountSubtype: "cash",
    slashVirtualAccounts: [virtual, { ...virtual, id: "closed", closedAt: "2026-12-01" }] });
  const credit = account("credit", "slash", 0, { slashEntity: "mojo", slashAccountSubtype: "credit", slashVirtualAccounts: [virtual] });
  const rows = slashVirtualBalanceRows([cash, credit]);
  assert.deepEqual(rows.map(r => [r.name, r.company, r.amount]), [["Payroll", "Mojo Labs LLC", 25]]);
  assert.equal(ownerBankBalances([cash, credit], [], []).cashUsd, 25);
  credit.slashVirtualAccounts = [{ ...virtual, balance: 50 }];
  assert.equal(slashVirtualBalanceRows([cash, credit])[0].amount, null);
  assert.equal(slashVirtualBalanceRows([account("only", "slash", 10, { slashVirtualAccounts: [{ ...virtual, balance: undefined }] })])[0].amount, null);
});
