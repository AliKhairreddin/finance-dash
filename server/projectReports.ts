import { readBoundedResponseJson } from "../shared/boundedHttp";
import {
  campaignIds,
  checkPeriod,
  guessBuyer,
  productLabels,
  splitLines,
  type Buyer,
  type Report,
} from "../shared/projectReports";
import { downloadQuinStreetReport } from "../shared/quinstreetApi";
import {
  summarizeQuinStreetReport,
  dailyReportIssue,
} from "../shared/quinstreet";
import { QuinStreetCoverageError } from "../shared/quinstreetRevenue";
import type { RevenuePartner, RevenueRun } from "../shared/types";

export class ReportFailure extends Error {
  constructor(
    message: string,
    readonly retryAt = 0,
  ) {
    super(message);
  }
}
function invalid(reason: string): never {
  throw new ReportFailure(reason);
}
function obj(value: unknown) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    invalid("Unexpected Lead Prosper response.");
  return value as Record<string, unknown>;
}
function list(v: unknown) {
  if (!Array.isArray(v) || !v.length)
    invalid("Lead Prosper returned no report rows.");
  return v.map(obj);
}
function count(v: unknown) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    invalid("Check campaign lead counts.");
  return v;
}
// Aggregate reports can carry fractional cents. Reconcile at source precision before rounding.
function micros(v: unknown, field: string) {
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
  if (typeof v !== "number" || !Number.isFinite(v))
    invalid("Lead Prosper " + field + " missing or non-numeric.");
  const value = Math.round(v * 1e6);
  if (!Number.isSafeInteger(value) || Math.abs(value - v * 1e6) > 0.001)
    invalid("Lead Prosper " + field + " exceeds six-decimal precision.");
  return value;
}
export const coverage = ["ACP", "HCP"] as const;
export function readProsper(raw: unknown, through: string): Report {
  const start = checkPeriod(through),
    buyers: Buyer[] = [],
    counts: number[] = [];
  const data = list(raw);
  for (const project of coverage) {
    const matches = data.filter(
      (row) => obj(row.campaign).id === campaignIds[project],
    );
    if (matches.length !== 1)
      invalid(project + " · missing or duplicate Lead Prosper campaign.");
    const campaign = obj(matches[0].campaign),
      seen = new Set<string>();
    let leads = 0;
    for (const day of list(campaign.breakdown)) {
      if (
        typeof day.date !== "string" ||
        !/^\d{4}-\d\d-\d\d$/.test(day.date) ||
        day.date < start ||
        day.date > through ||
        day.date.endsWith("-00") ||
        seen.has(day.date)
      )
        invalid("Check the dates in the campaign report.");
      seen.add(day.date);
      leads += count(day.leads_total);
    }
    if (
      seen.size !== Number(through.slice(-2)) ||
      leads !== count(campaign.leads_total)
    )
      invalid(project + " · incomplete daily campaign statistics.");
    counts.push(leads);
    const ids = new Set<number>();
    for (const b of list(matches[0].buyers)) {
      const id = count(b.id);
      if (!id || ids.has(id) || typeof b.name !== "string" || !b.name.trim())
        invalid("Check repeated or missing buyer IDs.");
      ids.add(id);
      const rawGross = micros(b.gross_revenue, "gross revenue"),
        rawReturn = Math.abs(micros(b.returned_revenue, "returns")),
        rawNet = micros(b.net_revenue, "net revenue");
      if (rawGross < 0 || rawNet < 0 || rawGross - rawReturn !== rawNet)
        invalid(
          "Buyer revenue does not reconcile with returns for " +
            project +
            " buyer " +
            id +
            ".",
        );
      const gross = Math.round(rawGross / 10000),
        returned = gross - Math.round(rawNet / 10000);
      if (gross === 0 && returned === 0) continue;
      const name = [b.name, b.client_company]
        .filter((s, i, a) => typeof s === "string" && a.indexOf(s) === i)
        .join(" · ")
        .slice(0, 180);
      buyers.push({
        project,
        id,
        name,
        gross: gross / 100,
        returned: returned / 100,
        destination: guessBuyer(name),
      });
    }
  }
  if (!buyers.length)
    invalid("No positive buyer revenue. Confirm zero separately.");
  return {
    source: "Lead Prosper",
    method: "API",
    through,
    at: new Date().toISOString(),
    lines: [],
    counts,
    buyers,
  };
}
export async function pullProsper(
  through: string,
  token: string,
  send: typeof fetch = fetch,
): Promise<Report> {
  const start = checkPeriod(through);
  if (!/^[\x21-\x7e]{8,2048}$/.test(token))
    invalid("Connect a Lead Prosper read-only token.");
  const url = new URL("https://api.leadprosper.io/public/v2/stats");
  url.search = new URLSearchParams({
    start_date: start,
    end_date: through,
    timezone: "America/New_York",
    group: "day",
  }).toString();
  for (const id of Object.values(campaignIds))
    url.searchParams.append("campaign[]", String(id));
  try {
    const response = await send(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    if (response.status !== 200) {
      void response.body?.cancel().catch(() => {});
      const retry = response.headers.get("retry-after") || "";
      const time = /^\d+$/.test(retry)
        ? Date.now() + Number(retry) * 1000
        : Date.parse(retry);
      throw new ReportFailure(
        "Lead Prosper reporting failed (HTTP " + response.status + ").",
        Number.isFinite(time) ? time : 0,
      );
    }
    return readProsper(
      await readBoundedResponseJson(response, "Lead Prosper", 8 * 1024 * 1024),
      through,
    );
  } catch (e) {
    if (e instanceof ReportFailure) throw e;
    invalid(
      "Lead Prosper did not return a complete report. Check the connection and date range.",
    );
  }
}
export function quinReport(
  through: string,
  runs: (Pick<
    RevenueRun,
    | "leadRevenue"
    | "clickRevenue"
    | "revenue"
    | "createdAt"
    | "periodStart"
    | "periodEnd"
    | "currency"
    | "status"
  > & { reconciledZeros?: string[] })[],
): Report {
  const start = checkPeriod(through);
  if (
    runs.length !== 2 ||
    runs.some(
      (r) =>
        r.periodStart !== start ||
        r.periodEnd !== through ||
        r.status !== "pulled" ||
        r.currency !== "USD" ||
        !Number.isFinite(Date.parse(r.createdAt)) ||
        r.leadRevenue == null ||
        r.clickRevenue == null,
    )
  )
    invalid("QuinStreet needs complete Auto and Home reports in USD.");
  const lines = runs.flatMap((r, i) =>
    splitLines(
      "QuinStreet",
      coverage[i],
      r.leadRevenue!,
      r.clickRevenue!,
      r.revenue,
    ),
  );
  const reconciledZeros = runs.flatMap((run, i) =>
    (run.reconciledZeros ?? []).map(day => productLabels[coverage[i]] + " " + day),
  );
  return {
    source: "QuinStreet",
    method: "API",
    ...(reconciledZeros.length ? { reconciledZeros } : {}),
    lines,
    through,
    at: runs.map((r) => r.createdAt).sort()[0],
  };
}
type Rule = Extract<RevenuePartner, { source: "quinstreet" }>;
// Never forward arbitrary remote errors or credential names to the browser.
export function quinPreviewMessage(cause: unknown): string {
  if (cause instanceof QuinStreetCoverageError || cause instanceof ReportFailure) return cause.message;
  const message = cause instanceof Error ? cause.message : "";
  if (/^(ACP|HCP) · leads and clicks do not match total revenue\.$/.test(message)) return message;
  if (/^Missing /.test(message)) return "Check the server connection for QuinStreet.";
  if (/^QuinStreet QMP authorization/.test(message)) return "QuinStreet authorization failed. Check the reporting connection.";
  if (/^QuinStreet QMP report/.test(message)) return "QuinStreet could not download the requested report. Check QMP availability.";
  if (/^QuinStreet is already downloading/.test(message)) return "QuinStreet is busy. Wait for the current download to finish.";
  if (/^QuinStreet report /.test(message)) return "Check the saved QMP report columns and row count.";
  return "QuinStreet reporting service unavailable. Try again later.";
}

export async function pullConfiguredQuin(
  through: string,
  partners: RevenuePartner[],
  read: (p: Rule, start: string, end: string) => Promise<RevenueRun & { reconciledZeros?: string[] }>,
) {
  const start = checkPeriod(through);
  const rules = coverage.map((project) => {
    const valid = partners.filter(
      (p): p is Rule =>
        p.source === "quinstreet" &&
        p.enabled &&
        p.currency === "USD" &&
        p.categoryField === "category" &&
        p.revenueField === "total_earn" &&
        p.categoryValue.trim().toLowerCase() ===
          productLabels[project].toLowerCase() + " insurance",
    );
    if (valid.length !== 1)
      invalid(
        "Expected one enabled QuinStreet rule for " +
          productLabels[project] +
          ".",
      );
    return valid[0];
  });
  const runs = [];
  for (const rule of rules) runs.push(await read(rule, start, through));
  return quinReport(through, runs);
}
export async function localQuin(
  through: string,
  creds: { clientId: string; clientSecret: string; reportKey: string },
  send: typeof fetch,
) {
  const periodStart = checkPeriod(through);
  if (
    ![creds.clientId, creds.clientSecret, creds.reportKey].every(
      (k) => typeof k === "string" && /^[!-~]{2,512}$/.test(k),
    ) ||
    !/^[\w-]+$/.test(creds.reportKey)
  )
    invalid("The local test needs a QMP client ID, secret and report key.");
  const raw = await downloadQuinStreetReport(
    { ...creds, periodStart, periodEnd: through },
    send,
  );
  const at = new Date().toISOString();
  return quinReport(
    through,
    coverage.map((project) => {
      const filter = {
        categoryField: "category",
        categoryValue: productLabels[project] + " Insurance",
      };
      const summary = summarizeQuinStreetReport(raw, "total_earn", filter);
      const reconciledZeros: string[] = [];
      const issue = dailyReportIssue(raw, filter, periodStart, through, reconciledZeros);
      if (issue) invalid(project + " · " + issue);
      return {
        ...summary,
        reconciledZeros,
        periodStart,
        periodEnd: through,
        createdAt: at,
        status: "pulled",
        currency: "USD",
      };
    }),
  );
}
