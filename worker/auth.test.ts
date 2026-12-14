import assert from "node:assert/strict";
import test from "node:test";
import {
  createAuthSessionToken,
  enforceSiteAuthentication,
  getDashboardSession,
  transactionReviewerCanAccess,
  verifyAuthSessionToken
} from "./auth";
import {
  cancelTelegramOtpTransition,
  issueTelegramOtpTransition,
  verifyTelegramOtpTransition,
  type TelegramOtpStoredState
} from "./telegramOtp";
import type { TelegramSignInAlertDetails } from "./telegram";
import { createStatementPassword, financePasswordHostname } from "./statementPassword";

const testSessionSecret = "test-session-secret-with-enough-entropy";
class FakeTelegramOtpState {
  state: TelegramOtpStoredState | undefined;

  async issueOtp(challengeId: string, codeHash: string, now: number) {
    const transition = issueTelegramOtpTransition(this.state, { challengeId, codeHash, now });
    this.state = transition.state;
    return transition.result;
  }

  async verifyOtp(challengeId: string, codeHash: string, now: number) {
    const transition = await verifyTelegramOtpTransition(this.state, { challengeId, codeHash, now });
    this.state = transition.state;
    return transition.result;
  }

  async cancelOtp(challengeId: string, now: number) {
    this.state = cancelTelegramOtpTransition(this.state, challengeId, now);
  }

  async pollOnboarding() {
    return 0;
  }
}

function telegramEnv(state = new FakeTelegramOtpState(), passwordlessUsers: string[] = []) {
  return {
    AUTH_SESSION_SECRET: testSessionSecret,
    TELEGRAM_BOT_TOKEN: "123456:test-bot-token",
    TELEGRAM_AUTH_USERS_JSON: JSON.stringify({
      Ali: "5518715264",
      "Ali M": "6064572340"
    }),
    TELEGRAM_PASSWORDLESS_USERS_JSON: JSON.stringify(passwordlessUsers),
    TELEGRAM_OTP_STATE: { getByName: () => state }
  } as never;
}

function formRequest(url: string, values: Record<string, string>, cookie?: string): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: new URLSearchParams(values)
  });
}

function cookieFrom(response: Response, name: string): string {
  const match = response.headers.get("Set-Cookie")?.match(new RegExp(`${name}=[^;]*`));
  assert.ok(match, `Expected ${name} cookie`);
  return match[0];
}

test("signed sessions expire and reject tampering or a different hostname", async () => {
  const now = Date.parse("2026-07-28T12:00:00.000Z");
  const token = await createAuthSessionToken(
    testSessionSecret,
    "finance.thatcanadian.dev",
    "ali",
    now
  );
  assert.equal(await verifyAuthSessionToken(token, testSessionSecret, "finance.thatcanadian.dev", now), true);
  assert.equal(await verifyAuthSessionToken(token, testSessionSecret, "other.example", now), false);
  assert.equal(
    await verifyAuthSessionToken(`${token}tampered`, testSessionSecret, "finance.thatcanadian.dev", now),
    false
  );
  assert.equal(
    await verifyAuthSessionToken(
      token,
      testSessionSecret,
      "finance.thatcanadian.dev",
      now + 12 * 60 * 60 * 1000
    ),
    false
  );
});

test("the retired Slash hostname cannot select password authentication or accept a Slash-only session", async () => {
  const env = telegramEnv();
  const response = await enforceSiteAuthentication(
    new Request("https://slash.thatcanadian.dev/login"),
    env
  );
  assert.equal(response?.status, 200);
  const html = await response!.text();
  assert.match(html, /name="step" value="request"/);
  assert.doesNotMatch(html, /type="password"/);

  const token = await createAuthSessionToken(testSessionSecret, "slash.thatcanadian.dev", "slash-test");
  const request = new Request("https://slash.thatcanadian.dev/api/dashboard", {
    headers: { Cookie: `__Host-finance_session=${token}` }
  });
  assert.equal((await enforceSiteAuthentication(request, env))?.status, 401);
  assert.equal(await getDashboardSession(request, env), null);
});

