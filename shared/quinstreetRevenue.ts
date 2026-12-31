import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "../convex/_generated/api";
import { quinStreetReportingBaseUrl } from "./quinstreet";
import type { RevenuePeriod } from "./revenue";
import type { RevenuePartner, RevenueRun } from "./types";

type Pull = typeof api.quinstreetSync.pull;

export class QuinStreetCoverageError extends Error {}

export async function fetchQuinStreetRevenue(
  client: { action(ref: Pull, args: FunctionArgs<Pull>): Promise<FunctionReturnType<Pull>> },
  serviceToken: string,
  secret: (name: string) => string | undefined,
  partner: Extract<RevenuePartner, { source: "quinstreet" }>,
  period: RevenuePeriod,
  partners: RevenuePartner[],
  requireDaily = false
): Promise<RevenueRun & { reconciledZeros?: string[] }> {
  const clientId = secret(partner.clientIdEnv);
  const clientSecret = secret(partner.clientSecretEnv);
  const reportKey = secret(partner.reportKeyEnv);
  if (!clientId || !clientSecret || !reportKey) {
    const missing = [partner.clientIdEnv, partner.clientSecretEnv, partner.reportKeyEnv].filter(name => !secret(name));
    throw new Error(`Missing ${missing.join(", ")}`);
  }
  const base = partner.apiBaseUrlEnv && secret(partner.apiBaseUrlEnv);
  if (base && base.replace(/\/+$/, "") !== quinStreetReportingBaseUrl) {
    throw new Error("QuinStreet QMP requires the reporting.qmp.ai endpoint");
  }
  const categories = partners.flatMap(rule =>
    rule.source === "quinstreet" && rule.enabled && rule.clientIdEnv === partner.clientIdEnv
    && rule.clientSecretEnv === partner.clientSecretEnv && rule.reportKeyEnv === partner.reportKeyEnv
    && rule.revenueField === partner.revenueField && rule.categoryField === partner.categoryField
      ? [rule.categoryValue] : []
  );
  const result = await client.action(api.quinstreetSync.pull, {
    serviceToken, clientId, clientSecret, reportKey, categories,
    periodStart: period.periodStart, periodEnd: period.periodEnd, revenueField: partner.revenueField,
    categoryField: partner.categoryField, categoryValue: partner.categoryValue
  }).catch(() => { throw new Error("QuinStreet reporting service unavailable. Try again shortly."); });
  if ("error" in result) throw new Error(result.error);
  const { summary } = result;
  if (requireDaily && !summary.dailyComplete) {
    const product = partner.categoryValue.trim().toLowerCase() === "auto insurance" ? "Auto" : "Home";
    throw new QuinStreetCoverageError("QuinStreet " + product + " · " + (summary.dailyIssue ?? "Incomplete daily report. Check the requested period."));
  }
  return {
    id: `revenue-${partner.id}-${period.periodStart}-${period.periodEnd}`,
    partnerId: partner.id,
    partnerName: partner.name,
    providerId: partner.providerId,
    ...(partner.teamId ? { teamId: partner.teamId } : {}),
    revenueCategory: partner.revenueCategory,
    source: "quinstreet",
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    timezone: period.timezone,
    ...(requireDaily && summary.reconciledZeros?.length ? { reconciledZeros: summary.reconciledZeros } : {}),
    revenue: summary.revenue,
    currency: partner.currency,
    clicks: summary.clicks,
    leads: summary.leads,
    payableLeads: summary.payableLeads,
    clickRevenue: summary.clickRevenue,
    leadRevenue: summary.leadRevenue,
    earningsPerClick: summary.earningsPerClick,
    earningsPerLead: summary.earningsPerLead,
    status: "pulled",
    createdAt: new Date(result.fetchedAt).toISOString()
  };
}
