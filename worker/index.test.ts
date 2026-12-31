import { withTrackerSchedulerFixture } from "./receivablesTestFixture";
import assert from "node:assert/strict";
import test from "node:test";
import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import { initialTransactionCategories } from "../shared/categories";
import type { Invoice, Transaction } from "../shared/types";
import { createAuthSessionToken } from "./auth";
import worker, {
  automaticTransactionBankSources,
  createMeritInvoice,
  deliverMeritInvoice,
  fetchCoinbaseUsdRates,
  fetchMeritCustomers,
  fetchMeritInvoiceCopyDetails,
  fetchMeritInvoicePdf,
  fetchMeritInvoiceTaxSample,
  fetchMeritVendors,
  hasSavedWiseBalanceAccounts,
  incrementalBankDateRange,
  missingBankActivityRanges,
  mergeInvoices
} from "./handler";

test("automatic bank transaction sync includes every configured bank", () => {
  assert.deepEqual(automaticTransactionBankSources, ["wise", "revolut", "slash", "amex", "mercury", "flex"]);
});

test("saved Wise balance accounts do not depend on a transaction sync record", () => {
  assert.equal(hasSavedWiseBalanceAccounts([]), false);
  assert.equal(hasSavedWiseBalanceAccounts([{
    id: "revolut-account",
    name: "Revolut USD",
    source: "revolut",
    balance: 10,
    currency: "USD",
    updatedAt: "2026-07-31T00:00:00.000Z",
    status: "live"
  }]), false);
  assert.equal(hasSavedWiseBalanceAccounts([{
    id: "wise-31035977-37067485",
    name: "LoveMeDo B.V. · Wise EUR",
    source: "wise",
    wiseEntity: "lmd",
    balance: 50_396.06,
    currency: "EUR",
    updatedAt: "2026-07-31T00:00:00.000Z",
    status: "live"
  }]), true);
});

const workerTestAuth = {
  AUTH_SESSION_SECRET: "worker-test-session-secret",
  PUBLIC_APP_URL: "https://finance.example",
  TELEGRAM_BOT_TOKEN: "123456:test-bot-token",
  TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ "finance-test": "5518715264" }),
  TELEGRAM_OTP_STATE: {
    getByName() {
      return {
        async issueOtp() { throw new Error("Unexpected OTP request"); },
        async verifyOtp() { throw new Error("Unexpected OTP verification"); },
        async cancelOtp() {},
        async pollOnboarding() { return 0; }
      };
    }
  }
};

async function authenticatedRequest(url: string, init: RequestInit = {}, subject = "finance-test"): Promise<Request> {
  const token = await createAuthSessionToken(
    workerTestAuth.AUTH_SESSION_SECRET,
    new URL(url).hostname,
    subject
  );
  const headers = new Headers(init.headers);
  headers.set("Cookie", `__Host-finance_session=${token}`);
  return new Request(url, {
    ...init,
    headers
  });
}

test("transaction reviewer sessions expose their role and deny non-review APIs", async () => {
  const env = authenticatedEnv({
    ASSETS: { fetch: async () => new Response("asset") },
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070" })
  });
  const sessionResponse = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/session", {}, "meet"),
    env
  );
  assert.equal(sessionResponse.status, 200);
  assert.deepEqual(await sessionResponse.json(), { username: "Meet", role: "transaction-reviewer" });

  const dashboardResponse = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/dashboard", {}, "meet"),
    env
  );
  assert.equal(dashboardResponse.status, 403);
  assert.deepEqual(await dashboardResponse.json(), {
    message: "This account can access bank transaction review only"
  });
});

function authenticatedEnv(values: Record<string, unknown>): WorkerEnv {
  return { ...workerTestAuth, ...values } as never;
}

test("workspace previews use the signed-in administrator's session for target-role reads only", async t => {
  const origin = "https://finance.thatcanadian.dev";
  const credential = { salt: "a".repeat(64), hash: "b".repeat(64) };
  t.mock.method(ConvexHttpClient.prototype, "query", async () => ["saved fixture"]);
  const env = authenticatedEnv({
    ASSETS: { fetch: async (request: Request) => new Response(new URL(request.url).pathname) },
    CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: "fixture",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "1", "Ali M": "2", Alaa: "3" }),
    STATEMENT_PASSWORD_USERS_JSON: JSON.stringify({ "ali m": credential, alaa: credential }),
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "4" }),
    TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "5" }),
    DASHBOARD_FINANCE_OPERATOR_USERS: "Meet", DASHBOARD_MEDIA_SPEND_USERS: "Hetarth"
  });
  for (const actor of ["ali", "statement-password:ali m:" + credential.salt]) {
    const request = async (path: string, method = "GET") => worker.fetch(await authenticatedRequest(origin + path, { method }, actor), env);
    for (const [slug, username, role, otherApi] of [
      ["meet", "Meet", "finance-operator", "media-funding"],
      ["hetarth", "Hetarth", "media-spend-reviewer", "dashboard"]
    ]) {
      const page = await request("/preview/" + slug);
      assert.equal(page.status, 200);
      assert.equal(await page.text(), "/");
      assert.equal(page.headers.get("Set-Cookie"), null);
      assert.match(page.headers.get("Content-Security-Policy") ?? "", new RegExp("/api/preview/" + slug + "/"));
      const root = "/api/preview/" + slug + "/";
      const preview = await request(root + "session");
      assert.deepEqual(await preview.json(), { username, role });
      assert.equal(preview.headers.get("Set-Cookie"), null);
      const saved = await request(root + (slug === "meet" ? "manual-bank-transactions?source=trust" : "media-spend/assignments"));
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), ["saved fixture"]);
      assert.equal((await request(root + otherApi)).status, 403);
      for (const [method, path] of [["POST", "sync"], ["PATCH", "manual-bank-transactions/1"], ["DELETE", "media-funding/providers/1"], ["PUT", "documents/config"]]) {
        const response = await request(root + path, method);
        assert.equal(response.status, 403);
        assert.match(await response.text(), /read-only/);
      }
    }
    assert.equal((await (await request("/api/session")).json() as { role: string }).role, "administrator");
  }
  for (const subject of ["meet", "hetarth", "statement-password:alaa:" + credential.salt]) {
    for (const path of ["/preview/meet", "/api/preview/hetarth/session"]) {
      assert.equal((await worker.fetch(await authenticatedRequest(origin + path, {}, subject), env)).status, 403);
    }
  }
  for (const slug of ["meet", "hetarth"]) {
    const retired = "preview/" + slug;
    for (const path of ["/api/session", "/api/preview/" + slug + "/session"]) {
      assert.equal((await worker.fetch(await authenticatedRequest(origin + path, {}, retired), env)).status, 401);
    }
    const page = await worker.fetch(await authenticatedRequest(origin + "/preview/" + slug, {}, retired), env);
    assert.equal(page.status, 303);
    assert.match(page.headers.get("Location") ?? "", /^\/login\?/);
  }
  const previewMeet = await authenticatedRequest(origin + "/api/preview/meet/session", {}, "ali");
  const reduced = await worker.fetch(previewMeet, { ...env, DASHBOARD_FINANCE_OPERATOR_USERS: "" });
  assert.deepEqual(await reduced.json(), { username: "Meet", role: "transaction-reviewer" });
  for (const change of [{ TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: undefined }, { DASHBOARD_ADMINISTRATOR_USERS: "Meet" }]) {
    assert.equal((await worker.fetch(previewMeet, { ...env, ...change })).status, 403);
  }
  assert.equal((await worker.fetch(new Request(origin + "/api/preview/meet/session"), env)).status, 401);
  assert.equal((await worker.fetch(await authenticatedRequest(origin + "/api/preview/unknown/session", {}, "ali"), env)).status, 404);
});

