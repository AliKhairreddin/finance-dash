import { mutation } from "../../convex/_generated/server";
import { syncMonthly } from "../../convex/monthlyActions";
import { v } from "convex/values";

export const seed = mutation({
  args: { dashboard: v.any() },
  handler: async (ctx, { dashboard }) => {
    const period = "2026-05-31";
    await ctx.db.insert("managementReportImports", { importId: "source", importedAt: period, contentHash: "source",
      parserVersion: "5", attemptId: "fixture", leaseExpiresAt: "", sourceName: "example", reportingThrough: period,
      status: "complete", sheetSummaries: [], sourceRowCount: 0, bankEntryCount: 0, factCount: 0,
      dashboard, submittedBy: "Meet" });
    await syncMonthly(ctx);
    await syncMonthly(ctx);
  }
});
