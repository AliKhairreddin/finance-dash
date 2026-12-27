"use node";

import Excel from "exceljs";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { readCognitiveWorkbook } from "../shared/cognitiveWorkbook";

const maxBytes = 5 * 1024 * 1024;

export const sync = internalAction({
  args: {}, returns: v.string(),
  handler: async (ctx): Promise<string> => {
    const leaseId = crypto.randomUUID();
    const funding = internal.mediaFunding;
    const source = await ctx.runMutation(funding.claimOpenBalanceSync, { leaseId });
    if (!source) return "skipped";
    const { report, etag, lastModified } = source;
    const lease = { leaseId, expectedVersion: report.modifiedAt };
    let retryAt = 0;
    try {
      const headers = new Headers();
      if (etag) headers.set("If-None-Match", etag);
      if (lastModified) headers.set("If-Modified-Since", lastModified);
      const url = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(report.spreadsheetId) + "/export?format=xlsx";
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(45_000) });
      if (response.status === 304) {
        await ctx.runMutation(funding.finishOpenBalanceSync, { ...lease, result: { kind: "unchanged" } });
        return "unchanged";
      }
      if (response.status !== 200) {
        const after = response.headers.get("retry-after");
        if (after) retryAt = /^\d+$/.test(after) ? Date.now() + Number(after) * 1000 : Date.parse(after) || 0;
        throw new Error("Workbook unavailable");
      }
      if (!response.headers.get("content-type")?.includes("spreadsheetml") ||
        Number(response.headers.get("content-length")) > maxBytes) throw new Error("Invalid export");
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > maxBytes) throw new Error("Export too large");
      const workbook = new Excel.Workbook();
      await workbook.xlsx.load(bytes);
      const { rows, extraTabs } = readCognitiveWorkbook(workbook.worksheets, report);
      const changed: boolean = await ctx.runMutation(funding.finishOpenBalanceSync, { ...lease, result: {
        kind: "downloaded", rows, extraTabs, etag: response.headers.get("etag") ?? undefined,
        lastModified: response.headers.get("last-modified") ?? undefined
      } });
      return changed ? "updated" : "unchanged";
    } catch {
      await ctx.runMutation(funding.finishOpenBalanceSync, { ...lease, result: { kind: "failed", retryAt } });
      throw new Error("Provider sheet refresh failed. Previous balances retained.");
    }
  }
});