test("expense PDFs stream privately with their original filename after authentication", async t => {
  const document = { id: "receipt-1", storageId: "stored-pdf", fileName: "Supplier reçu.pdf", contentType: "application/pdf" };
  const env = authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service" });
  let reads = 0;
  t.mock.method(ConvexHttpClient.prototype, "query", async (fn: Parameters<typeof getFunctionName>[0], args: Record<string, unknown>) => {
    reads++;
    assert.equal(args.serviceToken, "test-service");
    if (getFunctionName(fn) === "dashboard:getState") return { expenses: [{ documents: [document] }] };
    assert.equal(getFunctionName(fn), "dashboard:getExpenseDocumentUrl");
    assert.equal(args.storageId, document.storageId);
    return "https://storage.example/original";
  });
  const file = new TextEncoder().encode("%PDF-1.7 original expense file");
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
    assert.equal(url, "https://storage.example/original");
    return new Response(file);
  });
  const url = "https://finance.example/api/expense-documents/receipt-1";
  assert.equal((await worker.fetch(new Request(url), env)).status, 401);
  assert.equal(reads, 0, "unauthenticated requests cannot read storage");
  const response = await worker.fetch(await authenticatedRequest(url), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  assert.equal(response.headers.get("Content-Disposition"), `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Location"), null);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), file);
});

test("missing or unavailable expense PDFs return errors instead of a successful preview", async t => {
  const env = authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service" });
  const document = { id: "receipt-1", storageId: "stored-pdf", fileName: "receipt.pdf", contentType: "application/pdf" };
  let fileStatus = 503;
  t.mock.method(ConvexHttpClient.prototype, "query", async (fn: Parameters<typeof getFunctionName>[0]) => getFunctionName(fn) === "dashboard:getState"
    ? { expenses: [{ documents: [document] }] } : "https://storage.example/original");
  t.mock.method(globalThis, "fetch", async () => new Response("Storage error", { status: fileStatus }));
  const send = async (id: string) => worker.fetch(await authenticatedRequest(`https://finance.example/api/expense-documents/${id}`), env);
  assert.equal((await send("unknown")).status, 404);
  const failed = await send("receipt-1");
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { message: "Expense document file could not be loaded" });
  fileStatus = 404;
  assert.equal((await send("receipt-1")).status, 404);
});

test("Meet's expanded session reaches the four page APIs and rejects administration", async () => {
  const env = authenticatedEnv({
    ASSETS: { fetch: async () => new Response("asset") },
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070" }),
    DASHBOARD_FINANCE_OPERATOR_USERS: "Meet"
  });
  const sessionResponse = await worker.fetch(await authenticatedRequest("https://finance.example/api/session", {}, "meet"), env);
  assert.deepEqual(await sessionResponse.json(), { username: "Meet", role: "finance-operator" });
  for (const path of ["/api/dashboard", "/api/transactions", "/api/documents", "/api/analytics", "/api/management-report"]) {
    const response = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, {}, "meet"), env);
    assert.notEqual(response.status, 403, path);
    assert.notEqual(response.status, 401, path);
  }
  const upload = await worker.fetch(await authenticatedRequest("https://finance.example/api/management-report/upload", { method: "POST", body: "invalid workbook" }, "meet"), env);
  assert.equal(upload.status, 503);
  assert.deepEqual(await upload.json(), { message: "Management report imports are not configured" });
  for (const path of ["/api/settings/ai", "/api/telegram/configure", "/api/admin/wise/reset", "/api/partner-updates"]) {
    const response = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, { method: "POST" }, "meet"), env);
    assert.equal(response.status, 403, path);
  }
});

test("public app metadata reaches static assets without a session", async () => {
  const assetRequests: string[] = [];
  const env = authenticatedEnv({
    ASSETS: {
      async fetch(request: Request) {
        const pathname = new URL(request.url).pathname;
        assetRequests.push(pathname);
        return new Response(pathname, { headers: { "Content-Type": "application/octet-stream" } });
      }
    }
  });

  const manifestResponse = await worker.fetch(
    new Request("https://finance.example/site.webmanifest?v=20260729-2"),
    env
  );
  assert.equal(manifestResponse.status, 200);
  assert.equal(await manifestResponse.text(), "/site.webmanifest");

  const iconResponse = await worker.fetch(
    new Request("https://finance.example/apple-touch-icon.png?v=20260729-2"),
    env
  );
  assert.equal(iconResponse.status, 200);
  assert.equal(await iconResponse.text(), "/apple-touch-icon.png");

  const privateAssetResponse = await worker.fetch(
    new Request("https://finance.example/assets/dashboard.js"),
    env
  );
  assert.equal(privateAssetResponse.status, 303);
  assert.deepEqual(assetRequests, ["/site.webmanifest", "/apple-touch-icon.png"]);
});

test("dashboard API fails closed when Convex storage is not configured", async () => {
  let assetRequests = 0;
  const response = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/dashboard"),
    authenticatedEnv({
      ASSETS: {
        async fetch() {
          assetRequests += 1;
          return new Response("asset");
        }
      }
    })
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { message: "Dashboard storage is not configured" });
  assert.equal(assetRequests, 0);
});

test("dashboard API fails closed when Convex authentication is not configured", async () => {
  const response = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/dashboard"),
    authenticatedEnv({
      ASSETS: { fetch: async () => new Response("asset") },
      CONVEX_URL: "https://example.convex.cloud"
    })
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { message: "Dashboard storage authentication is not configured" });
});

test("dashboard API ignores transaction range query parameters and goes straight to compact storage", async () => {
  const response = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/dashboard?revolutFromDate=2026-06-01"),
    authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { message: "Dashboard storage is not configured" });
});

test("legacy bank activity API is removed", async () => {
  const response = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/banks/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromDate: "2026-06-01",
        toDate: "2026-06-30",
        sources: ["wise"]
      })
    }),
    authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
  );

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { message: "Not found" });
});

test("media spend API accepts bounded periods and rejects invalid ranges before storage", async () => {
  const requests = [
    { query: "", message: "Media spend fromDate and toDate are required" },
    {
      query: "fromDate=2026-01-01&toDate=2026-08-02",
      message: "Media spend date range cannot exceed 92 days"
    }
  ];
  for (const item of requests) {
    const response = await worker.fetch(
      await authenticatedRequest(`https://finance.example/api/media-spend?${item.query}`),
      authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { message: item.message });
  }

  const periodResponse = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/media-spend?fromDate=2026-08-01&toDate=2026-08-30"),
    authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
  );
  assert.equal(periodResponse.status, 503);
  assert.deepEqual(await periodResponse.json(), { message: "Dashboard storage is not configured" });
});

