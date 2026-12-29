import test from "node:test";
import assert from "node:assert/strict";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { coreProjects, sharesFor, type Entry } from "../shared/financeClose";
const serviceToken = "local-fixture";
process.env.CONVEX_SERVICE_TOKEN = serviceToken;
function fixture() {
  const db = convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/financeBook.ts": () => import("../convex/financeBook"),
  });
  return {
    db,
    post: (item: Entry, version = 0, financeOnly = false) =>
      db.mutation(api.financeBook.write, {
        serviceToken,
        by: "Operator",
        financeOnly,
        id: "record-1",
        version,
        item,
      }),
    list: (financeOnly = false) => db.query(api.financeBook.list, { serviceToken, cursor: null, financeOnly }),
  };
}
const pay: Entry = {
  kind: "payment",
  date: "2024-02-01",
  currency: "EUR",
  rate: 1.12,
  amount: 200,
  note: "",
  recipient: "Example",
  purpose: "Salary",
  who: "Ben",
  method: "Trust",
};
test("Finance records enforce roles, deduplication, optimistic revisions and payment FX lock", async () => {
  const { post, list, db } = fixture();
  await assert.rejects(
    db.query(api.financeBook.list, { serviceToken: "", financeOnly: false, cursor: null }),
    /Unauthorized/,
  );
  await assert.rejects(post(pay, 0, true), /Administrator/);
  await post(pay);
  await assert.rejects(post(pay), /changed/);
  await assert.rejects(post({ ...pay, rate: 1.5 }, 1), /locked/);
  await post({ ...pay, note: "verified" }, 1);
  assert.equal((await list(true)).rows.length, 0);
  assert.equal((await list()).rows.length, 1);
  assert.equal((await db.run((ctx) => ctx.db.query("financeHistory").collect())).length, 2);
});
test("Scheduled weeks are immutable, cannot be posted from a browser and survive retries", async () => {
  const { db, post, list } = fixture();
  const item: Entry = {
    kind: "week",
    team: "Cognitive",
    date: "2026-12-21",
    lines: [{ agency: "Sample", spend: 20, commission: 3 }],
    note: "",
  };
  await assert.rejects(post(item), /Scheduled/);
  assert.equal(await db.mutation(api.financeBook.snapshot, { serviceToken, item }), true);
  assert.equal(await db.mutation(api.financeBook.snapshot, { serviceToken, item: { ...item, lines: [] } }), false);
  assert.deepEqual((await list()).rows[0].item, item);
});
test("An approved close locks service month, rates and partner rules", async () => {
  const { post } = fixture();
  const date = "2024-01-31";
  const month: Entry = {
    kind: "month",
    status: "approved",
    date,
    note: "",
    rate: 1.1,
    cpPct: 25,
    salaryEUR: 10000,
    projects: coreProjects.map((project) => ({
      project,
      mode: "net",
      revenue: 0,
      spend: 0,
      fees: 0,
      expenses: 0,
      net: project === "Wagner" ? 100 : 0,
      note: "",
    })),
    splits: coreProjects.map((project) => ({ project, shares: sharesFor(project, date, []) })),
  };
  await post({ ...month, status: "draft" }, 0, true);
  await assert.rejects(post(month, 1, true), /Administrator/);
  await assert.rejects(post({ ...month, splits: [] }, 1), /rules/);
  await post(month, 1);
  await assert.rejects(post({ ...month, status: "draft" }, 2), /locked/);
  await assert.rejects(
    post({
      kind: "expense",
      transactionId: "tx",
      project: "Wagner",
      category: "Payroll",
      entity: "Example",
      note: "",
      date,
      usd: 10,
    }),
    /open service/,
  );
});
import { beirutDay, keyOf } from "../shared/financeClose";
import { internal } from "../convex/_generated/api";
async function setup() {
  const f = fixture(),
    now = new Date().toISOString();
  const stateId = await f.db.run((ctx) =>
    ctx.db.insert("dashboardState", {
      key: "default",
      providers: [
        { id: "p", name: "Kissterra", type: "client", aliases: [], tags: [], source: "merit", createdAt: now },
      ],
      invoices: [
        {
          id: "i",
          invoiceNumber: beirutDay().slice(0, 4) + "/0001",
          documentType: "sales_invoice",
          origin: "merit",
          customerName: "Other",
          amount: 123,
          currency: "USD",
          status: "open",
          meritDeliveryStatus: "saved",
          issueDate: beirutDay(),
          dueDate: beirutDay(),
          source: "merit",
          description: "Fixture",
          revenueRunIds: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      expenses: [],
      manualReceivables: [],
      teams: [{ id: "t", name: "Cognitive", createdAt: now }],
      transactionCategoryRules: [],
      revenuePartners: [],
      wiseCardHolderTeamAssignments: [],
      wiseStatementImports: [],
      revenueRuns: [],
      revenueAccruals: [],
      paymentAllocations: [],
      holdings: [],
      fxRates: [],
      automationRuns: [],
      profitDistributionAdjustments: [],
      updatedAt: now,
    }),
  );
  return { ...f, stateId };
}
test("The weekly draft combines multiple accounts once, without sending or creating a payment", async () => {
  const { db, post, stateId } = await setup();
  const earning: Entry = {
    kind: "earning",
    date: "2024-01-01",
    partner: "Kissterra",
    payer: "Kissterra",
    source: "Partner",
    account: "A",
    team: "Cognitive",
    cycle: "weekly",
    leads: 50,
    clicks: 12,
    fee: 2,
    due: "",
    note: "",
  };
  const second = { ...earning, account: "B", team: "Wagner" };
  await assert.rejects(post({ ...earning, partner: "LeadPier", account: "OLM" }), /monthly billing/);
  await post(earning);
  await post(second);
  const draft = () =>
    db.mutation(api.financeBook.weeklyDraft, {
      serviceToken,
      providerId: "p",
      lines: [earning, second].map((e) => ({ key: keyOf(e, ""), version: 1 })),
    });
  await draft();
  await assert.rejects(draft(), /already invoiced/);
  await assert.rejects(post({ ...earning, clicks: 122 }, 1), /linked invoice/);
  const state = await db.run((ctx) => ctx.db.get(stateId));
  assert.equal(state?.invoices.length, 2);
  assert.equal(state?.invoices[0].status, "draft");
  assert.equal(state?.invoices[0].amount, 120);
  assert.equal(state?.invoices[0].manualLines?.length, 2);
  assert.equal(state?.paymentAllocations.length, 0);
});
test("Matching requires a unique active posted debit in the bill currency. Replays preserve the first settlement", async () => {
  const { db, stateId } = await setup(),
    now = new Date().toISOString();
  const { id, tid } = await db.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["sample"]));
    const id = await ctx.db.insert("financialDocuments", {
      storageId,
      kind: "expense",
      contentHash: "hash",
      intakeKey: "test",
      fileName: "test.pdf",
      contentType: "application/pdf",
      size: 6,
      source: "upload",
      sourceContext: "",
      status: "matched",
      entity: "dn",
      month: "2024-01",
      transactionId: "tx",
      expenseId: "test",
      createdAt: now,
      updatedAt: now,
      attempts: 0,
    });
    await ctx.db.patch(stateId, {
      expenses: [
        {
          id: "test",
          transactionId: "tx",
          recordNumber: "1",
          entity: "dn",
          supplierName: "Sample",
          recordType: "supplier_bill",
          paymentStatus: "unpaid",
          grossAmount: 10,
          currency: "USD",
          netAmount: 10,
          vatAmount: 0,
          issueDate: "2024-01-01",
          category: "Ads",
          vatTreatment: "not_applicable",
          businessPurpose: "",
          description: "",
          documents: [
            {
              id: "doc",
              storageId,
              fileName: "test.pdf",
              contentType: "application/pdf",
              kind: "vendor_receipt",
              size: 6,
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ],
    });
    const tid = await ctx.db.insert("bankTransactions", {
      id: "tx",
      source: "wise",
      connectionKey: "wise",
      identityVersion: 2,
      syncedAt: now,
      accountName: "Cash",
      date: "2024-01-03",
      currency: "EUR",
      amount: 10,
      description: "Test",
      counterparty: "Sample",
      rawName: "Sample",
      category: "Ads",
      direction: "out",
      status: "posted",
    });
    await ctx.db.insert("bankConnectionBindings", { source: "wise", connectionKey: "wise", boundAt: now });
    return { id, tid };
  });
  const match = () => db.mutation(internal.financeBook.settleMatched, { id });
  const bill = async () => (await db.run((ctx) => ctx.db.get(stateId)))!.expenses[0];
  await match();
  assert.equal((await bill()).paymentStatus, "unpaid");
  await db.run((ctx) => ctx.db.patch(tid, { currency: "USD" }));
  await match();
  const result = await bill();
  assert.equal(result.paymentStatus, "paid");
  await match();
  assert.deepEqual(await bill(), result);
});
import { receiptException } from "../convex/queueActions";
test("Finance review shows a single invoice mismatch from $100. Smaller unknown gaps stay open quietly.", async () => {
  const { db, stateId } = await setup();
  const state = (await db.run((ctx) => ctx.db.get(stateId)))!;
  const tx = {
    id: "t",
    date: beirutDay(),
    source: "revolut",
    currency: "USD",
    status: "posted",
    direction: "in",
    description: state.invoices[0].invoiceNumber,
    counterparty: "Other",
    rawName: "Other",
  };
  const inspect = (amount: number) => receiptException({ ...tx, amount } as never, state);
  assert.equal(inspect(222.99), undefined);
  assert.equal(inspect(23)?.status, "Short payment");
  assert.equal(inspect(223)?.status, "Possible overpayment");
  state.invoices[0].status = "paid";
  assert.equal(inspect(223), undefined);
});
