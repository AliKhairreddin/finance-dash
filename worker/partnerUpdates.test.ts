import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ConvexHttpClient } from "convex/browser";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { getFunctionName, type FunctionArgs } from "convex/server";
import worker, { handleTelegramCommand } from "./handler";
import { createAuthSessionToken } from "./auth";
import type { PartnerReportData, PartnerUpdateStatus } from "../shared/partnerUpdates";

const hooks = registerHooks({ resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true };
  return next(specifier, context);
} });
const { PartnerUpdates } = await import("./partnerUpdates");
hooks.deregister();

const users = { Amin: "1", Sani: "2", Ben: "3", Ali: "4", "Ali M": "5" };
const baseEnv = { TELEGRAM_AUTH_USERS_JSON: JSON.stringify(users), TELEGRAM_COMMAND_ADMIN_USERS: "Ali,Ali M", TELEGRAM_COMMAND_READ_ONLY_USERS: "Amin,Sani,Ben", TELEGRAM_BOT_TOKEN: "test", AUTH_SESSION_SECRET: "a-test-secret-with-at-least-32-characters", PUBLIC_APP_URL: "https://finance.example", TELEGRAM_OTP_STATE: { getByName: () => ({ pollOnboarding: async () => 0 }) } };
const data: PartnerReportData = { capturedAt: "2026-09-09T12:00:00Z", cashFlow: { id: "cash", asOfDate: "2026-09-09", updatedAt: "2026-09-09", createdAt: "2026-09-09", cashAccounts: [], receivables: [], openBalances: [], payables: [], investments: [] }, history: [], rates: [], invoices: [] };
const id = "11111111-1111-4111-8111-111111111111";

