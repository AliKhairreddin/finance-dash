import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { fetchQuinStreetRevenue } from "../shared/quinstreetRevenue";
import type { Invoice, RevenuePartner } from "../shared/types";
import {
  createMeritInvoice,
  deliverMeritInvoice,
  fetchCoinbaseUsdRates,
  fetchMeritInvoicePdf,
  fetchMeritInvoices,
  getIntegrationStatus
} from "./integrations";

const quinStreetPartner: Extract<RevenuePartner, { source: "quinstreet" }> = {
  id: "quinstreet-auto",
  providerId: "client-quinstreet",
  name: "QuinStreet Auto",
  revenueCategory: "Auto insurance revenue",
  source: "quinstreet",
  publisherName: "Publisher Inc",
  reportKeyEnv: "TEST_QMP_REPORT_KEY",
  clientIdEnv: "TEST_QMP_CLIENT_ID",
  clientSecretEnv: "TEST_QMP_CLIENT_SECRET",
  revenueField: "total_earn",
  categoryField: "category",
  categoryValue: "Auto Insurance",
  currency: "USD",
  timezone: "America/Toronto",
  invoiceDueDays: 30,
  billingCadence: "monthly",
  billingTimezone: "America/Toronto",
  autoDraft: false,
  enabled: true,
  createdAt: "2026-09-01T00:00:00.000Z"
};

const invoice: Invoice = {
  id: "invoice-1",
  documentType: "sales_invoice",
  origin: "manual",
  customerName: "Client Co",
  amount: 1250,
  currency: "USD",
  status: "draft",
  meritDeliveryStatus: "not-sent",
  invoiceNumber: "2026/1304",
  issueDate: "2026-07-20",
  dueDate: "2026-08-03",
  source: "manual",
  description: "Consulting services",
  revenueRunIds: [],
  periodStart: "2026-07-01",
  periodEnd: "2026-07-31",
  createdAt: "2026-07-20T00:00:00.000Z",
  updatedAt: "2026-07-20T00:00:00.000Z"
};

test("configured Wise reports automatic balance and transaction sync", () => {
  const previousToken = process.env.WISE_API_TOKEN;
  const previousProfileIds = process.env.WISE_PROFILE_IDS;
  try {
    process.env.WISE_API_TOKEN = "wise-token";
    process.env.WISE_PROFILE_IDS = "11,22";

    const wise = getIntegrationStatus().find((integration) => integration.id === "wise");

    assert.equal(wise?.configured, true);
    assert.equal(wise?.mode, "live");
    assert.equal(wise?.issue, undefined);
    assert.equal(
      wise?.message,
      "Balances and transactions are saved in Convex and refreshed incrementally every 5 minutes or on Sync."
    );
  } finally {
    if (previousToken === undefined) delete process.env.WISE_API_TOKEN;
    else process.env.WISE_API_TOKEN = previousToken;
    if (previousProfileIds === undefined) delete process.env.WISE_PROFILE_IDS;
    else process.env.WISE_PROFILE_IDS = previousProfileIds;
  }
});

function reportingBackend() {
  return convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/quinstreetCache.ts": () => import("../convex/quinstreetCache"),
    "../convex/quinstreetSync.ts": () => import("../convex/quinstreetSync")
  });
}

const reportPeriod = { preset: "custom", periodStart: "2026-08-01", periodEnd: "2026-08-31", timezone: "America/Toronto" } as const;
const qmpSecrets: Record<string, string> = {
  TEST_QMP_CLIENT_ID: "client-id", TEST_QMP_CLIENT_SECRET: "client-secret", TEST_QMP_REPORT_KEY: "auto/report"
};
const qmpSecret = (name: string) => qmpSecrets[name];

