import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { activityDayMs, activityRetentionDays } from "../shared/dashboardActivity";
import { dashboardPageAllowed } from "../shared/dashboardAccess";
import worker from "./handler";
import { createAuthSessionToken } from "./auth";
import { dashboardActionLabel } from "./dashboardActivity";

const token = "activity-test-service";
const modules = {
  "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
  "../convex/dashboardActivity.ts": () => import("../convex/dashboardActivity")
};
const base = "https://finance.example";
const env = {
  AUTH_SESSION_SECRET: "activity-test-session", TELEGRAM_BOT_TOKEN: "test", TELEGRAM_OTP_STATE: {},
  TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "1", "Ali M": "2", Alaa: "3" }),
  TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "4" }),
  TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "5" }),
  DASHBOARD_FINANCE_OPERATOR_USERS: "Meet", DASHBOARD_MEDIA_SPEND_USERS: "Hetarth",
  CONVEX_SERVICE_TOKEN: token, CONVEX_URL: "https://activity-test.convex.cloud"
} as unknown as WorkerEnv;
async function request(user: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (user) headers.set("Cookie", "__Host-finance_session=" + await createAuthSessionToken(env.AUTH_SESSION_SECRET, "finance.example", user.toLowerCase()));
  return worker.fetch(new Request(base + path, { ...init, headers }), env);
}

test("only Ali and Ali M can read the report, including direct API and deep-link access", async t => {
  const date = new Date().toISOString().slice(0, 10), url = "/api/activity-log?end=" + date;
  const readers: string[] = [];
  t.mock.method(ConvexHttpClient.prototype, "query", async (fn: Parameters<typeof getFunctionName>[0], args: {viewer: string}) => {
    assert.equal(getFunctionName(fn), "dashboardActivity:report"); readers.push(args.viewer);
    return { events: [], usage: [], cursor: null };
  });
  for (const user of ["Ali", "Ali M"]) {
    assert.equal(dashboardPageAllowed("administrator", "activity-log", user), true);
    const response = await request(user, url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control")!, /no-store/);
    assert.deepEqual((await response.json() as { users: string[] }).users.sort(), ["Alaa", "Hetarth", "Meet"]);
  }
  for (const user of ["Alaa", "Meet", "Hetarth"]) {
    assert.equal(dashboardPageAllowed("administrator", "activity-log", user), false);
    assert.equal((await request(user, url + "&viewer=Ali")).status, 403);
  }
  assert.equal((await request("", url)).status, 401);
  assert.deepEqual(readers, ["Ali", "Ali M"]);
});

test("records only verified actors, allowed page labels and server-determined action outcomes", async t => {
  const writes: Array<{ username: string; event: { kind: string; detail: string; status?: number } }> = [];
  t.mock.method(ConvexHttpClient.prototype, "mutation", async (fn: Parameters<typeof getFunctionName>[0], args: typeof writes[number]) => {
    assert.equal(getFunctionName(fn), "dashboardActivity:record"); writes.push(args); return null;
  });
  const post = (page: string, origin = base) => request("Hetarth", "/api/activity-log/visit", {
    method: "POST", headers: { Origin: origin }, body: JSON.stringify({
      kind: "view", page, section: "wagner", username: "Meet", visitId: crypto.randomUUID(), detail: "untrusted"
    })
  });
  assert.equal((await post("media-spend")).status, 200);
  assert.equal((await post("banks")).status, 403);
  assert.equal((await post("media-spend", "https://other.example")).status, 403);
  assert.equal((await post("constructor")).status, 400);
  assert.equal((await request("Hetarth", "/api/transactions/sensitive-id/category?ref=private", { method: "POST" })).status, 403);
  assert.equal((await request("Meet", "/logout")).status, 303);
  assert.equal((await request("", "/logout")).status, 303);
  assert.equal(dashboardActionLabel(new Request(base + "/api/transactions/sync", {method: "POST"})), null);
  assert.deepEqual(writes.map(({ username, event }) => [username, event.kind, event.detail, event.status]), [
    ["Hetarth", "view", "Media spend · Wagner", undefined], ["Hetarth", "action", "Change transaction category", 403],
    ["Meet", "logout", "Finance dashboard", undefined]
  ]);
});

test("duplicate deliveries and simultaneous tabs count each visit and active minute once per user", async t => {
  process.env.CONVEX_SERVICE_TOKEN = token;
  const db = convexTest(schema, modules), now = Date.parse("2026-10-10T12:00:02Z"), day = Math.floor(now / activityDayMs);
  t.mock.timers.enable({ apis: ["Date"], now });
  const args = { serviceToken: token, username: "Meet" };
  const view = { kind: "view" as const, detail: "Banks", eventId: crypto.randomUUID() };
  const report = { serviceToken: token, viewer: "Ali", fromDay: day, toDay: day, cursor: null };
  await db.mutation(api.dashboardActivity.record, { ...args, event: view });
  await db.mutation(api.dashboardActivity.record, { ...args, event: view });
  await db.mutation(api.dashboardActivity.record, { ...args, event: { ...view, eventId: crypto.randomUUID() } });
  await db.mutation(api.dashboardActivity.record, { ...args, event: null });
  await db.mutation(api.dashboardActivity.record, { ...args, username: "Ali M", event: view });
  t.mock.timers.tick(100 * 60_000);
  await db.mutation(api.dashboardActivity.record, { ...args, event: null });
  const result = await db.query(api.dashboardActivity.report, report);
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.usage, [{ username: "Meet", minutes: 2, lastActiveAt: Math.floor(Date.now() / 60_000) * 60_000 }]);
  await assert.rejects(db.query(api.dashboardActivity.report, { ...report, viewer: "Alaa" }), /Access denied/);
  await assert.rejects(db.query(api.dashboardActivity.report, { ...report, serviceToken: "" }), /Unauthorized/);
  await assert.rejects(db.mutation(api.dashboardActivity.record, { ...args, serviceToken: "", event: view }), /Unauthorized/);
  t.mock.timers.tick(activityRetentionDays * activityDayMs);
  await db.mutation(internal.dashboardActivity.prune, {});
  assert.deepEqual(await db.query(api.dashboardActivity.report, report), { events: [], cursor: null, usage: [] });
});