test("configured transaction reviewers resolve to a restricted session role", async () => {
  const env = {
    ...(telegramEnv() as unknown as Record<string, unknown>),
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070" })
  } as never;
  const reviewerToken = await createAuthSessionToken(testSessionSecret, "finance.example", "meet");
  const administratorToken = await createAuthSessionToken(testSessionSecret, "finance.example", "ali");

  assert.deepEqual(
    await getDashboardSession(new Request("https://finance.example/api/session", {
      headers: { Cookie: `__Host-finance_session=${reviewerToken}` }
    }), env),
    { username: "Meet", role: "transaction-reviewer" }
  );
  assert.deepEqual(
    await getDashboardSession(new Request("https://finance.example/api/session", {
      headers: { Cookie: `__Host-finance_session=${administratorToken}` }
    }), env),
    { username: "Ali", role: "administrator" }
  );
});

test("transaction reviewer API access is limited to review reads and manual overrides", () => {
  for (const [method, path] of [
    ["GET", "/api/session"],
    ["GET", "/api/transaction-review"],
    ["GET", "/api/transactions?limit=100"],
    ["POST", "/api/transactions/tx-1/category"],
    ["POST", "/api/transactions/tx-1/company"],
    ["POST", "/api/transactions/tx-1/team"]
  ]) {
    assert.equal(transactionReviewerCanAccess(new Request(`https://finance.example${path}`, { method })), true, `${method} ${path}`);
  }
  for (const [method, path] of [
    ["GET", "/api/transactions?source=revolut&revolutEntity=all"],
    ["GET", "/api/dashboard"],
    ["GET", "/api/analytics"],
    ["POST", "/api/matches"],
    ["POST", "/api/sync"],
    ["POST", "/api/invoices"],
    ["DELETE", "/api/providers/company-1"]
  ]) {
    assert.equal(transactionReviewerCanAccess(new Request(`https://finance.example${path}`, { method })), false, `${method} ${path}`);
  }
});

test("Meet's existing authenticated login gains finance operator access without promoting other reviewers", async () => {
  const token = await createAuthSessionToken(testSessionSecret, "finance.example", "meet");
  const env = {
    ...(telegramEnv() as unknown as Record<string, unknown>),
    TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070", Reviewer: "8080808080" }),
    DASHBOARD_FINANCE_OPERATOR_USERS: "  MEET "
  } as never;
  for (const [subject, role] of [["meet", "finance-operator"], ["reviewer", "transaction-reviewer"], ["ali", "administrator"]]) {
    const sessionToken = subject === "meet" ? token : await createAuthSessionToken(testSessionSecret, "finance.example", subject);
    const request = new Request("https://finance.example/api/session", { headers: { Cookie: `__Host-finance_session=${sessionToken}` } });
    assert.equal((await getDashboardSession(request, env))?.role, role);
    assert.equal(await enforceSiteAuthentication(request, env), null);
  }
  const unknownToken = await createAuthSessionToken(testSessionSecret, "finance.example", "unknown");
  assert.equal(await getDashboardSession(new Request("https://finance.example/api/session", {
    headers: { Cookie: `__Host-finance_session=${unknownToken}` }
  }), { ...env as object, DASHBOARD_FINANCE_OPERATOR_USERS: "Unknown" } as never), null);
});

for (const [target, role, personalChat] of [
  ["Meet", "finance-operator", "7070707070"],
  ["Hetarth", "media-spend-reviewer", "8181818181"]
]) {
  test(`retired Preview/${target} cannot sign in and ${target} keeps personal access`, async () => {
    const state = new FakeTelegramOtpState();
    const env = {
      ...telegramEnv(state) as object,
      TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON: JSON.stringify({ Meet: "7070707070" }),
      DASHBOARD_FINANCE_OPERATOR_USERS: "Meet",
      TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "8181818181" }),
      DASHBOARD_MEDIA_SPEND_USERS: "Hetarth"
    } as never;
    const hostname = "finance.thatcanadian.dev";
    const login = `https://${hostname}/login`;
    const alias = "Preview/" + target;
    const link = login + "?preview=" + target.toLowerCase();
    const deliveries: string[] = [];
    const activity: string[] = [];
    const dependencies = {
      generateOtp: () => "654321",
      async sendTelegramOtp(_env: unknown, chatId: string) { deliveries.push(chatId); },
      async onSessionActivity(username: string) { activity.push(username); }
    };
    const page = await enforceSiteAuthentication(new Request(link), env);
    assert.equal(page?.status, 200);
    assert.doesNotMatch(await page!.text(), /Preview\/(Meet|Hetarth)/i);
    const adminToken = await createAuthSessionToken(testSessionSecret, hostname, "ali");
    const signedIn = await enforceSiteAuthentication(new Request(link, {
      headers: { Cookie: "__Host-finance_session=" + adminToken }
    }), env);
    assert.equal(signedIn?.status, 303);
    const requestCode = (username: string) => enforceSiteAuthentication(formRequest(login, { step: "request", username }), env, dependencies);
    const verify = (challenge: Response) => enforceSiteAuthentication(
      formRequest(login, { step: "verify", code: "654321" }, cookieFrom(challenge, "__Host-finance_login")), env, dependencies
    );
    const retired = await requestCode(alias);
    assert.equal(retired?.status, 200); // Unknown usernames receive the generic challenge screen.
    assert.deepEqual(deliveries, []);
    assert.equal(state.state, undefined);
    const denied = await verify(retired!);
    assert.equal(denied?.status, 401);
    assert.doesNotMatch(denied!.headers.get("Set-Cookie") ?? "", /__Host-finance_session=/);
    const personal = await requestCode(target);
    assert.deepEqual(deliveries, [personalChat]);
    const signed = await verify(personal!);
    assert.equal(signed?.status, 303);
    assert.deepEqual(activity, [target]);
    const request = new Request(`https://${hostname}/api/session`, {
      headers: { Cookie: cookieFrom(signed!, "__Host-finance_session") }
    });
    assert.deepEqual(await getDashboardSession(request, env), { username: target, role });
  });
}

