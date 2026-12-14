import assert from "node:assert/strict";
import test from "node:test";
import { createAuthSessionToken, enforceSiteAuthentication, getDashboardSession } from "./auth";
import { createStatementPassword, parsePasswordCredentials, statementPasswordUsers, statementPasswordAttempt, statementPasswordHostname, financePasswordHostname, verifyStatementPassword } from "./statementPassword";

const password = "Test-only-strong-password-264";
const secret = "test-only-statement-session-secret";
const credentials = { "ali m": await createStatementPassword(password), alaa: await createStatementPassword(password + "A") };
function env() {
  let attempts: number[] = [];
  return {
    AUTH_SESSION_SECRET: secret, TELEGRAM_BOT_TOKEN: "test-only",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "1", "Ali M": "2" }),
    TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Alaa: "3" }),
    DASHBOARD_ADMINISTRATOR_USERS: "Alaa",
    TELEGRAM_PASSWORDLESS_USERS_JSON: '["Ali M"]',
    STATEMENT_PASSWORD_USERS_JSON: JSON.stringify(credentials),
    TELEGRAM_OTP_STATE: { getByName: () => ({
      async consumeStatementPasswordAttempt() { const next = statementPasswordAttempt(attempts, Date.now()); attempts = next.times; return next.retryAfterSeconds; },
      async issueOtp() { throw new Error("Password users must not request OTPs"); },
      async verifyOtp() { throw new Error("Password users must not verify OTPs"); }
    }) }
  } as unknown as Parameters<typeof enforceSiteAuthentication>[1];
}
function request(values: Record<string, string>, hostname = statementPasswordHostname, origin = `https://${hostname}`) {
  return new Request(`https://${hostname}/login`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin }, body: new URLSearchParams(values) });
}
function cookie(response: Response) { return response.headers.get("Set-Cookie")!.match(/__Host-finance_session=[^;]+/)![0]; }

test("statement passwords are salted, validated and compared without normalizing the password", async () => {
  assert.notEqual(credentials["ali m"].salt, (await createStatementPassword(password)).salt);
  assert.equal(await verifyStatementPassword(password, credentials["ali m"]), true);
  assert.equal(await verifyStatementPassword(password + " ", credentials["ali m"]), false);
  assert.equal(parsePasswordCredentials("{}", statementPasswordUsers), null);
  assert.equal(parsePasswordCredentials(JSON.stringify({ ...credentials, ali: credentials.alaa }), statementPasswordUsers), null);
  assert.equal(parsePasswordCredentials(JSON.stringify(credentials), statementPasswordUsers)?.size, 2);
});

for (const hostname of [statementPasswordHostname, financePasswordHostname]) test(`both users get password login with administrator access on ${hostname} without OTP or alerts`, async () => {
  for (const [username, value] of [[" Ali M ", password], ["ALAA", password + "A"]]) {
    const config = env();
    const login = await enforceSiteAuthentication(new Request(`https://${hostname}/login`), config);
    assert.equal(login?.headers.get("Referrer-Policy"), "same-origin");
    const form = await enforceSiteAuthentication(request({ step: "request", username }, hostname), config, { sendTelegramSignInAlert: async () => { throw new Error("No alert required"); } });
    assert.equal(form?.status, 200);
    assert.equal(form?.headers.get("Referrer-Policy"), "same-origin");
    assert.match(await form!.text(), /autocomplete="current-password"/);
    const response = await enforceSiteAuthentication(request({ step: "password", username, password: value, returnTo: "/?view=documents" }, hostname), config);
    assert.equal(response?.status, 303);
    assert.equal(response?.headers.get("Location"), "/?view=documents");
    const authenticated = new Request(`https://${hostname}/api/session`, { headers: { Cookie: cookie(response!) } });
    assert.equal(await enforceSiteAuthentication(authenticated, config), null);
    assert.deepEqual(await getDashboardSession(authenticated, config), { username: username.trim().toLowerCase() === "alaa" ? "Alaa" : "Ali M", role: "administrator" });
    assert.match(response!.headers.get("Set-Cookie")!, /HttpOnly; Secure; SameSite=Strict/);
    const otherHost = hostname === financePasswordHostname ? statementPasswordHostname : financePasswordHostname;
    const finance = new Request(`https://${otherHost}/api/session`, { headers: { Cookie: cookie(response!) } });
    assert.equal(await getDashboardSession(finance, config), null);
  }
});

