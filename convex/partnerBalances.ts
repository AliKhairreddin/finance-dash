import { convexToJson, ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { balanceSnapshot, balanceView, balancePartner, type BalancePartner } from "../shared/partnerBalances";
import { ownerForLogin } from "../shared/ownerReview";
import { requireSyncLease } from "./integrationSync";

const key = "ali-partner-balances";
const minute = 60_000;

function authorize(token: string) {
  if (!process.env.CONVEX_SERVICE_TOKEN || token !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized");
}

function latest(ctx: QueryCtx) {
  return ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
}

function signOff(ctx: QueryCtx, partner: BalancePartner, asOf: string, revision: number) {
  return ctx.db.query("partnerBalanceSignOffs").withIndex("by_partner_asOf_revision", q =>
    q.eq("partner", partner).eq("asOf", asOf).eq("revision", revision)).unique();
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
    const job = await ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", key)).unique();
    return {
      checkedAt: job?.lastSuccessAt ? Date.parse(job.lastSuccessAt) : null, failed: !!job?.error,
      snapshot: saved && {
        asOf: saved.asOf, coverage: saved.coverage, openingPeriod: saved.openingPeriod,
        total: viewer === "finance" ? saved.total : null,
        partners: await Promise.all(saved.partners.filter(p => viewer === "finance" || p.name === viewer).map(async p => {
          const revision = saved.revisions?.[p.name] ?? 1;
          const receipt = await signOff(ctx, p.name, saved.asOf, revision);
          return { ...p, revision, signedAt: receipt?.signedAt ?? null };
        }))
      }
    };
  }
});

export const sign = mutation({
  args: { serviceToken: v.string(), login: v.string(), partner: balancePartner, asOf: v.string(), revision: v.number() },
  returns: v.null(),
  handler: async (ctx, { serviceToken, login, partner, asOf, revision }) => {
    authorize(serviceToken);
    if (ownerForLogin(login) !== partner) throw new ConvexError("You can only sign your own balance.");
    const saved = await latest(ctx);
    const statement = saved?.partners.find(p => p.name === partner);
    if (!saved || !statement || saved.asOf !== asOf || (saved.revisions?.[partner] ?? 1) !== revision) {
      throw new ConvexError("Your statement has changed. Review the latest balance before signing.");
    }
    if (!await signOff(ctx, partner, asOf, revision)) {
      await ctx.db.insert("partnerBalanceSignOffs", { partner, asOf, revision, signedAt: Date.now(), signedBy: login,
        coverage: saved.coverage, openingPeriod: saved.openingPeriod, statement });
    }
    return null;
  }
});