test("QuinStreet QMP exchanges client credentials in Convex and shares one download between categories", async () => {
  const client = reportingBackend();
  const previousFetch = globalThis.fetch;
  const previousServiceToken = process.env.CONVEX_SERVICE_TOKEN;
  const requests: Array<{ url: URL; method: string; authorization: string | null }> = [];
  try {
    process.env.CONVEX_SERVICE_TOKEN = "test-service";
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://reporting.qmp.ai");
      assert.equal(init?.redirect, "error");
      assert.deepEqual([...new Headers(init?.headers).keys()].sort(), ["accept", "authorization"]);
      requests.push({
        url,
        method: init?.method ?? "GET",
        authorization: new Headers(init?.headers).get("Authorization")
      });
      return url.pathname.endsWith("/oauth/generatetoken")
        ? Response.json({ access_token: "qmp-token" })
        : Response.json({
            data: {
              columns: ["date", "category", "total_earn", "clicks", "grs_leads", "payable_leads", "click_earn", "lead_earn"],
              numberOfRecords: "3",
              records: [
                { "0": "2026-08-01", "1": "Auto Insurance", "2": "100.25", "3": 10, "4": 25, "5": 20, "6": 80, "7": 20.25 },
                { "0": "2026-08-01", "1": "Home Insurance", "2": 20, "3": 1, "4": 2, "5": 2, "6": 5, "7": 15 },
                { "0": "2026-08-02", "1": "Auto Insurance", "2": 49.75, "3": 5, "4": 10, "5": 9, "6": 30, "7": 19.75 }
              ]
            }
          });
    };

    const home = { ...quinStreetPartner, id: "home", categoryValue: "Home Insurance" };
    const run = await fetchQuinStreetRevenue(client, "test-service", qmpSecret, quinStreetPartner, reportPeriod, [home, quinStreetPartner]);
    const other = await fetchQuinStreetRevenue(client, "test-service", qmpSecret, home, reportPeriod, [quinStreetPartner, home]);
    assert.equal(other.revenue, 20);
    assert.equal(other.createdAt, run.createdAt);
    assert.equal(requests.length, 2);
    assert.equal(requests[0]?.method, "POST");
    assert.equal(requests[0]?.url.pathname, "/oauth/generatetoken");
    assert.equal(requests[0]?.url.searchParams.get("grant_type"), "client_credentials");
    assert.equal(requests[0]?.authorization, `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`);
    assert.equal(requests[1]?.url.pathname, "/api/pub/download/auto%2Freport");
    assert.equal(requests[1]?.url.searchParams.get("startDate"), "2026-08-01");
    assert.equal(requests[1]?.url.searchParams.get("endDate"), "2026-08-31");
    assert.equal(requests[1]?.authorization, "Bearer qmp-token");
    assert.equal(run.source, "quinstreet");
    assert.equal(run.revenue, 150);
    assert.equal(run.clicks, 15);
    assert.equal(run.leads, 35);
    assert.equal(run.payableLeads, 29);
    assert.equal(run.earningsPerClick, 7.3333);
    assert.equal(run.earningsPerLead, 1.3793);
    const job = await client.run(ctx => ctx.db.query("integrationSyncJobs").unique());
    assert.doesNotMatch(JSON.stringify({ job, run, other }), /client-id|client-secret|auto\/report|test-service|qmp-token|records/);

    await fetchQuinStreetRevenue(client, "test-service", qmpSecret, home, { ...reportPeriod, periodEnd: "2026-08-02" }, [home, quinStreetPartner]);
    assert.equal(requests.length, 4);
    await client.run(async ctx => {
      const saved = await ctx.db.query("integrationSyncJobs").unique();
      await ctx.db.patch(saved!._id, { quinstreet: saved!.quinstreet!.map(item => ({ ...item, fetchedAt: Date.now() - 300_000 })) });
    });
    await fetchQuinStreetRevenue(client, "test-service", qmpSecret, home, reportPeriod, [home, quinStreetPartner]);
    assert.equal(requests.length, 6);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousServiceToken === undefined) delete process.env.CONVEX_SERVICE_TOKEN;
    else process.env.CONVEX_SERVICE_TOKEN = previousServiceToken;
  }
});

