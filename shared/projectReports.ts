import {
  advance,
  beirutDay,
  monday,
  validDay,
  type Project,
} from "./financeClose";
import {
  openReportingDay,
  sourceLabels,
  sourceTotals,
} from "./projectWorksheet";
import { leadPierChannel } from "./leadPier";
export const sources = [
  "Lead Prosper",
  "QuinStreet",
  "MediaAlpha",
  "Data Grande",
  "LeadPier",
] as const;
export type Source = (typeof sources)[number];
export type Coverage = "ACP" | "HCP" | "Data Grande";
export type Item = { project: Coverage; label: string; amount: number };
export type Buyer = {
  project: "ACP" | "HCP";
  id: number;
  name: string;
  gross: number;
  returned: number;
  destination: string;
};
export type Report = {
  source: Source;
  through: string;
  at: string;
  method: "API" | "Report";
  lines: Item[];
  buyers?: Buyer[];
  counts?: number[];
  campaigns?: number;
  reconciledZeros?: string[];
  pending?: boolean;
};
export const firstDay = (through: string) => through.slice(0, 7) + "-01";
export const priorSunday = (today = beirutDay()) => advance(monday(today), -1);
export function checkPeriod(through: string, today = beirutDay()) {
  if (!validDay(through) || through >= today)
    throw Error("Select a completed day in Beirut.");
  return firstDay(through);
}
export const buyerDestinations = [
  "Review",
  "ExchangeFlo / shared",
  "AWL before returns",
  "EverQuote",
  "TVSA / Equoto",
  "Lead Prosper · other direct buyers",
  "Exclude",
];
export const campaignIds = { ACP: 29264, HCP: 34982 } as const;
export const productLabels = { ACP: "Auto", HCP: "Home" } as const;
export function externalBuyer(s: string) {
  return /\b(media ?alpha|quin ?street|lead ?pier|data ?grande|minerva|yan|qmp)\b/.test(
    s.toLowerCase().replace(/[^a-z0-9]+/g, " "),
  );
}
export function guessBuyer(s: string) {
  const name = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const rules = [
    /\bexchange ?flo(w)?\b/,
    /\b(awl|all web leads)\b/,
    /\bever ?quote\b/,
    /\b(tvsa|equoto)\b/,
  ];
  if (externalBuyer(name)) return "Exclude";
  const matched = rules.flatMap((r, i) =>
    r.test(name) ? [buyerDestinations[i + 1]] : [],
  );
  return matched.length === 1 ? matched[0] : "Review";
}
export function buyerLines(buyers: Buyer[]) {
  const items: Item[] = [];
  function add(project: Coverage, label: string, amount: number) {
    const row = items.find((x) => x.project === project && x.label === label);
    if (row) row.amount = (cents(row.amount) + cents(amount)) / 100;
    else items.push({ project, label, amount });
  }
  for (const b of buyers) {
    if (
      !buyerDestinations.includes(b.destination) ||
      b.destination === "Review"
    )
      throw Error("Assign or exclude each buyer before using this report.");
    if (b.destination === "Exclude") continue;
    if (externalBuyer(b.name))
      throw Error("Use the dedicated report for this buyer.");
    if (b.destination === "AWL before returns") {
      add(b.project, b.destination, b.gross);
      add(b.project, "Matched AWL returns", b.returned);
    } else
      add(b.project, b.destination, (cents(b.gross) - cents(b.returned)) / 100);
  }
  return items;
}
export function cents(n: unknown): number {
  if (
    typeof n !== "number" ||
    !Number.isFinite(n) ||
    n < 0 ||
    !Number.isSafeInteger(Math.round(n * 100)) ||
    Math.abs(n * 100 - Math.round(n * 100)) > 0.00001
  )
    throw Error("Expected a nonnegative USD amount in cents.");
  return Math.round(n * 100);
}
export function usdInput(value: string) {
  const clean = value.trim().replace(/^\$\s*/, "");
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(clean))
    throw Error("Check each amount. Use a reported zero for zero revenue.");
  return cents(Number(clean.replaceAll(",", ""))) / 100;
}
export function splitLines(
  source: "QuinStreet" | "MediaAlpha",
  project: "ACP" | "HCP",
  leads: number,
  clicks: number,
  total: number,
): Item[] {
  if (cents(leads) + cents(clicks) !== cents(total))
    throw Error(project + " · leads and clicks do not match total revenue.");
  return [
    { project, label: source + " leads", amount: leads },
    { project, label: source + " clicks", amount: clicks },
  ];
}
function rowValues(row: string, sep: string) {
  const fields: string[] = [];
  let quoted = false,
    value = "";
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (quoted && row[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      fields.push(value.trim());
      value = "";
    } else value += c;
  }
  if (quoted) throw Error("Unclosed quote in report.");
  return [...fields, value.trim()];
}
export function mediaReport(text: string, through: string): Report {
  checkPeriod(through);
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (rows.length < 3 || text.length > 150000)
    throw Error("Use Publisher Reports grouped by Product in Pacific time.");
  const sep = rows[0].includes("\t") ? "\t" : ",";
  const [header, ...body] = rows.map((row) => rowValues(row, sep));
  const keys = header.map((v) => v.toLowerCase().replace(/[^a-z]/g, ""));
  function col(...names: string[]) {
    const matches = keys.flatMap((k, i) => (names.includes(k) ? [i] : []));
    if (matches.length !== 1)
      throw Error(
        "Expected Product, Clk Rev, Lead Rev and Revenue, each once.",
      );
    return matches[0];
  }
  const prod = col("product"),
    lead = col("leadrev", "leadrevenue"),
    click = col("clkrev", "clickrev", "clickrevenue"),
    sum = col("revenue", "totalrevenue");
  const lines: Item[] = [];
  let total: number[] | undefined;
  for (const row of body) {
    if (row.length !== header.length)
      throw Error("Report columns do not match the header.");
    const label = row[prod].toLowerCase(),
      l = usdInput(row[lead]),
      c = usdInput(row[click]),
      r = usdInput(row[sum]);
    if (label === "total") {
      if (total) throw Error("Duplicate total.");
      total = [l, c, r];
      continue;
    }
    const project = /^auto( insurance)?$/.test(label)
      ? "ACP"
      : /^home( insurance)?$/.test(label)
        ? "HCP"
        : null;
    if (!project || lines.some((t) => t.project === project))
      throw Error("Use one Auto and one Home row, grouped only by Product.");
    lines.push(...splitLines("MediaAlpha", project, l, c, r));
  }
  if (lines.length !== 4) throw Error("Both Auto and Home are required.");
  if (
    total &&
    (cents(total[0]) !== cents(lines[0].amount) + cents(lines[2].amount) ||
      cents(total[1]) !== cents(lines[1].amount) + cents(lines[3].amount) ||
      cents(total[2]) !== cents(total[0]) + cents(total[1]))
  )
    throw Error("Published total does not match Auto and Home.");
  return {
    source: "MediaAlpha",
    through,
    at: new Date().toISOString(),
    method: "Report",
    lines,
  };
}
export function grandeReport(
  text: string,
  through: string,
  total: string,
): Report {
  const from = checkPeriod(through);
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (rows.length < 2 || text.length > 250000)
    throw Error("Paste the campaign or daily report including headers.");
  // The first cell of an Optics campaign can wrap over several lines when
  // copied from the portal. Only join continuations inside a CID cell.
  const sep = rows[0].includes("\t") ? "\t" : ",";
  const header = rowValues(rows[0], sep);
  const records: string[] = [];
  for (const line of rows.slice(1)) {
    const previous = records.at(-1);
    if (
      sep === "\t" &&
      previous &&
      /^"?cid\s*\d+/i.test(previous) &&
      !previous.includes("\t") &&
      !/^"?cid\s*\d+/i.test(line)
    )
      records[records.length - 1] += " " + line;
    else records.push(line);
  }
  const body = records.map((row) => rowValues(row, sep));
  const keys = header.map((v) => v.toLowerCase().trim()),
    ci = keys.indexOf("campaign"),
    di = keys.indexOf("date"),
    ri = keys.indexOf("revenue");
  if (ci < 0 || ri < 0 || new Set(keys).size !== keys.length)
    throw Error(
      "Use Campaign and Revenue. Postback revenue cannot replace Revenue.",
    );
  const seen = new Set<string>(),
    days = new Set<string>(),
    ids = new Set<string>();
  let sum = 0;
  for (const row of body) {
    const id = row[ci]?.match(/^cid\s*0*(\d+)\b/i)?.[1],
      date = di < 0 ? "" : row[di];
    if (
      row.length !== header.length ||
      !id ||
      seen.has(id + "|" + date) ||
      /cid\s*\d+.*cid\s*\d+/i.test(row[ci])
    )
      throw Error(
        "Expected unique campaign IDs for each date. Omit the total row.",
      );
    if (
      keys.includes("company") &&
      row[keys.indexOf("company")].trim().toUpperCase() !== "DIGITAL NUDGE"
    )
      throw Error("Use only the Digital Nudge campaign report.");
    if (di >= 0 && (!validDay(date) || date < from || date > through))
      throw Error("A campaign date is outside this period. Use YYYY-MM-DD.");
    seen.add(id + "|" + date);
    days.add(date);
    ids.add(id);
    sum += cents(usdInput(row[ri]));
  }
  if (di >= 0 && days.size !== Number(through.slice(-2)))
    throw Error("Daily revenue coverage is incomplete.");
  if (sum !== cents(usdInput(total)))
    throw Error("Campaign amounts differ from the reported Revenue.");
  return {
    source: "Data Grande",
    through,
    at: new Date().toISOString(),
    method: "Report",
    campaigns: ids.size,
    pending: /review pending/i.test(text),
    lines: [
      {
        project: "Data Grande",
        label: "Actual revenue · all campaigns, excluding Postback",
        amount: sum / 100,
      },
    ],
  };
}
export function prepareProjects(
  projects: Project[],
  report: Report,
  month: string,
) {
  checkPeriod(report.through);
  if (report.through !== month || report.pending)
    throw Error("Check the report cutoff and pending rows.");
  if (openReportingDay(report.source, report.through, report.at)) {
    const zone = report.source === "Lead Prosper" ? "Eastern" : "Pacific";
    throw Error(
      "Preview only. This report was captured before the end of " +
        report.through +
        " (" +
        zone +
        " time). Refresh the report after midnight or choose an earlier cutoff.",
    );
  }
  const lines =
    report.source === "Lead Prosper"
      ? buyerLines(report.buyers ?? [])
      : report.lines;
  if (!lines.length) throw Error("No eligible revenue rows.");
  for (const line of lines) {
    if (
      report.source === "LeadPier" &&
      (report.method !== "Report" || !leadPierChannel(line.project, line.label))
    )
      throw Error("Invalid LeadPier project or channel.");
    if (projects.filter((p) => p.project === line.project).length !== 1)
      throw Error("Expected exactly one worksheet for " + line.project);
  }
  if (
    report.source !== "Data Grande" &&
    report.source !== "LeadPier" &&
    ["ACP", "HCP"].some((name) => !lines.some((x) => x.project === name))
  )
    throw Error(
      "Missing Auto or Home buyer rows. Verify both product reports.",
    );
  if (
    report.source === "Data Grande" &&
    lines.some((x) => x.project !== "Data Grande")
  )
    throw Error("Use the Data Grande worksheet only.");
  if (report.source === "LeadPier") {
    for (const p of projects) {
      const previous = p.worksheet?.checks?.find(
        (c) => c.source === "LeadPier",
      );
      if (!previous) continue;
      if (previous.through > report.through)
        throw Error("A later LeadPier report already exists.");
      const labels = sourceLabels(p.project);
      if (
        previous.fields.some(
          (i) =>
            !lines.some(
              (l) => l.project === p.project && l.label === labels[i],
            ),
        )
      )
        throw Error(
          "A previously imported LeadPier channel is missing. Verify the report before replacing amounts.",
        );
    }
  }
  return projects.map((p) => {
    const patch = lines.filter((l) => l.project === p.project);
    if (!patch.length) return p;
    if (!p.worksheet && p.mode !== "pending")
      throw Error(
        "Review " +
          p.project +
          " in the worksheet before replacing manual totals.",
      );
    const labels = sourceLabels(p.project);
    if (p.worksheet && p.worksheet.values.length !== labels.length)
      throw Error("Review the existing worksheet before importing.");
    const values = p.worksheet ? [...p.worksheet.values] : labels.map(() => 0);
    const checks = p.worksheet?.checks ?? [];
    const old = checks.find((c) => c.source === report.source);
    if (
      (old && old.through > report.through) ||
      (p.worksheet?.checked && p.worksheet.through > report.through)
    )
      throw Error("A later report already exists for " + p.project + ".");
    const fields = patch.map((line) => {
      const i = labels.indexOf(line.label);
      if (
        i < 0 ||
        !(report.source === "Lead Prosper"
          ? [...buyerDestinations.slice(1, 6), "Matched AWL returns"].includes(
              line.label,
            )
          : report.source === "Data Grande"
            ? i === 0
            : line.label.startsWith(report.source + " "))
      )
        throw Error("Invalid revenue field.");
      values[i] = cents(line.amount) / 100;
      return i;
    });
    if (new Set(fields).size !== fields.length)
      throw Error("Duplicate buyer field.");
    if (old?.fields.some((i) => !fields.includes(i)))
      throw Error(
        "A previously imported field is missing. Verify the source before replacing its total.",
      );
    const next = [
      ...checks.filter((c) => c.source !== report.source),
      {
        source: report.source,
        through: report.through,
        at: report.at,
        method: report.method,
        ...(report.counts && report.source === "Lead Prosper"
          ? { leads: report.counts[p.project === "ACP" ? 0 : 1] }
          : {}),
        fields,
        amounts: fields.map((i) => values[i]),
      },
    ];
    const worksheet = {
      values,
      through: next.map((c) => c.through).sort()[0],
      checked: false,
      checks: next,
    };
    return {
      ...p,
      ...sourceTotals(p.project, values),
      mode: "detail" as const,
      worksheet,
    };
  });
}
