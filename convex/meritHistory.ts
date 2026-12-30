import { ConvexError, v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireSyncLease } from "./integrationSync";
import { meritHistoryKey, validateMeritHistory } from "../shared/meritHistory";
const report = v.object({
  fromDate: v.string(),
  toDate: v.string(),
  recordsJson: v.string(),
  fetchedAt: v.string(),
});
function authorize(token: string) {
  if (
    !process.env.CONVEX_SERVICE_TOKEN ||
    token !== process.env.CONVEX_SERVICE_TOKEN
  )
    throw new ConvexError("Unauthorized");
}
export const get = query({
  args: { serviceToken: v.string(), fromDate: v.string(), toDate: v.string() },
  returns: v.union(v.null(), report),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const key = meritHistoryKey(args.fromDate, args.toDate);
    const row = await ctx.db
      .query("meritHistoryReports")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    return row
      ? {
          fromDate: row.fromDate,
          toDate: row.toDate,
          recordsJson: row.recordsJson,
          fetchedAt: row.fetchedAt,
        }
      : null;
  },
});
export const save = mutation({
  args: {
    serviceToken: v.string(),
    leaseId: v.string(),
    fromDate: v.string(),
    toDate: v.string(),
    recordsJson: v.string(),
  },
  returns: report,
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const key = meritHistoryKey(args.fromDate, args.toDate);
    await requireSyncLease(ctx, key, args.leaseId);
    const recordsJson = validateMeritHistory(
      JSON.parse(args.recordsJson),
      args.fromDate,
      args.toDate,
    );
    const value = {
      fromDate: args.fromDate,
      toDate: args.toDate,
      recordsJson,
      fetchedAt: new Date().toISOString(),
    };
    const row = await ctx.db
      .query("meritHistoryReports")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (
      row &&
      JSON.parse(row.recordsJson).length > 0 &&
      JSON.parse(recordsJson).length === 0
    )
      throw new ConvexError(
        "An empty refresh cannot replace saved invoice history; review Merit coverage",
      );
    if (row) await ctx.db.patch(row._id, value);
    else await ctx.db.insert("meritHistoryReports", { key, ...value });
    return value;
  },
});

// Durable, allocation-specific posting intent. A retry of an uncertain send can
// only read back Merit. An invoice cannot have two simultaneous open intents.
import { receiptInput } from "../shared/meritReceipts";
export const receiptJobs = query({
  args: { serviceToken: v.string(), ids: v.array(v.string()) },
  handler: async (ctx, { serviceToken, ids }) => {
    authorize(serviceToken);
    if (ids.length > 100) throw Error("Too many receipts");
    const jobs = await Promise.all(
      ids.map((id) =>
        ctx.db
          .query("meritReceiptJobs")
          .withIndex("by_allocation", (q) => q.eq("allocationId", id))
          .unique(),
      ),
    );
    return jobs.flatMap((j) =>
      j
        ? [
            {
              allocationId: j.allocationId,
              invoiceId: j.invoiceId,
              confirmed: j.confirmed,
              code: j.code,
              externalId: j.externalId,
              ...(j.remoteId ? { remoteId: j.remoteId } : {}),
            },
          ]
        : [],
    );
  },
});
export const recordReceiptIntent = mutation({
  args: {
    serviceToken: v.string(),
    allocationId: v.string(),
    code: v.string(),
    actor: v.string(),
    ref: v.string(),
    remoteId: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    authorize(a.serviceToken);
    const saved = await ctx.db
      .query("dashboardState")
      .withIndex("by_key", (q) => q.eq("key", "default"))
      .unique();
    if (!saved) throw Error("Missing ledger");
    const { payment, invoice, code, preceding } = receiptInput(
      saved.invoices,
      saved.paymentAllocations,
      a.allocationId,
    );
    if (code !== a.code) throw Error("Refresh changed receipt");
    const jobs = await ctx.db
      .query("meritReceiptJobs")
      .withIndex("by_invoice", (q) => q.eq("invoiceId", invoice.id))
      .collect();
    const job = jobs.find((j) => j.allocationId === a.allocationId);
    if (a.remoteId) {
      if (
        !job ||
        job.code !== code ||
        (job.confirmed && job.remoteId !== a.remoteId) ||
        jobs.some((j) => j.remoteId === a.remoteId && j._id !== job._id)
      )
        throw Error("Receipt changed");
      await ctx.db.patch(job._id, {
        confirmed: true,
        remoteId: a.remoteId,
        verifiedAt: Date.now(),
      });
      return null;
    }
    if (
      job ||
      jobs.some((j) => !j.confirmed) ||
      !preceding.every((p) =>
        jobs.some((j) => j.allocationId === p.id && j.confirmed),
      )
    )
      throw Error("Verify previous receipt first");
    await ctx.db.insert("meritReceiptJobs", {
      allocationId: payment.id,
      invoiceId: invoice.id,
      externalId: invoice.externalId!,
      code,
      confirmed: false,
      actor: a.actor,
      ref: a.ref,
      createdAt: Date.now(),
    });
    return null;
  },
});