test("QuinStreet rejects unauthenticated pulls and alternate destinations before requesting credentials", async () => {
  const client = reportingBackend();
  await assert.rejects(client.action(api.quinstreetSync.pull, {
    serviceToken: "", clientId: "test", clientSecret: "test", reportKey: "report", categories: [],
    periodStart: reportPeriod.periodStart, periodEnd: reportPeriod.periodEnd,
    revenueField: "total_earn", categoryField: "category", categoryValue: "Auto"
  }), /Unauthorized/);
  await assert.rejects(fetchQuinStreetRevenue(client, "test-service", name => name === "BASE" ? "https://example.org" : qmpSecret(name),
    { ...quinStreetPartner, apiBaseUrlEnv: "BASE" }, reportPeriod, [quinStreetPartner]), /reporting.qmp.ai/);
  assert.equal(await client.run(ctx => ctx.db.query("integrationSyncJobs").first()), null);
});

test("QuinStreet blocks duplicate pulls, redacts provider errors and honors Retry-After across periods", async () => {
  const client = reportingBackend();
  const previousFetch = globalThis.fetch;
  const previousServiceToken = process.env.CONVEX_SERVICE_TOKEN;
  try {
    process.env.CONVEX_SERVICE_TOKEN = "test-service";
    const pull = (periodEnd: string) => fetchQuinStreetRevenue(client, "test-service", qmpSecret,
      quinStreetPartner, { ...reportPeriod, periodEnd }, [quinStreetPartner]);
    let calls = 0;
    let start!: () => void, finish!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const pending = new Promise<void>(resolve => { finish = resolve; });
    globalThis.fetch = async () => {
      calls++;
      if (calls === 1) return Response.json({ access_token: "sensitive-token" });
      start();
      await pending;
      return new Response("sensitive-provider-body", { status: 429, headers: { "Retry-After": "600" } });
    };
    const first = pull(reportPeriod.periodEnd);
    await started;
    await assert.rejects(pull(reportPeriod.periodEnd), /already downloading/);
    const now = Date.now();
    finish();
    await assert.rejects(first, { message: "QuinStreet QMP report failed (HTTP 429)" });
    await assert.rejects(pull("2026-08-30"), /Retry after/);
    assert.equal(calls, 2);
    const job = await client.run(ctx => ctx.db.query("integrationSyncJobs").unique());
    assert.ok(job!.nextAllowedAt >= now + 600_000);
    assert.doesNotMatch(JSON.stringify(job), /sensitive/);
    assert.equal(job!.quinstreet, undefined);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousServiceToken === undefined) delete process.env.CONVEX_SERVICE_TOKEN;
    else process.env.CONVEX_SERVICE_TOKEN = previousServiceToken;
  }
});

test("QuinStreet allows slow report generation within the lease and reports the specific timeout", async t => {
  const { downloadQuinStreetReport } = await import("../shared/quinstreetApi");
  const requests: number[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    requests.push(ms);
    return requests.length === 1 ? new AbortController().signal : AbortSignal.abort();
  });
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    return Response.json({ access_token: "token" });
  });
  await assert.rejects(downloadQuinStreetReport({
    clientId: "client", clientSecret: "secret", reportKey: "report", ...reportPeriod
  }), /report timed out after 35 seconds/);
  assert.deepEqual(requests, [10_000, 35_000]);
});

test("QuinStreet integration status names every missing QMP secret", () => {
  const previousClientId = process.env.TEST_QMP_CLIENT_ID;
  const previousClientSecret = process.env.TEST_QMP_CLIENT_SECRET;
  const previousReportKey = process.env.TEST_QMP_REPORT_KEY;
  try {
    delete process.env.TEST_QMP_CLIENT_ID;
    delete process.env.TEST_QMP_CLIENT_SECRET;
    delete process.env.TEST_QMP_REPORT_KEY;
    const integration = getIntegrationStatus(undefined, [quinStreetPartner]).find(
      (item) => item.id === "quinstreet"
    );

    assert.equal(integration?.configured, false);
    assert.deepEqual(integration?.needs, [
      "TEST_QMP_CLIENT_ID",
      "TEST_QMP_CLIENT_SECRET",
      "TEST_QMP_REPORT_KEY"
    ]);
  } finally {
    if (previousClientId === undefined) delete process.env.TEST_QMP_CLIENT_ID;
    else process.env.TEST_QMP_CLIENT_ID = previousClientId;
    if (previousClientSecret === undefined) delete process.env.TEST_QMP_CLIENT_SECRET;
    else process.env.TEST_QMP_CLIENT_SECRET = previousClientSecret;
    if (previousReportKey === undefined) delete process.env.TEST_QMP_REPORT_KEY;
    else process.env.TEST_QMP_REPORT_KEY = previousReportKey;
  }
});

