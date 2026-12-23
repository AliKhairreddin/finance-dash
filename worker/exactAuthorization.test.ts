import assert from "node:assert/strict";
import test from "node:test";
import { convexTest } from "convex-test";
import { v } from "convex/values";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { internalAction } from "../convex/_generated/server";
import { statementCompanies } from "../shared/statements";
import { exactDecrypt, exactEncrypt } from "../shared/exactHttp";

process.env.CONVEX_SERVICE_TOKEN = "test-service";
process.env.EXACT_CLIENT_ID = "test-client";
process.env.EXACT_CLIENT_SECRET = "test-secret";
process.env.EXACT_ENCRYPTION_KEY = "11".repeat(32);
const auth = { serviceToken: "test-service", actor: "Ali" };
const hash = "a".repeat(64);
const modules = {
  "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
  "../convex/exact.ts": () => import("../convex/exact"),
  "../convex/exactSync.ts": async () => ({
    ...await import("../convex/exactSync"),
    pump: internalAction({ args: {}, returns: v.null(), handler: async () => null })
  })
};
async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async ctx => {
    await ctx.db.insert("statementMembers", { actor: "Ali", companyIds: statementCompanies.map(c => c.id), manage: true, permissions: ["view", "settings", "documents", "import", "download"], accountIds: ["revolut-lmd", "amex-lmd", "wise-lmd"] });
  });
  await t.mutation(api.exact.createOAuthState, { ...auth, hash });
  return t;
}

for (const expiresIn of [600, "600"]) test(`Exact authorization accepts ${typeof expiresIn} token expiry and saves encrypted credentials`, async () => {
  const t = await setup(), original = globalThis.fetch, calls: string[] = [];
  const credentials = { access_token: "private-access-token", refresh_token: "private-refresh-token", expires_in: expiresIn };
  globalThis.fetch = async (input, init) => {
    const url = String(input); calls.push(url);
    if (url.endsWith("/api/oauth2/token")) {
      assert.equal(init?.method, "POST");
      const body = new URLSearchParams(String(init?.body));
      assert.equal(body.get("code"), "private-code");
      assert.equal(body.get("redirect_uri"), "https://statements.thatcanadian.dev/api/statements/exact/callback");
      return Response.json(credentials);
    }
    assert.match(url, /\/api\/v1\/current\/Me\?/);
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer private-access-token");
    return Response.json({ d: { results: [{ UserID: "test-user", FullName: "Test User", CurrentDivision: 3503006 }] } });
  };
  try {
    await t.action(api.exactSync.finishAuthorization, { ...auth, hash, code: "private-code" });
    const status = await t.query(api.exact.status, auth);
    assert.equal(status.connected, true);
    assert.equal(status.user, "Test User");
    assert.equal(calls.length, 2);
    await t.run(async ctx => {
      const connection = await ctx.db.query("exactConnections").first();
      assert.ok(connection?.encryptedTokens);
      assert.equal(JSON.stringify(connection).includes("private-"), false);
      assert.deepEqual(JSON.parse(await exactDecrypt(connection.encryptedTokens, process.env.EXACT_ENCRYPTION_KEY!)), { ...credentials, expires_in: 600 });
      assert.ok(connection.expiresAt! > Date.now() + 590_000);
      assert.ok(connection.expiresAt! <= Date.now() + 600_000);
      assert.equal(await ctx.db.query("exactOAuthStates").first(), null);
      for (const job of await ctx.db.system.query("_scheduled_functions").take(10)) await ctx.scheduler.cancel(job._id);
    });
  } finally { globalThis.fetch = original; }
});

for (const expiresIn of ["600 seconds", "0", "9007199254740993", -1, null]) test(`Exact authorization rejects invalid expiry ${JSON.stringify(expiresIn)}`, async () => {
  const t = await setup(), original = globalThis.fetch, originalError = console.error;
  let calls = 0;
  console.error = () => undefined;
  globalThis.fetch = async () => { calls++; return Response.json({ access_token: "private-access-token", refresh_token: "private-refresh-token", expires_in: expiresIn }); };
  try {
    await assert.rejects(t.action(api.exactSync.finishAuthorization, { ...auth, hash, code: "private-code" }), /could not complete the connection token exchange/);
    assert.equal(calls, 1);
    assert.equal((await t.query(api.exact.status, auth)).connected, false);
    assert.equal(await t.run(async ctx => Boolean((await ctx.db.query("exactConnections").first())?.encryptedTokens)), false);
  } finally { globalThis.fetch = original; console.error = originalError; }
});

