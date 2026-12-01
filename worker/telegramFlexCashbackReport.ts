import type { ConvexHttpClient } from "convex/browser";
import type { PaginationResult } from "convex/server";
import { api } from "../convex/_generated/api";
import { requireBankConnectionKey } from "../shared/bankConnectionIdentity";
import type { Transaction } from "../shared/types";
import { slashPreviousDayReportPeriod as previousBeirutDay } from "./telegramSlashDailyPeriod";

type Period = ReturnType<typeof previousBeirutDay>;
type Totals = Map<string, number>;

function add(totals: Totals, currency: string, amount: number) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid Flex report amount");
  totals.set(currency, (totals.get(currency) ?? 0) + amount);
}

function formatTotals(totals: Totals): string {
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 8 })
      .format(amount).replaceAll("\u00a0", " ")
  ).join(" · ");
}

export function buildTelegramFlexCashbackReport(transactions: readonly Transaction[], period: Period): string {
  const cards = new Map<string, { label: string; spend: Totals }>();
  const spend: Totals = new Map();
  const rebates: Totals = new Map();
  const reversals: Totals = new Map();
  const seen = new Set<string>();
  let purchases = 0;
  let unknownAdjustments = 0;
  for (const tx of transactions) {
    const details = tx.flex;
    if (tx.source !== "flex" || !details) throw new Error("Flex transaction details are missing");
    const at = Date.parse(details.occurredAt);
    if (!Number.isFinite(at)) throw new Error("Invalid Flex transaction timestamp");
    if (at < period.fromTime || at >= period.toTime || details.status !== "settled" || tx.status !== "posted") continue;
    // A single provider adjustment can appear on both sides of an internal movement.
    if (seen.has(details.id)) continue;
    seen.add(details.id);
    if (details.type === "adjustment") {
      const adj = details.adjustment;
      if (!adj) unknownAdjustments++;
      else if (adj.origin === "negative-rebate") add(rebates, adj.currency, adj.amount);
      else if (adj.origin === "positive-rebate") add(reversals, adj.currency, adj.amount);
    }
    if (details.type !== "card-purchase" || tx.direction !== "out" || tx.amount === 0) continue;
    purchases++;
    add(spend, tx.currency, tx.amount);
    const key = tx.cardId ?? "unidentified";
    const label = tx.cardId
      ? [tx.cardLastFour ? `Card ••${tx.cardLastFour}` : `Card …${tx.cardId.slice(-8)}`, tx.cardHolderName?.replace(/\s+/g, " ").trim()].filter(Boolean).join(" · ")
      : "Unidentified card spend";
    const card = cards.get(key) ?? { label, spend: new Map() };
    add(card.spend, tx.currency, tx.amount);
    cards.set(key, card);
  }

  const lines = ["💳 Daily Flex cashback report", `Mojo Labs LLC · ${period.date} · Beirut`, ""];
  if (purchases) {
    lines.push(`Settled card spend: ${formatTotals(spend)} · ${purchases} purchase${purchases === 1 ? "" : "s"}`);
    for (const card of [...cards.values()].sort((a, b) => a.label.localeCompare(b.label))) {
      lines.push(`${card.label}: ${formatTotals(card.spend)}`);
    }
    lines.push("Flex does not report cashback per purchase.");
  } else {
    lines.push("No settled Flex card purchases for this date.");
  }
  lines.push("");
  if (rebates.size) lines.push(`Posted rebates: ${formatTotals(rebates)}`);
  if (reversals.size) lines.push(`Posted rebate reversals: ${formatTotals(reversals)}`);
  if (!rebates.size && !reversals.size && !unknownAdjustments) lines.push("No rebate postings for this date.");
  if (unknownAdjustments) lines.push(`Rebate totals unconfirmed: ${unknownAdjustments} settled ${unknownAdjustments === 1 ? "adjustment has" : "adjustments have"} no recorded origin.`);
  return lines.join("\n");
}

export async function getTelegramFlexCashbackReport(
  convex: ConvexHttpClient, serviceToken: string, env: Pick<WorkerEnv, "FLEX_ORGANIZATION_ID">, asOf: number
): Promise<string> {
  const period = previousBeirutDay(asOf);
  const connectionKey = await requireBankConnectionKey(env, "flex");
  const range = {
    fromDate: new Date(period.fromTime).toISOString().slice(0, 10),
    toDate: new Date(period.toTime - 1).toISOString().slice(0, 10)
  };
  const [coverage, control] = await Promise.all([
    convex.consistentQuery(api.banking.getActivityCoverage, { serviceToken, source: "flex", connections: [{ source: "flex", connectionKey }], ...range }),
    convex.consistentQuery(api.flexSync.get, { serviceToken, connectionKey })
  ]);
  const modifiedThrough = Date.parse(control?.modifiedThrough ?? "");
  if (coverage.length !== 1 || coverage[0].source !== "flex" || coverage[0].missingRanges.length
      || !Number.isFinite(modifiedThrough) || modifiedThrough < asOf - 30 * 60_000 || modifiedThrough < period.toTime) {
    throw new Error("Waiting for complete, up-to-date Flex ledger coverage");
  }
  const transactions: Transaction[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const result: PaginationResult<Transaction> = await convex.consistentQuery(api.banking.getActivityPage, {
      serviceToken, source: "flex", expectedConnectionKey: connectionKey, ...range, order: "asc", paginationOpts: { numItems: 200, cursor }
    });
    transactions.push(...result.page);
    if (result.isDone) break;
    cursor = result.continueCursor;
    if (!cursor || cursors.has(cursor)) throw new Error("Flex ledger pagination did not advance");
    cursors.add(cursor);
  } while (cursor);
  return buildTelegramFlexCashbackReport(transactions, period);
}