test("Amin’s Finance email signs in to his registered owner account", async () => {
  const email = "amin@digital-nudge.com";
  const config = {
    ...env(),
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ Ali: "1", "Ali M": "2", Amin: "4" }),
    FINANCE_EMAIL_PASSWORD_USERS_JSON: JSON.stringify({ [email]: credentials.alaa })
  };
  const start = request({ step: "request", username: " AMIN@digital-nudge.com " }, financePasswordHostname);
  const form = await enforceSiteAuthentication(start, config);
  assert.equal(form?.status, 200);
  assert.match(await form!.text(), /name="username" value="AMIN@digital-nudge.com"/);
  const signIn = (pass: string, host = financePasswordHostname) =>
    request({ step: "password", username: email, password: pass }, host);
  const retry = await enforceSiteAuthentication(signIn("incorrect"), config);
  assert.equal(retry?.status, 401);
  assert.match(await retry!.text(), /name="username" value="amin@digital-nudge.com"/);
  const response = await enforceSiteAuthentication(signIn(password + "A"), config);
  assert.equal(response?.status, 303);
  const session = new Request(`https://${financePasswordHostname}/api/session`, { headers: { Cookie: cookie(response!) } });
  assert.deepEqual(await getDashboardSession(session, config), { username: "Amin", role: "owner" });
  assert.equal(await getDashboardSession(session, { ...config, FINANCE_EMAIL_PASSWORD_USERS_JSON: undefined }), null);
  assert.equal(await getDashboardSession(session, { ...config, TELEGRAM_AUTH_USERS_JSON: env().TELEGRAM_AUTH_USERS_JSON }), null);
  assert.equal((await enforceSiteAuthentication(signIn(password + "A", statementPasswordHostname), config))?.status, 403);
});

test("Hetarth's password is scoped to his linked Finance media account and rotates independently", async () => {
  const config = {
    ...env(),
    DASHBOARD_MEDIA_SPEND_USERS: "Hetarth",
    TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "4" }),
    FINANCE_MEDIA_PASSWORD_USERS_JSON: JSON.stringify({ hetarth: await createStatementPassword(password) })
  };
  const returnTo = "/?page=media-spend";
  const signIn = { step: "password", username: " HETARTH ", password, returnTo };
  const post = (fields: Record<string, string>) => request(fields, financePasswordHostname);
  const wrong = await enforceSiteAuthentication(post({ ...signIn, password: "wrong" }), config);
  assert.equal(wrong?.status, 401);
  assert.equal(wrong?.headers.has("Set-Cookie"), false);
  assert.match(await wrong!.text(), /Send a Telegram code/);
  const logins: string[] = [];
  const result = await enforceSiteAuthentication(post(signIn), config, {
    async onSessionActivity(username, kind) { logins.push(`${username} ${kind}`); }
  });
  assert.deepEqual(logins, ["Hetarth login"]);
  assert.equal(result?.status, 303);
  assert.equal(result?.headers.get("Location"), returnTo);
  const session = new Request(`https://${financePasswordHostname}/api/session`, { headers: { Cookie: cookie(result!) } });
  assert.deepEqual(await getDashboardSession(session, config), { username: "Hetarth", role: "media-spend-reviewer" });
  assert.equal(await getDashboardSession(session, config, "Meet"), null);
  for (const changed of [
    { FINANCE_MEDIA_PASSWORD_USERS_JSON: undefined },
    { FINANCE_MEDIA_PASSWORD_USERS_JSON: JSON.stringify({ hetarth: credentials.alaa }) },
    { FINANCE_MEDIA_PASSWORD_USERS_JSON: JSON.stringify({ ali: credentials.alaa }) },
    { TELEGRAM_MEDIA_SPEND_USERS_JSON: undefined },
    { DASHBOARD_ADMINISTRATOR_USERS: "Hetarth" }
  ]) {
    const updated = { ...config, ...changed };
    assert.equal(await getDashboardSession(session, updated), null);
    assert.notEqual((await enforceSiteAuthentication(post(signIn), updated))?.status, 303);
  }
  assert.equal((await enforceSiteAuthentication(request(signIn, statementPasswordHostname), config))?.status, 403);
  for (const step of ["password", "telegram"]) {
    assert.equal((await enforceSiteAuthentication(request({ ...signIn, step }, financePasswordHostname, "https://other.example"), config))?.status, 403);
  }
  for (const username of ["Ali M", "Alaa", "amin@digital-nudge.com", "Ali", "unknown"]) {
    assert.equal((await enforceSiteAuthentication(post({ step: "telegram", username }), config))?.status, 403);
  }
});