test("authentication fails closed when Telegram secrets are missing or malformed", async () => {
  const pageResponse = await enforceSiteAuthentication(new Request("https://finance.example/"), {} as never);
  assert.equal(pageResponse?.status, 503);

  const apiResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/api/health"),
    {} as never
  );
  assert.equal(apiResponse?.status, 503);
  assert.deepEqual(await apiResponse?.json(), { message: "Site authentication is not configured" });

  const malformedResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/login"),
    { ...(telegramEnv() as unknown as Record<string, unknown>), TELEGRAM_AUTH_USERS_JSON: "not-json" } as never
  );
  assert.equal(malformedResponse?.status, 503);

  const malformedPasswordlessResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/login"),
    {
      ...(telegramEnv() as unknown as Record<string, unknown>),
      TELEGRAM_PASSWORDLESS_USERS_JSON: JSON.stringify(["Unknown"])
    } as never
  );
  assert.equal(malformedPasswordlessResponse?.status, 503);
});

test("login page matches the dashboard theme and requests a Telegram username", async () => {
  const response = await enforceSiteAuthentication(
    new Request("https://finance.example/login"),
    telegramEnv()
  );
  assert.equal(response?.status, 200);

  const contentSecurityPolicy = response?.headers.get("Content-Security-Policy") ?? "";
  const nonce = contentSecurityPolicy.match(/script-src 'nonce-([^']+)'/)?.[1];
  assert.ok(nonce);
  assert.match(contentSecurityPolicy, /img-src 'self'/);
  assert.match(contentSecurityPolicy, /manifest-src 'self'/);

  const body = await response?.text() ?? "";
  assert.match(body, /Sign in to Finance/);
  assert.match(body, /Enter your username to continue/);
  assert.match(body, /name="step" value="request"/);
  assert.match(body, /data-theme-toggle/);
  assert.match(body, new RegExp(`<script nonce="${nonce}">`));
  assert.match(body, /<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png\?v=20260729-2">/);
  assert.match(body, /<link rel="manifest" href="\/site\.webmanifest\?v=20260729-2" crossorigin="use-credentials">/);
  assert.doesNotMatch(body, /type="password"/);
});

test("only app branding assets are public before authentication", async () => {
  const env = telegramEnv();
  const publicPaths = [
    "/apple-touch-icon.png",
    "/favicon.svg",
    "/icons/icon-192.png",
    "/icons/icon-512.png",
    "/icons/icon-maskable-512.png",
    "/site.webmanifest"
  ];

  for (const pathname of publicPaths) {
    const response = await enforceSiteAuthentication(new Request(`https://finance.example${pathname}`), env);
    assert.equal(response, null, pathname);
  }

  const privateAssetResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/assets/dashboard.js"),
    env
  );
  assert.equal(privateAssetResponse?.status, 303);
  assert.equal(privateAssetResponse?.headers.get("Location"), "/login?returnTo=%2Fassets%2Fdashboard.js");

  const brandingWriteResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/site.webmanifest", { method: "POST" }),
    env
  );
  assert.equal(brandingWriteResponse?.status, 303);
});

