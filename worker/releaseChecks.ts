import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { configureSlash, configureStatements, configureTopUps, verifySignIn, type Dispatch } from "../shared/releaseChecks";

// Only a freshly deployed, tagged version can run setup. Ordinary ticks do no I/O.
export async function checkRelease(env: WorkerEnv, dispatch: Dispatch): Promise<void> {
  const match = /^release-(\d{13})$/.exec(env.CF_VERSION_METADATA?.tag ?? "");
  if (!match) return;
  const release = Number(match[1]);
  const age = Date.now() - release;
  if (age < 0 || age >= 300_000 || env.CONVEX_URL !== "https://famous-oyster-878.convex.cloud") return;
  const serviceToken = env.CONVEX_SERVICE_TOKEN;
  if (!serviceToken) throw new Error("Missing production service token");
  const convex = new ConvexHttpClient(env.CONVEX_URL);
  const args = { serviceToken, release };
  if (!await convex.mutation(api.releaseChecks.claim, args)) return;

  let stage = "Slash webhook";
  let topUpsReady = false;
  try {
    await configureSlash(dispatch, serviceToken);
    stage = "Telegram top-ups";
    topUpsReady = (await configureTopUps(dispatch, serviceToken)).ready;
    stage = "Statements setup, sign-in and API isolation";
    await configureStatements(dispatch, serviceToken);
    stage = "Finance sign-in";
    await verifySignIn(dispatch, "finance.thatcanadian.dev");
  } catch (error) {
    const http = error instanceof Error ? error.message.match(/HTTP \d{3}/)?.[0] : undefined;
    const failure = http ? `${stage} (${http})` : stage;
    await convex.mutation(api.releaseChecks.finish, { ...args, topUpsReady, failure });
    return;
  }
  await convex.mutation(api.releaseChecks.finish, { ...args, topUpsReady });
}
