import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Transaction, TransactionPage } from "../shared/types";
import { createAuthSessionToken } from "./auth";
import worker from "./handler";

const env = {
  AUTH_SESSION_SECRET: "bank-export-test-secret",
  PUBLIC_APP_URL: "https://finance.example",
  TELEGRAM_BOT_TOKEN: "123:test",
  TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ tester: "12345" }),
  TELEGRAM_OTP_STATE: { getByName() { throw new Error("Unexpected OTP request"); } },
  CONVEX_URL: "https://bank-export-test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-token",
  SLASH_API_KEY: "test", SLASH_LEGAL_ENTITY_ID: "test", SLASH_BASE_URL: "https://api.slash.com", SLASH_CONNECTION_ID: "primary",
  REVOLUT_CLIENT_ID: "test", REVOLUT_ISSUER: "test", REVOLUT_PRIVATE_KEY_PEM: "test", REVOLUT_REFRESH_TOKEN: "test", REVOLUT_CONNECTION_ID: "primary"
} as unknown as Parameters<typeof worker.fetch>[1];
const period = "fromDate=2026-09-01&toDate=2026-09-30";
const rows: Transaction[] = Array.from({ length: 245 }, (_, index) => ({
  id: `transaction-${index}`, source: index % 2 ? "slash" : "revolut", accountId: "account",
  accountName: "Test account", date: index % 2 ? "2026-09-01" : "2026-09-30", amount: index + 1,
  currency: "USD", direction: "out", status: "posted", counterparty: "Test merchant",
  description: "Test purchase", rawName: "Test purchase", category: "Software"
}));
const fixtures: Transaction[] = [...rows,
  { ...rows[0], id: "before", date: "2026-08-31" },
  { ...rows[0], id: "after", date: "2026-10-01" },
  { ...rows[0], id: "other-bank", source: "wise" },
  { ...rows[0], id: "other-category", category: "Travel" }
];
async function request(path: string, query = `${period}&source=slash,revolut`) {
  const token = await createAuthSessionToken(env.AUTH_SESSION_SECRET!, "finance.example", "tester");
  return worker.fetch(new Request(`https://finance.example/api/transactions${path}?${query}`, {
    headers: { cookie: `__Host-finance_session=${token}` }
  }), env);
}
function storage(t: TestContext, options: { missing?: boolean; brokenCursor?: boolean; failSecondPage?: boolean; transactions?: Transaction[] } = {}) {
  const calls: Array<{ path: string; args: Record<string, any> }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), `${env.CONVEX_URL}/api/query`, "only saved Convex data may be read");
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    const args = body.args[0];
    let value: unknown;
    if (body.path === "dashboard:getAnalyticsDirectory") value = { providers: [], teams: [], transactionCategories: [], documentedTransactionIds: [] };
    else if (body.path === "banking:getRevolutActivityDirectory") value = {
      dnAccountIds: ["account"],
      lmdAccounts: [{ id: "lmd", name: "Test account" }], coverageFrom: "2025-01-01", coverageThrough: options.missing ? "2026-09-20" : "2026-10-01"
    };
    else if (body.path === "banking:getRevolutLmdActivityPage") value = {
      page: [{ ...rows[0], id: "lmd-1", accountId: "lmd", amount: 9, direction: "in" }], isDone: true, continueCursor: ""
    };
    else if (body.path === "banking:getActivityCoverage") value = [
      { source: "slash", missingRanges: options.missing ? [{ fromDate: "2026-09-01", toDate: "2026-09-30" }] : [] },
      { source: "wise", missingRanges: [{ fromDate: "2026-09-01", toDate: "2026-09-30" }] }
    ].filter(item => !args.source || item.source === args.source);
    else if (body.path === "banking:getActivityPage") {
      assert.equal(args.fromDate, "2026-09-01"); assert.equal(args.toDate, "2026-09-30");
      const eligible = (options.transactions ?? fixtures).filter(row => (!args.source || row.source === args.source) && row.date >= args.fromDate && row.date <= args.toDate);
      const offset = Number(args.paginationOpts.cursor ?? 0);
      if (options.failSecondPage && offset > 0) throw new Error("Saved storage unavailable");
      const page = eligible.slice(offset, offset + 60);
      const isDone = offset + page.length >= eligible.length;
      value = { page, isDone, continueCursor: options.brokenCursor || isDone ? "" : String(offset + page.length) };
    } else assert.fail(`Unexpected storage call ${body.path}`);
    return Response.json({ status: "success", value });
  });
  return calls;
}

