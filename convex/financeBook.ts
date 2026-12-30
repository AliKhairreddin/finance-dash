import { projectResult } from "../shared/financeClose";
import { lockLedger } from "../shared/weeklyReview";
import { v, ConvexError } from "convex/values";
import { query } from "./_generated/server";
import { mutation } from "./workflowMutations";
import {
  archiveOperation,
  monday,
  operation,
  validDay,
  validateEntry,
  sharesFor,
  entries,
  cents,
  keyOf,
  beirutDay,
  type RecordRow,
} from "../shared/financeClose";

const access = { serviceToken: v.string(), financeOnly: v.boolean() };
function guard(token: string) {
  if (
    !process.env.CONVEX_SERVICE_TOKEN ||
    token !== process.env.CONVEX_SERVICE_TOKEN
  )
    throw new ConvexError("Unauthorized");
}
const allowed = (r: RecordRow) =>
  [
    "expense",
    "month",
    "rule",
    "categoryRule",
    "agencyFee",
    "incomeSchedule",
  ].includes(r.item.kind);
export const incomeSchedule = query({
  args: { serviceToken: v.string() },
  handler: async (ctx, args) => {
    guard(args.serviceToken);
    const row = await ctx.db
      .query("financeEntries")
      .withIndex("by_key", (q) => q.eq("key", "incomeSchedule"))
      .unique();
    return row?.item.kind === "incomeSchedule" ? row.item.hour : null;
  },
});
export const list = query({
  args: { ...access, cursor: v.union(v.null(), v.string()) },
  handler: async (ctx, a) => {
    guard(a.serviceToken);
    const result = await ctx.db
      .query("financeEntries")
      .withIndex("by_key")
      .paginate({ cursor: a.cursor, numItems: 200 });
    return {
      next: result.isDone ? null : result.continueCursor,
      rows: result.page
        .filter((r) => !a.financeOnly || allowed(r))
        .map(({ key, version, by, at, item }) => ({
          key,
          version,
          by,
          at,
          item,
        })),
    };
  },
});
export const write = mutation({
  args: {
    ...access,
    by: v.string(),
    id: v.string(),
    version: v.number(),
    item: operation,
  },
  handler: async (ctx, a) => {
    guard(a.serviceToken);
    const item = a.item;
    if (item.kind === "treasury" || item.kind === "week")
      throw new ConvexError("Scheduled snapshots only");
    if (
      a.financeOnly &&
      !(
        item.kind === "expense" ||
        (item.kind === "month" && item.status === "draft")
      )
    )
      throw new ConvexError("Administrator required");
    if (!/^[\w-]{1,80}$/.test(a.id)) throw new ConvexError("Invalid reference");
    if (item.kind === "agencyFee" && item.date < monday(beirutDay()))
      throw new ConvexError(
        "Earlier weeks are preserved. Use a dated fee adjustment.",
      );
    if (item.kind === "month") {
      if (item.status === "approved") {
        const cp = item.projects.find((p) => p.project === "Cognitive");
        if (cp?.mode === "inactive" && !item.inactiveSalary)
          throw new ConvexError("Confirm salaries for inactive Cognitive.");
        if (cp && projectResult(cp) < 0 && !item.negativeCP)
          throw new ConvexError("Confirm operating cost on losses.");
      }
      const rules = entries(
        await ctx.db
          .query("financeEntries")
          .withIndex("by_kind", (q) => q.eq("item.kind", "rule"))
          .collect(),
        "rule",
      );
      const splits = item.projects.map((p) => ({
        project: p.project,
        shares: sharesFor(p.project, item.date, rules),
      }));
      if (
        item.status === "approved" &&
        (item.date >= beirutDay() ||
          splits.some(
            (s, i) =>
              s.project !== item.splits[i]?.project ||
              JSON.stringify(s.shares) !==
                JSON.stringify(item.splits[i].shares),
          ))
      )
        throw new ConvexError(
          "Close the completed month using the current project rules.",
        );
      item.splits = splits;
    }
    try {
      validateEntry(item);
    } catch (e) {
      throw new ConvexError(e instanceof Error ? e.message : "Invalid entry");
    }
    const key = keyOf(item, a.id);
    const old = await ctx.db
      .query("financeEntries")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if ((old?.version ?? 0) !== a.version)
      throw new ConvexError("This item changed. Refresh before saving again.");
    if (old?.item.kind === "month" && old.item.status === "approved")
      throw new ConvexError("Approved months are locked.");
    if (
      item.kind === "agency" &&
      (item.date > beirutDay() ||
        (old?.item.kind === "agency" && old.item.action === "Opening"))
    )
      throw new ConvexError("Use a dated adjustment for a posted opening.");
    if (old?.item.kind === "opening")
      throw new ConvexError("An opening balance has already been posted.");
    if (
      old?.item.kind === "payment" &&
      item.kind === "payment" &&
      (old.item.date !== item.date ||
        old.item.amount !== item.amount ||
        old.item.rate !== item.rate ||
        old.item.currency !== item.currency)
    )
      throw new ConvexError("The paid amount and FX are locked.");
    if (
      item.kind === "earning" &&
      item.cycle === "weekly" &&
      cycleFor(item.partner, item.account) === "monthly"
    )
      throw new ConvexError("Use monthly billing for this account.");
    if (item.kind === "earning" && !old) {
      const current = await ctx.db.query("financeEntries").withIndex("by_kind_date",q=>q.eq("item.kind","earning").eq("item.date",item.date)).collect();
      if(current.some(r=>r.item.kind==="earning" && accountIdentity(r.item.partner,r.item.account,r.item.team)===accountIdentity(item.partner,item.account,item.team)))
        throw new ConvexError("Account already recorded under another name for this team and week.");
    }
    if (item.kind === "earning" && old) {
      const state = await ctx.db
        .query("dashboardState")
        .withIndex("by_key", (q) => q.eq("key", "default"))
        .unique();
      const tracked = await ctx.db
        .query("receivableItems")
        .withIndex("by_key", (q) => q.eq("key", "weekly:" + key))
        .first();
      if (tracked || state?.invoices.some((i) => i.weeklyKeys?.includes(key)))
        throw new ConvexError("Review the linked invoice or receivable first.");
    }
    if (item.kind === "expense") {
      if (
        old?.item.kind === "expense" &&
        old.item.date.slice(0, 7) !== item.date.slice(0, 7)
      ) {
        const prior = await ctx.db
          .query("financeEntries")
          .withIndex("by_key", (q) =>
            q.eq("key", "month:" + old.item.date.slice(0, 7)),
          )
          .unique();
        if (prior?.item.kind === "month" && prior.item.status === "approved")
          throw new ConvexError("Closed expense.");
      }
      const month = await ctx.db
        .query("financeEntries")
        .withIndex("by_key", (q) =>
          q.eq("key", "month:" + item.date.slice(0, 7)),
        )
        .unique();
      if (month?.item.kind === "month" && month.item.status === "approved")
        throw new ConvexError("Choose an open service month.");
    }
    if (item.kind === "payment" && item.date > beirutDay())
      throw new ConvexError("Only record completed payments.");
    const bankId =
      (item.kind === "expense"
        ? item.transactionId
        : item.kind === "payment" || item.kind === "allocation"
          ? item.bankId
          : "") || undefined;
    if (bankId) {
      const other = await ctx.db
        .query("financeEntries")
        .withIndex("by_bank", (q) => q.eq("bankId", bankId))
        .unique();
      const automated = await ctx.db
        .query("topUpRequests")
        .withIndex("by_bank", (q) => q.eq("matchedBankId", bankId))
        .first();
      if (
        automated &&
        (item.kind !== "allocation" || item.requestId !== automated._id)
      )
        throw new ConvexError("Already linked to a top-up.");
      if (other && other.key !== key)
        throw new ConvexError("This bank movement has already been allocated.");
      const tx = await ctx.db
        .query("bankTransactions")
        .withIndex("by_transaction_id", (q) => q.eq("id", bankId))
        .unique();
      if (
        !tx ||
        !tx.connectionKey ||
        tx.identityVersion !== 2 ||
        tx.direction !== "out" ||
        !["posted", "settled"].includes(tx.status)
      )
        throw new ConvexError("Choose a posted outgoing transaction.");
      if (
        !(await ctx.db.query("bankConnectionBindings").collect()).some(
          (b) => b.source === tx.source && b.connectionKey === tx.connectionKey,
        )
      )
        throw new ConvexError("Bank connection is inactive.");
      if (
        item.kind === "payment" &&
        (tx.currency !== item.currency ||
          tx.date.slice(0, 10) !== item.date ||
          Math.abs(tx.amount) !== item.amount)
      )
        throw new ConvexError("Payment differs from the bank transaction.");
      if (
        item.kind === "expense" &&
        tx.currency === "USD" &&
        cents(Math.abs(tx.amount)) !== cents(item.usd)
      )
        throw new ConvexError("Use the posted bank amount.");
      if (item.kind === "allocation") {
        const rid = ctx.db.normalizeId("topUpRequests", item.requestId);
        const top = rid && (await ctx.db.get(rid));
        if (
          !top ||
          (top.matchedBankId && top.matchedBankId !== bankId) ||
          top.amount !== Math.abs(tx.amount) ||
          tx.currency !== top.currency
        )
          throw new ConvexError("Funding and bank currency or amount differ.");
      }
    }
    if (item.kind === "allocation") {
      const id = ctx.db.normalizeId("topUpRequests", item.requestId);
      const t = id && (await ctx.db.get(id));
      if (
        !t ||
        t.deletedAt ||
        item.date !== paidOn(t) ||
        item.parts.some((p) => teamName(p.team) !== p.team) ||
        item.fee > t.amount * item.rate ||
        t.status !== "paid" ||
        (t.currency === "USD" && item.rate !== 1) ||
        item.parts.reduce((s, p) => s + cents(p.amount), 0) !==
          cents(t.amount * item.rate)
      )
        throw new ConvexError(
          "Parts must equal the paid funding converted to USD.",
        );
    }
    const record = {
      key,
      version: a.version + 1,
      by: a.by,
      at: new Date().toISOString(),
      item,
    };
    if (old) await ctx.db.replace(old._id, { ...record, bankId });
    else await ctx.db.insert("financeEntries", { ...record, bankId });
    await ctx.db.insert("financeHistory", record);
    return record;
  },
});

