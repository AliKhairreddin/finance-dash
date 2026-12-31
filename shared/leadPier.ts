// Verified against the organization directory for the Amin account.
// LMR Home and unqualified Home Data belong to different users.
export const leadPierChannels = [
  {
    key: "23927",
    user: "Inch Dig LMR Email",
    project: "ACP",
    label: "LeadPier email",
  },
  {
    key: "23928",
    user: "Inch Dig LMR SMS",
    project: "ACP",
    label: "LeadPier SMS",
  },
  {
    key: "26111",
    user: "Inch Dig Home Data Email",
    project: "HCP",
    label: "LeadPier email",
  },
  {
    key: "26110",
    user: "Inch Dig Home Data SMS",
    project: "HCP",
    label: "LeadPier SMS",
  },
] as const;
export const leadPierUsersUrl =
  "https://dash.leadpier.com/organization-statistics/leads/users";
export const leadPierUsersHeader =
  "P. Key\tUser\tVisitors\tLeads\tLeads %\tSold Leads\tSold Leads %\tRevenue\tEPL\tEPV";
export const normalizedUser = (s: string) =>
  s.trim().replace(/\s+/g, " ").toLowerCase();
export function leadPierChannel(project: string, label: string) {
  return leadPierChannels.find(
    (c) => c.project === project && c.label === label,
  );
}