for (const failure of [
  { status: 400, message: /Exact rejected the connection credentials or approval code/ },
  { status: 503, message: /Exact's sign-in service is temporarily unavailable/ }
]) test(`Exact authorization reports HTTP ${failure.status} without exposing secrets or retrying the code`, async () => {
  const t = await setup(), original = globalThis.fetch, originalError = console.error;
  const logs: unknown[][] = []; let calls = 0;
  console.error = (...args: unknown[]) => { logs.push(args); };
  globalThis.fetch = async () => { calls++; return Response.json({ error: "invalid_grant", error_description: "private-code private-secret" }, { status: failure.status }); };
  try {
    await assert.rejects(t.action(api.exactSync.finishAuthorization, { ...auth, hash, code: "private-code" }), failure.message);
    const status = await t.query(api.exact.status, auth);
    assert.equal(status.connected, false);
    assert.match(status.error ?? "", failure.message);
    assert.equal(calls, 1);
    assert.match(JSON.stringify(logs), /token_exchange/);
    assert.equal(JSON.stringify({ logs, status }).includes("private-"), false);
    assert.equal(await t.run(async ctx => Boolean((await ctx.db.query("exactConnections").first())?.encryptedTokens)), false);
  } finally { globalThis.fetch = original; console.error = originalError; }
});

for (const status of [429, 400]) test(`Exact refresh HTTP ${status} preserves credentials and enforces the appropriate hold`, async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const t = convexTest(schema, { ...modules, "../convex/exactSync.ts": () => import("../convex/exactSync") });
  const encryptedTokens = await exactEncrypt(JSON.stringify({
    access_token: "expired", refresh_token: "private-token", expires_in: 600
  }), process.env.EXACT_ENCRYPTION_KEY!);
  const id = await t.run(ctx => ctx.db.insert("exactConnections", {
    key: "primary", state: "connected", encryptedTokens, expiresAt: Date.now() - 3600_000, leaseUntil: 0, nextAllowedAt: 0
  }));
  const original = globalThis.fetch, originalError = console.error;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ message: "private-provider-data" }, { status, headers: { "Retry-After": "7200" } });
  };
  console.error = () => undefined;
  try {
    const start = Date.now();
    await t.action(internal.exactSync.pump, {});
    await t.action(internal.exactSync.pump, {});
    assert.equal(calls, 1);
    await t.run(async ctx => {
      const connection = await ctx.db.get(id);
      assert.equal(connection?.encryptedTokens, encryptedTokens);
      assert.doesNotMatch(connection?.error ?? "", /private/);
      assert.equal(connection?.state, status === 429 ? "connected" : "reconnect_required");
      const jobs = await ctx.db.system.query("_scheduled_functions").take(2);
      if (status === 429) {
        assert.ok(connection!.nextAllowedAt >= start + 7_200_000);
        assert.equal(jobs.length, 1);
        assert.ok(jobs[0].scheduledTime >= start + 7_200_000);
        await ctx.scheduler.cancel(jobs[0]._id);
      } else assert.equal(jobs.length, 0);
    });
  } finally { globalThis.fetch = original; console.error = originalError; }
});

const realSync = { ...modules, "../convex/exactSync.ts": () => import("../convex/exactSync") };
async function savedGrant(state = "connected", expiresAt = Date.now() - 3600_000) {
  const t = convexTest(schema, realSync);
  const encryptedTokens = await exactEncrypt(JSON.stringify({
    access_token: "private-access", refresh_token: "private-refresh", expires_in: 600
  }), process.env.EXACT_ENCRYPTION_KEY!);
  const id = await t.run(ctx => ctx.db.insert("exactConnections", {
    key: "primary", state, encryptedTokens, expiresAt, userId: "owner", currentDivision: 43, leaseUntil: 0, nextAllowedAt: 0
  }));
  const current = () => t.run(ctx => ctx.db.get(id));
  const clearJobs = () => t.run(async ctx => {
    for (const job of await ctx.db.system.query("_scheduled_functions").take(10)) await ctx.scheduler.cancel(job._id);
  });
  return { t, id, current, expiresAt, encryptedTokens, clearJobs };
}
const renewed = { access_token: "private-new", refresh_token: "private-new-refresh", expires_in: 600 };
const divisions = { d: { results: [{ Code: 43, Description: "Test company" }] } };