export const archived = query({
  args: { serviceToken: v.string(), key: v.string() },
  handler: async (ctx, a) => {
    guard(a.serviceToken);
    return !!(await ctx.db
      .query("financeEntries")
      .withIndex("by_key", (q) => q.eq("key", a.key))
      .unique());
  },
});
export const snapshot = mutation({
  args: { serviceToken: v.string(), item: archiveOperation },
  handler: async (ctx, a) => {
    guard(a.serviceToken);
    const { item } = a;
    validateEntry(item);
    const key = keyOf(item, "");
    if (
      await ctx.db
        .query("financeEntries")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique()
    )
      return false;
    if (item.kind === "treasury") {
      const state = await ctx.db
        .query("dashboardState")
        .withIndex("by_key", (q) => q.eq("key", "default"))
        .unique();
      if (state) item.ledger = lockLedger(state);
    }
    const record = {
      key,
      item,
      version: 1,
      by: "Scheduled close",
      at: new Date().toISOString(),
    };
    await ctx.db.insert("financeEntries", record);
    await ctx.db.insert("financeHistory", record);
    return true;
  },
});

import { internalMutation } from "./workflowMutations";
import { internal } from "./_generated/api";
import { teamName, paidOn } from "../shared/fundingClose";

// Re-read every link after the matching transaction commits. If any evidence
// changed or is shared by two records, leave the item for finance to review.
export const settleMatched = internalMutation({
  args: { id: v.id("financialDocuments") },
  returns: v.null(),
  handler: async (ctx, { id }): Promise<null> => {
    const d = await ctx.db.get(id);
    if (
      !d ||
      d.deletedAt ||
      d.status !== "matched" ||
      d.kind !== "expense" ||
      !d.entity ||
      !d.transactionId ||
      !d.expenseId ||
      d.invoiceId ||
      d.extraction?.reviewReasons.length ||
      d.purchaseReviewIds?.length
    )
      return null;
    const txid = d.transactionId;
    const claims = await ctx.db
      .query("financialDocuments")
      .withIndex("by_transaction", (q) => q.eq("transactionId", txid))
      .take(2);
    if (claims.length !== 1) return null;
    const tx = await ctx.db
      .query("bankTransactions")
      .withIndex("by_transaction_id", (q) => q.eq("id", txid))
      .unique();
    if (
      !tx ||
      tx.identityVersion !== 2 ||
      !tx.connectionKey ||
      tx.matchedInvoiceId ||
      tx.direction !== "out" ||
      !["posted", "settled"].includes(tx.status) ||
      !tx.amount ||
      !Number.isFinite(tx.amount)
    )
      return null;
    if (
      !(await ctx.db.query("bankConnectionBindings").collect()).some(
        (b) => b.source === tx.source && b.connectionKey === tx.connectionKey,
      )
    )
      return null;
    const state = await ctx.db
      .query("dashboardState")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    if (
      !state ||
      state.expenses.filter((e) => e.transactionId === txid).length !== 1
    )
      return null;
    const bill = state.expenses.find((e) => e.id === d.expenseId);
    const amount = cents(Math.abs(tx.amount));
    if (
      !bill ||
      bill.entity !== d.entity ||
      bill.transactionId !== txid ||
      bill.currency !== tx.currency ||
      cents(bill.grossAmount) !== amount ||
      !bill.documents.some((f) => f.storageId === d.storageId)
    )
      return null;
    const now = new Date().toISOString(),
      day = tx.date.slice(0, 10);
    if (!validDay(day) || day > beirutDay()) return null;
    if (
      bill.recordType === "supplier_bill" &&
      bill.paymentStatus === "unpaid"
    ) {
      await ctx.db.patch(state._id, {
        updatedAt: now,
        expenses: state.expenses.map((e) =>
          e.id === bill.id
            ? {
                ...e,
                paymentStatus: "paid" as const,
                transactionDate: day,
                paidAt: day,
                updatedAt: now,
              }
            : e,
        ),
      });
      await ctx.db.patch(id, {
        matchReason: "Paid · exact posted bank debit, document and currency",
        updatedAt: now,
      });
    }
    const candidates = await ctx.db
      .query("topUpRequests")
      .withIndex("by_document", (q) => q.eq("documentId", id))
      .take(2);
    const r = candidates[0];
    if (
      candidates.length !== 1 ||
      !r ||
      r.deletedAt ||
      r.kind ||
      r.matchedBankId ||
      r.entity !== d.entity ||
      r.currency !== tx.currency ||
      cents(r.amount) !== amount ||
      !["approved", "paid"].includes(r.status)
    )
      return null;
    if (
      !r.providerId ||
      r.providerId !== bill.providerId ||
      !tx.teamId ||
      teamName(state.teams.find((t) => t.id === tx.teamId)?.name ?? "") !==
        teamName(r.team) ||
      !r.team.trim()
    )
      return null;
    if (
      await ctx.db
        .query("topUpRequests")
        .withIndex("by_bank", (q) => q.eq("matchedBankId", txid))
        .first()
    )
      return null;
    const link = await ctx.db
      .query("financeEntries")
      .withIndex("by_bank", (q) => q.eq("bankId", txid))
      .first();
    if (
      link &&
      (link.item.kind !== "allocation" || link.item.requestId !== r._id)
    )
      return null;
    if (r.status === "paid") {
      await ctx.db.patch(r._id, { matchedBankId: txid });
      return null;
    }
    if (["queued", "creating", "uncertain"].includes(r.draftStatus))
      return null;
    const version = r.version + 1,
      actor = "Bank match";
    await ctx.db.patch(r._id, {
      matchedBankId: txid,
      status: "paid",
      paidBy: actor,
      updatedAt: now,
      version,
      notificationError: undefined,
      ...(teamName(r.team) === "Wagner" ? { wagnerPaidVersion: version } : {}),
      events: [
        ...r.events,
        { at: day + "T12:00:00Z", action: "paid", actor, amount: r.amount },
      ].slice(-200),
    });
    await ctx.db.insert("topUpDeliveries", {
      requestId: r._id,
      version,
      state: "pending",
      attempts: 0,
    });
    await ctx.scheduler.runAfter(0, internal.topUpProcessing.deliver, {
      id: r._id,
      version,
    });
    return null;
  },
});

