import { needsVarianceReview } from "../shared/financeClose";
import { isClosedBillingPeriod,invoicePaymentDifferenceUsd,invoicePaymentIdentityMatched,invoiceOutstanding } from "../shared/income";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { datedTrackerItems } from "./collectionDates";
import { trackerItems, trackerReceipts } from "./receivablesCore";
import { trackerAmounts, trackerInView, trackerTiming } from "../shared/receivablesTracker";
import { day, link, reconcile, timestamp, type Task } from "./notificationStore";
import { transactionNeedsCategoryReview } from "../shared/categories";
import { mediaFundingAccountKey, resolveMediaFundingAssignment } from "../shared/mediaFunding";
import { resolveMediaPaymentMethod } from "../shared/mediaPaymentMethods";

export async function bankDirectory(ctx: MutationCtx) {
  const [bindings, categories] = await Promise.all([ctx.db.query("bankConnectionBindings").collect(),
    ctx.db.query("transactionCategories").collect()]);
  const state=await ctx.db.query("dashboardState").withIndex("by_key",q=>q.eq("key","default")).unique();
  return { bindings, categories, state };
}

export function receiptException(tx:Doc<"bankTransactions">, state:Doc<"dashboardState">):Task|undefined {
  if(tx.direction!=="in"||!["posted","settled"].includes(tx.status)||state.paymentAllocations.some(p=>p.transactionId===tx.id))return;
  const candidates=state.invoices.filter(i=>i.documentType==="sales_invoice"&&i.status==="open"&&!i.meritReplacementId&&
    i.issueDate<=tx.date&&i.currency===tx.currency&&(!i.entity||!tx.wiseEntity||i.entity===tx.wiseEntity)&&
    (!i.transactionId||i.transactionId===tx.id)&&
    (tx.matchedInvoiceId?tx.matchedInvoiceId===i.id:invoicePaymentIdentityMatched(tx,i,state.providers.find(p=>p.id===i.providerId),false)));
  if(candidates.length!==1)return;
  const bill=candidates[0], due=invoiceOutstanding(bill,state.paymentAllocations), amount=Math.abs(tx.amount);
  const delta=invoicePaymentDifferenceUsd(amount-due,bill.currency,state.fxRates);
  if(due<=0||delta===null||!needsVarianceReview(delta))return;
  return {key:"compare:"+bill.id,audience:"admin",priority:2,department:"Receivables",company:bill.customerName,
    period:tx.date.slice(0,10),title:"Check "+bill.customerName+" · "+bill.invoiceNumber,
    status:amount<due?"Short payment":"Possible overpayment",submittedBy:tx.source,submittedAt:tx._creationTime,
    description:"Bank "+amount.toFixed(2)+" · outstanding "+due.toFixed(2)+" · difference "+(amount-due).toFixed(2)+" "+bill.currency,
    href:link("cash-flow-invoices",{cashFlowOpenQuery:bill.invoiceNumber})};

}
export async function syncBank(ctx: MutationCtx, directory: Awaited<ReturnType<typeof bankDirectory>>,
  id: string, row: Doc<"bankTransactions"> | null, initial = false) {
  const tasks: Task[] = [];
  if (row?.identityVersion === 2 && directory.bindings.some(b => b.source === row.source && b.connectionKey === row.connectionKey)
    && transactionNeedsCategoryReview(row, directory.categories.length ? directory.categories : undefined)) {
    const date = row.date.slice(0, 10);
    tasks.push({ key: "category", audience: "bank", priority: 5, department: "Banking", period: date,
      title: row.counterparty || row.accountName, status: "Needs category", submittedBy: row.source,
      submittedAt: row._creationTime, description: "Categorize " + row.amount + " " + row.currency + " on " + row.accountName + ".",
      href: link("banks", { allBankFrom: date, allBankTo: date, bankQuery: row.id, bankMatch: "needs-review" }) });
  }
  if(row?.identityVersion===2&&directory.state&&row.direction==="in"&&directory.bindings.some(b=>b.source===row.source&&b.connectionKey===row.connectionKey)){
    const review=receiptException(row,directory.state);
    if(review)tasks.push(review);
  }
  if (tasks.length || !initial) await reconcile(ctx, "bank:" + id, tasks, row ? "Categorized" : "Removed");
}