test("a temporary outage preserves the queued work and only one worker renews the grant after cooldown", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { t, id, current, encryptedTokens, clearJobs } = await savedGrant();
  const original = globalThis.fetch, originalError = console.error;
  const logs: unknown[][] = [];
  console.error = (...args: unknown[]) => logs.push(args);
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    if (calls === 1) return Response.json({ error_description: "private-credentials" }, { status: 503, headers: { "Retry-After": "7200" } });
    if (calls === 2) {
      assert.equal(new URLSearchParams(String(init?.body)).get("refresh_token"), "private-refresh");
      return Response.json(renewed);
    }
    assert.match(String(url), /system\/Divisions/);
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer private-new");
    const saved = await current();
    assert.equal(JSON.parse(await exactDecrypt(saved!.encryptedTokens!, process.env.EXACT_ENCRYPTION_KEY!)).refresh_token, renewed.refresh_token);
    return Response.json(divisions);
  };
  try {
    const start = Date.now();
    await t.action(internal.exactSync.pump, {});
    await t.action(internal.exactSync.pump, {});
    const paused = await current();
    assert.equal(calls, 1);
    assert.equal(paused?.state, "connected");
    assert.equal(paused?.lastRefreshIssue?.httpStatus, 503);
    assert.equal(paused?.lastRefreshIssue?.reason, "unavailable");
    assert.equal(paused?.encryptedTokens, encryptedTokens);
    assert.equal(paused?.refreshStartedAt, undefined);
    assert.ok(paused!.nextAllowedAt >= start + 7200_000);
    assert.doesNotMatch(JSON.stringify([paused, logs]), /private-/);
    await clearJobs();
    await t.run(ctx => ctx.db.patch(id, { nextAllowedAt: 0 }));
    await Promise.all([t.action(internal.exactSync.pump, {}), t.action(internal.exactSync.pump, {})]);
    const ok = await current();
    assert.equal(calls, 3);
    assert.ok(ok!.lastRefreshAt! >= start);
    assert.equal(ok?.refreshStartedAt, undefined);
    assert.equal(ok?.error, undefined);
    assert.equal(ok?.refreshFailures, undefined);
    assert.notEqual(ok?.encryptedTokens, encryptedTokens);
    assert.equal(ok?.discoveryFinalizing, true);
  } finally { globalThis.fetch = original; console.error = originalError; await clearJobs(); }
});

for (const reason of ["invalid_grant", "uncertain", "invalid_response"] as const) {
  test(`Exact stops on ${reason} without replaying a rotating grant or exposing the response`, async context => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const { t, current, expiresAt, encryptedTokens } = await savedGrant();
    const original = globalThis.fetch, originalError = console.error;
    const logs: unknown[][] = []; let calls = 0;
    console.error = (...args: unknown[]) => logs.push(args);
    globalThis.fetch = async () => {
      calls++;
      if (reason === "uncertain") throw new Error("private-timeout");
      if (reason === "invalid_response") return Response.json({ access_token: "private-partial" });
      return Response.json({ error: reason, error_description: "private-rejected" }, { status: 400 });
    };
    try {
      await t.action(internal.exactSync.pump, {});
      const row = await current();
      assert.equal(row?.state, "reconnect_required");
      assert.equal(row?.lastRefreshIssue?.reason, reason);
      assert.equal(row?.encryptedTokens, encryptedTokens);
      assert.doesNotMatch(JSON.stringify([logs, row]), /private-/);
      await t.run(ctx => ctx.db.patch(row!._id, { nextAllowedAt: 0 }));
      await t.action(internal.exactSync.pump, {});
      await assert.rejects(t.mutation(internal.exact.resumeRefresh, { expectedExpiry: expiresAt }), /cannot be resumed/);
      assert.equal(calls, 1);
      assert.equal(await t.run(ctx => ctx.db.system.query("_scheduled_functions").first()), null);
    } finally { globalThis.fetch = original; console.error = originalError; }
  });
}

test("one controlled recovery of a paused grant rechecks company access and rotates tokens first", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { t, current, expiresAt, clearJobs } = await savedGrant("reconnect_required", Date.now() - 28 * 86400_000);
  const original = globalThis.fetch, calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (calls.length === 1) {
      assert.equal(new URLSearchParams(String(init?.body)).get("grant_type"), "refresh_token");
      return Response.json(renewed);
    }
    return Response.json(divisions);
  };
  try {
    await assert.rejects(t.mutation(internal.exact.resumeRefresh, { expectedExpiry: expiresAt - 1 }), /cannot be resumed/);
    await t.mutation(internal.exact.resumeRefresh, { expectedExpiry: expiresAt });
    assert.equal((await current())?.state, "refresh_pending");
    await assert.rejects(t.mutation(internal.exact.resumeRefresh, { expectedExpiry: expiresAt }), /cannot be resumed/);
    await clearJobs();
    await t.action(internal.exactSync.pump, {});
    assert.equal(calls.length, 2);
    assert.match(calls[0], /oauth2\/token$/);
    assert.match(calls[1], /43\/system\/Divisions/);
    assert.equal((await current())?.state, "connected");
    assert.equal((await current())?.userId, "owner");
    assert.equal((await current())?.discoveryFinalizing, true);
  } finally { globalThis.fetch = original; await clearJobs(); }
});