test("unauthenticated requests redirect pages and reject APIs", async () => {
  const env = telegramEnv();
  const pageResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/income?view=weekly"),
    env
  );
  assert.equal(pageResponse?.status, 303);
  assert.equal(pageResponse?.headers.get("Location"), "/login?returnTo=%2Fincome%3Fview%3Dweekly");

  const apiResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/api/dashboard"),
    env
  );
  assert.equal(apiResponse?.status, 401);
  assert.deepEqual(await apiResponse?.json(), { message: "Authentication required" });
});

test("Telegram OTP creates a secure session that authenticates the next request", async () => {
  const now = Date.now();
  const env = telegramEnv();
  const delivered: Array<{ chatId: string; code: string }> = [];
  const activity: string[] = [];
  const dependencies = {
    async onSessionActivity(username: string, kind: string) { activity.push(username + " " + kind); },
    now: () => now,
    generateOtp: () => "123456",
    async sendTelegramOtp(_env: unknown, chatId: string, code: string) {
      delivered.push({ chatId, code });
    }
  };

  const requestResponse = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", {
      step: "request",
      username: "  Ali   M ",
      returnTo: "/income"
    }),
    env,
    dependencies as never
  );
  assert.equal(requestResponse?.status, 200);
  assert.deepEqual(delivered, [{
    chatId: "6064572340",
    code: "123456"
  }]);
  assert.match(await requestResponse?.text() ?? "", /Enter the 6-digit code sent to Ali M on Telegram/);
  const loginCookie = cookieFrom(requestResponse as Response, "__Host-finance_login");

  assert.deepEqual(activity, []);
  const verifyResponse = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", {
      step: "verify",
      code: "123456",
      returnTo: "/income"
    }, loginCookie),
    env,
    dependencies as never
  );
  assert.equal(verifyResponse?.status, 303);
  assert.equal(verifyResponse?.headers.get("Location"), "/income");
  const setCookie = verifyResponse?.headers.get("Set-Cookie") ?? "";
  assert.match(setCookie, /__Host-finance_session=.*HttpOnly.*Secure.*SameSite=Strict/);
  const sessionCookie = cookieFrom(verifyResponse as Response, "__Host-finance_session");

  const authenticatedResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/income", { headers: { Cookie: sessionCookie } }),
    env,
    dependencies as never
  );
  assert.equal(authenticatedResponse, null);
  assert.deepEqual(activity, ["Ali M login"]);
});

test("configured passwordless user signs in immediately after the mandatory Telegram alert", async () => {
  const now = Date.parse("2026-08-22T20:15:00.000Z");
  const env = telegramEnv(new FakeTelegramOtpState(), ["Ali M"]);
  const alerts: Array<{ chatId: string; details: TelegramSignInAlertDetails }> = [];
  let otpMessages = 0;
  const dependencies = {
    now: () => now,
    async sendTelegramOtp() { otpMessages += 1; },
    async sendTelegramSignInAlert(
      _env: unknown,
      chatId: string,
      details: TelegramSignInAlertDetails
    ) {
      alerts.push({ chatId, details });
    }
  };
  const response = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", {
      step: "request",
      username: "  ALI   M ",
      returnTo: "/income"
    }),
    env,
    dependencies as never
  );

  assert.equal(response?.status, 303);
  assert.equal(response?.headers.get("Location"), "/income");
  assert.equal(otpMessages, 0);
  assert.deepEqual(alerts, [{
    chatId: "6064572340",
    details: {
      username: "Ali M",
      occurredAt: "2026-08-22 20:15:00 UTC",
      ipAddress: "Unavailable",
      device: "Unknown browser on unknown device"
    }
  }]);
  assert.match(response?.headers.get("Set-Cookie") ?? "", /__Host-finance_session=/);
});

test("passwordless alert includes trusted edge IP and a short device description", async () => {
  const alerts: TelegramSignInAlertDetails[] = [];
  await enforceSiteAuthentication(
    new Request("https://finance.example/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "CF-Connecting-IP": "203.0.113.42",
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"
      },
      body: new URLSearchParams({ step: "request", username: "Ali M" })
    }),
    telegramEnv(new FakeTelegramOtpState(), ["Ali M"]),
    {
      now: () => Date.parse("2026-08-22T20:15:00.000Z"),
      async sendTelegramSignInAlert(
        _env: unknown,
        _chatId: string,
        details: TelegramSignInAlertDetails
      ) {
        alerts.push(details);
      }
    } as never
  );

  assert.deepEqual(alerts, [{
    username: "Ali M",
    occurredAt: "2026-08-22 20:15:00 UTC",
    ipAddress: "203.0.113.42",
    device: "Safari on iPhone"
  }]);
});

