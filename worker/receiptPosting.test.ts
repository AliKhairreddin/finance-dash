import { test } from "node:test";
import { strict as assert } from "node:assert";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { bankVersion, postReceipt } from "./receiptPosting";
import { receiptInput } from "../shared/meritReceipts";
import type { ConvexHttpClient } from "convex/browser";
import type { Invoice, PaymentAllocation } from "../shared/types";
const now = "2027-01-05T05:30:00Z";
const invoice: Invoice = {
  id: "invoice",
  documentType: "sales_invoice",
  origin: "manual",
  customerName: "Demo",
  amount: 100,
  currency: "USD",
  status: "open",
  meritStatus: "open",
  meritDeliveryStatus: "saved",
  invoiceNumber: "100",
  issueDate: "2027-01-01",
  dueDate: "2027-02-01",
  source: "manual",
  description: "Sample",
  createdAt: now,
  updatedAt: now,
  revenueRunIds: [],
  externalId: "ext",
};
const first: PaymentAllocation = {
  id: "a",
  invoiceId: "invoice",
  amount: 25,
  currency: "USD",
  source: "slash",
  mode: "manual",
  paidAt: now,
  createdAt: now,
};
const payments = [first, { ...first, id: "b", amount: 75 }];
const token = "simulation-only";
const bank = JSON.stringify([
  {
    bankId: "local",
    iban: "TEST1234",
    currency: "USD",
    source: "slash",
    accountName: "",
  },
]);
async function sample() {
  process.env.CONVEX_SERVICE_TOKEN = token;
  const mem = convexTest(schema, {
    "../convex/_generated/server.ts": () =>
      import("../convex/_generated/server"),
    "../convex/meritHistory.ts": () => import("../convex/meritHistory"),
    "../convex/dashboard.ts": () => import("../convex/dashboard"),
  });
  await mem.run(async (ctx) => {
    await ctx.db.insert("dashboardState", {
      key: "default",
      providers: [],
      invoices: [invoice],
      expenses: [],
      manualReceivables: [],
      teams: [],
      transactionCategoryRules: [],
      revenueRuns: [],
      revenuePartners: [],
      revenueAccruals: [],
      paymentAllocations: payments,
      holdings: [],
      fxRates: [],
      automationRuns: [],
      profitDistributionAdjustments: [],
      wiseCardHolderTeamAssignments: [],
      wiseStatementImports: [],
      updatedAt: now,
    });
  });
  const remote = {
    Header: {
      SIHId: "ext",
      InvoiceNo: "100",
      TotalSum: 100,
      PaidAmount: 0,
      CurrencyCode: "USD",
      CustomerName: "Demo",
      Paid: false,
    },
    Payments: [] as { PaymentId: string; Amount: number; PaymDate: string }[],
  };
  let sent = 0,
    lost = false;
  const version = await bankVersion(JSON.parse(bank)[0]);
  const run = (id: string, action = "post", mapping = bank) =>
    postReceipt(
      mem as unknown as ConvexHttpClient,
      token,
      "demo",
      new Request("http://mock", {
        method: "POST",
        body: JSON.stringify({
          action,
          mapping: version,
          allocationId: id,
          code: receiptInput([invoice], payments, id).code,
        }),
      }),
      mapping,
      async () => structuredClone(remote),
      async (data) => {
        const row = data as {
          Amount: number;
          InvoiceNo: string;
          PaymentDate: string;
        };
        assert.equal(row.PaymentDate, "20270105");
        assert.equal(row.InvoiceNo, "100");
        sent++;
        remote.Payments.push({
          PaymentId: "remote-" + id,
          Amount: row.Amount,
          PaymDate: row.PaymentDate,
        });
        remote.Header.PaidAmount += row.Amount;
        remote.Header.Paid = remote.Header.PaidAmount === 100;
        if (lost) throw Error("Interruption");
      },
    );
  return {
    run,
    remote,
    lose: () => {
      lost = true;
    },
    sent: () => sent,
  };
}
test("Merit receipts require exact identity and a unique bank, confirm partial payments once", async () => {
  const x = await sample();
  await assert.rejects(x.run("a", "post", "[]"));
  await assert.rejects(
    x.run("a", "post", bank.replace("TEST1234", "OTHER1234")),
    /mapping changed/,
  );
  x.remote.Header.CurrencyCode = "EUR";
  await assert.rejects(x.run("a"));
  x.remote.Header.CurrencyCode = "USD";
  await assert.rejects(x.run("b"));
  assert.equal(x.sent(), 0);
  await x.run("a");
  await x.run("a");
  assert.equal(x.sent(), 1);
  await x.run("b");
  assert.equal(x.sent(), 2);
  assert.equal(x.remote.Header.Paid, true);
});
test("Lost acknowledgement can only verify an existing payment, never resend", async () => {
  const x = await sample();
  x.lose();
  await assert.rejects(x.run("a"), /Interruption/);
  await x.run("a", "verify");
  await x.run("a");
  assert.equal(x.sent(), 1);
});
test("Parallel submissions reserve one intent", async () => {
  const x = await sample();
  await Promise.allSettled([x.run("a"), x.run("a")]);
  assert.equal(x.sent(), 1);
});

test("A payment for the same amount on another day cannot verify a lost acknowledgement", async () => {
  const x = await sample();
  x.lose();
  await assert.rejects(x.run("a"), /Interruption/);
  x.remote.Payments[0].PaymDate = "2027-01-04";
  await assert.rejects(x.run("a", "verify"), /Check the new payment/);
  x.remote.Payments[0].PaymDate = "2027-01-05T00:00:00";
  await x.run("a", "verify");
  assert.equal(x.sent(), 1);
});
