import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "dotenv";
import ts from "typescript";

export const productionDeployment = "prod:famous-oyster-878";
export const productionUrl = "https://famous-oyster-878.convex.cloud";

export function productionEnvironment(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (input.CONVEX_DEPLOY_KEY && !input.CONVEX_DEPLOY_KEY.startsWith(`${productionDeployment}|`)) {
    throw new Error("CONVEX_DEPLOY_KEY must belong to production famous-oyster-878.");
  }
  for (const name of ["CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY", "CONVEX_DEPLOYMENT_TOKEN", "CONVEX_PROVISION_HOST"]) {
    if (input[name]) throw new Error(`${name} cannot override the production release target.`);
  }
  return {
    ...input,
    CONVEX_DEPLOYMENT: productionDeployment,
    CONVEX_URL: productionUrl,
    VITE_CONVEX_URL: productionUrl,
    // Convex's env command loads dotenv; its stdout must contain only the token.
    DOTENV_CONFIG_QUIET: "true",
    CONVEX_SERVICE_TOKEN: undefined
  };
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  // Release scripts report private ledger and messaging details. Actions logs are public.
  const publicLog = process.env.GITHUB_ACTIONS === "true";
  if (publicLog) console.log(`Running ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { env, stdio: publicLog ? "ignore" : "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status}).`);
}

export function productionServiceEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const selection = env.CONVEX_DEPLOY_KEY ? [] : ["--deployment", "famous-oyster-878"];
  const result = spawnSync("npx", ["convex", "env", "get", "CONVEX_SERVICE_TOKEN", ...selection], {
    env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
  });
  if (result.error || result.status !== 0 || !result.stdout.trim()) {
    throw new Error("Could not read the production Convex service token. Check production access and environment configuration.");
  }
  return { ...env, CONVEX_SERVICE_TOKEN: result.stdout.trim() };
}

function verify(env: NodeJS.ProcessEnv): void {
  run("npm", ["run", "ledger:verify"], productionServiceEnvironment(env));
}

export async function verifyWorker(env: NodeJS.ProcessEnv): Promise<void> {
  for (const name of ["CONVEX_DEPLOY_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]) {
    if (!env[name]?.trim()) throw new Error(`Missing production secret ${name}`);
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/finance-dash/settings`, {
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
    redirect: "error",
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`Cannot verify the production Cloudflare Worker (HTTP ${response.status}).`);
  const data = await response.json() as { success: boolean; result?: { bindings?: { name: string; text?: string }[] } };
  if (!data.success || !data.result?.bindings?.some(binding => binding.name === "CONVEX_URL" && binding.text === productionUrl)) {
    throw new Error("The deployed finance-dash Worker must use production famous-oyster-878.");
  }
  console.log("Verified the live finance-dash Worker connection to production Convex.");
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (!["all", "convex", "cloudflare", "verify"].includes(mode)) throw new Error("Choose all, convex, cloudflare, or verify.");
  const local = Object.assign({}, ...[".env", ".env.local"].map(file => existsSync(file) ? parse(readFileSync(file)) : {}));
  const env = productionEnvironment({ ...local, ...process.env });
  const selectors = parse(readFileSync(".env.production"));
  if (selectors.CONVEX_DEPLOYMENT !== productionDeployment || selectors.CONVEX_URL !== productionUrl || selectors.VITE_CONVEX_URL !== productionUrl) {
    throw new Error(".env.production must select production famous-oyster-878.");
  }
  const workerConfig = ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
  if (workerConfig.error || workerConfig.config?.name !== "finance-dash" || workerConfig.config?.vars?.CONVEX_URL !== productionUrl) {
    throw new Error("The live Cloudflare Worker must connect to production famous-oyster-878.");
  }
  console.log(`Production target: ${productionUrl}`);
  const actionsRelease = env.GITHUB_ACTIONS === "true" && mode === "all";
  const message = actionsRelease ? ["--message", `main@${env.GITHUB_SHA}`] : [];
  if (actionsRelease) await verifyWorker(env);
  if (mode === "all" || mode === "cloudflare") run("npm", ["run", "build"], env);
  if (mode === "all" || mode === "convex") {
    // --env-file makes Convex ignore the deployment key supplied by Actions.
    const selection = env.CONVEX_DEPLOY_KEY ? [] : ["--env-file", ".env.production"];
    run("npx", ["convex", "deploy", ...selection, ...message], env);
  }
  if (mode !== "verify") run("npm", ["run", "media-funding:reconcile"], env);
  if (mode !== "convex") verify(env);
  if (mode === "all" || mode === "cloudflare") {
    run("npx", ["wrangler", "deploy", ...message], env);
    if (actionsRelease) await verifyWorker(env);
    run("npm", ["run", "slash:configure:card-alerts"], env);
    run("npm", ["run", "contracts:configure-inbox"], env);
    run("npm", ["run", "top-ups:configure"], env);
    run("npm", ["run", "statements:configure"], env);
    if (actionsRelease) {
      const site = await fetch("https://finance.thatcanadian.dev/", { redirect: "manual", signal: AbortSignal.timeout(30_000) });
      if (site.status !== 303 || !site.headers.get("location")?.startsWith("/login")) {
        throw new Error("The live dashboard did not redirect to sign-in.");
      }
      console.log("Verified dashboard sign-in.");
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