test("Wise remains partial when the balance sync itself fails", () => {
  const previousToken = process.env.WISE_API_TOKEN;
  const previousProfileIds = process.env.WISE_PROFILE_IDS;
  try {
    process.env.WISE_API_TOKEN = "wise-token";
    process.env.WISE_PROFILE_IDS = "11,22";
    const balanceIssue = "Wise balance sync failed: upstream unavailable";

    const wise = getIntegrationStatus(balanceIssue).find((integration) => integration.id === "wise");

    assert.equal(wise?.mode, "partial");
    assert.equal(wise?.issue, balanceIssue);
    assert.equal(wise?.message, balanceIssue);
  } finally {
    if (previousToken === undefined) delete process.env.WISE_API_TOKEN;
    else process.env.WISE_API_TOKEN = previousToken;
    if (previousProfileIds === undefined) delete process.env.WISE_PROFILE_IDS;
    else process.env.WISE_PROFILE_IDS = previousProfileIds;
  }
});

test("Merit creation and delivery use distinct endpoints and payloads", async () => {
  const previousFetch = globalThis.fetch;
  const previousWriteSwitch = process.env.MERIT_WRITES_ENABLED;
  const previousApiId = process.env.MERIT_API_ID;
  const previousApiKey = process.env.MERIT_API_KEY;
  const requests: Array<{ path: string; body: Record<string, unknown>; apiId: string | null; legacyApiId: string | null }> = [];
  try {
    process.env.MERIT_WRITES_ENABLED = "true";
    process.env.MERIT_API_ID = "api-id";
    process.env.MERIT_API_KEY = "api-key";
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname;
      requests.push({
        path,
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        apiId: url.searchParams.get("apiId"),
        legacyApiId: url.searchParams.get("ApiId")
      });
      return path.endsWith("/v2/sendinvoice")
        ? Response.json({ InvoiceId: "merit-id", InvoiceNo: "M-100" })
        : Response.json({ ok: true });
    };

    const created = await createMeritInvoice(
      invoice,
      { id: "tax", code: "VAT0", name: "Zero", taxPct: 0 },
      {
        itemCode: "REV-USD",
        provider: {
          id: "provider-1",
          name: "Client Co",
          type: "client",
          tags: [],
          aliases: [],
          email: "billing@example.com",
          source: "manual",
          createdAt: "2026-07-01T00:00:00.000Z"
        }
      }
    );
    await deliverMeritInvoice(created.externalId);

    assert.equal(requests[0]?.path.endsWith("/v2/sendinvoice"), true);
    assert.equal(requests[0]?.apiId, "api-id");
    assert.equal(requests[0]?.legacyApiId, null);
    assert.equal(requests[0]?.body.InvoiceNo, invoice.invoiceNumber);
    assert.equal((requests[0]?.body.InvoiceRow as Array<{ Item: { Code: string } }>)[0]?.Item.Code, "REV-USD");
    assert.equal(
      (requests[0]?.body.InvoiceRow as Array<{ Item: { Description: string } }>)[0]?.Item.Description,
      "Consulting services (Period: 2026-07-01 - 2026-07-31)"
    );
    assert.equal((requests[0]?.body.Customer as { Email?: string }).Email, "billing@example.com");
    assert.equal(requests[1]?.path.endsWith("/v2/sendinvoicebyemail"), true);
    assert.equal(requests[1]?.apiId, "api-id");
    assert.equal(requests[1]?.legacyApiId, null);
    assert.deepEqual(requests[1]?.body, { Id: "merit-id", DelivNote: false });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousWriteSwitch === undefined) delete process.env.MERIT_WRITES_ENABLED;
    else process.env.MERIT_WRITES_ENABLED = previousWriteSwitch;
    if (previousApiId === undefined) delete process.env.MERIT_API_ID;
    else process.env.MERIT_API_ID = previousApiId;
    if (previousApiKey === undefined) delete process.env.MERIT_API_KEY;
    else process.env.MERIT_API_KEY = previousApiKey;
  }
});