export function incomeActions(state: Pick<Doc<"dashboardState">, "invoices" | "revenueRuns" | "revenuePartners">): Task[] {
  const tasks: Task[] = [];
  for (const invoice of state.invoices) {
    if (invoice.documentType !== "sales_invoice" || invoice.status === "paid") continue;
    const replacing = !!invoice.meritReplacementId;
    const delivery = invoice.meritDeliveryStatus === "delivery-failed";
    if (!replacing && !delivery && invoice.status !== "draft") continue;
    const uncertain = invoice.meritCreationReservedAt || invoice.sendError;
    const status = replacing ? "Replacement pending" : delivery ? "Delivery failed" : uncertain ? "Check Merit" : "Draft";
    tasks.push({ key: invoice.id + ":" + status, title: "Invoice " + invoice.invoiceNumber,
      status, audience: "admin", department: "Invoicing", company: invoice.customerName,
      period: [invoice.periodStart, invoice.periodEnd].filter(Boolean).join(" – ") || invoice.issueDate,
      description: replacing ? "Check the pending Merit replacement." : delivery ? "Check the delivery error before retrying." :
        uncertain ? "Verify the record in Merit before editing this draft." : "Review the draft and confirm how to send it.",
      submittedBy: invoice.origin === "manual" ? "Manual entry" : invoice.origin === "merit" ? "Merit" : "Revenue",
      submittedAt: timestamp(invoice.createdAt, Date.parse(invoice.issueDate)), startedAt: timestamp(invoice.updatedAt, Date.parse(invoice.createdAt)),
      href: link("invoices", { invoiceTab: "all", invoiceQuery: invoice.id }) });
  }
  const partners = new Map(state.revenuePartners.map(p => [p.id, p]));
  // The Revenue view shows just the newest retry per rule and exact period.
  const latest = new Map<string, typeof state.revenueRuns[number]>();
  for (const run of state.revenueRuns) {
    const key = JSON.stringify([run.partnerId, run.periodStart, run.periodEnd]);
    if (!latest.has(key) || latest.get(key)!.createdAt < run.createdAt) latest.set(key, run);
  }
  for (const [key, run] of latest) {
    const partner = partners.get(run.partnerId);
    const failed = run.status === "failed";
    if (!partner || (!failed && !(run.status === "pulled" && run.revenue > 0 && isClosedBillingPeriod(partner, run)))) continue;
    tasks.push({ key: key + run.status, audience: "admin", department: "Revenue", title: failed ? "Check revenue pull" : "Prepare invoice draft",
      company: run.partnerName, period: run.periodStart + " – " + run.periodEnd, status: failed ? "Pull failed" : "Ready to draft",
      description: failed ? "Check the source error and retry the period." : "Review the closed billing period and prepare the draft.",
      submittedBy: run.source, submittedAt: Date.parse(run.createdAt), href: link("revenue", { revenueView: "Source reports", revenuePartner: run.partnerId,
        revenuePeriod: "custom", revenueStart: run.periodStart, revenueEnd: run.periodEnd }) });
  }
  return tasks;
}

export const refreshTracker = internalMutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    const state = await ctx.db.query("dashboardState").withIndex("by_key", q => q.eq("key", "default")).unique();
    if (!state) return null;
    const tasks: Task[] = [];
    await reconcile(ctx, "income", incomeActions(state), "Resolved");
    const items = await datedTrackerItems(ctx, state, await trackerItems(ctx));
    const receipts = await trackerReceipts(ctx);
    for (const item of items) {
      const amounts = trackerAmounts(item, receipts, state.invoices, state.paymentAllocations);
      const status = trackerInView(item, amounts, "Needs review") ? item.review ? "Needs review" : "Confirm date"
        : trackerInView(item, amounts, "To invoice") ? "To invoice" : trackerTiming(item, amounts.outstanding) === "Overdue" ? "Overdue" : "";
      if (!status) continue;
      const submittedAt = timestamp(item.createdAt, item._creationTime);
      tasks.push({ audience: "admin", key: item._id + status, department: "Receivables", company: item.payer,
        period: item.period || item.week, title: item.reference || item.payer, status, submittedBy: "Receivables tracker",
        submittedAt, ...(status === "Overdue" && { priority: 2, dueAt: Date.parse(item.expectedDate!) + 2 * day }),
        description: item.review || (status === "To invoice" ? "Check invoicing and delivery." :
          status === "Overdue" ? "Check payment evidence and follow up." : "Confirm the expected payment date."),
        href: link("cash-flow-invoices", { receivablesView: "tracker", trackerItem: item.key }) });
    }
    await reconcile(ctx, "tracker", tasks, "Resolved");
    const pending=await ctx.db.query("financeNotifications").withIndex("by_top_up",q=>q.eq("audience","admin").eq("pending",true).gte("scope","bank:").lt("scope","bank;")).take(100);
    if(pending.length){
      const directory=await bankDirectory(ctx);
      for(const item of pending){
        const id=ctx.db.normalizeId("bankTransactions",item.scope.slice(5));
        if(id)await syncBank(ctx,directory,id,await ctx.db.get(id));
      }
    }
    return null;
  }
});