test("passwordless login fails closed when its Telegram alert cannot be delivered", async () => {
  const response = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", { step: "request", username: "Ali M" }),
    telegramEnv(new FakeTelegramOtpState(), ["Ali M"]),
    {
      now: () => Date.parse("2026-08-22T20:15:00.000Z"),
      async sendTelegramSignInAlert() { throw new Error("Telegram unavailable"); }
    } as never
  );

  assert.equal(response?.status, 503);
  assert.doesNotMatch(response?.headers.get("Set-Cookie") ?? "", /__Host-finance_session=/);
  assert.match(await response?.text() ?? "", /Access wasn’t granted/);
});

test("removing the passwordless exception immediately revokes its active sessions", async () => {
  const now = Date.now();
  const passwordlessEnv = telegramEnv(new FakeTelegramOtpState(), ["Ali M"]);
  const loginResponse = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", { step: "request", username: "Ali M" }),
    passwordlessEnv,
    {
      now: () => now,
      async sendTelegramSignInAlert() {}
    } as never
  );
  const session = cookieFrom(loginResponse as Response, "__Host-finance_session");

  assert.equal(
    await enforceSiteAuthentication(
      new Request("https://finance.example/income", { headers: { Cookie: session } }),
      passwordlessEnv
    ),
    null
  );

  const otpEnv = telegramEnv(new FakeTelegramOtpState());
  const revokedResponse = await enforceSiteAuthentication(
    new Request("https://finance.example/income", { headers: { Cookie: session } }),
    otpEnv
  );
  assert.equal(revokedResponse?.status, 303);
  assert.equal(revokedResponse?.headers.get("Location"), "/login?returnTo=%2Fincome");
});

test("wrong Telegram codes are rejected and decrement the remaining attempts", async () => {
  const now = Date.parse("2026-08-21T20:00:00.000Z");
  const env = telegramEnv();
  const dependencies = {
    now: () => now,
    generateOtp: () => "123456",
    async sendTelegramOtp() {}
  };
  const requestResponse = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", { step: "request", username: "ali" }),
    env,
    dependencies as never
  );
  const loginCookie = cookieFrom(requestResponse as Response, "__Host-finance_login");
  const verifyResponse = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", { step: "verify", code: "654321" }, loginCookie),
    env,
    dependencies as never
  );
  assert.equal(verifyResponse?.status, 401);
  assert.match(await verifyResponse?.text() ?? "", /Incorrect code\. 4 attempts remaining/);
});

test("unknown usernames do not send a message or reveal whether an account exists", async () => {
  let messages = 0;
  const response = await enforceSiteAuthentication(
    formRequest("https://finance.example/login", { step: "request", username: "Unknown" }),
    telegramEnv(),
    {
      now: () => Date.parse("2026-08-21T20:00:00.000Z"),
      generateOtp: () => "123456",
      async sendTelegramOtp() { messages += 1; }
    } as never
  );
  assert.equal(response?.status, 200);
  assert.equal(messages, 0);
  assert.match(await response?.text() ?? "", /Enter the 6-digit code sent to Unknown on Telegram/);
});

test("logout clears both authentication cookies", async () => {
  const token = await createAuthSessionToken(testSessionSecret, "finance.example", "ali");
  const response = await enforceSiteAuthentication(
    new Request("https://finance.example/logout", {
      headers: { Cookie: `__Host-finance_session=${token}` }
    }),
    telegramEnv()
  );

  assert.equal(response?.status, 303);
  assert.equal(response?.headers.get("Location"), "/login");
  const setCookie = response?.headers.get("Set-Cookie") ?? "";
  assert.match(setCookie, /__Host-finance_session=;.*Max-Age=0/);
  assert.match(setCookie, /__Host-finance_login=;.*Max-Age=0/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Strict/);
});

