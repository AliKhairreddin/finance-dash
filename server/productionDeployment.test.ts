import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { productionDeployment, productionEnvironment, productionUrl, verifyWorker } from "../scripts/deploy-production";

test("production releases ignore development URLs and service tokens", () => {
  const env = productionEnvironment({
    CONVEX_DEPLOYMENT: "dev:fabulous-elephant-597",
    CONVEX_URL: "https://fabulous-elephant-597.convex.cloud",
    VITE_CONVEX_URL: "https://fabulous-elephant-597.convex.cloud",
    CONVEX_SERVICE_TOKEN: "development-token"
  });
  assert.equal(env.CONVEX_DEPLOYMENT, productionDeployment);
  assert.equal(env.CONVEX_URL, productionUrl);
  assert.equal(env.VITE_CONVEX_URL, productionUrl);
  assert.equal(env.CONVEX_SERVICE_TOKEN, undefined);
});

test("production releases reject keys and host overrides targeting another deployment", () => {
  for (const key of ["dev:fabulous-elephant-597|test", "prod:another-project|test", "preview:test|test"]) {
    assert.throws(() => productionEnvironment({ CONVEX_DEPLOY_KEY: key }), /must belong to production/);
  }
  for (const name of ["CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY", "CONVEX_DEPLOYMENT_TOKEN", "CONVEX_PROVISION_HOST"]) {
    assert.throws(() => productionEnvironment({ [name]: "override" }), /cannot override/);
  }
});

test("production releases preserve a key scoped to the production deployment", () => {
  const key = `${productionDeployment}|test`;
  assert.equal(productionEnvironment({ CONVEX_DEPLOY_KEY: key }).CONVEX_DEPLOY_KEY, key);
});

const actionsEnv = {
  CONVEX_DEPLOY_KEY: `${productionDeployment}|test`,
  CLOUDFLARE_ACCOUNT_ID: "test-account",
  CLOUDFLARE_API_TOKEN: "test-token"
};

test("Actions requires both providers' credentials before contacting production", async t => {
  const request = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected network access"); });
  for (const name of Object.keys(actionsEnv)) {
    await assert.rejects(verifyWorker({ ...actionsEnv, [name]: "" }), new RegExp(name));
  }
  assert.equal(request.mock.callCount(), 0);
});

test("Actions verifies access to the live Worker and its actual Convex binding", async t => {
  let response = new Response(null, { status: 403 });
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.cloudflare.com/client/v4/accounts/test-account/workers/scripts/finance-dash/settings");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer test-token");
    return response;
  });
  await assert.rejects(verifyWorker(actionsEnv), /HTTP 403/);
  for (const text of [undefined, "https://fabulous-elephant-597.convex.cloud", productionUrl]) {
    response = Response.json({ success: true, result: { bindings: [{ name: "CONVEX_URL", text }] } });
    if (text === productionUrl) await verifyWorker(actionsEnv);
    else await assert.rejects(verifyWorker(actionsEnv), /must use production/);
  }
});

test("dotenv cannot contaminate captured production credentials with status messages", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", 'import { config } from "dotenv"; config({ path: [] }); console.log("production-token");'], {
    env: productionEnvironment({ DOTENV_CONFIG_QUIET: "false" }), encoding: "utf8"
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), "production-token");
});
