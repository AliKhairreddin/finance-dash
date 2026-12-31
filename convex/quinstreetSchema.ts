import { v } from "convex/values";

export const summary = v.object({
  revenue: v.number(), rowCount: v.number(), dailyComplete: v.optional(v.boolean()), dailyIssue: v.optional(v.string()),
  reconciledZeros: v.optional(v.array(v.string())), clicks: v.number(), leads: v.number(), payableLeads: v.number(),
  clickRevenue: v.number(), leadRevenue: v.number(), earningsPerClick: v.optional(v.number()), earningsPerLead: v.optional(v.number())
});
export const cachedReport = v.object({ key: v.string(), fetchedAt: v.number(), summaries: v.array(summary) });