test("a crashed renewal cannot be repeated by a later worker", async () => {
  const { t, id, current } = await savedGrant();
  await t.mutation(internal.exact.claim, { token: "first" });
  await t.mutation(internal.exact.beginRefresh, { token: "first" });
  await t.run(ctx => ctx.db.patch(id, { leaseUntil: 0 }));
  assert.equal(await t.mutation(internal.exact.claim, { token: "after-crash" }), null);
  assert.equal((await current())?.lastRefreshIssue?.reason, "interrupted");
  assert.equal((await current())?.state, "reconnect_required");
});

test("a rejected access token waits for expiry and a repeated rejection after rotation stops the loop", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { t, id, current, expiresAt, clearJobs } = await savedGrant("connected", Date.now() + 300_000);
  const original = globalThis.fetch, originalError = console.error;
  const calls: string[] = [];
  console.error = () => undefined;
  globalThis.fetch = async url => {
    calls.push(String(url));
    return String(url).endsWith("oauth2/token") ? Response.json(renewed) : new Response("", { status: 401 });
  };
  try {
    await t.action(internal.exactSync.pump, {});
    await t.action(internal.exactSync.pump, {});
    assert.equal(calls.length, 1);
    assert.ok((await current())!.nextAllowedAt >= expiresAt);
    assert.equal((await current())!.state, "connected");
    await clearJobs();
    await t.run(ctx => ctx.db.patch(id, { nextAllowedAt: 0, expiresAt: Date.now() - 1 }));
    await t.action(internal.exactSync.pump, {});
    assert.equal(calls.length, 3);
    assert.equal((await current())!.state, "reconnect_required");
    assert.ok((await t.run(ctx => ctx.db.system.query("_scheduled_functions").collect())).every(job => job.state.kind === "canceled"));
  } finally { globalThis.fetch = original; console.error = originalError; await clearJobs(); }
});

test("temporary renewal errors leave writes queued and a refused financial write is never replayed", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { t, id, current, clearJobs } = await savedGrant();
  const op = await t.run(async ctx => {
    await ctx.db.patch(id, { lastDiscoveryAt: Date.now() });
    await ctx.db.insert("statementMembers", { actor: "Ali", companyIds: statementCompanies.map(c => c.id), manage: true,
      permissions: ["view", "settings", "documents", "import", "download"], accountIds: ["revolut-lmd", "amex-lmd", "wise-lmd"] });
    await ctx.db.insert("exactCompanies", { division: 43, name: "Test company", code: "43", currency: "EUR", active: true, moveDate: "", discoveredAt: Date.now() });
    return ctx.db.insert("exactOperations", { requestId: crypto.randomUUID(), actor: "Ali", division: 43, kind: "accounts",
      method: "POST", payloadJson: "{}", state: "queued", createdAt: Date.now(), updatedAt: Date.now() });
  });
  const original = globalThis.fetch, originalError = console.error;
  let refreshes = 0, writes = 0;
  console.error = () => undefined;
  globalThis.fetch = async url => {
    if (String(url).endsWith("/oauth2/token")) return ++refreshes === 1 ? new Response("", { status: 503 }) : Response.json(renewed);
    writes++;
    return new Response("", { status: 401 });
  };
  try {
    await t.action(internal.exactSync.pump, {});
    assert.equal(writes, 0);
    assert.equal((await t.run(ctx => ctx.db.get(op)))?.state, "queued");
    await t.run(ctx => ctx.db.patch(id, { nextAllowedAt: 0 }));
    await t.action(internal.exactSync.pump, {});
    assert.equal((await t.run(ctx => ctx.db.get(op)))?.state, "failed");
    assert.equal((await current())?.state, "connected");
    await t.run(ctx => ctx.db.patch(id, { nextAllowedAt: 0, expiresAt: Date.now() - 1 }));
    await t.action(internal.exactSync.pump, {});
    assert.equal(writes, 1);
    assert.equal(refreshes, 3);
  } finally { globalThis.fetch = original; console.error = originalError; await clearJobs(); }
});
