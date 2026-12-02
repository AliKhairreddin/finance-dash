import { bankConnectionKey, type BankConnectionIdentityEnvironment } from "../shared/bankConnectionIdentity";
import { bankSources, isActiveBalanceSource } from "../shared/banks";
import { ownerBankBalances } from "../shared/ownerBankBalances";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { DashboardSession } from "../shared/types";
import { canAccessPreviews, financeReviewAccess, ownerReviewAccess } from "../shared/dashboardAccess";
import { monthLabel, ownerForLogin, owners, type Owner, type ReviewAddresses, type ReviewSummary } from "../shared/ownerReview";
import { boundedBytes, secureHeaderMatches } from "./documentIntake";
import { parseTelegramAuthUsers, sendPrivateTelegramNotice, TelegramRequestRejected } from "./telegram";

type Env = BankConnectionIdentityEnvironment & Pick<WorkerEnv, "CONVEX_URL" | "CONVEX_SERVICE_TOKEN" | "OWNER_REVIEW_EMAIL">;
function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function readInput(request: Request): Promise<Record<string, unknown>> {
  const body = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 12000)));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request");
  return body;
}

export async function handleOwnerReview(request: Request, env: Env, session: DashboardSession) {
  const url = new URL(request.url);
  const preview = url.searchParams.has("preview");
  const finance = !preview && (session.role === "administrator" || session.role === "finance-operator");
  const owner = preview ? "Amin" : session.role === "owner" ? ownerForLogin(session.username) : null;
  if (preview) {
    if (url.searchParams.get("preview") !== "Amin" || !canAccessPreviews(session.role, session.username)
      || request.method !== "GET" || !ownerReviewAccess(request)) return json({ message: "Access denied" }, 403);
  } else if (!(finance && financeReviewAccess(request)) && !(owner && ownerReviewAccess(request))) {
    return json({ message: "Access denied" }, 403);
  }
  if (request.method === "POST" && request.headers.has("Origin") && request.headers.get("Origin") !== url.origin) return json({ message: "Origin mismatch" }, 403);
  let input: Record<string, unknown> = {};
  if (request.method === "POST") {
    try { input = await readInput(request); } catch { return json({ message: "Invalid review request" }, 400); }
  }
  const db = new ConvexHttpClient(env.CONVEX_URL);
  const auth = { serviceToken: env.CONVEX_SERVICE_TOKEN };
  const id = (request.method === "POST" ? input.id : url.searchParams.get("id")) as Id<"ownerReviews">;
  const target = url.searchParams.has("importId")
    ? { importId: url.searchParams.get("importId")!, period: url.searchParams.get("period") ?? "" } : id;
  const cursor = url.searchParams.get("cursor");
  try {
    switch (url.pathname) {
      case "/api/monthly-review/partner-balances":
        return json(await db.query(api.partnerBalances.current, { ...auth, viewer: finance ? "finance" : owner! }));
      case "/api/monthly-review/bank-balances": {
        const configured = await Promise.all(bankSources.filter(bank => isActiveBalanceSource(bank.id)).map(async ({ id: source }) => {
          const connectionKey = await bankConnectionKey(env, source);
          return connectionKey ? { source, connectionKey } : null;
        }));
        const connections = configured.filter(c => c !== null);
        const [accounts, rates] = await Promise.all([
          db.query(api.banking.getCashReportAccounts, { ...auth, connections }),
          db.query(api.dashboard.getSavedFxRates, auth)
        ]);
        return json(ownerBankBalances(accounts, rates, connections.map(c => c.source)));
      }
      case "/api/monthly-review/imported": return json(await db.query(api.ownerReviews.imported, auth));
      case "/api/monthly-review/list": return json(await db.query(api.ownerReviews.list, { ...auth, finance, cursor, ...(owner && { viewer: owner }) }));
      case "/api/monthly-review/contacts":
        if (request.method === "GET") return json(await db.query(api.ownerReviews.contacts, auth));
        return json(await db.mutation(api.ownerReviews.saveContacts, { ...auth, addresses: input.addresses as ReviewAddresses }));
      case "/api/monthly-review/invite":
      case "/api/monthly-review/publish": {
        const recipients = input.recipients;
        if (!Array.isArray(recipients) || !recipients.length || recipients.some((name: unknown) => !owners.includes(name as Owner))) {
          return json({ message: "Select at least one valid partner." }, 400);
        }
        if (url.pathname.endsWith("/invite")) return json(await db.mutation(api.ownerReviews.invite, { ...auth, id, recipients }));
        return json(await db.mutation(api.ownerReviews.publish, { ...auth, period: String(input.period), actor: session.username,
          importId: String(input.importId), expectedRevision: Number(input.expectedRevision), recipients }));
      }
      case "/api/monthly-review/report": return json(await db.query(api.ownerReviews.report, { ...auth, id: target, owner: owner! }));
      case "/api/monthly-review/transactions": return json(await db.query(api.ownerReviews.transactions, { ...auth, id: target, cursor }));
      case "/api/monthly-review/decision": {
        const expected = input.expectedBalance;
        let expectedBalance: { asOf: string; revision: number } | undefined;
        if (expected !== undefined) {
          if (!expected || typeof expected !== "object" || !("asOf" in expected) || typeof expected.asOf !== "string" ||
            !("revision" in expected) || typeof expected.revision !== "number" || !Number.isSafeInteger(expected.revision) || expected.revision < 1) {
            return json({ message: "Review the current Distribution statement before signing." }, 400);
          }
          expectedBalance = { asOf: expected.asOf, revision: expected.revision };
        }
        if (input.state !== "approved" && input.state !== "changes") return json({ message: "Choose a review decision" }, 400);
        return json(await db.mutation(api.ownerReviews.decide, { ...auth, id, owner: owner!, state: input.state, comment: String(input.comment ?? ""),
          ...(expectedBalance && { expectedBalance }) }));
      }
      case "/api/monthly-review/retry-email": {
        const recipient = owners.find(name => name === input.owner);
        if (!recipient) return json({ message: "Unknown recipient" }, 400);
        return json(await db.mutation(api.ownerReviews.retryEmail, { ...auth, id, owner: recipient }));
      }
      default: return json({ message: "Unknown review action" }, 404);
    }
  } catch (e) {
    if (e instanceof ConvexError && typeof e.data === "string") return json({ message: e.data }, 409);
    return json({ message: "The monthly review request could not be completed. Reload and try again." }, 502);
  }
}