test("durable job freezes reports once, deduplicates starts, and retries only rejected recipients", async t => {
  const stored = new Map<string, unknown>();
  let alarm: number | Date | null = null;
  const storage = { get: async <T>(key: string) => structuredClone(stored.get(key)) as T | undefined,
    list: async <T>(options?: { prefix?: string; limit?: number }) => new Map([...stored].filter(([key]) => key.startsWith(options?.prefix ?? "")).slice(0, options?.limit).map(([key, value]) => [key, structuredClone(value) as T])),
    transaction: async <T>(run: (state: DurableObjectTransaction) => Promise<T>): Promise<T> => run(storage),
    put: async <T>(key: string, value: T) => { stored.set(key, structuredClone(value)); }, delete: async (key: string) => stored.delete(key),
    setAlarm: async (value: number | Date) => { alarm = value; }, deleteAlarm: async () => { alarm = null; } };
  let renders = 0;
  const sent: string[] = [];
  let rejectSani = true;
  const corrections: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("sendMessage")) {
      const body = JSON.parse(init.body as string);
      if (body.text === "The last update was a test. Please disregard it.") corrections.push(body.chat_id);
      return Response.json({ ok: true, result: { message_id: 100, chat: { id: Number(body.chat_id), type: "private" } } });
    }
    assert.ok(url.endsWith("sendDocument"));
    assert.equal(((init.body as FormData).get("document") as File).name, "cash-flow-2026-09-09.png");
    const chat = (init.body as FormData).get("chat_id") as string;
    if (chat === "2" && rejectSani) return Response.json({ ok: false }, { status: 403 });
    sent.push(chat);
    return Response.json({ ok: true, result: { message_id: 1 } });
  });
  const token = "isolated-cash-flow-test";
  process.env.CONVEX_SERVICE_TOKEN = token;
  const db = convexTest(schema, {
    "../convex/_generated/server.ts": () => import("../convex/_generated/server"),
    "../convex/ownerReviews.ts": () => import("../convex/ownerReviews")
  });
  let indexAvailable = false;
  t.mock.method(ConvexHttpClient.prototype, "mutation", async (fn: typeof api.ownerReviews.recordCashFlowDeliveries, args: FunctionArgs<typeof fn>) => {
    assert.equal(getFunctionName(fn), "ownerReviews:recordCashFlowDeliveries");
    if (!indexAvailable) throw new Error("Index temporarily unavailable");
    return db.mutation(fn, args);
  });
  t.mock.method(ConvexHttpClient.prototype, "query", (fn: typeof api.ownerReviews.receivedCashFlow, args: FunctionArgs<typeof fn>) => db.query(fn, args));
  const env = { ...baseEnv, TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ ...users, Sani: undefined, Sanjin: "2" }),
    CONVEX_URL: "https://fixture.convex.cloud", CONVEX_SERVICE_TOKEN: token,
    PARTNER_UPDATES: { getByName: (jobId: string) => { assert.equal(jobId, id); return job; } },
    ASSETS: { fetch: async (request: Request) => new Response("/* bundle */", { headers: { "content-type": request.url.endsWith("js") ? "application/javascript" : "text/css" } }) },
    BROWSER: { quickAction: async () => { renders++; return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), { headers: { "content-type": "image/png" } }); } }
  } as unknown as WorkerEnv;
  const job = new PartnerUpdates({ storage }, env);
  await Promise.all([job.start(id, "Ali M", data, ["Sani", "Ali M"], "cash-flow"), job.start(id, "Ali M", data, ["Sani", "Ali M"], "cash-flow")]);
  assert.ok(alarm);
  await job.alarm();
  assert.equal(renders, 1);
  assert.deepEqual(sent, ["5"]);
  assert.equal((await job.status())?.status, "partial");
  assert.ok(alarm, "A failed index write must keep an alarm");
  indexAvailable = true;
  await job.alarm();
  assert.deepEqual(sent, ["5"]);
  assert.equal(alarm, null);

  const route = "/api/monthly-review/cash-flow";
  const fetchAs = async (username: string, query = "") => worker.fetch(await request(route + query, username), env);
  const list = async (username: string, query = "") => {
    const response = await fetchAs(username, query);
    assert.equal(response.status, 200);
    return (await response.json() as { rows: Array<{ id: string; sentAt: string; reportDate: string }> }).rows;
  };
  const received = await list("ali m");
  assert.deepEqual(received.map(r => [r.id, r.reportDate]), [[id, "2026-09-09"]]);
  assert.ok(Number.isFinite(Date.parse(received[0].sentAt)));
  assert.deepEqual(Object.keys(received[0]).sort(), ["id", "reportDate", "sentAt"]);
  for (const username of ["amin", "sanjin", "ali"]) {
    assert.deepEqual(await list(username, "?chatId=5"), []);
    assert.equal((await fetchAs(username, "?id=" + id + "&chatId=5")).status, 404);
  }
  assert.deepEqual(await list("ali m", "?preview=Amin"), []);
  assert.equal((await fetchAs("ben", "?preview=Amin")).status, 403);
  const image = await fetchAs("ali m", "?id=" + id);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.match(image.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  rejectSani = false;
  await job.retry("Ali");
  await job.alarm();
  assert.equal(renders, 1);
  assert.deepEqual(sent, ["5", "2"]);
  assert.equal((await job.status())?.status, "complete");
  await job.start(id, "Ali", data, ["Ben"], "cash-flow"); await job.alarm();
  assert.equal(sent.length, 2);
  assert.deepEqual(await list("ali m"), received);
  assert.deepEqual((await list("sanjin")).map(r => r.id), [id]);
  assert.equal((await fetchAs("sanjin", "?id=" + id)).status, 200);
  await assert.rejects(db.query(api.ownerReviews.receivedCashFlow, { serviceToken: "wrong", chatId: "5", cursor: null }), /Unauthorized/);
  await assert.rejects(job.correctTestUpdate(["Ben"]));
  await job.correctTestUpdate(["Ali M", "Sani"]);
  await job.correctTestUpdate(["Ali M", "Sani"]);
  assert.deepEqual(corrections, ["2", "5"]);
});