test("all-bank and multi-bank pages identify Revolut wallet owners independently of names and counterparties", async t => {
  const base = { ...rows[0], accountName: "Main", counterparty: "LoveMeDo B.V." };
  const calls = storage(t, { transactions: [
    { ...base, id: "a", accountId: "lmd" }, { ...base, id: "b", accountId: "unknown" },
    { ...base, id: "c", accountId: "account" }, { ...base, id: "d", source: "slash", accountId: "lmd" }
  ] });
  const list = async (query: string) => {
    const response = await request("", query);
    assert.equal(response.status, 200);
    return (await response.json() as TransactionPage).transactions;
  };
  const page = await list(period);
  assert.deepEqual(page.map(row => row.revolutEntity), ["lmd", undefined, "dn", undefined]);
  assert.ok(page.every(row => row.accountName === "Main"));
  for (const order of ["asc", "desc"]) {
    const sorted = await list(`${period}&source=slash,revolut&sort=source&order=${order}`);
    assert.deepEqual(sorted.map(row => row.id), order === "asc" ? ["c", "a", "b", "d"] : ["d", "b", "a", "c"]);
  }
  assert.deepEqual((await list(`${period}&search=Revolut+LMD`)).map(row => row.id), ["a"]);
  assert.equal(calls.filter(call => call.path === "banking:getRevolutLmdActivityPage").length, 0);
});

test("source search and sorting identify verified businesses and Amex accounts while preserving account filtering", async t => {
  const base = { ...rows[0], accountName: "Checking", counterparty: "Supplier" };
  storage(t, { transactions: [
    { ...base, id: "a", source: "slash", slashEntity: "mojo", accountId: "cash" },
    { ...base, id: "b", source: "slash", slashEntity: "coveragebird", accountId: "credit" },
    { ...base, id: "c", source: "mercury", mercuryEntity: "coveragepro" },
    { ...base, id: "d", source: "mercury", mercuryEntity: "coveragebird" },
    { ...base, id: "e", source: "slash", mercuryEntity: "mojo" },
    { ...base, id: "f", source: "flex", accountName: "Operating" },
    { ...base, id: "g", source: "amex", accountName: "Amex •1003", cardLastFour: "1029" }
  ] });
  async function ids(query: string) {
    const response = await request("", `${period}&${query}`);
    assert.equal(response.status, 200);
    return ((await response.json()) as TransactionPage).transactions.map(row => row.id);
  }
  assert.deepEqual(await ids("sort=source&order=asc"), ["g", "f", "d", "c", "b", "a", "e"]);
  assert.deepEqual(await ids("sort=source&order=desc"), ["e", "a", "b", "c", "d", "f", "g"]);
  assert.deepEqual(await ids("search=CoverageBird+LLC&accountId=credit"), ["b"]);
  assert.deepEqual(await ids("search=Mercury+CoveragePro"), ["c"]);
  assert.deepEqual(await ids("search=Slash+Unverified"), ["e"]);
  assert.deepEqual(await ids("search=Flex+Mojo+Labs+LLC"), ["f"]);
  assert.deepEqual(await ids("search=Amex+%E2%80%A21003"), ["g"]);
});

test("bank and company pairs scope pages, totals, groups and export before pagination", async t => {
  const base = { ...rows[0], amount: 2, source: "revolut" as const };
  storage(t, { transactions: [
    { ...base, id: "dn", accountId: "account" }, { ...base, id: "unknown", accountId: "old" },
    { ...base, id: "lmd-1", accountId: "lmd" }, { ...base, id: "mojo", source: "slash", slashEntity: "mojo" },
    { ...base, id: "bird", source: "slash", slashEntity: "coveragebird" }
  ] });
  const query = `${period}&source=revolut:lmd,slash:mojo&sort=source&order=asc&limit=1`;
  const first = await request("", query);
  assert.equal(first.status, 200);
  const page = await first.json() as TransactionPage;
  assert.deepEqual(page.transactions.map(row => [row.id, row.revolutEntity, row.statementOnly]), [["lmd-1", "lmd", undefined]]);
  assert.equal(page.totalCount, 2);
  assert.deepEqual(page.sourcePeriod?.moneyOut.volume, { USD: 4 });
  const second = await (await request("", `${query}&cursor=${page.continueCursor}`)).json() as TransactionPage;
  assert.deepEqual(second.transactions.map(row => row.id), ["mojo"]);
  assert.equal((await (await request("/summary", query)).json() as { transactionCount: number }).transactionCount, 2);
  assert.deepEqual(((await (await request("/export", query)).json() as TransactionPage).transactions).map(row => row.id), ["lmd-1", "mojo"]);
  const dn = await (await request("", `${period}&source=revolut:dn`)).json() as TransactionPage;
  assert.deepEqual(dn.transactions.map(row => row.id), ["dn"]);
  const unknown = await (await request("", `${period}&source=revolut:unverified`)).json() as TransactionPage;
  assert.deepEqual(unknown.transactions.map(row => row.id), ["unknown"]);
});

test("pair selections include statement-only LMD activity and enforce its own coverage", async t => {
  for (const missing of [false, true]) await t.test(`incomplete = ${missing}`, async child => {
    storage(child, { transactions: [], missing });
    for (const path of ["", "/export", "/summary"]) {
      const result = await request(path, `${period}&source=revolut:lmd`);
      assert.equal(result.status, missing ? 409 : 200);
      if (!missing && path !== "/summary") {
        const page = await result.json() as TransactionPage;
        assert.deepEqual(page.transactions.map(row => [row.id, row.statementOnly]), [["lmd-1", true]]);
      }
    }
    const dn = await request("", `${period}&source=revolut:dn`);
    assert.equal(dn.status, 200);
  });
});