test("transaction page API validates every bound before reading storage", async () => {
  const invalidRequests = [
    {
      query: "",
      message: "Transaction fromDate and toDate are required"
    },
    {
      query: "fromDate=2026-06-01",
      message: "Transaction fromDate and toDate are required"
    },
    {
      query: "fromDate=06-01-2026&toDate=2026-06-30",
      message: "Transaction date range is invalid"
    },
    {
      query: "fromDate=2026-07-01&toDate=2026-06-30",
      message: "Transaction date range is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&source=plaid",
      message: "Transaction source is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&direction=sideways",
      message: "Transaction direction is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&order=newest",
      message: "Transaction order is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&wiseEntity=other",
      message: "Transaction Wise entity is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&match=unmatched",
      message: "Transaction category status is invalid"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&sort=merchant",
      message: "Transaction sort is invalid"
    },
    {
      query: `fromDate=2026-06-01&toDate=2026-06-30&search=${"x".repeat(201)}`,
      message: "Transaction search is too long"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&limit=0",
      message: "Transaction limit must be between 1 and 200"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&limit=201",
      message: "Transaction limit must be between 1 and 200"
    },
    {
      query: "fromDate=2026-06-01&toDate=2026-06-30&limit=12.5",
      message: "Transaction limit must be a whole number"
    },
    {
      query: `fromDate=2026-06-01&toDate=2026-06-30&cursor=${"x".repeat(4097)}`,
      message: "Transaction cursor is invalid"
    }
  ];

  for (const invalid of invalidRequests) {
    const response = await worker.fetch(
      await authenticatedRequest(`https://finance.example/api/transactions?${invalid.query}`),
      authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
    );
    assert.equal(response.status, 400, invalid.query);
    assert.deepEqual(await response.json(), { message: invalid.message }, invalid.query);
  }
});

test("transaction page API rejects unconfigured banks without statement import support", async () => {
  for (const source of ["wise", "revolut", "slash", "mercury"] as const) {
    const response = await worker.fetch(
      await authenticatedRequest(
        `https://finance.example/api/transactions?fromDate=2026-06-01&toDate=2026-06-30&source=${source}&direction=out&order=asc&limit=200`
      ),
      authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
    );
    assert.equal(response.status, 409, source);
    assert.deepEqual(
      await response.json(),
      { message: `${source} is not configured for transaction sync` },
      source
    );
  }
});

test("historical transaction sync accepts Mercury and requires its configuration", async () => {
  const response = await worker.fetch(await authenticatedRequest("https://finance.example/api/transactions/sync", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "mercury", fromDate: "2026-10-01", toDate: "2026-10-06" })
  }), authenticatedEnv({}));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "mercury is not configured for transaction sync" });
});

test("bank classification saves plain Flex TikTok purchases and skips failed attempts", async t => {
  const at = "2026-12-02T12:00:00Z";
  const purchase: Transaction = {
    id: "flex-purchase", source: "flex", accountName: "Flex card", date: at.slice(0, 10),
    counterparty: "TikTok", rawName: "TikTok", description: "TikTok", amount: 5, currency: "USD",
    direction: "out", status: "posted", category: "Flex",
    flex: { id: "purchase", type: "card-purchase", status: "settled", occurredAt: at, createdAt: at, modifiedAt: at }
  };
  const saved: Transaction[] = [];
  t.mock.method(ConvexHttpClient.prototype, "query", async (fn: Parameters<typeof getFunctionName>[0]) => {
    switch (getFunctionName(fn)) {
      case "banking:getClassificationBacklog": return { hasMore: false, transactions: saved.length ? [] : [
        purchase, { ...purchase, id: "flex-authorization", status: "pending" },
        { ...purchase, id: "flex-decline", status: "voided" }
      ] };
      case "dashboard:getState": return { transactionCategories: initialTransactionCategories };
      case "banking:getActivityMetadata": return { accounts: [], syncStates: [], syncHealth: [] };
      default: assert.fail(`Unexpected query ${getFunctionName(fn)}`);
    }
  });
  t.mock.method(ConvexHttpClient.prototype, "mutation", async (
    fn: Parameters<typeof getFunctionName>[0], args: { transactions?: Transaction[] }
  ) => {
    if (getFunctionName(fn) === "banking:saveTransactionUpdates") saved.push(...args.transactions!);
    else assert.fail(`Unexpected classification mutation ${getFunctionName(fn)}`);
    return {};
  });
  const response = await worker.fetch(new Request("https://finance.example/api/internal/amex/classify", {
    method: "POST", headers: { Authorization: "Bearer test-service" }
  }), authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service" }));
  assert.equal(response.status, 200);
  assert.deepEqual(saved.map(row => [row.id, row.category, row.categorySource]).sort(), [
    ["flex-authorization", "Ad spend", "rule"], ["flex-purchase", "Ad spend", "rule"]
  ]);
});

test("Amex statement transactions and summaries are readable without live bank API credentials", async (t) => {
  const transaction: Transaction = {
    id: "amex-imported-transaction", source: "amex", accountId: "amex-statement-EUR-1003",
    accountName: "Amex •1003", date: "2026-09-10", description: "Statement purchase",
    rawName: "Statement purchase", counterparty: "Statement purchase", cardLastFour: "1029",
    amount: 25, currency: "EUR", direction: "out", status: "posted", category: "Uncategorized"
  };
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://test-production.convex.cloud/api/query");
    const body = JSON.parse(String(init?.body)) as { path: string };
    calls.push(body.path);
    const value = body.path === "banking:getActivityPage"
      ? { page: [transaction], isDone: true, continueCursor: "" }
      : body.path === "banking:getActivityCoverage"
        ? []
        : body.path === "dashboard:getAnalyticsDirectory"
          ? { providers: [], teams: [], transactionCategories: [], documentedTransactionIds: [] }
          : assert.fail(`Unexpected query ${body.path}`);
    return Response.json({ status: "success", value });
  });
  const env = authenticatedEnv({ CONVEX_URL: "https://test-production.convex.cloud", CONVEX_SERVICE_TOKEN: "test-token" });
  const period = "source=amex&fromDate=2026-09-01&toDate=2026-09-17";
  const page = await worker.fetch(await authenticatedRequest(`https://finance.example/api/transactions?${period}`), env);
  assert.equal(page.status, 200);
  assert.deepEqual((await page.json() as { transactions: Transaction[] }).transactions, [transaction]);
  const summary = await worker.fetch(await authenticatedRequest(`https://finance.example/api/transactions/summary?${period}`), env);
  assert.equal(summary.status, 200);
  const groups = await summary.json() as { transactionCount: number; cardGroups: Array<{ cardLastFour: string }> };
  assert.equal(groups.transactionCount, 1);
  assert.equal(groups.cardGroups[0].cardLastFour, "1029");
  assert.ok(calls.includes("banking:getActivityPage"));
  assert.ok(calls.includes("dashboard:getAnalyticsDirectory"));
});

