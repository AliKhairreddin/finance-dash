import { Buffer } from "node:buffer";
import { isAliAdministratorName } from "../shared/dashboardAccess";
import { getDashboardSession } from "./auth";
import { boundedBytes } from "./documentIntake";

export const testAuthorizationPath = "/auth/statements-test";
export const testExchangePath = "/auth/statements-test/redeem";
const issuer = "https://finance.thatcanadian.dev";
const callback = "https://test.thatcanadian.dev/auth/finance";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" };
const rejected = () => new Response("Invalid or expired sign-in request.", { status: 400, headers });

// Called after Finance's normal authentication, including its password and OTP checks.
export async function authorizeStatementsTest(request: Request, env: WorkerEnv) {
  const url = new URL(request.url);
  const challenge = url.searchParams.get("challenge");
  if (url.origin !== issuer || request.method !== "GET" || !challenge || !/^[\w-]{43}$/.test(challenge)) return rejected();
  const session = await getDashboardSession(request, env);
  if (session?.role !== "administrator" || !isAliAdministratorName(session.username)) {
    return new Response("This account cannot access the Statements test site.", { status: 403, headers });
  }

  const codes = env.STATEMENTS_TEST_CODES;
  const id = codes.newUniqueId();
  await codes.get(id).issue(session.username, challenge);
  const nonce = crypto.randomUUID();
  // Form POST keeps the code out of URLs, Referer headers and browser history.
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Opening Statements test</title></head>
    <body><form method="post" action="${callback}"><input type="hidden" name="code" value="${id.toString()}">
    <noscript><button type="submit">Continue to Statements test</button></noscript></form>
    <script nonce="${nonce}">document.forms[0].submit()</script></body></html>`, {
    headers: {
      ...headers, "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "origin",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; form-action https://test.thatcanadian.dev; base-uri 'none'; frame-ancestors 'none'`,
    }
  });
}

// Back-channel only. A code is useless without the verifier kept on the test host.
export async function redeemStatementsTest(request: Request, env: WorkerEnv) {
  if (new URL(request.url).origin !== issuer || request.method !== "POST"
    || request.headers.get("Content-Type") !== "application/x-www-form-urlencoded") return rejected();
  const codes = env.STATEMENTS_TEST_CODES;
  let id: DurableObjectId, verifier: string;
  try {
    const form = new URLSearchParams(new TextDecoder().decode(await boundedBytes(request.body, 512)));
    verifier = form.get("verifier") ?? "";
    if (!/^[\w-]{43}$/.test(verifier)) return rejected();
    id = codes.idFromString(form.get("code") ?? "");
  } catch { return rejected(); }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const username = await codes.get(id).consume(Buffer.from(digest).toString("base64url"));
  return username ? Response.json({ username }, { headers }) : rejected();
}