import { nextMeritInvoiceNumber } from "../shared/invoiceNumbers";
import {
  checkedLines,
  netEarning,
  identifyPartner,
  accountIdentity,
  cycleFor,
} from "../shared/weeklyIncome";
import { advance, dollars } from "../shared/financeClose";
import type { Invoice } from "../shared/types";

// Reserve all account lines together. A stale browser, duplicate click or
// competing receipt must never create a second claim for that week's earnings.
export const weeklyDraft = mutation({
  args: {
    serviceToken: v.string(),
    providerId: v.string(),
    lines: v.array(v.object({ key: v.string(), version: v.number() })),
  },
  handler: async (ctx, a) => {
    guard(a.serviceToken);
    const state = await ctx.db
      .query("dashboardState")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    const client = state?.providers.find(
      (p) => p.id === a.providerId && p.type === "client",
    );
    if (!state || !client || !a.lines.length || a.lines.length > 100)
      throw new ConvexError("Choose a client and up to 100 weekly accounts.");
    const keys = a.lines.map((l) => l.key);
    if (
      new Set(keys).size !== keys.length ||
      state.invoices.some((i) => i.weeklyKeys?.some((k) => keys.includes(k)))
    )
      throw new ConvexError("This revenue is already invoiced.");
    const today = beirutDay();
    const accounts = await Promise.all(
      a.lines.map(async (l) => {
        const row = await ctx.db
          .query("financeEntries")
          .withIndex("by_key", (q) => q.eq("key", l.key))
          .unique();
        const e = row?.item;
        if (
          !row ||
          row.version !== l.version ||
          e?.kind !== "earning" ||
          e.cycle !== "weekly" ||
          cycleFor(e.partner, e.account) !== "weekly" ||
          netEarning(e) <= 0 ||
          advance(e.date, 6) >= today
        )
          throw new ConvexError("Select completed, positive weekly earnings.");
        if (
          await ctx.db
            .query("receivableItems")
            .withIndex("by_key", (q) => q.eq("key", "weekly:" + l.key))
            .first()
        )
          throw new ConvexError("Use the existing receivable.");
        if (
          ![client.name, ...client.aliases].some(
            (name) =>
              identifyPartner(name).toLowerCase() ===
              identifyPartner(e.payer).toLowerCase(),
          )
        )
          throw new ConvexError(
            "Confirm the payer name or alias in Companies.",
          );
        return e;
      }),
    );
    if (
      state.revenuePartners.some(
        (p) =>
          p.providerId === client.id &&
          p.enabled &&
          p.autoDraft &&
          p.billingCadence === "weekly",
      )
    )
      throw new ConvexError(
        "This client uses connected weekly billing. Review Source reports before drafting.",
      );
    const start = accounts[0].date,
      end = advance(start, 6);
    if (
      accounts.some((e) => e.date !== start) ||
      state.invoices.some(
        (i) =>
          i.documentType === "sales_invoice" &&
          i.providerId === client.id &&
          i.periodStart === start &&
          i.periodEnd === end,
      )
    )
      throw new ConvexError("Review the existing period before drafting.");
    const amount = dollars(accounts.reduce((s, e) => s + netEarning(e), 0));
    const manualLines = checkedLines(
      accounts.map((e) => ({
        description: [e.partner, e.account, e.team].join(" · "),
        amount: netEarning(e),
      })),
      amount,
    );
    const now = new Date(
      Math.max(Date.now(), Date.parse(state.updatedAt) + 1),
    ).toISOString();
    const invoiceNumber = nextMeritInvoiceNumber(state.invoices, today);
    const draft: Invoice = {
      id: "weekly-" + crypto.randomUUID(),
      providerId: client.id,
      entity: "dn",
      customerName: client.name,
      issueDate: today,
      dueDate: advance(today, client.paymentTermsDays ?? 30),
      amount,
      currency: "USD",
      status: "draft",
      origin: "manual",
      documentType: "sales_invoice",
      meritDeliveryStatus: "not-sent",
      invoiceNumber,
      description: "Weekly services",
      source: "manual",
      periodStart: start,
      periodEnd: end,
      weeklyKeys: keys,
      manualLines,
      revenueRunIds: [],
      taxId: client.defaultMeritTaxId,
      createdAt: now,
      updatedAt: now,
    };
    await ctx.db.patch(state._id, {
      invoices: [draft, ...state.invoices],
      updatedAt: now,
    });
    return invoiceNumber;
  },
});