// Keep the last unfinished account across pages. Never treat a partial scan as
// evidence that all of an account's historical payment methods were resolved.
type MediaProgress = { cursor: string | null; id?: string; tasks?: Task[]; cleanup?: boolean };
export const refreshMedia = internalMutation({
  args: {}, returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const source = "media";
    const old = await ctx.db.query("financeNotificationBackfill").withIndex("by_source", q => q.eq("source", source)).unique();
    if (old?.done && !old.cursor && !old.dirty) return null;
    const progress: MediaProgress = old?.cursor ? JSON.parse(old.cursor) : { cursor: null };
    let next: MediaProgress | null = null;
    if (progress.cleanup) {
      const page = await ctx.db.query("financeNotifications").withIndex("by_pending",
        q => q.eq("audience", "media").eq("pending", true)).paginate({ cursor: progress.cursor, numItems: 150 });
      for (const notice of page.page) {
        const id = notice.scope.slice("media:".length);
        if (!await ctx.db.query("mediaSpendDaily").withIndex("by_account_and_date", q => q.eq("accountId", id)).first())
          await reconcile(ctx, notice.scope, [], "Removed");
      }
      if (!page.isDone) next = { cursor: page.continueCursor, cleanup: true };
    } else {
      const page = await ctx.db.query("mediaSpendDaily").withIndex("by_account_and_date")
        .paginate({ cursor: progress.cursor, numItems: 1000, maximumBytesRead: 2_000_000 });
      const assignments = (await ctx.db.query("mediaFundingAssignments").collect()).map(a => ({ ...a, id: a._id }));
      const methods = (await ctx.db.query("mediaAccountPaymentMethods").collect()).map(m => ({ ...m, id: m._id }));
      let id = progress.id;
      const tasks = new Map(progress.tasks?.map(t => [t.key, t]));
      const flush = async () => {
        if (id !== undefined) await reconcile(ctx, "media:" + id, [...tasks.values()], "Classified");
        tasks.clear();
      };
      for (const r of page.page) {
        if (id !== r.accountId) { await flush(); id = r.accountId; }
        if (!r.spend) continue;
        const assignment = resolveMediaFundingAssignment(assignments, r);
        const payment = resolveMediaPaymentMethod(methods, r);
        const billing = assignment && !assignment.billingType;
        if (!billing && payment && payment.method !== "needs_review" &&
          (payment.method !== "provider_funded" || payment.providerId === assignment?.providerId)) continue;
        const key = mediaFundingAccountKey(r.platform, id);
        tasks.set(key, { audience: "media", key, priority: 4, title: r.accountName || id, department: "Media spend",
          company: r.businessManagerName, period: r.date, submittedBy: "LemonMax", submittedAt: timestamp(r.syncedAt, r._creationTime),
          status: billing ? "Billing type required" : "Needs review",
          description: billing ? "Confirm the provider billing type." : "Confirm the account payment method.",
          href: link("media-spend", { mediaAccount: key, mediaFrom: r.date, mediaTo: r.date }) });
      }
      if (page.isDone) { await flush(); next = { cursor: null, cleanup: true }; }
      else next = { id, tasks: [...tasks.values()], cursor: page.continueCursor };
    }
    const data = { source, cursor: next && JSON.stringify(next), done: !next || !!old?.done, dirty: !!old?.cursor && !!old.dirty };
    if (old) await ctx.db.replace(old._id, data);
    else await ctx.db.insert("financeNotificationBackfill", data);
    if (next || data.dirty) await ctx.scheduler.runAfter(500, internal.queueActions.refreshMedia, {});
    return null;
  }
});

// Consume the ledger's changed dates outside the financial write path. Each pass
// removes one date atomically with its projection. A concurrent edit requeues it.
export const refreshBank = internalMutation({
  args: {}, returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const source = "bank-refresh";
    const progress = await ctx.db.query("financeNotificationBackfill").withIndex("by_source", q => q.eq("source", source)).unique();
    let current: { date: string; cleanup: boolean; cursor: string | null };
    if (progress?.cursor) current = JSON.parse(progress.cursor);
    else {
      const revisions = await ctx.db.query("bankLedgerRevision").collect();
      const revision = revisions.find(r => r.actionDates?.length);
      if (!revision?.actionDates?.length) return null;
      const [date, ...rest] = revision.actionDates;
      await ctx.db.patch(revision._id, { actionDates: rest });
      current = { date, cleanup: false, cursor: null };
    }
    const { date, cursor } = current;
    const directory = await bankDirectory(ctx);
    let finished = false;
    if (current.cleanup) {
      const page = await ctx.db.query("financeNotifications").withIndex("by_period",
        q => q.eq("audience", "bank").eq("pending", true).eq("period", date)).paginate({ cursor, numItems: 150 });
      for (const notice of page.page) {
        const id = ctx.db.normalizeId("bankTransactions", notice.scope.slice("bank:".length));
        if (id) await syncBank(ctx, directory, id, await ctx.db.get(id));
      }
      current.cursor = page.continueCursor;
      finished = page.isDone;
    } else {
      const page = await ctx.db.query("bankTransactions").withIndex("by_date_id", q => q.eq("date", date))
        .paginate({ cursor, numItems: 250, maximumBytesRead: 3_000_000 });
      for (const row of page.page) await syncBank(ctx, directory, row._id, row, true);
      current.cleanup = page.isDone;
      current.cursor = page.isDone ? null : page.continueCursor;
    }
    const state = { source, cursor: finished ? null : JSON.stringify(current), done: finished };
    if (progress) await ctx.db.replace(progress._id, state);
    else await ctx.db.insert("financeNotificationBackfill", state);
    await ctx.scheduler.runAfter(250, internal.queueActions.refreshBank, {});
    return null;
  }
});