test("Analytics API validates its bounded period before reading storage", async () => {
  const invalidRequests = [
    {
      query: "",
      message: "Analytics fromDate and toDate are required"
    },
    {
      query: "fromDate=2026-07-01",
      message: "Analytics fromDate and toDate are required"
    },
    {
      query: "fromDate=07-01-2026&toDate=2026-07-31",
      message: "Analytics date range is invalid"
    },
    {
      query: "fromDate=2026-08-01&toDate=2026-07-31",
      message: "Analytics date range is invalid"
    }
  ];

  for (const invalid of invalidRequests) {
    const response = await worker.fetch(
      await authenticatedRequest(`https://finance.example/api/analytics?${invalid.query}`),
      authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
    );
    assert.equal(response.status, 400, invalid.query);
    assert.deepEqual(await response.json(), { message: invalid.message }, invalid.query);
  }

  const valid = await worker.fetch(
    await authenticatedRequest(
      "https://finance.example/api/analytics?fromDate=2026-07-01&toDate=2026-07-31"
    ),
    authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
  );
  assert.equal(valid.status, 503);
  assert.deepEqual(await valid.json(), { message: "Dashboard storage is not configured" });
});

test("Analytics category companies API validates the exact slice before reading storage", async () => {
  const base = "fromDate=2026-07-01&toDate=2026-07-31";
  const invalidRequests = [
    { query: "", message: "Analytics fromDate and toDate are required" },
    { query: base, message: "Analytics category direction is invalid" },
    { query: `${base}&direction=sideways`, message: "Analytics category direction is invalid" },
    { query: `${base}&direction=out&currency=$&category=Travel`, message: "Analytics category currency is invalid" },
    { query: `${base}&direction=out&currency=USD`, message: "Analytics category is invalid" },
    { query: `${base}&direction=out&currency=USD&category=Travel&limit=201`, message: "Transaction limit must be between 1 and 200" }
  ];

  for (const invalid of invalidRequests) {
    const response = await worker.fetch(
      await authenticatedRequest(`https://finance.example/api/analytics/category-companies?${invalid.query}`),
      authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
    );
    assert.equal(response.status, 400, invalid.query);
    assert.deepEqual(await response.json(), { message: invalid.message }, invalid.query);
  }
});

test("bank activity range loading requests only uncovered dates", () => {
  const requested = { fromDate: "2026-05-01", toDate: "2026-07-31" };
  const state = {
    source: "slash" as const,
    coveredRanges: [
      { fromDate: "2026-05-15", toDate: "2026-05-31" },
      { fromDate: "2026-06-15", toDate: "2026-07-15" }
    ],
    lastSyncedAt: "2026-07-15T12:00:00.000Z"
  };

  assert.deepEqual(missingBankActivityRanges(state, requested), [
    { fromDate: "2026-05-01", toDate: "2026-05-14" },
    { fromDate: "2026-06-01", toDate: "2026-06-14" },
    { fromDate: "2026-07-16", toDate: "2026-07-31" }
  ]);
  assert.deepEqual(
    missingBankActivityRanges(
      {
        ...state,
        coveredRanges: [{ fromDate: "2026-05-01", toDate: "2026-07-31" }]
      },
      requested
    ),
    []
  );
});

test("incremental bank sync resumes from durable covered ranges instead of completion time", () => {
  const now = Date.parse("2026-07-31T18:00:00.000Z");
  assert.deepEqual(
    incrementalBankDateRange(
      {
        source: "revolut",
        coveredRanges: [{ fromDate: "2026-05-01", toDate: "2026-07-10" }],
        lastSyncedAt: "2026-07-31T17:59:00.000Z"
      },
      now
    ),
    { fromDate: "2026-07-08", toDate: "2026-07-31" }
  );
});

test("management report API fails closed when Convex storage is not configured", async () => {
  const response = await worker.fetch(
    await authenticatedRequest("https://finance.example/api/management-report"),
    authenticatedEnv({ ASSETS: { fetch: async () => new Response("asset") } })
  );

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { message: "Dashboard storage is not configured" });
});

