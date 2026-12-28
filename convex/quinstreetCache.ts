import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { cachedReport } from "./quinstreetSchema";
import { requireSyncLease } from "./integrationSync";

const freshness = 5 * 60_000;
const lease = { key: v.string(), leaseId: v.string() };

// One lease per QMP client also honors provider cooldowns across different date ranges.
export const claim = internalMutation({
  args: { ...lease, report: v.string() },
  returns: v.union(v.object({ cached: cachedReport }), v.object({ error: v.string() }), v.null()),
  handler: async (ctx, args) => {
    const now = Date.now();
    const job = await ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", args.key)).unique();
    const cached = job?.quinstreet?.find(item => item.key === args.report && item.fetchedAt + freshness > now);
    if (cached) return { cached };
    if (job && job.leaseExpiresAt > now) return { error: "QuinStreet is already downloading a report. Try again shortly." };
    if (job && job.nextAllowedAt > now) {
      return { error: `${job.error} Retry after ${new Date(job.nextAllowedAt).toISOString()}.` };
    }
    const update = { key: args.key, leaseId: args.leaseId, leaseExpiresAt: now + 60_000, nextAllowedAt: 0,
      lastAttemptAt: new Date(now).toISOString() };
    if (job) await ctx.db.patch(job._id, update);
    else await ctx.db.insert("integrationSyncJobs", update);
    return null;
  }
});

export const finish = internalMutation({
  args: { ...lease, result: v.union(cachedReport, v.object({ error: v.string(), retryAt: v.number() })) },
  returns: v.null(),
  handler: async (ctx, { key, leaseId, result }) => {
    const job = await requireSyncLease(ctx, key, leaseId);
    if ("error" in result) {
      await ctx.db.patch(job._id, { leaseExpiresAt: 0, error: result.error,
        nextAllowedAt: Math.max(Date.now() + 60_000, result.retryAt) });
    } else {
      const recent = (job.quinstreet ?? []).filter(item => item.key !== result.key && item.fetchedAt + freshness > Date.now());
      await ctx.db.patch(job._id, { leaseExpiresAt: 0, error: undefined, lastSuccessAt: new Date(result.fetchedAt).toISOString(),
        quinstreet: [result, ...recent.slice(0, 7)] });
    }
    return null;
  }
});
