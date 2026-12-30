import assert from "node:assert/strict";
import test from "node:test";
import { LocalPublisherChecks } from "../scripts/local-publisher-checks";
import { advance } from "../shared/financeClose";
import { closedWeek, readPortalReport } from "../shared/publisherWeek";
import {
  fetchPublisherWeek,
  parseBuyGoods,
  parseMadrivo,
  parsePublisherAuth,
} from "./publisherApi";
const start = "2024-06-03",
  end = "2024-06-09",
  dates = Array.from({ length: 7 }, (_, i) => advance(start, i));
const bg = {
  data: dates.map((date, i) => ({
    date,
    gross_commissions: 10,
    voided_commissions: i === 0 ? -5 : 0,
    net_commissions: i === 0 ? 5 : 10,
  })),
  next_page: 50,
};
const mad = {
  summary: { revenue: 21 },
  table: {
    rows: dates.map((date, i) => ({
      columns: [{ column_type: "date", id: date }],
      reporting: { revenue: i },
    })),
  },
};
const fakeLink =
  "https://api.clickcrm.com/affiliates/v1/byday?a=example&token=demo-only&date_from=2024-06-02&date_to=2024-06-30&response_type=json&extra=ignore";
test("BuyGoods uses the exact review week and reconciles daily net payouts, ignoring unrelated link parameters", async () => {
  const auth = parsePublisherAuth("BuyGoods", fakeLink);
  const report = await fetchPublisherWeek(
    auth,
    start,
    "Sample",
    async (url, init) => {
      assert.equal(init?.redirect, "error");
      const u = new URL(String(url));
      assert.equal(u.pathname, "/affiliates/v1/byday");
      assert.equal(u.searchParams.get("date_from"), start);
      assert.equal(u.searchParams.get("date_to"), end);
      assert.equal(u.searchParams.has("extra"), false);
      return Response.json(bg);
    },
  );
  assert.equal(report.amount, 65);
  assert.equal(report.voided, 5);
  assert.equal(report.gross, 70);
  assert.equal(report.rows.length, 7);
});
test("Missing or repeated BuyGoods dates, malformed payouts and nonmatching totals are rejected", () => {
  for (const changed of [
    bg.data.slice(1),
    [bg.data[0], ...bg.data.slice(0, 6)],
    bg.data.map((x) => ({ ...x, net_commissions: null })),
    bg.data.map((x) => ({ ...x, net_commissions: 0 })),
    [...bg.data, bg.data[0]],
  ])
    assert.throws(() => parseBuyGoods({ data: changed }, start, "Sample"));
  assert.throws(() =>
    parseBuyGoods({ error: "failed", ...bg }, start, "Sample"),
  );
  assert.throws(() => closedWeek("2024-06-02"));
  assert.throws(() => closedWeek(start, new Date("2024-06-09T14:00:00Z")));
});
test("The report link must have one credential pair and match the exact BuyGoods JSON endpoint", () => {
  for (const bad of [
    fakeLink.replace("api.clickcrm.com", "example.com"),
    fakeLink.replace("/byday", "/byhour"),
    fakeLink.replace("https:", "http:"),
    fakeLink + "&token=other",
    fakeLink.replace("response_type=json", "response_type=csv"),
    fakeLink.replace("token=demo-only", "token="),
  ])
    assert.throws(() => parsePublisherAuth("BuyGoods", bad));
});
test("Madrivo partner reporting selects Eastern daily revenue, preserves explicit zero days and checks summary", async () => {
  const report = await fetchPublisherWeek(
    parsePublisherAuth("Madrivo", "demo-only"),
    start,
    "Partner A",
    async (url, init) => {
      assert.equal(
        String(url),
        "https://api.eflow.team/v1/affiliates/reporting/entity",
      );
      assert.equal(init?.method, "POST");
      assert.equal(
        new Headers(init?.headers).get("x-eflow-api-key"),
        "demo-only",
      );
      const body = JSON.parse(String(init?.body));
      assert.equal(body.timezone_id, 80);
      assert.equal(body.currency_id, "USD");
      assert.deepEqual(body.columns, [{ column: "date" }]);
      assert.equal(body.from, start);
      assert.equal(body.to, end);
      return Response.json(mad);
    },
  );
  assert.equal(report.amount, 21);
  assert.equal(report.rows[0].amount, 0);
  assert.throws(() =>
    parseMadrivo(
      { summary: { revenue: 0 }, table: { rows: [] } },
      start,
      "Empty",
    ),
  );
  assert.throws(() =>
    parseMadrivo({ ...mad, summary: { revenue: 22 } }, start, "Mismatch"),
  );
  assert.throws(() => parsePublisherAuth("Madrivo", "INSERT_API_KEY_HERE"));
});
test("LeadPier keeps the organization total for a cent of daily rounding and refuses a different period", () => {
  const raw = dates.map((k) => k + "\t100.18").join("\n");
  const read = (through: string, total: string) =>
    readPortalReport("LeadPier", "First", start, through, raw, total);
  assert.equal(read(end, "701.27").rounding, 0.01);
  assert.equal(read(end, "701.27").amount, 701.27);
  assert.throws(() => read(end, "701.28"));
  assert.throws(() => read(start, "701.26"));
});
test("SmartFinancial checks the campaign IDs and reconciles all campaigns, including inactive ones", () => {
  const raw = "Auto (1)\t$1,100.00\nHome (2)\t35\nAuto (3)\t0";
  const review = (text: string) =>
    readPortalReport("SmartFinancial", "Portal", start, end, text, "1135");
  assert.equal(review(raw).amount, 1135);
  assert.throws(() => review(raw.replace("(3)", "(1)")));
  assert.throws(() => review(raw.replace("35", "36")));
});
test("Retries keep the last valid result. Local access expires and is never returned with report data", async () => {
  let t = 1000,
    n = 0;
  const local = new LocalPublisherChecks(
    async () => {
      n++;
      return n === 1
        ? Response.json(bg)
        : new Response("do not echo demo-only", { status: 429 });
    },
    () => t,
  );
  const request = {
    source: "BuyGoods",
    account: "Example",
    start,
    action: "test",
  };
  const first = await local.handle({ ...request, credential: fakeLink });
  assert.equal(JSON.stringify(first).includes("demo-only"), false);
  assert.equal(first.weeks[0].amount, 65);
  assert.equal(local.info(start).weeks.length, 1);
  assert.equal(local.info(advance(start, 7)).weeks.length, 0);
  assert.equal(n, 1);
  await assert.rejects(local.handle(request), /Wait/);
  await assert.rejects(
    local.handle({ ...request, account: "Other", credential: fakeLink }),
    /Already connected/,
  );
  t += 31000;
  await assert.rejects(local.handle(request), /rate-limited/);
  assert.deepEqual(local.info(start), first);
  t += 3600000;
  assert.equal(local.info(start).connected.length, 0);
  await assert.rejects(local.handle(request), /Connect this/);
  assert.deepEqual(await local.handle({ ...request, action: "clear" }), {
    connected: [],
    weeks: [],
  });
});
test("A transport error cannot echo the token. Unconfigured portals do not attempt a live pull", async () => {
  const local = new LocalPublisherChecks(async () => {
    throw Error(fakeLink);
  });
  const request = {
    source: "BuyGoods",
    account: "Demo",
    start,
    action: "test",
    credential: fakeLink,
  };
  await assert.rejects(
    local.handle(request),
    (e) =>
      e instanceof Error &&
      !e.message.includes("demo-only") &&
      e.message.includes("Report request failed"),
  );
  await assert.rejects(
    local.handle({ ...request, source: "LeadPier" }),
    /No verified/,
  );
  assert.deepEqual(local.info(start), { connected: [], weeks: [] });
});
