export const dashboardPageLabels = {
  overview: "Overview", preview: "Preview", owner: "Partner dashboard", "amin-preview": "Preview Amin’s dashboard",
  management: "Management", "media-spend": "Media spend", redtrack: "RedTrack",
  "media-funding": "Provider funds", banks: "Banks", analytics: "Analytics",
  distribution: "Distribution", "cash-flow": "Cash flow", "cash-flow-invoices": "Open invoices", "cash-flow-received": "Received Cash Flow reports",
  revenue: "Revenue", invoices: "Invoices", expenses: "Expenses", documents: "Documents",
  "top-ups": "Top-up requests", contracts: "Contracts", providers: "Companies", settings: "Settings",
  "activity-log": "Activity Log"
} as const;
export type DashboardPage = keyof typeof dashboardPageLabels;
export const dashboardPages = Object.keys(dashboardPageLabels) as DashboardPage[];
export const activityDayMs = 86_400_000;
export const activityRetentionDays = 180;
export function validActivityDays(value: string): boolean {
  return /^[1-9]\d{0,2}$/.test(value) && Number(value) <= activityRetentionDays;
}
export const activityKindLabels = {
  login: "Signed in", logout: "Signed out", view: "Page visit", action: "Action"
} as const;
export type ActivityKind = keyof typeof activityKindLabels;
export type DashboardEvent = {
  id: string; at: number; username: string; kind: ActivityKind; detail: string; status?: number;
};
export type DashboardUsage = { username: string; minutes: number; lastActiveAt: number };
export type ActivityReportPage = {
  events: DashboardEvent[]; cursor: string | null; usage: DashboardUsage[]; users: string[];
};

const pageSections: Partial<Record<DashboardPage, Readonly<Record<string, string>>>> = {
  banks: { wise: "Wise", revolut: "Revolut", slash: "Slash", amex: "Amex", mercury: "Mercury", flex: "Flex", kraken: "Kraken", trust: "Trust", holdings: "Holdings" },
  "media-spend": { accounts: "Cognitive accounts", businessManagers: "Cognitive business managers", providers: "Cognitive providers", wagner: "Wagner" },
  management: { summary: "Summary", performance: "Performance", ledger: "Ledger", ownership: "Ownership", breakdown: "Breakdown" },
  owner: { "cash-flow": "Cash Flow", results: "Monthly results", transactions: "Transactions", "sign-off": "Sign-off" }
};
export function activitySectionLabel(page: DashboardPage, section: unknown) {
  const sections = pageSections[page];
  return typeof section === "string" && sections && Object.hasOwn(sections, section) ? sections[section] : null;
}
export function activitySection(page: DashboardPage, search: URLSearchParams) {
  let key: string | null = null;
  if (page === "banks") key = search.get("bankView");
  if (page === "owner") key = search.get("ownerView");
  if (page === "management") key = search.get("managementSection") ?? "summary";
  if (page === "media-spend") key = search.get("mediaTeam") === "wagner" ? "wagner" : search.get("mediaView") ?? "accounts";
  return activitySectionLabel(page, key) ? key : null;
}
