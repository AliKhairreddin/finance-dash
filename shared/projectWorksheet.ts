// Source amounts are already dated and scoped to one project and one accounting month.
export const coverageProjects = ["ACP", "HCP", "Data Grande"];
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
  ];
}
export type Sheet = { through: string; values: number[]; checked: boolean };
export function sourceTotals(project: string, values: number[]) {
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
  const direct = sum(
    names
      .slice(0, names.indexOf("Meta"))
      .filter((k) => !k.startsWith("Confirmed") && !k.startsWith("Matched")),
  );
  return {
    revenue: (direct - get("Matched AWL returns") - share) / 100,
    spend: (spend - overlap) / 100,
    expenses: get("Operating costs") / 100,
    fees: (get("Agency commission") - get("Cashback")) / 100,
  };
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