test("multi-bank pages and summaries use both source indexes and retain date/category/sort filters", async t => {
  const calls = storage(t);
  const query = `${period}&source=slash,revolut,slash&category=Software&sort=amount&order=asc&limit=100`;
  const first = await request("", query);
  assert.equal(first.status, 200);
  const page = await first.json() as TransactionPage;
  assert.equal(page.totalCount, 245); assert.equal(page.transactions.length, 100);
  assert.deepEqual(page.transactions.map(row => row.amount), Array.from({ length: 100 }, (_, i) => i + 1));
  const next = await request("", `${query}&cursor=${page.continueCursor}`);
  assert.deepEqual((await next.json() as TransactionPage).transactions.map(row => row.amount), Array.from({ length: 100 }, (_, i) => i + 101));
  assert.deepEqual(page.coverage, [{ source: "slash", missingRanges: [] }]);
  const summary = await request("/summary", query);
  assert.equal(summary.status, 200);
  assert.equal((await summary.json() as { transactionCount: number }).transactionCount, 245);
  const sources = new Set(calls.filter(call => call.path === "banking:getActivityPage").map(call => call.args[0].source));
  assert.deepEqual(sources, new Set(["revolut", "slash"]));
});

test("export includes every matching row beyond the visible page, with inclusive dates and current sort", async t => {
  storage(t);
  const response = await request("/export", `${period}&source=slash,revolut&category=Software&sort=amount&order=desc&limit=100&cursor=activity-offset:100`);
  assert.equal(response.status, 200);
  const result = await response.json() as TransactionPage;
  assert.equal(result.totalCount, 245); assert.equal(result.isDone, true); assert.equal(result.continueCursor, null);
  assert.deepEqual(result.transactions.map(row => row.amount), Array.from({ length: 245 }, (_, i) => 245 - i));
  assert.deepEqual(new Set(result.transactions.map(row => row.date)), new Set(["2026-09-01", "2026-09-30"]));
});

test("single-bank export retains date, search and direction filters", async t => {
  storage(t);
  const response = await request("/export", `${period}&source=slash&search=no-match&direction=out`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json() as TransactionPage).transactions, []);
});

test("export refuses missing history, broken pagination, and failed subsequent reads", async t => {
  for (const options of [{ missing: true }, { brokenCursor: true }, { failSecondPage: true }]) {
    await t.test(JSON.stringify(options), async child => {
      storage(child, options);
      const response = await request("/export");
      assert.ok(response.status >= 400);
      const payload = await response.json() as Record<string, unknown>;
      assert.equal(payload.transactions, undefined);
      assert.equal(typeof payload.message, "string");
    });
  }
});

test("multi-bank source validation rejects unknown sources before accessing storage", async () => {
  for (const path of ["", "/summary", "/export"]) {
    const response = await request(path, `${period}&source=slash,unknown`);
    assert.equal(response.status, 400);
  }
});

test("Revolut entity scopes pages, group summaries, period totals and CSV to the same saved activity", async t => {
  storage(t);
  const scope = (entity: string) => `${period}&source=revolut&revolutEntity=${entity}`;
  const all = await (await request("", scope("all"))).json() as TransactionPage;
  const dn = await (await request("", scope("dn"))).json() as TransactionPage;
  const lmd = await (await request("", scope("lmd"))).json() as TransactionPage;
  assert.equal(all.totalCount, dn.totalCount! + lmd.totalCount!);
  assert.deepEqual(dn.revolutPeriod?.moneyIn.volume, {});
  assert.deepEqual(lmd.revolutPeriod?.moneyIn.volume, { USD: 9 });
  assert.deepEqual(all.revolutPeriod?.moneyIn.volume, { USD: 9 });
  assert.ok(dn.transactions.every(row => row.revolutEntity === "dn" && !row.statementOnly));
  assert.deepEqual(lmd.transactions.map(row => [row.id, row.accountName, row.statementOnly]), [["lmd-1", "Revolut · LMD · Test account", true]]);
  assert.equal((await (await request("/summary", scope("lmd"))).json() as { transactionCount: number }).transactionCount, 1);
  const exported = await (await request("/export", scope("lmd"))).json() as TransactionPage;
  assert.deepEqual(exported.transactions, lmd.transactions);
  const filtered = await (await request("", scope("lmd") + "&direction=out")).json() as TransactionPage;
  assert.deepEqual(filtered.transactions, []);
  assert.deepEqual(filtered.revolutPeriod, lmd.revolutPeriod);
});

test("incomplete LMD coverage cannot become an empty result or a successful export", async t => {
  storage(t, { missing: true });
  for (const path of ["", "/summary", "/export"]) {
    assert.equal((await request(path, `${period}&source=revolut&revolutEntity=lmd`)).status, 409);
    assert.equal((await request(path, `${period}&source=slash&revolutEntity=lmd`)).status, 400);
  }
});