test("Merit invoice creation never calls the API while writes are disabled", async () => {
  const originalFetch = globalThis.fetch;
  let meritRequests = 0;
  globalThis.fetch = async () => {
    meritRequests += 1;
    return new Response("unexpected");
  };

  try {
    await assert.rejects(
      () =>
        createMeritInvoice(
          {
            MERIT_API_ID: "api-id",
            MERIT_API_KEY: "api-key",
            MERIT_WRITES_ENABLED: "false"
          } as never,
          {
            documentType: "sales_invoice",
            customerName: "Safety test",
            amount: 100,
            currency: "USD",
            dueDate: "2026-07-31",
            description: "This request must never leave the Worker"
          },
          { id: "tax-id", code: "VAT0", name: "Zero VAT", taxPct: 0 },
          "2026/1304"
        ),
      /disabled by the deployment safety switch/
    );
    assert.equal(meritRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit invoice creation uses the explicitly selected tax", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({ InvoiceId: "invoice-123" });
  };

  try {
    const invoice = await createMeritInvoice(
      {
        MERIT_API_ID: "api-id",
        MERIT_API_KEY: "api-key",
        MERIT_WRITES_ENABLED: "true"
      } as never,
      {
        documentType: "sales_invoice",
        customerName: "Tax test",
        amount: 125.5,
        currency: "USD",
        dueDate: "2026-07-31",
        description: "Verify selected tax payload",
        periodStart: "2026-07-01",
        periodEnd: "2026-07-31"
      },
      { id: "tax-20", code: "VAT20", name: "VAT 20%", taxPct: 20 },
      "2026/1304"
    );

    assert.equal(invoice.externalId, "invoice-123");
    assert.equal(requestBody?.InvoiceNo, "2026/1304");
    const rows = requestBody?.InvoiceRow as Array<{ TaxId: string; Item: { Code: string; Description: string } }>;
    const taxes = requestBody?.TaxAmount as Array<{ TaxId: string; Amount: number }>;
    assert.equal(rows[0]?.TaxId, "tax-20");
    assert.equal(rows[0]?.Item.Code, "SERVICES-VAT20");
    assert.equal(
      rows[0]?.Item.Description,
      "Verify selected tax payload (Period: 2026-07-01 - 2026-07-31)"
    );
    assert.deepEqual(taxes, [{ TaxId: "tax-20", Amount: 25.1 }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit invoice creation rejects dashboard-only invoice number formats", async () => {
  const originalFetch = globalThis.fetch;
  let meritRequests = 0;
  globalThis.fetch = async () => {
    meritRequests += 1;
    return Response.json({ InvoiceId: "unexpected" });
  };

  try {
    await assert.rejects(
      createMeritInvoice(
        { MERIT_API_ID: "api-id", MERIT_API_KEY: "api-key", MERIT_WRITES_ENABLED: "true" } as never,
        {
          documentType: "sales_invoice",
          customerName: "Number test",
          amount: 100,
          currency: "USD",
          issueDate: "2026-07-22",
          dueDate: "2026-07-31",
          description: "Invalid invoice number must not reach Merit"
        },
        { id: "tax-zero", code: "VAT0", name: "Zero", taxPct: 0 },
        "FD-OLD"
      ),
      /2026\/sequence format/
    );
    assert.equal(meritRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit creation sends all copied lines with mixed taxes and new invoice identity", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return Response.json({ InvoiceId: "copied-invoice" });
  };
  try {
    await createMeritInvoice(
      { MERIT_API_ID: "api-id", MERIT_API_KEY: "api-key", MERIT_WRITES_ENABLED: "true" } as never,
      {
        documentType: "sales_invoice", customerName: "Copy test", amount: 230, currency: "USD",
        issueDate: "2026-11-01", dueDate: "2026-12-01", description: "Copied services",
        meritCopy: {
          lines: [
            { itemCode: "SERVICE", description: "Service", quantity: 2, price: 100, discountPercent: 10, discountAmount: 20, netAmount: 180, taxId: "zero", taxPercent: 0, taxAmount: 0, accountCode: "4000", departmentCode: "ADS", unit: "hours" },
            { itemCode: "CONSULT", description: "Consulting", quantity: 5, price: 10, discountPercent: 0, discountAmount: 0, netAmount: 50, taxId: "standard", taxPercent: 20, taxAmount: 10, accountCode: "4010", departmentCode: "", unit: "hours" }
          ],
          netAmount: 230, taxAmount: 10, roundingAmount: 0.01, totalAmount: 240.01,
          currency: "USD", departmentCode: "SALES", headerComment: "Header", footerComment: "Footer", contractNumber: "CON-1"
        }
      },
      { id: "zero", code: "VAT0", name: "Zero", taxPct: 0 }, "2026/1440"
    );
    const rows = requestBody?.InvoiceRow as Array<Record<string, unknown>>;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].Quantity, 2); assert.equal(rows[0].DiscountAmount, 20);
    assert.equal(rows[1].GLAccountCode, "4010"); assert.equal(rows[1].TaxId, "standard");
    assert.deepEqual(requestBody?.TaxAmount, [{ TaxId: "zero", Amount: 0 }, { TaxId: "standard", Amount: 10 }]);
    assert.equal(requestBody?.InvoiceNo, "2026/1440");
    assert.equal(requestBody?.TotalAmount, 230); assert.equal(requestBody?.RoundingAmount, 0.01);
    assert.equal(requestBody?.Hcomment, "Header"); assert.equal(requestBody?.Payment, undefined);
  } finally { globalThis.fetch = originalFetch; }
});

test("Merit delivery uses the distinct email endpoint and never recreates the invoice", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body)) as unknown });
    return Response.json({ Success: true });
  };

  try {
    await deliverMeritInvoice(
      {
        MERIT_API_ID: "api-id",
        MERIT_API_KEY: "api-key",
        MERIT_WRITES_ENABLED: "true",
        MERIT_API_BASE_URL: "https://merit.example/api",
        MERIT_DELIVER_INVOICE_PATH: "/v2/sendinvoicebyemail"
      } as never,
      "sih-123"
    );
    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /\/v2\/sendinvoicebyemail\?/);
    const searchParams = new URL(requests[0].url).searchParams;
    assert.equal(searchParams.get("apiId"), "api-id");
    assert.equal(searchParams.get("ApiId"), null);
    assert.deepEqual(requests[0].body, { Id: "sih-123", DelivNote: false });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit company sync uses only the read-only customer and vendor list endpoints", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ path: string; body: unknown; apiId: string | null }> = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push({
      path: url.pathname,
      body: JSON.parse(String(init?.body)) as unknown,
      apiId: url.searchParams.get("apiId")
    });
    return url.pathname.endsWith("/v1/getcustomers")
      ? Response.json([{ CustomerId: "customer-1", Name: "Client OÜ", PaymentDeadLine: 14 }])
      : Response.json([{ VendorId: "vendor-1", Name: "Supplier OÜ", VendorType: 2 }]);
  };

  try {
    const env = {
      MERIT_API_ID: "api-id",
      MERIT_API_KEY: "api-key",
      MERIT_API_BASE_URL: "https://merit.example/api"
    } as never;
    const customers = await fetchMeritCustomers(env);
    const vendors = await fetchMeritVendors(env);

    assert.deepEqual(requests.map((request) => request.path), [
      "/api/v1/getcustomers",
      "/api/v1/getvendors"
    ]);
    assert.deepEqual(requests.map((request) => request.body), [
      { WithComments: true },
      { WithComments: true }
    ]);
    assert.deepEqual(requests.map((request) => request.apiId), ["api-id", "api-id"]);
    assert.equal(customers[0]?.meritCustomerId, "customer-1");
    assert.equal(customers[0]?.paymentTermsDays, 14);
    assert.equal(vendors[0]?.meritSupplierId, "vendor-1");
    assert.equal(vendors[0]?.meritDetails?.vendorType, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit tax learning reads line tax IDs from invoice details", async () => {
  const originalFetch = globalThis.fetch;
  let request: { path: string; body: unknown } | undefined;
  globalThis.fetch = async (input, init) => {
    request = {
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)) as unknown
    };
    return Response.json({ Lines: [{ TaxId: "tax-zero" }, { TaxId: "tax-zero" }] });
  };

  try {
    const invoice: Invoice = {
      id: "merit-sih-123",
      documentType: "sales_invoice",
      origin: "merit",
      customerName: "Client",
      amount: 100,
      currency: "USD",
      status: "open",
      meritDeliveryStatus: "saved",
      invoiceNumber: "2026/123",
      issueDate: "2026-07-01",
      dueDate: "2026-07-31",
      source: "merit",
      externalId: "sih-123",
      description: "Merit invoice 2026/123",
      revenueRunIds: [],
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-01T00:00:00.000Z"
    };
    const sample = await fetchMeritInvoiceTaxSample({
      MERIT_API_ID: "api-id",
      MERIT_API_KEY: "api-key",
      MERIT_API_BASE_URL: "https://merit.example/api"
    } as never, invoice);

    assert.deepEqual(request, {
      path: "/api/v2/getinvoice",
      body: { Id: "sih-123", AddAttachment: false }
    });
    assert.deepEqual(sample.taxIds, ["tax-zero", "tax-zero"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit invoice duplication reads the exact single-line template without creating anything", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ path: string; body: unknown }> = [];
  globalThis.fetch = async (input, init) => {
    requests.push({
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)) as unknown
    });
    return Response.json({
      Lines: [{
        Description: "Monthly services (Period: 2026-06-01 - 2026-06-30)",
        AmountExclVat: 900,
        TaxId: "tax-zero"
      }]
    });
  };

  try {
    const details = await fetchMeritInvoiceCopyDetails(
      {
        MERIT_API_ID: "api-id",
        MERIT_API_KEY: "api-key",
        MERIT_API_BASE_URL: "https://merit.example/api"
      } as never,
      {
        id: "merit-sih-duplicate",
        documentType: "sales_invoice",
        origin: "merit",
        customerName: "Client",
        amount: 1000,
        currency: "USD",
        status: "open",
        meritDeliveryStatus: "saved",
        invoiceNumber: "2026/1304",
        issueDate: "2026-07-01",
        dueDate: "2026-07-31",
        source: "merit",
        externalId: "sih-duplicate",
        description: "Merit invoice 2026/1304",
        revenueRunIds: [],
        createdAt: "2026-07-01T00:00:00.000Z",
        updatedAt: "2026-07-01T00:00:00.000Z"
      }
    );

    assert.deepEqual(details, {
      amount: 900,
      description: "Monthly services",
      taxId: "tax-zero",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-30"
    });
    assert.deepEqual(requests, [{
      path: "/api/v2/getinvoice",
      body: { Id: "sih-duplicate", AddAttachment: false }
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("worker Merit invoice PDF download returns decoded PDF bytes", async () => {
  const originalFetch = globalThis.fetch;
  let request: { path: string; body: unknown } | undefined;
  globalThis.fetch = async (input, init) => {
    request = {
      path: new URL(String(input)).pathname,
      body: JSON.parse(String(init?.body)) as unknown
    };
    return Response.json({
      FileContent: Buffer.from("%PDF-1.7\nworker invoice", "utf8").toString("base64")
    });
  };

  try {
    const bytes = await fetchMeritInvoicePdf({
      MERIT_API_ID: "api-id",
      MERIT_API_KEY: "api-key",
      MERIT_API_BASE_URL: "https://merit.example/api"
    } as never, "sih-pdf");

    assert.equal(new TextDecoder().decode(bytes), "%PDF-1.7\nworker invoice");
    assert.deepEqual(request, {
      path: "/api/v2/getsalesinvpdf",
      body: { Id: "sih-pdf", DelivNote: false }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Merit invoice creation sends saved provider delivery details", async () => {
  const originalFetch = globalThis.fetch;
  let customer: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { Customer?: Record<string, unknown> };
    customer = body.Customer;
    return Response.json({ SIHId: "sih-456", InvoiceNo: "FD-MANUAL" });
  };

  try {
    const created = await createMeritInvoice(
      { MERIT_API_ID: "api-id", MERIT_API_KEY: "api-key", MERIT_WRITES_ENABLED: "true" } as never,
      {
        documentType: "sales_invoice",
        customerName: "Client LLC",
        amount: 100,
        currency: "USD",
        dueDate: "2026-07-31",
        description: "Services"
      },
      { id: "tax-zero", code: "VAT0", name: "Zero", taxPct: 0 },
      "2026/1304",
      undefined,
      {
        id: "client",
        name: "Client",
        legalName: "Client LLC",
        email: "billing@client.example",
        address: "1 Main Street",
        country: "LB",
        type: "client",
        tags: [],
        aliases: [],
        source: "manual",
        createdAt: "2026-01-01T00:00:00.000Z"
      }
    );
    assert.equal(created.externalId, "sih-456");
    assert.deepEqual(customer, {
      Name: "Client LLC",
      NotTDCustomer: true,
      CountryCode: "LB",
      Email: "billing@client.example",
      Address: "1 Main Street"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("live Merit refresh only updates the read-only Merit status for a persisted invoice", () => {
  const persisted: Invoice = {
    id: "local-invoice",
    documentType: "sales_invoice",
    origin: "manual",
    customerName: "Client LLC",
    amount: 100,
    currency: "USD",
    status: "paid",
    meritStatus: "open",
    meritDeliveryStatus: "delivery-failed",
    meritDeliveryError: "Mailbox rejected",
    invoiceNumber: "INV-100",
    issueDate: "2026-07-01",
    dueDate: "2026-07-31",
    source: "manual",
    externalId: "sih-100",
    description: "Services",
    revenueRunIds: [],
    paidAt: "2026-07-18",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-18T00:00:00.000Z"
  };
  const live: Invoice = {
    ...persisted,
    id: "merit-sih-100",
    status: "open",
    meritStatus: "paid",
    meritDeliveryStatus: "saved",
    meritDeliveryError: undefined,
    paidAt: undefined,
    updatedAt: "2026-07-20T00:00:00.000Z"
  };

  assert.deepEqual(mergeInvoices([live], [persisted]), [{ ...persisted, meritStatus: "paid" }]);
});

test("Coinbase quote refresh loads direct USD spot prices for every tracked asset", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const asset = url.pathname.split("/").at(-2)?.replace("-USD", "");
    assert.equal(url.pathname, `/v2/prices/${asset}-USD/spot`);
    const prices: Record<string, string> = { EUR: "1.25", GBP: "2", BTC: "100000" };
    return Response.json({ data: { amount: prices[asset ?? ""], base: asset, currency: "USD" } });
  };

  try {
    const rates = await fetchCoinbaseUsdRates(
      { COINBASE_SPOT_PRICES_URL: "https://api.coinbase.com/v2/prices" } as never,
      ["EUR", "GBP", "BTC"]
    );
    assert.deepEqual(rates.map((rate) => [rate.asset, rate.rateUsd]), [["EUR", 1.25], ["GBP", 2], ["BTC", 100000]]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Coinbase quote refresh keeps successful spot prices when one asset is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    return url.pathname.includes("/BTC-USD/")
      ? new Response("unavailable", { status: 503, statusText: "Unavailable" })
      : Response.json({ data: { amount: "1.25", base: "EUR", currency: "USD" } });
  };

  try {
    const rates = await fetchCoinbaseUsdRates(
      { COINBASE_SPOT_PRICES_URL: "https://api.coinbase.com/v2/prices" } as never,
      ["EUR", "BTC"]
    );
    assert.deepEqual(rates.map((rate) => [rate.asset, rate.rateUsd]), [["EUR", 1.25]]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scheduled handler ignores the non-09:00 Lebanon cron occurrence", async () => {
  await worker.scheduled?.(
    { scheduledTime: Date.parse("2026-07-20T07:00:00.000Z"), cron: "0 6,7 * * 1", noRetry() {} },
    { ASSETS: { fetch: async () => new Response("asset") } } as never
  );
});

test("one-minute scheduled handler polls Telegram onboarding updates", async () => {
  let calls = 0;
  await withTrackerSchedulerFixture({} as never, async trackerEnv => worker.scheduled(
    {
      cron: "* * * * *",
      scheduledTime: new Date("2026-08-21T03:59:00.000Z").getTime(),
      noRetry() {}
    },
    {
      ...trackerEnv as object,
      TELEGRAM_OTP_STATE: {
        getByName(name: string) {
          assert.equal(name, "telegram-onboarding");
          return {
            async pollOnboarding() {
              calls += 1;
              return 0;
            },
            async getTelegramAlertSettings() {
              return {
                rules: [],
                digestTimeUtc: null,
                updatedAt: "2026-08-21T03:59:00.000Z"
              };
            }
          };
        }
      },
      SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD: "10000",
      SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES: "Primary Account,Wagner,Reservation Account",
      SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS: "Ali,Ali M"
    } as never
  ));
  assert.equal(calls, 1);
});

test("minute scheduler checks each cash recipient using the Monday Beirut date after 07:00", async () => {
  const checked: string[] = [];
  await withTrackerSchedulerFixture({} as never, async trackerEnv => worker.scheduled({ cron: "* * * * *", scheduledTime: Date.parse("2026-09-07T04:00:00Z"), noRetry() {} }, {
    ...trackerEnv as object,
    TELEGRAM_CASH_REPORT_RECIPIENTS: "Ali,Ali M",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "111", "Ali M": "222" }),
    SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES: "Primary Account",
    SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD: "10000",
    SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS: "Ali,Ali M",
    TELEGRAM_OTP_STATE: { getByName(name: string) {
      return {
        async isCashReportDelivered(date: string) { checked.push(`${name}:${date}`); return true; },
        async pollOnboarding() { return 0; },
        async getTelegramAlertSettings() { return { rules: [], digestTimeUtc: null, updatedAt: "2026-09-07T04:00:00Z" }; }
      };
    } }
  } as never));
  assert.deepEqual(checked.sort(), ["telegram-cash-report:ali m:2026-09-07", "telegram-cash-report:ali:2026-09-07"]);
});

test("five-minute scheduled handler drains the transaction classification backlog", async () => {
  const originalConsoleError = console.error;
  const events: string[] = [];
  console.error = (message?: unknown) => {
    events.push(String(message));
  };

  try {
    await assert.rejects(worker.scheduled(
      {
        cron: "*/5 * * * *",
        scheduledTime: new Date("2026-08-06T23:55:00.000Z").getTime(),
        noRetry() {}
      },
      {} as never
    ));
    assert.equal(
      events.some((event) => event.includes('"event":"transaction_classification_backlog_failed"')),
      true
    );
    const matchingIndex = events.findIndex(event => event.includes('"event":"invoice_payment_auto_match_failed"'));
    const trackerIndex = events.findIndex(event => event.includes('"event":"receivables_matching_failed"'));
    const classificationIndex = events.findIndex(event => event.includes('"event":"transaction_classification_backlog_failed"'));
    assert.ok(trackerIndex >= 0 && matchingIndex > trackerIndex, "A tracker failure must not skip the separate invoice matcher");
    assert.ok(matchingIndex >= 0 && matchingIndex < classificationIndex, "Invoice matching must run before the historical classification backlog");
  } finally {
    console.error = originalConsoleError;
  }
});

test("hourly scheduled handler retries missed income automation after the Monday release time", async () => {
  const originalConsoleError = console.error;
  const events: string[] = [];
  console.error = (message?: unknown) => {
    events.push(String(message));
  };

  try {
    await assert.rejects(
      worker.scheduled(
        {
          cron: "17 * * * *",
          scheduledTime: new Date("2026-07-28T00:17:00.000Z").getTime(),
          noRetry() {}
        },
        {} as never
      ),
      /Dashboard storage is not configured/
    );
    assert.equal(events.some((event) => event.includes("\"event\":\"fx_rate_refresh_failed\"")), true);
    assert.equal(events.some((event) => event.includes("\"event\":\"income_automation_failed\"")), true);
  } finally {
    console.error = originalConsoleError;
  }
});

test("media spend sync rejects empty and truncated API data before replacing stored spend", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const truncated of [false, true]) {
      const mutations: string[] = [];
      globalThis.fetch = async (input, init) => {
        if (new URL(String(input)).hostname === "api.lemonmaxx.com") {
          return Response.json({ success: true, message: "OK", from_date: "2026-09-19", to_date: "2026-09-19",
            total_rows: truncated ? 2309 : 0, total_accounts: truncated ? 2309 : 0, total_spend: 0, data: [] });
        }
        const body = JSON.parse(String(init?.body));
        mutations.push(body.path);
        return Response.json({ status: "success", value: body.path === "mediaSpend:startSync" ? "started" : true });
      };
      const response = await worker.fetch(await authenticatedRequest("https://finance.example/api/media-spend/sync", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromDate: "2026-09-19", toDate: "2026-09-19" })
      }), authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service",
        LEMONMAX_AUTH_TOKEN: "test-auth", LEMONMAX_BEARER_TOKEN: "test-bearer",
        LEMONMAX_SPEND_CURRENCY: "USD", LEMONMAX_SYNC_START_DATE: "2026-08-01" }));
      assert.equal(response.status, 502);
      assert.deepEqual(mutations, ["mediaSpend:startSync", "mediaSpend:failSync", "dashboardActivity:record"]);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("media spend range reads expose interior missing days even when global coverage is healthy", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    const value = body.path === "mediaSpend:getSyncState"
      ? { status: "healthy", coveredFrom: "2026-08-01", coveredThrough: "2026-09-23" }
      : { storedRowCount: body.args[0].date === "2026-09-19" ? 0 : 2300, rows: [] };
    return Response.json({ status: "success", value });
  };
  try {
    const response = await worker.fetch(await authenticatedRequest(
      "https://finance.example/api/media-spend?fromDate=2026-09-18&toDate=2026-09-20"
    ), authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service", LEMONMAX_SPEND_CURRENCY: "USD" }));
    assert.equal(response.status, 200);
    const data = await response.json() as { missingDates: string[]; summary: { days: number } };
    assert.deepEqual(data.missingDates, ["2026-09-19"]);
    assert.equal(data.summary.days, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test("Hetarth's Worker session enforces Media Spend access before any financial API call", async () => {
  const env = authenticatedEnv({
    ASSETS: { fetch: async () => new Response("asset") },
    FLEX_ORGANIZATION_ID: "test-org",
    DASHBOARD_MEDIA_SPEND_USERS: "Hetarth",
    TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "9090909090" }),
    CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service"
  });
  const paths: string[] = [];
  const auditStatuses: number[] = [];
  const assignmentWrites: unknown[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.path === "dashboardActivity:record") {
      assert.equal(body.args[0].username, "Hetarth");
      auditStatuses.push(body.args[0].event.status);
      return Response.json({ status: "success", value: null });
    }
    paths.push(body.path);
    if (body.path === "topUps:requestCognitiveTopUp") assert.equal(body.args[0].member, "Hetarth");
    if (body.path === "mediaFunding:assignTargets") {
      assignmentWrites.push(body.args[0]);
      return Response.json({ status: "success", value: { rebuildFrom: "2026-10-18", rebuildTo: "2026-10-18", billingRevisions: [{ providerId: "provider-1", revision: 1 }] } });
    }
    return Response.json({ status: "success", value: { providers: [{ id: "provider-1", name: "Provider One" }], assignments: [], paymentMethods: [] } });
  };
  try {
    const session = await worker.fetch(await authenticatedRequest("https://finance.example/api/session", {}, "hetarth"), env);
    assert.deepEqual(await session.json(), { username: "Hetarth", role: "media-spend-reviewer" });
    for (const [method, path] of [
      ["GET", "/api/dashboard"], ["GET", "/api/transactions"],
      ["GET", "/api/analytics"], ["GET", "/api/documents"], ["GET", "/api/management-report"],
      ["POST", "/api/providers"], ["POST", "/api/media-funding/entries"],
      ["POST", "/api/sync"]
    ]) {
      const response = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, { method }, "hetarth"), env);
      assert.equal(response.status, 403, `${method} ${path}`);
    }
    assert.deepEqual(paths, []);
    assert.deepEqual(auditStatuses, [403, 403, 403]);
    const assignments = await worker.fetch(await authenticatedRequest("https://finance.example/api/media-spend/assignments", {}, "hetarth"), env);
    assert.equal(assignments.status, 200);
    assert.deepEqual(await assignments.json(), { providers: [{ id: "provider-1", name: "Provider One" }], assignments: [], paymentMethods: [] });
    assert.deepEqual(paths, ["mediaFunding:listSpendAssignments"]);
    for (const path of ["/api/media-funding", "/api/media-funding/companies"]) {
      const response = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, {}, "hetarth"), env);
      assert.equal(response.status, 200);
    }
    for (const path of ["/api/media-funding/providers", "/api/media-funding/assignments", "/api/media-funding/payment-methods"]) {
      const response = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, { method: "POST", body: "null" }, "hetarth"), env);
      assert.equal(response.status, 400, `${path} reaches payload validation`);
    }
    const targets = ["card", "credit_line"].map((billingType, index) => ({ scope: "ad_account", platform: "Facebook", businessManagerId: "bm", accountId: String(index + 1), billingType }));
    const saved = await worker.fetch(await authenticatedRequest("https://finance.example/api/media-funding/assignments", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "provider-1", effectiveFrom: "2026-10-18", targets })
    }, "hetarth"), env);
    assert.equal(saved.status, 200);
    assert.equal(auditStatuses.at(-1), 200);
    assert.deepEqual(paths.slice(-3), ["mediaFunding:assignTargets", "mediaFunding:rebuildDate", "mediaFunding:completeBillingRebuild"]);
    const flexUrl = "https://finance.example/api/media-funding/flex-cognitive";
    assert.equal((await worker.fetch(await authenticatedRequest(flexUrl, {}, "hetarth"), env)).status, 200);
    assert.equal(paths.at(-1), "topUps:getCognitiveFunds");
    const payload = JSON.stringify({ amount: 500, submissionId: crypto.randomUUID(), member: "Ali" });
    assert.equal((await worker.fetch(await authenticatedRequest(flexUrl, { method: "POST", body: payload }, "hetarth"), env)).status, 403);
    const result = await worker.fetch(await authenticatedRequest(flexUrl, { method: "POST", body: payload, headers: { Origin: "https://finance.example" } }, "hetarth"), env);
    assert.equal(result.status, 201);
    assert.equal(paths.at(-1), "topUps:requestCognitiveTopUp");
    assert.equal((await worker.fetch(await authenticatedRequest(flexUrl, {}, "finance-test"), env)).status, 403);
    assert.equal(assignmentWrites.length, 1);
    assert.deepEqual((assignmentWrites[0] as { targets: unknown }).targets, targets);
  } finally { globalThis.fetch = originalFetch; }
});