test("Hetarth stays pending until linked and can use Telegram without a password configured", async () => {
  const state = new FakeTelegramOtpState();
  const pending = { ...telegramEnv(state) as object, DASHBOARD_MEDIA_SPEND_USERS: "Hetarth" } as never;
  let delivered = 0;
  const dependencies = {
    generateOtp: () => "123456",
    async sendTelegramOtp(_env: unknown, chatId: string, code: string) {
      assert.equal(chatId, "9090909090");
      assert.equal(code, "123456");
      delivered += 1;
    }
  };
  const requestCode = () => formRequest("https://finance.example/login", { step: "request", username: "  HETARTH  " });
  const pendingResponse = await enforceSiteAuthentication(requestCode(), pending, dependencies);
  assert.equal(pendingResponse?.status, 200);
  assert.equal(delivered, 0);
  assert.doesNotMatch(pendingResponse?.headers.get("Set-Cookie") ?? "", /__Host-finance_session=/u);
  const pendingToken = await createAuthSessionToken(testSessionSecret, "finance.example", "hetarth");
  assert.equal(await getDashboardSession(new Request("https://finance.example/api/session", { headers: { Cookie: `__Host-finance_session=${pendingToken}` } }), pending), null);
  const adminToken = await createAuthSessionToken(testSessionSecret, "finance.example", "ali");
  assert.equal((await getDashboardSession(new Request("https://finance.example/api/session", { headers: { Cookie: `__Host-finance_session=${adminToken}` } }), pending))?.role, "administrator");

  const active = { ...pending as object, TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "9090909090" }) } as never;
  const challenge = await enforceSiteAuthentication(requestCode(), active, dependencies);
  assert.equal(delivered, 1);
  assert.equal(challenge?.status, 200);
  const signedIn = await enforceSiteAuthentication(formRequest("https://finance.example/login", {
    step: "verify", code: "123456", returnTo: "/?page=media-spend"
  }, cookieFrom(challenge!, "__Host-finance_login")), active, dependencies);
  assert.equal(signedIn?.status, 303);
  const sessionRequest = new Request("https://finance.example/api/session", { headers: { Cookie: cookieFrom(signedIn!, "__Host-finance_session") } });
  assert.deepEqual(await getDashboardSession(sessionRequest, active), { username: "Hetarth", role: "media-spend-reviewer" });
  assert.equal(await getDashboardSession(sessionRequest, pending), null);
});

test("Hetarth can choose Telegram, resend, and switch methods without sending an unsolicited code", async () => {
  const config = {
    ...(telegramEnv() as WorkerEnv),
    DASHBOARD_MEDIA_SPEND_USERS: "Hetarth",
    TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "9090909090" }),
    FINANCE_MEDIA_PASSWORD_USERS_JSON: JSON.stringify({ hetarth: await createStatementPassword("test-media-only-password") })
  };
  const origin = `https://${financePasswordHostname}`;
  const returnTo = "/?page=media-spend";
  let now = Date.now() - 61_000;
  let delivered = 0;
  const login = (step: string, cookie?: string, code = "") => {
    const request = formRequest(`${origin}/login`, { step, username: " HETARTH ", returnTo, code }, cookie);
    request.headers.set("Origin", origin);
    return enforceSiteAuthentication(request, config, {
      now: () => now, generateOtp: () => "123456",
      async sendTelegramOtp(_env, chatId) {
        assert.equal(chatId, "9090909090");
        delivered++;
      }
    });
  };
  const start = await login("request");
  const html = await start!.text();
  assert.match(html, /autocomplete="current-password"/);
  assert.match(html, /value="telegram"/);
  assert.equal(delivered, 0);
  const challenge = await login("telegram");
  const codeForm = await challenge!.text();
  assert.match(codeForm, /Use password instead/);
  assert.match(codeForm, /value="telegram"/);
  assert.equal(delivered, 1);
  await login("telegram");
  assert.equal(delivered, 1);
  now += 61_000;
  const resend = await login("telegram");
  assert.equal(delivered, 2);
  const cookie = cookieFrom(resend!, "__Host-finance_login");
  const invalid = await login("verify", cookie, "000000");
  assert.equal(invalid?.status, 401);
  assert.match(await invalid!.text(), /Use password instead/);
  const signedIn = await login("verify", cookie, "123456");
  assert.equal(signedIn?.headers.get("Location"), returnTo);
  const session = new Request(`${origin}/api/session`, { headers: { Cookie: cookieFrom(signedIn!, "__Host-finance_session") } });
  assert.deepEqual(await getDashboardSession(session, config), { username: "Hetarth", role: "media-spend-reviewer" });
  const retry = formRequest(`${origin}/login`, { step: "telegram", username: "hetarth", returnTo });
  retry.headers.set("Origin", origin);
  const failed = await enforceSiteAuthentication(retry, config, { async sendTelegramOtp() { throw new Error("offline"); } });
  assert.equal(failed?.status, 503);
  assert.match(await failed!.text(), /autocomplete="current-password"/);
});

