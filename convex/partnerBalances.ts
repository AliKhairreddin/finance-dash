import { ConvexError, v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { balanceSnapshot, balanceView } from "../shared/partnerBalances";
import { owner } from "./ownerReviewSchema";
import { requireSyncLease } from "./integrationSync";

const key = "ali-partner-balances";
const minute = 60_000;

export const claim = internalMutation({
  args: { leaseId: v.string() }, returns: v.boolean(),
  handler: async (ctx, { leaseId }) => {
    const job = await ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", key)).unique();
    const now = Date.now();
    if (job && Math.max(job.nextAllowedAt, job.leaseExpiresAt) > now) return false;
    const update = { key, leaseId, leaseExpiresAt: now + 5 * minute, nextAllowedAt: now + 15 * minute, lastAttemptAt: new Date(now).toISOString() };
    if (job) await ctx.db.patch(job._id, update);
    else await ctx.db.insert("integrationSyncJobs", update);
    return true;
  }
});

export const save = internalMutation({
  args: { leaseId: v.string(), snapshot: balanceSnapshot }, returns: v.null(),
  handler: async (ctx, { leaseId, snapshot }) => {
    const job = await requireSyncLease(ctx, key, leaseId);
    const old = await ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
    if (old && snapshot.asOf < old.asOf) throw new ConvexError("Source cutoff predates the current verified balance");
    if (old?.asOf !== snapshot.asOf) await ctx.db.insert("partnerBalanceSnapshots", snapshot);
    else await ctx.db.replace(old._id, snapshot);
    await ctx.db.patch(job._id, { leaseExpiresAt: 0, lastSuccessAt: new Date().toISOString(), error: undefined });
    return null;
  }
});

export const failed = internalMutation({
  args: { leaseId: v.string(), retryAt: v.number() }, returns: v.null(),
  handler: async (ctx, { leaseId, retryAt }) => {
    const job = await requireSyncLease(ctx, key, leaseId);
    await ctx.db.patch(job._id, { leaseExpiresAt: 0, nextAllowedAt: Math.max(job.nextAllowedAt, retryAt), error: "Source refresh failed" });
    return null;
  }
});

export const current = query({
  args: { serviceToken: v.string(), viewer: v.union(owner, v.literal("finance")) }, returns: balanceView,
  handler: async (ctx, { serviceToken, viewer }) => {
    if (!process.env.CONVEX_SERVICE_TOKEN || serviceToken !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized");
    const saved = await ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
    const job = await ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", key)).unique();
    return {
      checkedAt: job?.lastSuccessAt ? Date.parse(job.lastSuccessAt) : null, failed: !!job?.error,
      snapshot: saved && {
        asOf: saved.asOf, coverage: saved.coverage, openingPeriod: saved.openingPeriod,
        total: viewer === "finance" ? saved.total : null,
        partners: viewer === "finance" ? saved.partners : saved.partners.filter(p => p.name === viewer)
      }
    };
  }
});
