import assert from "node:assert/strict";
import test from "node:test";
import { ConvexHttpClient } from "convex/browser";
import type { Transaction } from "../shared/types";
import worker from "./handler";
import { buildTelegramFlexCashbackReport, getTelegramFlexCashbackReport } from "./telegramFlexCashbackReport";
import { slashPreviousDayReportPeriod } from "./telegramSlashDailyPeriod";

const asOf = Date.parse("2026-12-01T11:00:00Z");
const period = slashPreviousDayReportPeriod(asOf);
const occurredAt = "2026-11-29T22:00:00.000Z";
const flex = { id: "purchase", occurredAt, createdAt: occurredAt, modifiedAt: occurredAt, status: "settled", type: "card-purchase" };
const purchase: Transaction = { id: "ledger-id", source: "flex", date: "2026-11-29", flex, amount: 10.2, currency: "USD", direction: "out",
  status: "posted", accountName: "Mojo", description: "Purchase", rawName: "Merchant", counterparty: "Merchant", category: "Flex", cardLastFour: "1234", cardId: "one" };
const env = { FLEX_ORGANIZATION_ID: "test-org", FLEX_CARD_ALERT_RECIPIENTS: "Ali,Ali M", FLEX_NOTIFICATIONS_ENABLED: "true",
  TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "111", "Ali M": "222", Amin: "333" }),
  SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES: "Primary", SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD: "10000", SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS: "Ali,Ali M",
  CONVEX_URL: "https://flex-report-test.convex.cloud", CONVEX_SERVICE_TOKEN: "test" };

test("Flex reports settled card spend and distinct posted rebates and reversals on the previous Beirut date", () => {
  const adjustment = (id: string, origin: string): Transaction => ({ ...purchase, flex: { ...flex, id, type: "adjustment", adjustment: { origin, amount: 1.05, currency: "EUR" } } });
  const report = buildTelegramFlexCashbackReport([purchase, { ...purchase, id: "eur", currency: "EUR", flex: { ...flex, id: "eur" } },
    adjustment("rebate", "negative-rebate"), { ...adjustment("rebate", "negative-rebate"), direction: "in", id: "other-leg" },
    adjustment("reversal", "positive-rebate"), adjustment("fee", "fee-reversal"),
    { ...purchase, flex: { ...flex, id: "unknown", type: "adjustment" } },
    { ...purchase, flex: { ...flex, id: "pending", status: "authorized" }, status: "pending" },
    { ...purchase, flex: { ...flex, id: "refund", status: "refund-cleared" }, direction: "in" },
    { ...purchase, flex: { ...flex, id: "next", occurredAt: new Date(period.toTime).toISOString() } }], period);
  assert.match(report, /2026-11-30 · Beirut/);
  assert.match(report, /Settled card spend: EUR 10.20 · USD 10.20 · 2 purchases/);
  assert.match(report, /Card ••1234: EUR 10.20 · USD 10.20/);
  assert.match(report, /Posted rebates: EUR 1.05/);
  assert.match(report, /Posted rebate reversals: EUR 1.05/);
  assert.match(report, /1 settled adjustment/);
  assert.match(report, /does not report cashback per purchase/);
  assert.doesNotMatch(report, /2\.3%/);
  assert.match(buildTelegramFlexCashbackReport([], period), /No settled Flex card purchases/);
});

function ledgerFetch(options: { stale?: boolean; missing?: boolean; repeat?: boolean } = {}) {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.CONVEX_URL);
    if (url.pathname === "/api/query_ts") return Response.json({ ts: "test-snapshot" });
    const body = JSON.parse(String(init?.body));
    calls.push(body.path);
    const ok = (value: unknown) => Response.json({ status: "success", value });
    if (body.path === "receivables:reminders") return ok(null);
    if (body.path === "receivables:deliveryClaim") return ok([]);
    assert.equal(body.ts, "test-snapshot");
    const args = body.args[0];
    if (body.path === "flexSync:get") return ok({ modifiedThrough: new Date(asOf - (options.stale ? 31 : 1) * 60_000).toISOString() });
    if (body.path === "banking:getActivityCoverage") return ok([{ source: "flex", missingRanges: options.missing ? [period.date] : [] }]);
    assert.equal(body.path, "banking:getActivityPage");
    assert.equal(args.source, "flex");
    assert.equal(args.fromDate, "2026-11-29");
    assert.equal(args.toDate, "2026-11-30");
    assert.match(args.expectedConnectionKey, /^[0-9a-f]{64}$/);
    if (!args.paginationOpts.cursor || options.repeat) return ok({ page: [], isDone: false, continueCursor: "next" });
    return ok({ page: [purchase], isDone: true, continueCursor: "" });
  };
  return { fetcher, calls };
}

test("stale, incomplete and interrupted Flex ledger reads cannot send a zero-activity report", async () => {
  for (const options of [{ stale: true }, { missing: true }, { repeat: true }]) {
    const { fetcher, calls } = ledgerFetch(options);
    const client = new ConvexHttpClient(env.CONVEX_URL, { fetch: fetcher });
    await assert.rejects(getTelegramFlexCashbackReport(client, "test", env, asOf), /coverage|pagination/);
    if (!("repeat" in options)) assert.ok(!calls.includes("banking:getActivityPage"));
  }
});

test("the minute scheduler sends Flex once to Ali and Ali M at 13:00 Beirut with Slash disabled", async () => {
  const original = globalThis.fetch;
  const { calls, fetcher } = ledgerFetch();
  globalThis.fetch = fetcher;
  const sent = new Map<string, string>();
  const deliveryEnv = { ...env, SLASH_SPEND_NOTIFICATIONS_ENABLED: "false", TELEGRAM_OTP_STATE: { getByName(name: string) {
    return {
      async pollOnboarding() { return 0; },
      async getTelegramAlertSettings() { return { digestTimeUtc: null }; },
      async isCashReportDelivered() { return sent.has(name); },
      async deliverCashReport(_date: string, username: string, message: string, kind: string) {
        assert.equal(kind, "daily-flex-cashback");
        assert.equal(name, "telegram-flex-cashback-report:" + username.toLowerCase());
        assert.match(message, /USD 10.20/);
        assert.ok(!sent.has(name));
        sent.set(name, username);
        return true;
      }
    };
  } } };
  const tick = (scheduledTime: number, enable = "true") => worker.scheduled({ scheduledTime, cron: "* * * * *", noRetry() {} },
    { ...deliveryEnv, FLEX_NOTIFICATIONS_ENABLED: enable } as unknown as WorkerEnv);
  try {
    await tick(asOf - 60_000);
    await tick(asOf, "false");
    assert.equal(sent.size, 0);
    assert.ok(!calls.includes("banking:getActivityPage"));
    await tick(asOf);
    await tick(asOf + 60_000);
    assert.deepEqual([...sent.values()].sort(), ["Ali", "Ali M"]);
    assert.equal(calls.filter(name => name === "banking:getActivityPage").length, 2);
  } finally { globalThis.fetch = original; }
});