test("media users cannot sign in passwordlessly or be activated without their reserved role", async () => {
  const base = { ...telegramEnv() as object, DASHBOARD_MEDIA_SPEND_USERS: "Hetarth", TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "9090909090" }) };
  for (const config of [
    { ...base, TELEGRAM_PASSWORDLESS_USERS_JSON: JSON.stringify(["Hetarth"]) },
    { ...base, DASHBOARD_MEDIA_SPEND_USERS: "" },
    { ...base, TELEGRAM_MEDIA_SPEND_USERS_JSON: JSON.stringify({ Hetarth: "5518715264" }) },
    { ...base, TELEGRAM_MEDIA_SPEND_USERS_JSON: "invalid" }
  ]) {
    assert.equal((await enforceSiteAuthentication(new Request("https://finance.example/api/session"), config as never))?.status, 503);
  }
  const bypass = await createAuthSessionToken(testSessionSecret, "finance.example", "passwordless:hetarth");
  assert.equal(await getDashboardSession(new Request("https://finance.example/api/session", { headers: { Cookie: `__Host-finance_session=${bypass}` } }), base as never), null);
});

test("public top-up pages and assets require no sign-in while dashboard routes remain protected", async () => {
  const env = telegramEnv();
  for (const path of ["/top-up", "/payments", "/top-up-assets/example.js"]) assert.equal(await enforceSiteAuthentication(new Request(`https://finance.thatcanadian.dev${path}`), env), null);
  for (const path of ["/", "/?page=top-ups"]) assert.equal((await enforceSiteAuthentication(new Request(`https://finance.thatcanadian.dev${path}`), env))?.status, 303);
});
test("top-up users without an administrator grant retain their restricted session", async () => {
  const env = { ...(telegramEnv() as WorkerEnv), TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Reviewer: "444444" }) };
  const token = await createAuthSessionToken(testSessionSecret, "finance.thatcanadian.dev", "reviewer");
  const session = await getDashboardSession(new Request("https://finance.thatcanadian.dev", { headers: { Cookie: `__Host-finance_session=${token}` } }), env);
  assert.deepEqual(session, { username: "Reviewer", role: "top-up-reviewer" });
});

test("the configured administrator grant promotes only a registered Alaa identity", async () => {
  const env = { ...(telegramEnv() as WorkerEnv), TELEGRAM_TOPUP_USERS_JSON: JSON.stringify({ Alaa: "444444", Reviewer: "555555" }), DASHBOARD_ADMINISTRATOR_USERS: " ALAA , Unknown" };
  for (const [username, role] of [["alaa", "administrator"], ["reviewer", "top-up-reviewer"], ["ali", "administrator"], ["unknown", undefined]]) {
    const token = await createAuthSessionToken(testSessionSecret, "finance.example", username!);
    const request = new Request("https://finance.example/api/session", { headers: { Cookie: `__Host-finance_session=${token}` } });
    assert.equal((await getDashboardSession(request, env))?.role, role);
  }
});

test("owner roles follow the authenticated account and finance sign-off requires a verified login", async () => {
  for (const name of ["Amin", "Sanjin", "Sani", "Ben", "Beno", "Ishan"]) {
    const env = { ...(telegramEnv() as WorkerEnv), TELEGRAM_AUTH_USERS_JSON: JSON.stringify({ [name]: "70707070" }),
      TELEGRAM_PASSWORDLESS_USERS_JSON: JSON.stringify([name]), DASHBOARD_ADMINISTRATOR_USERS: name };
    const host = "finance.thatcanadian.dev";
    for (const [prefix, expected] of [["", "owner"], ["passwordless:", undefined]]) {
      const token = await createAuthSessionToken(testSessionSecret, host, (prefix ?? "") + name.toLowerCase());
      const request = new Request("https://" + host + "/api/session", { headers: { Cookie: "__Host-finance_session=" + token } });
      assert.equal((await getDashboardSession(request, env))?.role, expected);
    }
  }
});