test("password authentication fails closed, rejects cross-origin posts and rate limits guesses", async () => {
  const config = env();
  assert.equal((await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password }, statementPasswordHostname, "https://evil.example"), config))?.status, 403);
  assert.equal((await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password }, statementPasswordHostname, "null"), config))?.status, 403);
  const missingOrigin = request({ step: "password", username: "Ali M", password });
  missingOrigin.headers.delete("Origin");
  assert.equal((await enforceSiteAuthentication(missingOrigin, config))?.status, 403);
  assert.equal((await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password }, "receipts.thatcanadian.dev"), config))?.status, 403);
  for (let i = 0; i < 10; i++) {
    const response = await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password: "wrong" }, i % 2 ? financePasswordHostname : statementPasswordHostname), config);
    assert.equal(response?.status, 401);
    assert.equal(response?.headers.get("Set-Cookie"), null);
  }
  const limited = await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password }, financePasswordHostname), config);
  assert.equal(limited?.status, 429);
  assert.ok(Number(limited?.headers.get("Retry-After")) > 0);
  const missing = { ...env(), STATEMENT_PASSWORD_USERS_JSON: undefined };
  assert.equal((await enforceSiteAuthentication(request({ step: "request", username: "Alaa" }), missing))?.status, 503);
  assert.equal((await enforceSiteAuthentication(request({ step: "password", username: "Alaa", password }), missing))?.status, 503);
  assert.equal(statementPasswordAttempt(Array(10).fill(1000), 901001).retryAfterSeconds, 0);
});

for (const hostname of [statementPasswordHostname, financePasswordHostname]) test(`OTP/passwordless sessions cannot bypass passwords on ${hostname}; rotation revokes sessions`, async () => {
  const config = env();
  for (const subject of ["ali m", "alaa", "passwordless:ali m"]) {
    const token = await createAuthSessionToken(secret, hostname, subject);
    assert.equal(await getDashboardSession(new Request(`https://${hostname}/`, { headers: { Cookie: `__Host-finance_session=${token}` } }), config), null);
  }
  const login = await enforceSiteAuthentication(request({ step: "password", username: "Ali M", password }, hostname), config);
  const rotated = { ...config, STATEMENT_PASSWORD_USERS_JSON: JSON.stringify({ ...credentials, "ali m": await createStatementPassword(password) }) };
  assert.equal(await getDashboardSession(new Request(`https://${hostname}/`, { headers: { Cookie: cookie(login!) } }), rotated), null);
  const ali = await createAuthSessionToken(secret, hostname, "ali");
  assert.equal((await getDashboardSession(new Request(`https://${hostname}/`, { headers: { Cookie: `__Host-finance_session=${ali}` } }), config))?.username, "Ali");
});