function signOffInvitation(period: string, revision: number) {
  const month = monthLabel(period);
  return {
    subject: month + " is ready for your sign-off",
    body: "Finance has published " + month + " (version " + revision + ") for your review. Sign in to review the figures, approve the month, or request changes.",
    linkLabel: "Review " + month
  };
}

export async function sendOwnerReviewTest(request: Request, env: Pick<WorkerEnv, "CONVEX_SERVICE_TOKEN" | "CONVEX_URL" | "TELEGRAM_AUTH_USERS_JSON" | "TELEGRAM_BOT_TOKEN">) {
  if (request.method !== "POST" || !env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), "Bearer " + env.CONVEX_SERVICE_TOKEN)) return json({ message: "Unauthorized" }, 401);
  const input = await readInput(request).catch(() => null);
  const recipient = input?.recipient;
  if (recipient !== "Ali" && recipient !== "Ali M") return json({ message: "Choose Ali or Ali M." }, 400);
  const target = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON)?.find(user => user.normalizedUsername === recipient.toLowerCase());
  if (!target) return json({ message: "Private Telegram recipient is unavailable." }, 503);
  try {
    const { rows } = await new ConvexHttpClient(env.CONVEX_URL).query(api.ownerReviews.list, { serviceToken: env.CONVEX_SERVICE_TOKEN, finance: false, cursor: null });
    const review = (rows as ReviewSummary[]).find(row => row.current);
    if (!review) return json({ message: "No published review is available to preview." }, 409);
    const invitation = signOffInvitation(review.period, review.revision);
    const url = new URL("https://finance.thatcanadian.dev/");
    url.search = new URLSearchParams({ page: "amin-preview", testReview: review.id }).toString();
    const text = [
      "[TEST] Partner sign-off preview for " + recipient,
      "Email the partners received\n[TEST] Monthly finance sign-off",
      "This is a test of the monthly finance sign-off email. When a month is ready, Finance will email you a link to review the figures and either approve them or request changes. No action is needed for this test.",
      "Example of the email a partner receives when Finance publishes a month:",
      invitation.subject,
      "Hi Amin,",
      invitation.body,
      invitation.linkLabel + "\n" + url.href,
      "For this test, sign in with your own Finance account and open Sign-off. Try Approve or Request changes, then Reset test to try the other. Both choices stay in your browser."
    ].join("\n\n");
    const messageId = await sendPrivateTelegramNotice(env, target.chatId, text);
    return json({ recipient, messageId, url: url.href });
  } catch {
    return json({ message: "Test delivery could not be confirmed." }, 502);
  }
}