test("manual media sync rejects overlapping imports and oversized ranges before contacting LemonMax", async (t) => {
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(new URL(String(input)).hostname, "test.convex.cloud");
    const body = JSON.parse(String(init?.body));
    calls.push(body.path);
    return Response.json({ status: "success", value: "busy" });
  });
  const env = authenticatedEnv({ CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "service",
    LEMONMAX_AUTH_TOKEN: "auth", LEMONMAX_BEARER_TOKEN: "bearer", LEMONMAX_SPEND_CURRENCY: "USD", LEMONMAX_SYNC_START_DATE: "2026-08-01" });
  const response = await worker.fetch(await authenticatedRequest("https://finance.example/api/media-spend/sync", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromDate: "2026-10-04", toDate: "2026-10-05" })
  }), env);
  assert.equal(response.status, 409);
  assert.match(await response.text(), /already syncing/);
  assert.deepEqual(calls, ["mediaSpend:startSync", "dashboardActivity:record"]);
  const tooLarge = await worker.fetch(await authenticatedRequest("https://finance.example/api/media-spend/sync", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromDate: "2026-09-01", toDate: "2026-09-30" })
  }), env);
  assert.equal(tooLarge.status, 400);
  assert.deepEqual(calls, ["mediaSpend:startSync", "dashboardActivity:record", "dashboardActivity:record"]);
});

