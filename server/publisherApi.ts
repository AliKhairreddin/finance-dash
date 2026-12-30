import {
  closedWeek,
  daysForWeek,
  moneyCents,
  verifyTotal,
  type PublisherWeek,
  type ReportLine,
} from "../shared/publisherWeek";
const buygoods = "https://api.clickcrm.com/affiliates/v1/byday";
const madrivo = "https://api.eflow.team/v1/affiliates/reporting/entity";
export type PublisherAuth =
  | { source: "BuyGoods"; affiliate: string; token: string }
  | { source: "Madrivo"; token: string };
export function parsePublisherAuth(
  source: "BuyGoods" | "Madrivo",
  input: string,
): PublisherAuth {
  if (source === "BuyGoods") {
    let link: URL;
    try {
      link = new URL(input.trim());
    } catch {
      throw Error("Use the BuyGoods Sales by day link.");
    }
    if (
      link.origin + link.pathname !== buygoods ||
      link.hash ||
      link.username ||
      link.password ||
      link.searchParams.get("response_type") !== "json"
    )
      throw Error("Use the official Sales by day JSON link.");
    const affiliate = link.searchParams.get("a") || "",
      token = link.searchParams.get("token") || "";
    if (
      !affiliate.trim() ||
      !token.trim() ||
      link.searchParams.getAll("a").length !== 1 ||
      link.searchParams.getAll("token").length !== 1
    )
      throw Error("Incomplete or repeated credentials.");
    return { source, affiliate, token };
  }
  if (
    !/^[!-~]{8,500}$/.test(input.trim()) ||
    input.includes("INSERT_API_KEY_HERE") ||
    input.includes("://")
  )
    throw Error("Use a partner API key issued by Madrivo.");
  return { source, token: input.trim() };
}
type Obj = Record<string, unknown>;
function object(v: unknown): Obj {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw Error("Incomplete report.");
  return v as Obj;
}
function array(v: unknown) {
  if (!Array.isArray(v) || v.length > 7)
    throw Error("Expected seven daily rows.");
  return v as unknown[];
}
export function parseBuyGoods(
  data: unknown,
  start: string,
  account: string,
): PublisherWeek {
  const end = closedWeek(start);
  const report = object(data);
  if (report.error || report.success === false)
    throw Error("BuyGoods did not return a valid report.");
  let gross = 0,
    voided = 0;
  // byday returns an offset even on a short final page. A seven-day range is
  // below the 50-row page limit and must contain exactly one entry per date.
  const rows = array(report.data).map((v) => {
    const r = object(v);
    const g = moneyCents(r.gross_commissions),
      refund = Math.abs(moneyCents(r.voided_commissions)),
      net = moneyCents(r.net_commissions);
    if (g - refund !== net)
      throw Error("Gross and voided commissions do not reconcile.");
    gross += g;
    voided += refund;
    return { label: String(r.date), amount: net / 100 };
  });
  daysForWeek(start, rows);
  return {
    source: "BuyGoods",
    via: "API",
    basis: "Net commissions · all offers",
    account,
    start,
    end,
    amount: (gross - voided) / 100,
    gross: gross / 100,
    voided: voided / 100,
    rows,
    rounding: 0,
    checkedAt: new Date().toISOString(),
  };
}
export function parseMadrivo(
  data: unknown,
  start: string,
  account: string,
): PublisherWeek {
  const end = closedWeek(start);
  const report = object(data);
  if (report.error || report.success === false)
    throw Error("Madrivo did not return a valid report.");
  const amount = moneyCents(object(report.summary).revenue) / 100;
  const rows: ReportLine[] = array(object(report.table).rows).map((v) => {
    const row = object(v);
    const columns = array(row.columns);
    if (columns.length !== 1) throw Error("Expected one date dimension.");
    const col = object(columns[0]);
    if (col.column_type !== "date") throw Error("Missing Madrivo day.");
    const date = [col.id, col.label]
      .map(String)
      .find((t) => /^\d{4}-\d\d-\d\d$/.test(t));
    if (!date) throw Error("Unexpected date format.");
    return {
      label: date,
      amount: moneyCents(object(row.reporting).revenue) / 100,
    };
  });
  daysForWeek(start, rows);
  return {
    source: "Madrivo",
    account,
    via: "API",
    basis: "Daily revenue · Eastern time",
    start,
    end,
    rows,
    amount,
    rounding: verifyTotal(rows, amount, 1),
    checkedAt: new Date().toISOString(),
  };
}
export async function fetchPublisherWeek(
  auth: PublisherAuth,
  start: string,
  account: string,
  http = fetch,
) {
  const end = closedWeek(start),
    url = new URL(auth.source === "BuyGoods" ? buygoods : madrivo);
  const init: RequestInit = {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(18000),
    headers: { Accept: "application/json" },
  };
  if (auth.source === "BuyGoods") {
    url.search = new URLSearchParams({
      a: auth.affiliate,
      token: auth.token,
      date_from: start,
      date_to: end,
      response_type: "json",
    }).toString();
  } else {
    init.method = "POST";
    init.headers = {
      "x-eflow-api-key": auth.token,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    init.body = JSON.stringify({
      timezone_id: 80,
      currency_id: "USD",
      from: start,
      to: end,
      columns: [{ column: "date" }],
      customer_value_columns: [],
      query: {
        filters: [],
        exclusions: [],
        metric_filters: [],
        user_metrics: [],
        settings: {},
      },
    });
  }
  let response: Response;
  try {
    response = await http(url, init);
  } catch {
    throw Error("Report request failed. Check access and try again later.");
  }
  if (!response.ok)
    throw Error(
      response.status === 429
        ? "Report temporarily rate-limited. Try later."
        : response.status === 403 || response.status === 401
          ? "Check reporting permissions."
          : "Report unavailable.",
    );
  let data: unknown;
  try {
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let raw = "",
      size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 512000) {
        await reader.cancel();
        throw Error();
      }
      raw += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(raw + decoder.decode());
  } catch {
    throw Error("Expected a complete JSON report.");
  }
  return auth.source === "BuyGoods"
    ? parseBuyGoods(data, start, account)
    : parseMadrivo(data, start, account);
}
