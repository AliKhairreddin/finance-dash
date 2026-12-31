"use node";

import { createHash } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { summary } from "./quinstreetSchema";
import { downloadQuinStreetReport, QuinStreetRequestError } from "../shared/quinstreetApi";
import { dailyReportIssue, summarizeQuinStreetReport, type QuinStreetReportSummary } from "../shared/quinstreet";

type Result = { summary: QuinStreetReportSummary; fetchedAt: number } | { error: string };

function digest(values: string[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

// Both requests originate in the deployment region. Never return the raw report or provider credentials.
export const pull = action({
  args: {
    serviceToken: v.string(), clientId: v.string(), clientSecret: v.string(), reportKey: v.string(),
    periodStart: v.string(), periodEnd: v.string(), revenueField: v.string(), categoryField: v.string(),
    categoryValue: v.string(), categories: v.array(v.string())
  },
  returns: v.union(v.object({ summary, fetchedAt: v.number() }), v.object({ error: v.string() })),
  handler: async (ctx, args): Promise<Result> => {
    if (!process.env.CONVEX_SERVICE_TOKEN || args.serviceToken !== process.env.CONVEX_SERVICE_TOKEN) {
      throw new ConvexError("Unauthorized");
    }
    const { clientId, reportKey, periodStart, periodEnd, revenueField, categoryField } = args;
    const categories = [...new Set([...args.categories, args.categoryValue])].sort();
    const index = categories.indexOf(args.categoryValue);
    if (![periodStart, periodEnd].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) || periodStart > periodEnd) {
      return { error: "Invalid QuinStreet report period" };
    }
    const lease = { key: "quinstreet-api:" + digest([clientId]), leaseId: crypto.randomUUID() };
    const key = digest([reportKey, periodStart, periodEnd, revenueField, categoryField, ...categories]);
    const cache = internal.quinstreetCache;
    const claim = await ctx.runMutation(cache.claim, { ...lease, report: key });
    if (claim) {
      if (!claim.cached) return { error: claim.error };
      return { summary: claim.cached.summaries[index], fetchedAt: claim.cached.fetchedAt };
    }
    let summaries: QuinStreetReportSummary[];
    try {
      const payload = await downloadQuinStreetReport(args);
      summaries = categories.map(categoryValue => {
        const filter = { categoryField, categoryValue };
        const summary = summarizeQuinStreetReport(payload, revenueField, filter);
        const reconciledZeros: string[] = [];
        const issue = dailyReportIssue(payload, filter, periodStart, periodEnd, reconciledZeros);
        return { ...summary, dailyComplete: !issue, ...(issue ? { dailyIssue: issue } : { reconciledZeros }) };
      });
    } catch (cause) {
      const error = cause instanceof Error && cause.message.startsWith("QuinStreet ") ? cause.message : "QuinStreet report failed";
      const retryAt = cause instanceof QuinStreetRequestError ? cause.retryAt : 0;
      await ctx.runMutation(cache.finish, { ...lease, result: { error, retryAt } });
      return { error };
    }
    const fetchedAt = Date.now();
    await ctx.runMutation(cache.finish, { ...lease, result: { key, summaries, fetchedAt } });
    return { summary: summaries[index], fetchedAt };
  }
});