async function request(path: string, username: string, method = "GET", origin?: string, body?: unknown) {
  const token = await createAuthSessionToken(baseEnv.AUTH_SESSION_SECRET, "finance.example", username);
  return new Request(`https://finance.example${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { Cookie: `__Host-finance_session=${token}`, ...(origin ? { Origin: origin } : {}) } });
}

test("Alaa can access dashboard partner reports only with his administrator grant", async () => {
  const env = { ...baseEnv, TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Alaa: "6" }), DASHBOARD_ADMINISTRATOR_USERS: "Alaa" } as unknown as WorkerEnv;
  const response = await worker.fetch(await request("/api/partner-updates", "alaa"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { recipients: ["Amin", "Sani", "Ben", "Ali", "Ali M"] });
  const restricted = { ...env, DASHBOARD_ADMINISTRATOR_USERS: "" };
  assert.equal((await worker.fetch(await request("/api/partner-updates", "alaa"), restricted)).status, 403);
});

test("website sharing denies partner sessions and cross-origin requests, and repeated request IDs return the existing job", async () => {
  const existing = { id, status: "complete" } as PartnerUpdateStatus;
  const env = { ...baseEnv, PARTNER_UPDATES: { getByName: () => ({ status: async () => existing, start: async () => { throw new Error("Must not create again"); } }) } } as unknown as WorkerEnv;
  assert.equal((await worker.fetch(await request(`/api/partner-updates/${id}`, "amin", "POST", "https://finance.example"), env)).status, 403);
  assert.equal((await worker.fetch(await request(`/api/partner-updates/${id}`, "ali", "POST", "https://evil.example"), env)).status, 403);
  const response = await worker.fetch(await request(`/api/partner-updates/${id}`, "ali m", "POST", "https://finance.example", { confirmed: true, reportKind: "cash-flow", recipients: ["Ben"] }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), existing);
  assert.deepEqual(await (await worker.fetch(await request("/api/partner-updates", "ali"), env)).json(), { recipients: ["Amin", "Sani", "Ben", "Ali", "Ali M"] });
});

test("Telegram opens the picker and only the confirmed website selection starts a share", async t => {
  const starts: Array<{ username: string; data: PartnerReportData; names: string[]; kind: string }> = [];
  const env = { ...baseEnv, CONVEX_URL: "https://example.convex.cloud", CONVEX_SERVICE_TOKEN: "test",
    PARTNER_UPDATES: { getByName: () => ({ status: async () => null, start: async (_id: string, username: string, data: PartnerReportData, names: string[], kind: string) => { starts.push({ username, data, names, kind }); return { id, status: "queued" }; } }) }
  } as unknown as WorkerEnv;
  t.mock.method(ConvexHttpClient.prototype, "query", async (fn: Parameters<ConvexHttpClient["query"]>[0]) => {
    const name = getFunctionName(fn);
    if (name === "dashboard:getState") return { cashFlowSnapshots: [data.cashFlow] };
    if (name === "banking:getActivityMetadata") return { accounts: [], syncStates: [], syncHealth: [] };
    if (name === "banking:getClassificationBacklog") return { transactions: [], totalCount: 0 };
    throw new Error(`Unexpected query: ${name}`);
  });
  t.mock.method(ConvexHttpClient.prototype, "mutation", async () => null);
  const ali = { username: "Ali", normalizedUsername: "ali", chatId: "4" };
  const reply = await handleTelegramCommand(env, ali, "administrator", "/share_updates");
  assert.match(String(reply), /page=cash-flow&partnerShare=select/);
  assert.equal(starts.length, 0);
  const route = `/api/partner-updates/${id}`;
  for (const body of [undefined, {}, { confirmed: false, recipients: ["Ali"] }, ...[[], ["Ali", "Ali"], ["Meet"], ["1"]].map(recipients => ({ confirmed: true, reportKind: "cash-flow", recipients }))]) {
    assert.equal((await worker.fetch(await request(route, "ali", "POST", "https://finance.example", body), env)).status, 400);
  }
  const response = await worker.fetch(await request(route, "ali", "POST", "https://finance.example", { confirmed: true, reportKind: "open-invoices", recipients: ["Ali M"] }), env);
  assert.equal(response.status, 202);
  assert.deepEqual(starts.map(start => [start.kind, start.names, start.data.cashFlow]), [["open-invoices", ["Ali M"], undefined]]);
  assert.match(String(await handleTelegramCommand(env, { username: "Amin", normalizedUsername: "amin", chatId: "1" }, "read-only", "/share_updates")), /Access denied/);
  assert.equal(starts.length, 1);
});
