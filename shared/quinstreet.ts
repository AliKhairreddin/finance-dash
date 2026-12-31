export const quinStreetReportingBaseUrl = "https://reporting.qmp.ai";
export const quinStreetMaximumReportRecords = 15_000;

export interface QuinStreetReportSummary {
  revenue: number;
  rowCount: number;
  dailyComplete?: boolean;
  dailyIssue?: string;
  reconciledZeros?: string[];
  clicks: number;
  leads: number;
  payableLeads: number;
  clickRevenue: number;
  leadRevenue: number;
  earningsPerClick?: number;
  earningsPerLead?: number;
}

interface QuinStreetReportOptions {
  categoryField: string;
  categoryValue: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function requiredColumnIndex(columns: string[], field: string): number {
  const index = columns.indexOf(field);
  if (index === -1) throw new Error(`QuinStreet report is missing column "${field}"`);
  return index;
}

function requiredCell(row: Record<string, unknown>, columnIndex: number, field: string, rowIndex: number): unknown {
  const key = String(columnIndex);
  if (!(key in row)) throw new Error(`QuinStreet report row ${rowIndex + 1} is missing column "${field}"`);
  return row[key];
}

function revenueValue(value: unknown, field: string, rowIndex: number): number {
  if (value === null) return 0;
  if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "") {
    throw new Error(`QuinStreet report row ${rowIndex + 1} has an invalid "${field}" value`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`QuinStreet report row ${rowIndex + 1} has a non-numeric "${field}" value`);
  }
  return parsed;
}

function reportRecordCount(value: unknown): number {
  const recordCount = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : Number.NaN;
  if (!Number.isInteger(recordCount) || recordCount < 0) {
    throw new Error("QuinStreet report has an invalid numberOfRecords value");
  }
  return recordCount;
}

export function summarizeQuinStreetReport(
  payload: unknown,
  revenueField: string,
  options: QuinStreetReportOptions
): QuinStreetReportSummary {
  const field = revenueField.trim();
  const categoryField = options.categoryField.trim();
  const categoryValue = options.categoryValue.trim();
  if (!field) throw new Error("QuinStreet revenue column is required");
  if (!categoryField || !categoryValue) throw new Error("QuinStreet category column and value are required");
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new Error("QuinStreet report response must contain a data object");
  }

  const { columns, records, numberOfRecords } = payload.data;
  if (!Array.isArray(columns) || !columns.every((column) => typeof column === "string" && column.trim())) {
    throw new Error("QuinStreet report response must contain a string columns array");
  }
  if (!Array.isArray(records) || !records.every(isRecord)) {
    throw new Error("QuinStreet report response must contain an indexed records array");
  }

  const recordCount = reportRecordCount(numberOfRecords);
  if (recordCount >= quinStreetMaximumReportRecords || records.length >= quinStreetMaximumReportRecords) {
    throw new Error("QuinStreet report reached the 15,000-row API limit; use a shorter date range");
  }
  if (recordCount !== records.length) {
    throw new Error("QuinStreet report record count does not match the returned rows");
  }

  const revenueIndex = requiredColumnIndex(columns, field);
  const categoryIndex = requiredColumnIndex(columns, categoryField);
  const metricFields = ["clicks", "grs_leads", "payable_leads", "click_earn", "lead_earn"] as const;
  const metricIndexes = metricFields.map(name => requiredColumnIndex(columns, name));
  const metrics = [0, 0, 0, 0, 0];
  const normalizedCategory = categoryValue.toLocaleLowerCase();
  let rowCount = 0;
  const revenue = records.reduce((total, row, rowIndex) => {
    const category = requiredCell(row, categoryIndex, categoryField, rowIndex);
    if (typeof category !== "string") {
      throw new Error(`QuinStreet report row ${rowIndex + 1} has an invalid "${categoryField}" value`);
    }
    if (category.trim().toLocaleLowerCase() !== normalizedCategory) return total;
    rowCount += 1;
    metricIndexes.forEach((columnIndex, index) => {
      const value = revenueValue(requiredCell(row, columnIndex, metricFields[index], rowIndex), metricFields[index], rowIndex);
      if (index < 3 && (!Number.isInteger(value) || value < 0)) throw new Error(`QuinStreet report has an invalid ${metricFields[index]} count`);
      metrics[index] += value;
    });
    return total + revenueValue(requiredCell(row, revenueIndex, field, rowIndex), field, rowIndex);
  }, 0);

  if (![revenue, ...metrics].every(Number.isFinite)) throw new Error("QuinStreet report totals are invalid");
  const [clicks, leads, payableLeads, clickRevenue, leadRevenue] = metrics;
  return {
    revenue: Number(revenue.toFixed(2)), rowCount, clicks, leads, payableLeads,
    clickRevenue: Number(clickRevenue.toFixed(2)), leadRevenue: Number(leadRevenue.toFixed(2)),
    ...(clicks > 0 ? { earningsPerClick: Number((clickRevenue / clicks).toFixed(4)) } : {}),
    ...(payableLeads > 0 ? { earningsPerLead: Number((leadRevenue / payableLeads).toFixed(4)) } : {})
  };
}