export async function sendOwnerReviewEmail(request: Request, env: Env) {
  if (request.method !== "POST" || !env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), "Bearer " + env.CONVEX_SERVICE_TOKEN)) return json({ message: "Unauthorized" }, 401);
  if (!env.OWNER_REVIEW_EMAIL) return json({ message: "Email sending is not configured" }, 503);
  try {
    const { owner, period, id, email, revision, distribution } = await readInput(request);
    if (!owners.some(name => name === owner) || typeof id !== "string" || !/^[a-zA-Z0-9]+$/.test(id)
      || typeof email !== "string" || typeof period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(period)
      || typeof revision !== "number" || !Number.isInteger(revision)) return json({ message: "Invalid publication" }, 400);
    const invitation = signOffInvitation(period, revision);
    const link = "https://finance.thatcanadian.dev/?page=owner&review=" + encodeURIComponent(id);
    let message = { subject: invitation.subject,
      text: "Hi " + owner + ",\n\n" + invitation.body + "\n\n" + link,
      html: "<p>Hi " + owner + ",</p><p>" + invitation.body + '</p><p><a href="' + link.replaceAll("&", "&amp;") + '">' + invitation.linkLabel + "</a></p>" };
    if (distribution !== undefined) {
      if (!distribution || typeof distribution !== "object" ||
        !("asOf" in distribution) || typeof distribution.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(distribution.asOf) ||
        !("revision" in distribution) || typeof distribution.revision !== "number" || !Number.isSafeInteger(distribution.revision) || distribution.revision < 1 ||
        !("owed" in distribution) || typeof distribution.owed !== "number" || !Number.isFinite(distribution.owed)) {
        return json({ message: "Invalid Distribution statement" }, 400);
      }
      const date = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
      const close = date.format(new Date(period + "T00:00:00Z"));
      const cutoff = date.format(new Date(distribution.asOf + "T00:00:00Z"));
      const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(distribution.owed);
      const management = "Please review the Management report for the month ended " + close + " (version " + revision + ").";
      const balance = "Your Distribution balance as of " + cutoff + " is " + amount + " USD. One approval signs both the report and your balance. You can also request changes.";
      const signOff = link + "&ownerView=sign-off";
      const greeting = "Hi " + owner + ",";
      message = {
        subject: "Please sign off on your " + monthLabel(period) + " Management report and your Distribution balance",
        text: [greeting, management, balance, signOff].join("\n\n"),
        html: "<p>" + greeting + "</p><p>" + management + "</p><p>" + balance + '</p><p><a href="' + signOff.replaceAll("&", "&amp;") +
          '">Review and sign off</a></p>'
      };
    }
    const cc = ["ali@inch-digital.com", "finance@digital-nudge.com"].filter(address => address !== email.trim().toLowerCase());
    const { messageId } = await env.OWNER_REVIEW_EMAIL.send({ from: "reviews@finance.thatcanadian.dev", to: email, cc, ...message });
    return json({ accepted: true, messageId, cc });
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e && typeof e.code === "string" && /^E_[A-Z_]+$/.test(e.code) ? e.code : null;
    return json({ message: code || "Email acceptance could not be confirmed." }, code ? 422 : 502);
  }
}

export async function sendOwnerReviewAdminNotice(request: Request,
  env: Pick<WorkerEnv, "CONVEX_SERVICE_TOKEN" | "TELEGRAM_AUTH_USERS_JSON" | "TELEGRAM_BOT_TOKEN">) {
  if (request.method !== "POST" || !env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), "Bearer " + env.CONVEX_SERVICE_TOKEN)) {
    return json({ message: "Unauthorized" }, 401);
  }
  const { admin, owner, period, revision, distributionAsOf } = await readInput(request).catch(() => ({} as Record<string, unknown>));
  if ((admin !== "Ali" && admin !== "Ali M") || !owners.some(name => name === owner) ||
    typeof period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(period) || !Number.isSafeInteger(revision) ||
    (distributionAsOf !== undefined && (typeof distributionAsOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(distributionAsOf)))) {
    return json({ message: "Invalid sign-off notification" }, 400);
  }
  const target = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON)?.find(u => u.normalizedUsername === admin.toLowerCase());
  if (!target || !env.TELEGRAM_BOT_TOKEN) return json({ message: "Private admin Telegram contact is unavailable." }, 503);
  const text = "Finance emailed " + owner + " the sign-off request for the " + monthLabel(period) + " Management report (version " + revision + ")." +
    (distributionAsOf ? "\nThe approval includes the partner’s Distribution balance as of " + distributionAsOf + "." : "");
  try {
    return json({ messageId: await sendPrivateTelegramNotice(env, target.chatId, text) });
  } catch (error) {
    if (error instanceof TelegramRequestRejected) return json({ message: "Telegram rejected the notification.",
      retryAfterSeconds: error.retryAfterSeconds }, error.code === 429 ? 429 : 422);
    return json({ message: "Private Telegram delivery could not be confirmed." }, 502);
  }
}
