import {
  leadPierChannels,
  leadPierUsersHeader,
  normalizedUser,
} from "../shared/leadPier";
import {
  checkPeriod,
  usdInput,
  cents,
  type Item,
  type Report,
} from "../shared/projectReports";

function invalid(message: string): never {
  throw new Error(message);
}
function dollars(input: string) {
  if (!/^\$/.test(input.trim()))
    invalid("Use the USD Revenue column from Users.");
  return cents(usdInput(input));
}
function integer(raw: string) {
  if (!/^\d+$/.test(raw.trim()) || !Number.isSafeInteger(Number(raw)))
    invalid("Check Visitors, Leads and Sold Leads in the Users report.");
  return Number(raw);
}

// The portal copies a TSV with a Total footer but without dates. The caller must
// explicitly confirm the account and period before applying any verified lines.
export function readLeadPierUsers(input: unknown): Report {
  if (!input || typeof input !== "object" || Array.isArray(input))
    invalid("Use a Users report request.");
  const { source, from, through, usersTsv } = input as Record<string, unknown>;
  if (
    source !== "LeadPier" ||
    typeof through !== "string" ||
    from !== checkPeriod(through)
  )
    invalid("Choose the first of the month through the selected cutoff.");
  if (typeof usersTsv !== "string" || usersTsv.length > 100000)
    invalid("Copy a single aggregate Users table.");
  const rows = usersTsv
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  if (
    rows.length < 3 ||
    rows.length > 1002 ||
    rows.shift() !== leadPierUsersHeader
  )
    invalid(
      "Use the Copy button in Organization Statistics → Leads → Users. Keep all columns.",
    );
  const footer = rows.pop()!.split("\t");
  if (
    footer.length !== 10 ||
    footer[0].trim() ||
    normalizedUser(footer[1]) !== "total:"
  )
    invalid("Missing Users total. Copy the complete report without filters.");
  const ids = new Set<string>(),
    amounts = new Map<string, number>();
  let total = 0;
  const counts = [0, 0, 0],
    columns = [2, 3, 5];
  for (const row of rows) {
    const fields = row.split("\t");
    if (fields.length !== 10) invalid("A Users row is incomplete.");
    const key = fields[0].trim(),
      user = normalizedUser(fields[1]);
    if (!/^[1-9]\d{0,12}$/.test(key) || ids.has(key) || !user)
      invalid("Check missing or duplicate P. Keys in Users.");
    ids.add(key);
    const amount = dollars(fields[7]);
    total += amount;
    columns.forEach((index, i) => {
      counts[i] += integer(fields[index]);
    });
    const byID = leadPierChannels.find((c) => c.key === key);
    const byName = leadPierChannels.find(
      (c) => normalizedUser(c.user) === user,
    );
    if (byID !== byName)
      invalid(
        "The P. Key and User disagree. Check the account and organization directory.",
      );
    if (byID) amounts.set(key, amount);
  }
  if (
    !Number.isSafeInteger(total) ||
    Math.abs(total - dollars(footer[7])) > 1 ||
    columns.some(
      (index, i) =>
        !Number.isSafeInteger(counts[i]) ||
        counts[i] !== integer(footer[index]),
    )
  )
    invalid(
      "The Users rows do not reconcile to the footer. Copy the full report again.",
    );
  const lines: Item[] = [];
  for (const { key, project, label } of leadPierChannels) {
    const amount = amounts.get(key);
    if (amount !== undefined)
      lines.push({ project, label, amount: amount / 100 });
  }
  if (!lines.length)
    invalid(
      "No matching LMR or Home Data Email/SMS rows. Existing amounts stay unchanged.",
    );
  return {
    source: "LeadPier",
    method: "Report",
    through,
    at: new Date().toISOString(),
    lines,
  };
}
