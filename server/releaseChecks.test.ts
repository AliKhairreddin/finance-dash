import assert from "node:assert/strict";
import test from "node:test";
import { ConvexHttpClient } from "convex/browser";
import { getFunctionName, type FunctionReference } from "convex/server";
import { claim, finish, status } from "../convex/releaseChecks";
import { checkRelease } from "../worker/releaseChecks";
import { statementCompanies } from "../shared/statements";
import { slashCardWebhookEvents } from "../shared/slashApi";
import { call, database } from "./convexTestDb";

test("only the tagged production Worker can claim a check once, and old results cannot certify a new release", async t => {
  const original = process.env.CONVEX_SERVICE_TOKEN;
  const serviceToken = "test-service";
  process.env.CONVEX_SERVICE_TOKEN = serviceToken;
  t.after(() => {
    if (original === undefined) delete process.env.CONVEX_SERVICE_TOKEN;
    else process.env.CONVEX_SERVICE_TOKEN = original;
  });
  const { db, tables } = database({});
  const release = Date.now();
  const args = { release, serviceToken };
  await assert.rejects(call(claim, { db }, { release, serviceToken: "wrong" }), /Unauthorized/);
  const mutation = t.mock.method(ConvexHttpClient.prototype, "mutation", async (fn: FunctionReference<"mutation">, input: unknown) => {
    const name = getFunctionName(fn);
    assert.ok(["releaseChecks:claim", "releaseChecks:finish"].includes(name));
    return call(name === "releaseChecks:claim" ? claim : finish, { db }, input);
  });
  const env = (id: number, url = "https://famous-oyster-878.convex.cloud") => ({
    CONVEX_SERVICE_TOKEN: serviceToken, CONVEX_URL: url, CF_VERSION_METADATA: { tag: `release-${id}` }
  } as WorkerEnv);
  const requests: string[] = [];
  const dispatch = async (request: Request) => {
    const { hostname, pathname } = new URL(request.url);
    assert.equal(request.redirect, "manual", "Workers only support manual or follow. Never forward credentials.");
    requests.push(`${request.method} ${hostname}${pathname}`);
    if (pathname.startsWith("/api/internal/")) assert.equal(request.headers.get("Authorization"), "Bearer test-service");
    else assert.equal(request.headers.get("Authorization"), null);
    if (pathname === "/api/internal/slash/card-alerts") return Response.json({
      status: "active", url: "https://finance.thatcanadian.dev/api/slash/card-events", enabledEvents: slashCardWebhookEvents
    });
    if (pathname === "/api/internal/top-ups/setup") return Response.json({ ready: true });
    if (pathname === "/api/internal/statements/setup") return Response.json({
      companies: statementCompanies, users: ["Ali", "Ali M", "Alaa"], model: "fixture", zdr: true
    });
    if (pathname === "/api/snapshot") return new Response(null, { status: 404 });
    return new Response(null, { status: 303, headers: { Location: "/login" } });
  };

  await checkRelease({} as WorkerEnv, dispatch);
  await checkRelease(env(release - 301_000), dispatch);
  await checkRelease(env(release, "https://fabulous-elephant-597.convex.cloud"), dispatch);
  assert.equal(mutation.mock.callCount(), 0);
  await checkRelease(env(release), dispatch);
  await checkRelease(env(release), dispatch);
  assert.deepEqual(requests, [
    "POST finance.thatcanadian.dev/api/internal/slash/card-alerts",
    "GET finance.thatcanadian.dev/api/internal/slash/card-alerts",
    "POST finance.thatcanadian.dev/api/internal/top-ups/setup",
    "POST statements.thatcanadian.dev/api/internal/statements/setup",
    "GET statements.thatcanadian.dev/",
    "GET statements.thatcanadian.dev/api/snapshot",
    "GET finance.thatcanadian.dev/"
  ]);
  assert.equal((await call(status, { db }, args)).state, "passed");
  const next = { ...args, release: release + 1 };
  assert.equal(await call(status, { db }, next), null);
  await checkRelease(env(next.release), async () => new Response("sensitive fixture", { status: 502 }));
  await call(finish, { db }, { ...args, topUpsReady: true });
  assert.equal(await call(claim, { db }, args), false);
  assert.equal(await call(status, { db }, args), null);
  const result = await call(status, { db }, next);
  assert.equal(result.state, "failed");
  assert.equal(result.failure, "Slash webhook (HTTP 502)");
  assert.equal(tables.releaseChecks.length, 1);
});
