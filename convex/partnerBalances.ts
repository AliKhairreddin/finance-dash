import { convexToJson, ConvexError, v } from "convex/values";
import { internalMutation } from "./workflowMutations";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { balanceSnapshot, balanceView, balancePartner, type BalancePartner } from "../shared/partnerBalances";
import type { Id } from "./_generated/dataModel";
import { requireSyncLease } from "./integrationSync";

const key = "ali-partner-balances";
const minute = 60_000;

function authorize(token: string) {
  if (!process.env.CONVEX_SERVICE_TOKEN || token !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized");
}

function latest(ctx: QueryCtx) {
  return ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
}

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
    const old = await latest(ctx);
    if (old && snapshot.asOf < old.asOf) throw new ConvexError("Source cutoff predates the current verified balance");
    if (old?.asOf !== snapshot.asOf) await ctx.db.insert("partnerBalanceSnapshots", snapshot);
    else {
      const revisions = { ...old.revisions };
      for (const statement of snapshot.partners) {
        const prior = old.partners.find(p => p.name === statement.name);
        if (!prior || snapshot.coverage !== old.coverage || snapshot.openingPeriod !== old.openingPeriod ||
          JSON.stringify(convexToJson(statement)) !== JSON.stringify(convexToJson(prior))) {
          revisions[statement.name] = (revisions[statement.name] ?? 1) + 1;
        }
      }
      await ctx.db.replace(old._id, { ...snapshot, revisions });
    }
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
  args: { serviceToken: v.string(), viewer: v.union(balancePartner, v.literal("finance")) }, returns: balanceView,
  handler: async (ctx, { serviceToken, viewer }) => {
    authorize(serviceToken);
    const saved = await latest(ctx);
    const review = await ctx.db.query("ownerReviews").withIndex("by_current_period", q => q.eq("current", true)).order("desc").first();
    const job = await ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", key)).unique();
    return {
      checkedAt: job?.lastSuccessAt ? Date.parse(job.lastSuccessAt) : null, failed: !!job?.error,
      snapshot: saved && {
        asOf: saved.asOf, coverage: saved.coverage, openingPeriod: saved.openingPeriod,
        total: viewer === "finance" ? saved.total : null,
        partners: saved.partners.filter(p => viewer === "finance" || p.name === viewer).map(p => {
          const revision = saved.revisions?.[p.name] ?? 1;
          const pinned = review?.mail.find(m => m.owner === p.name)?.distribution;
          const decision = review?.decisions.find(d => d.owner === p.name);
          const linked = review && pinned?.asOf === saved.asOf && pinned.revision === revision && pinned.owed === p.owed;
          return { ...p, revision, review: linked ? { id: review._id, period: review.period,
            state: decision?.state ?? "pending" as const, decidedAt: decision?.at ?? null } : null };
        })
      }
    };
  }
});

export async function recordReviewedBalance(ctx: MutationCtx, { reviewId, login, partner, asOf, revision, signedAt }: {
  reviewId: Id<"ownerReviews">; login: string; partner: BalancePartner; asOf: string; revision: number; signedAt: number;
}) {
  const saved = await latest(ctx);
  const statement = saved?.partners.find(p => p.name === partner);
  if (!saved || !statement || saved.asOf !== asOf || (saved.revisions?.[partner] ?? 1) !== revision) {
    throw new ConvexError("Your Distribution statement changed. Finance must publish the updated figures for review.");
  }
  const receipt = await ctx.db.query("partnerBalanceSignOffs").withIndex("by_review_partner", q =>
    q.eq("reviewId", reviewId).eq("partner", partner)).unique();
  if (!receipt) {
    await ctx.db.insert("partnerBalanceSignOffs", { reviewId, partner, asOf, revision, signedAt, signedBy: login,
      coverage: saved.coverage, openingPeriod: saved.openingPeriod, statement });
  }
}
