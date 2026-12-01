"use node";

import Excel from "exceljs";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { readPartnerBalances } from "../shared/partnerBalanceWorkbook";

class SourceError extends Error {
  constructor(readonly status: number, readonly retryAt: number) { super("Google Sheets export returned " + status); }
}
async function tab(sourceId: string, tabId: string) {
  const url = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(sourceId) + "/export?format=xlsx&gid=" + tabId;
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    const retry = response.headers.get("retry-after");
    const next = retry && (/^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry));
    throw new SourceError(response.status, Number(next) || 0);
  }
  if (!response.headers.get("content-type")?.includes("spreadsheetml")) throw new Error("Google Sheets export unavailable");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 5 * 1024 * 1024) throw new Error("Partner tab exceeds import limit");
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(bytes);
  if (workbook.worksheets.length !== 1) throw new Error("Expected a single partner workbook tab");
  return workbook.worksheets[0];
}

export const sync = internalAction({
  args: {}, returns: v.null(), handler: async (ctx) => {
    const leaseId = crypto.randomUUID();
    if (!await ctx.runMutation(internal.partnerBalances.claim, { leaseId })) return null;
    try {
      const sourceId = process.env.PARTNER_BALANCE_SPREADSHEET_ID;
      if (!sourceId) throw new Error("Partner balance source is not configured");
      const partners = await tab(sourceId, "1019548459");
      const balance = await tab(sourceId, "620533442");
      const payments = await tab(sourceId, "993447692");
      const snapshot = readPartnerBalances(partners, balance, payments);
      await ctx.runMutation(internal.partnerBalances.save, { leaseId, snapshot });
    } catch (error) {
      await ctx.runMutation(internal.partnerBalances.failed, { leaseId, retryAt: error instanceof SourceError ? error.retryAt : 0 });
      throw error;
    }
    return null;
  }
});