test("signed-out visitors cannot fetch the top-up HTML filename directly", async () => {
  const env = authenticatedEnv({});
  assert.equal((await worker.fetch(new Request("https://finance.example/top-up.html"), env)).status, 303);
});
test("Alaa's restricted role cannot reach dashboard, bank, settings or top-up action APIs", async () => {
  const env = authenticatedEnv({ TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Alaa: "8710954543" }) });
  const session = await worker.fetch(await authenticatedRequest("https://finance.example/api/session", {}, "alaa"), env); assert.deepEqual(await session.json(), { username: "Alaa", role: "top-up-reviewer" });
  for (const path of ["/api/dashboard", "/api/transactions", "/api/settings", "/api/top-ups/abc/draft-options"]) assert.equal((await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, {}, "alaa"), env)).status, 403, path);
  for (const path of ["/api/top-ups/abc/action", "/api/top-ups/abc/draft", "/api/top-ups/abc/reconcile-draft", "/api/top-ups/abc/delete", "/api/top-ups/abc/restore", "/api/sync"]) assert.equal((await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, { method: "POST" }, "alaa"), env)).status, 403, path);
});

test("Alaa's explicit administrator grant reaches Finance APIs without weakening the reviewer role", async () => {
  const env = authenticatedEnv({
    TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Alaa: "8710954543", Reviewer: "8710954544" }),
    DASHBOARD_ADMINISTRATOR_USERS: "Alaa"
  });
  const session = await worker.fetch(await authenticatedRequest("https://finance.example/api/session", {}, "alaa"), env);
  assert.deepEqual(await session.json(), { username: "Alaa", role: "administrator" });
  for (const path of ["/api/dashboard", "/api/transactions", "/api/settings", "/api/top-ups/abc/draft-options"]) {
    const granted = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, {}, "alaa"), env);
    assert.notEqual(granted.status, 401, path);
    assert.notEqual(granted.status, 403, path);
    const restricted = await worker.fetch(await authenticatedRequest(`https://finance.example${path}`, {}, "reviewer"), env);
    assert.equal(restricted.status, 403, path);
  }
});