// Use the provider's calendar day. Never shift a timestamp via the server's timezone.
function qmpDay(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value.trim() :
    typeof value === "number" && Number.isInteger(value) ? String(value) : "";
  // Separators must match, and only an explicit midnight is allowed in a daily label.
  const iso = /^(\d{4})([-/])(\d\d)\2(\d\d)(?:[ T]00:00:00(?:\.0+)?Z?)?$/.exec(raw);
  const compact = /^(\d{4})(\d\d)(\d\d)$/.exec(raw);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  let day = "";
  if (iso) day = [iso[1], iso[3], iso[4]].join("-");
  else if (compact) day = compact.slice(1).join("-");
  else if (us) day = [us[3], us[1].padStart(2, "0"), us[2].padStart(2, "0")].join("-");
  return day && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day ? day : undefined;
}

// A single explicit null can be proved zero only if the other reported component
// equals the day's total exactly, before rounding. Never infer an amount from counts.
function exactAmount(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return;
  const raw = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) return;
  const [whole, fraction = ""] = raw.split(".");
  return whole.replace(/^0+(?=\d)/, "") + "." + fraction.replace(/0+$/, "");
}

// Project worksheets need exactly one complete row per product and day, including zero days.
// Only controlled messages and validated dates may leave the reporting service.
export function dailyReportIssue(payload: unknown, filter: QuinStreetReportOptions, start: string, end: string, reconciledZeros: string[] = []): string | undefined {
  if (!isRecord(payload) || !isRecord(payload.data)) return "Missing report.";
  const { columns, records } = payload.data;
  if (!Array.isArray(columns) || !Array.isArray(records)) return "Missing report rows.";
  const days = columns.flatMap((name, i) =>
    typeof name === "string" && /^(date|day|date[ _-]daily|daily_date|report_date|date_day)$/i.test(name.trim()) ? [i] : []);
  if (days.length !== 1) return "Choose a single Date-Daily column in the saved QMP report.";
  const category = columns.indexOf(filter.categoryField);
  if (category < 0) return "Missing category column.";
  if (qmpDay(start) !== start || qmpDay(end) !== end || start > end) return "Invalid period.";
  const dates = new Set<string>();
  for (const row of records) {
    if (!isRecord(row) || typeof row[category] !== "string") return "Invalid category.";
    if (String(row[category]).trim().toLowerCase() !== filter.categoryValue.trim().toLowerCase()) continue;
    const d = qmpDay(row[days[0]]);
    if (!d) return "Unrecognized daily date. Check Date-Daily in QMP.";
    if (d < start || d > end) return "Day outside requested period: " + d + ".";
    if (dates.has(d)) return "Duplicate day: " + d + ". Check grouping by product.";
    const total = exactAmount(row[columns.indexOf("total_earn")]);
    if (total === undefined) return "Missing or invalid total_earn on " + d + ".";
    const lead = row[columns.indexOf("lead_earn")], click = row[columns.indexOf("click_earn")];
    if (lead == null || click == null) {
      const missing = lead == null ? "lead_earn" : "click_earn";
      if (lead === undefined || click === undefined || exactAmount(lead ?? click) !== total)
        return "Missing " + missing + " on " + d + ".";
      reconciledZeros.push(d + (lead === null ? " leads" : " clicks"));
    }
    dates.add(d);
  }
  const first = Date.parse(start), last = Date.parse(end);
  for (let time = first; time <= last; time += 86400000) {
    const d = new Date(time).toISOString().slice(0,10);
    if (!dates.has(d)) return "Missing " + d + " (" + dates.size + " of " + (1 + (last-first)/86400000) + " days received).";
  }
  return undefined;
}

export function hasDailyReport(payload: unknown, filter: QuinStreetReportOptions, start: string, end: string) {
  return dailyReportIssue(payload, filter, start, end) === undefined;
}
