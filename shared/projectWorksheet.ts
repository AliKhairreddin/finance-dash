// Source amounts are already dated and scoped to one project and one accounting month.
export const coverageProjects = ["ACP", "HCP", "Data Grande"];
// Use the timestamp on the original report, even when it was read from cache.
// QMP product rules can use a billing timezone unrelated to publisher cutoffs.
// Hold it until Pacific midnight as a conservative US reporting boundary.
export function openReportingDay(source: string, through: string, at: string) {
  if (!Number.isFinite(Date.parse(at)))
    throw Error("Invalid report timestamp.");
  if (source === "Data Grande") return false; // Verify the Optics cutoff in the report.
  const timeZone =
    source === "Lead Prosper" ? "America/New_York" : "America/Los_Angeles";
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
  return through >= day;
}
export function sourceLabels(project: string) {
  const spend = [
    "Meta",
    "Google",
    "TikTok",
    "OpenAI",
    "Other media",
    "Agency commission",
    "Cashback",
    "Operating costs",
  ];
  if (project === "Data Grande")
    return ["Actual revenue · all campaigns, excluding Postback", ...spend];
  return [
    "Lead Prosper · other direct buyers",
    "ExchangeFlo / shared",
    "AWL before returns",
    "Matched AWL returns",
    "EverQuote",
    "TVSA / Equoto",
    "QuinStreet leads",
    "QuinStreet clicks",
    "MediaAlpha leads",
    "MediaAlpha clicks",
    "LeadPier SMS",
    "LeadPier email",
    "Minerva leads",
    "Minerva clicks",
    ...(project === "ACP"
      ? ["YAN leads", "YAN clicks", "Confirmed Data Grande spend in ACP"]
      : []),
    ...spend,
    ...(project === "ACP" ? ["Confirmed Data Grande revenue in ACP"] : []),
  ];
}
export type Sheet = {
  through: string;
  values: number[];
  checked: boolean;
  checks?: {
    source: string;
    through: string;
    at: string;
    method: string;
    leads?: number;
    fields: number[];
    amounts: number[];
  }[];
};
// Tiers in cents. Accumulate hundredths of cents before the single rounding.
export function kushayCommission(grossCents: number) {
  let left = Math.max(0, grossCents),
    total = 0;
  for (const [width, percent] of [
    [1000000, 10],
    [4000000, 5],
    [10000000, 3],
    [Infinity, 2],
  ]) {
    const n = Math.min(left, width);
    total += n * percent;
    left -= n;
  }
  return Math.round(total / 100);
}
export function worksheetResult(project: string, values: number[]) {
  const names = sourceLabels(project);
  if (
    !coverageProjects.includes(project) ||
    values.length !== names.length ||
    values.some(
      (v) => !Number.isFinite(v) || v < 0 || Math.round(v * 100) / 100 !== v,
    )
  )
    throw Error("Check each source amount in USD.");
  const get = (name: string) =>
    Math.round(100 * (values[names.indexOf(name)] ?? 0));
  const sum = (keys: string[]) => keys.reduce((s, n) => s + get(n), 0);
  const shared = sum([
    "Minerva leads",
    "Minerva clicks",
    "YAN leads",
    "YAN clicks",
  ]);
  const share = Math.round(shared / 2);
  const spend = sum(["Meta", "Google", "TikTok", "OpenAI", "Other media"]);
  const overlap = get("Confirmed Data Grande spend in ACP");
  if (overlap > spend) throw Error("Confirmed overlap exceeds spend.");
  if (get("Matched AWL returns") > get("AWL before returns"))
    throw Error("Check AWL returns against the original amount.");
  // Buyer reports already contain all shared traffic. Never add those rows as buyers.
  const buyers = sum(
    project === "Data Grande"
      ? [names[0]]
      : names
          .slice(0, names.indexOf("Minerva leads"))
          .filter((k) => !k.startsWith("Matched")),
  );
  const returns = get("Matched AWL returns");
  const duplicate = get("Confirmed Data Grande revenue in ACP");
  if (duplicate + returns + shared > buyers)
    throw Error(
      "Check buyer totals. Include shared traffic once, before deductions.",
    );
  const netBuyers = buyers - returns - duplicate - share;
  const media = spend - overlap;
  const agency = get("Agency commission") - get("Cashback");
  const gross = netBuyers - media - agency;
  const commission = project === "Data Grande" ? 0 : kushayCommission(gross);
  const fixed = project === "ACP" ? 350000 : 0;
  const totals = {
    revenue: netBuyers / 100,
    spend: media / 100,
    fees: (agency + commission) / 100,
    expenses: (get("Operating costs") + fixed) / 100,
  };
  return {
    totals,
    buyers: buyers / 100,
    share: share / 100,
    returns: returns / 100,
    duplicate: duplicate / 100,
    agency: agency / 100,
    gross: gross / 100,
    commission: commission / 100,
    fixed: fixed / 100,
    net: (gross - commission - fixed - get("Operating costs")) / 100,
  };
}
export function sourceTotals(project: string, values: number[]) {
  return worksheetResult(project, values).totals;
}
export function approvedCoverage(
  year: string,
  period: string,
  dates: string[],
) {
  const available = new Set(
    dates
      .filter((d) => d.startsWith(year + "-"))
      .map((d) => Number(d.slice(5, 7))),
  );
  const start =
    period === "YTD"
      ? 1
      : period.startsWith("Q")
        ? (Number(period[1]) - 1) * 3 + 1
        : Number(period);
  const end =
    period === "YTD"
      ? Math.max(0, ...available)
      : period.startsWith("Q")
        ? start + 2
        : start;
  const included: number[] = [],
    missing: number[] = [];
  for (let i = start; i <= end; i++) {
    if (!available.has(i)) missing.push(i);
    else if (!missing.length) included.push(i);
  }
  return { included, missing };
}
