import { slashCardWebhookEvents } from "./slashApi";
import { statementCompanies } from "./statements";

export type Dispatch = (request: Request) => Promise<Response>;

export async function configureSlash(dispatch: Dispatch, token: string) {
  for (const method of ["POST", "GET"]) {
    const response = await dispatch(new Request("https://finance.thatcanadian.dev/api/internal/slash/card-alerts", {
      method, headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(60_000)
    }));
    if (!response.ok) throw new Error(`Slash webhook ${method} failed (HTTP ${response.status})`);
    const value = await response.json() as { status: string; url: string; enabledEvents: string[] } | null;
    if (value?.status !== "active" || value.url !== "https://finance.thatcanadian.dev/api/slash/card-events"
      || !Array.isArray(value.enabledEvents) || !slashCardWebhookEvents.every(event => value.enabledEvents.includes(event))) {
      throw new Error("Production Slash card webhook is not active with the required transaction events");
    }
  }
}

export async function configureTopUps(dispatch: Dispatch, token: string) {
  const response = await dispatch(new Request("https://finance.thatcanadian.dev/api/internal/top-ups/setup", {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(60_000)
  }));
  if (!response.ok) throw new Error(`Top-up configuration check returned HTTP ${response.status}`);
  return await response.json() as { ready: boolean; botUsername: string; groupId: string; message?: string };
}

export async function verifySignIn(dispatch: Dispatch, host: string) {
  const login = await dispatch(new Request(`https://${host}/`, { redirect: "manual", signal: AbortSignal.timeout(30_000) }));
  if (login.status !== 303 || !login.headers.get("Location")?.startsWith("/login")) {
    throw new Error(`Sign-in gate failed on ${host} (HTTP ${login.status})`);
  }
}

export async function configureStatements(dispatch: Dispatch, token: string) {
  const hostname = "statements.thatcanadian.dev";
  const response = await dispatch(new Request(`https://${hostname}/api/internal/statements/setup`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(60_000)
  }));
  if (!response.ok) throw new Error(`Statement setup returned HTTP ${response.status}`);
  const result = await response.json() as { companies: { id: string; name: string }[]; users: string[]; model: string; zdr: boolean };
  if (JSON.stringify(result.companies) !== JSON.stringify(statementCompanies)) throw new Error("Statement company configuration does not match the six requested companies");
  if (["Ali", "Ali M", "Alaa"].some(user => !result.users.includes(user))) throw new Error("One or more requested Telegram sign-in users are missing");
  if (!result.model || result.zdr !== true) throw new Error("The saved AI model or ZDR requirement could not be verified");
  await verifySignIn(dispatch, hostname);
  const isolated = await dispatch(new Request(`https://${hostname}/api/snapshot`, { redirect: "manual", signal: AbortSignal.timeout(30_000) }));
  if (isolated.status !== 404) throw new Error("Statement host unexpectedly exposes a finance API route");
  return result;
}