test("Merit paid state is exposed read-only and never marks a local invoice paid", async () => {
  const previousFetch = globalThis.fetch;
  const previousApiId = process.env.MERIT_API_ID;
  const previousApiKey = process.env.MERIT_API_KEY;
  try {
    process.env.MERIT_API_ID = "api-id";
    process.env.MERIT_API_KEY = "api-key";
    globalThis.fetch = async () =>
      Response.json([
        {
          SIHId: "merit-paid",
          InvoiceNo: "M-PAID",
          CustomerName: "Client Co",
          DocumentDate: "20260701",
          DueDate: "20260715",
          CurrencyCode: "USD",
          TotalAmount: 100,
          Paid: true
        }
      ]);
    const rows = await fetchMeritInvoices();
    assert.equal(rows[0]?.status, "open");
    assert.equal(rows[0]?.meritStatus, "paid");
    assert.equal(rows[0]?.issueDate, "2026-07-01");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousApiId === undefined) delete process.env.MERIT_API_ID;
    else process.env.MERIT_API_ID = previousApiId;
    if (previousApiKey === undefined) delete process.env.MERIT_API_KEY;
    else process.env.MERIT_API_KEY = previousApiKey;
  }
});

test("Merit invoice PDF download uses the dedicated PDF endpoint", async () => {
  const previousFetch = globalThis.fetch;
  const previousApiId = process.env.MERIT_API_ID;
  const previousApiKey = process.env.MERIT_API_KEY;
  let request: { path: string; body: unknown } | undefined;
  try {
    process.env.MERIT_API_ID = "api-id";
    process.env.MERIT_API_KEY = "api-key";
    globalThis.fetch = async (input, init) => {
      request = {
        path: new URL(String(input)).pathname,
        body: JSON.parse(String(init?.body)) as unknown
      };
      return Response.json({
        FileName: "original.pdf",
        FileContent: Buffer.from("%PDF-1.7\ninvoice", "utf8").toString("base64")
      });
    };

    const bytes = await fetchMeritInvoicePdf("merit-invoice-id");

    assert.equal(new TextDecoder().decode(bytes), "%PDF-1.7\ninvoice");
    assert.deepEqual(request, {
      path: "/api/v2/getsalesinvpdf",
      body: { Id: "merit-invoice-id", DelivNote: false }
    });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousApiId === undefined) delete process.env.MERIT_API_ID;
    else process.env.MERIT_API_ID = previousApiId;
    if (previousApiKey === undefined) delete process.env.MERIT_API_KEY;
    else process.env.MERIT_API_KEY = previousApiKey;
  }
});

test("Coinbase USD adapter loads direct spot prices for fiat and crypto", async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://api.coinbase.com");
      const asset = url.pathname.split("/").at(-2)?.replace("-USD", "");
      assert.equal(url.pathname, `/v2/prices/${asset}-USD/spot`);
      assert.equal(new Headers(init?.headers).get("Accept"), "application/json");
      const prices: Record<string, string> = { EUR: "1.25", GBP: "2", BTC: "100000" };
      return asset === "ETH"
        ? new Response("unsupported", { status: 404, statusText: "Not Found" })
        : Response.json({ data: { amount: prices[asset ?? ""], base: asset, currency: "USD" } });
    };
    const rates = await fetchCoinbaseUsdRates(["eur", "GBP", "BTC", "ETH", "USD"]);
    assert.deepEqual(
      rates.map((rate) => [rate.asset, rate.rateUsd]),
      [["EUR", 1.25], ["GBP", 2], ["BTC", 100000]]
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Coinbase USD adapter errors when the feed request fails", async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("rate limited", { status: 429, statusText: "Too Many Requests" });
    await assert.rejects(
      fetchCoinbaseUsdRates(["EUR"]),
      /429 Too Many Requests/
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});