test("LeadPier Users preview requires same-origin admin access and never calls a provider or writes to the ledger", async t => {
  const env = authenticatedEnv({
    ASSETS: { fetch: async () => new Response("asset") },
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070" }),
    DASHBOARD_FINANCE_OPERATOR_USERS: "Meet"
  });
  const url = "https://finance.example/api/project-reports/leadpier";
  const { leadPierUsersHeader } = await import("../shared/leadPier");
  const usersTsv = [leadPierUsersHeader,
    "23928\tInch Dig LMR SMS\t10\t1\t10%\t1\t100%\t$6.17\t$6.17\t$0.62",
    "\tTotal:\t10\t1\t10%\t1\t100%\t$6.17\t$6.17\t$0.62"].join("\n");
  const body = JSON.stringify({ source:"LeadPier", from:"2024-01-01", through:"2024-01-07", usersTsv });
  const outbound = t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected outbound request"); });
  const send = async (subject = "finance-test", origin = "https://finance.example", data = body) =>
    worker.fetch(await authenticatedRequest(url, {method:"POST", headers:{Origin:origin,"Content-Type":"application/json"},body:data}, subject),env);
  assert.equal((await send("meet")).status,403);
  assert.equal((await send("finance-test","https://other.example")).status,403);
  assert.equal((await send(undefined,undefined,"{")).status,400);
  assert.equal((await send(undefined,undefined,body.replace("23928","23927"))).status,400);
  const res = await send();
  assert.equal(res.status,200);
  assert.match(res.headers.get("cache-control") ?? "",/no-store/);
  const report = await res.json() as {lines:unknown[]};
  assert.deepEqual(report.lines,[{project:"ACP",label:"LeadPier SMS",amount:6.17}]);
  assert.doesNotMatch(JSON.stringify(report),/Inch Dig|usersTsv|23928/);
  assert.equal(outbound.mock.calls.length,0);
});
