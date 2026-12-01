import test from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { readPartnerBalances } from "./partnerBalanceWorkbook";

function workbook() {
  const book = new Excel.Workbook();
  const partners = book.addWorksheet("Partners"), balance = book.addWorksheet("Balance 26"), payments = book.addWorksheet("Par - payments");
  for (const [address, value] of Object.entries({ N24:"Ali", N25:"Balance", N26:"2024-2025", N27:"2026 Includes October profit and Nov expenses",
    N28:"Crypto 30 Nov", O28:120, N29:"Rest", N32:"total", O32:440 })) partners.getCell(address).value = value;
  partners.getCell("N25").border = { left: { style:"thick" } };
  partners.getCell("S25").border = { right: { style:"thick" } };
  partners.getCell("O32").border = { bottom: { style:"thick" } };
  balance.getCell("AF51").value = "Total Payable balance 2026";
  balance.getCell("AD51").value = "Remaining Salaries 2026";
  balance.getCell("AE51").value = "Remaining Dis 2026";
  payments.getCell("A1").value = 2026;
  ["Ishan","Ben","Sanjin","Amin"].forEach((name, i) => {
    [name,100,-20,30,110].forEach((v,j) => { partners.getCell(25+j,16+i).value = v; });
    [name,null,-30,10,-20].forEach((v,j) => { balance.getCell(52+i,28+j).value = v; });
    const col = ["Sanjin","Ben","Amin","Ishan"].indexOf(name)*4+1;
    for (const [r,v] of [[3,name],[31,"Total Distributions paid"],[35,name],[46,"Total Expenses"],[51,"Salaries"],[79,"Total Salaries paid"],[84,"Total "+name]] as const) payments.getCell(r,col).value = v;
    const euro = name === "Ben" || name === "Amin";
    for (const [start, subtotal, total] of [[3,19,31],[51,78,79]]) {
      payments.getCell(start+1,col).value = new Date("2026-01-03");
      payments.getCell(start+1,col+1).value = 100;
      payments.getCell(start+1,col+2).value = name + " company";
      payments.getCell(start+1,col+1).note = "Wire reference";
      if (euro) payments.getCell(subtotal,col+2).value = { formula:"SUM(A1:A2)", result:100 };
      payments.getCell(total,col+2).value = euro ? 110 : 100;
    }
    payments.getCell(36,col).value = "jan";
    payments.getCell(46,col+2).value = 0;
    payments.getCell(84,col+2).value = euro ? 220 : 200;
  });
  return { partners, balance, payments };
}

test("the bordered statement preserves native payments, missing amounts and both kinds of notes", () => {
  const {partners,balance,payments} = workbook();
  const report = readPartnerBalances(partners,balance,payments);
  assert.equal(report.asOf,"2026-11-30");
  assert.equal(report.total,440);
  assert.equal(report.partners.length,4);
  const amin = report.partners[0];
  assert.equal(amin.owed,110);
  assert.equal(amin.paid.Salary,110);
  assert.deepEqual(amin.payments.map(p => [p.kind,p.currency,p.amount,p.date,p.note]), [
    ["Distributions","EUR",100,"2026-01-03","Amin company\nWire reference"],
    ["Expenses","USD",null,"2026-01",""], ["Salary","EUR",100,"2026-01-03","Amin company\nWire reference"]
  ]);
});
test("a partial ledger, unbalanced total or different table cannot replace a verified statement", () => {
  const {partners,balance,payments} = workbook();
  payments.getCell("F52").value = null;
  assert.throws(() => readPartnerBalances(partners,balance,payments), /Ben Salary/);
  payments.getCell("F52").value = 100;
  balance.getCell("AD52").value = -10;
  assert.throws(() => readPartnerBalances(partners,balance,payments), /Ishan net movement/);
  balance.getCell("AD52").value = -30;
  partners.getCell("O32").value = 450;
  assert.throws(() => readPartnerBalances(partners,balance,payments), /Ali total/);
  partners.getCell("N25").border = {};
  assert.throws(() => readPartnerBalances(partners,balance,payments), /Bordered Ali/);
});
