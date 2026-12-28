import assert from "node:assert/strict";
import test from "node:test";
import worker from "./handler";

test("QuinStreet check uses only the authenticated backend and never exposes credentials or amounts", async t => {
  const env = {
    CONVEX_URL: "https://test.convex.cloud", CONVEX_SERVICE_TOKEN: "test-service",
    QMP_CLIENT: "private-client", QMP_SECRET: "private-secret", QMP_REPORT: "private-report"
  } as unknown as WorkerEnv;
  const request = (token: string, method = "POST") => worker.fetch(new Request(
    "https://finance.thatcanadian.dev/api/internal/quinstreet/check",
    { method, headers: { Authorization: `Bearer ${token}`, "CF-IPCountry": "LB" } }
  ), env);
  const rule = {
    source: "quinstreet", enabled: true, billingTimezone: "Asia/Beirut", clientIdEnv: "QMP_CLIENT",
    clientSecretEnv: "QMP_SECRET", reportKeyEnv: "QMP_REPORT", categoryValue: "Auto", revenueField: "total_earn", categoryField: "category"
  };
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(new URL(String(input)).origin, env.CONVEX_URL);
    assert.equal(new Headers(init?.headers).get("CF-IPCountry"), null);
    const { path, args: [args] } = JSON.parse(String(init?.body));
    calls.push(path);
    if (path === "dashboard:getState") return Response.json({ status: "success", value: {
      revenuePartners: [rule, { ...rule, categoryValue: "Home" }, { ...rule, enabled: false }, { source: "tune", enabled: true }]
    } });
    assert.equal(args.serviceToken, "test-service");
    assert.deepEqual(args.categories, ["Auto", "Home"]);
    return Response.json({ status: "success", value: { summary: { revenue: 123.45 }, fetchedAt: Date.now() } });
  });
  assert.equal((await request("incorrect")).status, 401);
  assert.equal((await request("test-service", "GET")).status, 405);
  assert.deepEqual(calls, []);
  const response = await request("test-service");
  assert.equal(response.status, 200);
  const result = await response.json() as { checks: object[] };
  assert.deepEqual(calls, ["dashboard:getState", "quinstreetSync:pull", "quinstreetSync:pull"]);
  assert.equal(result.checks.length, 2);
  for (const check of result.checks) assert.deepEqual(Object.keys(check).sort(), ["fetchedAt", "periodEnd", "periodStart"]);
  assert.doesNotMatch(JSON.stringify(result), /private-|test-service|123\.45/);
});
