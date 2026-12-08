import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { canAccessPreviews, isAliAdministratorName } from "../shared/dashboardAccess";
import type { DashboardSession } from "../shared/types";
import { normalizeFinanceUsername, parseTelegramAuthUsers } from "./telegram";

export async function handleReceivedCashFlow(request: Request, env: WorkerEnv, session: DashboardSession) {
  const url = new URL(request.url);
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const json = (value: unknown, status = 200) => Response.json(value, { headers, status });
  if (request.method !== "GET") return json({ message: "Method not allowed" }, 405);
  const preview = url.searchParams.get("preview");
  if (preview !== null) {
    if (preview !== "Amin" || !canAccessPreviews(session.role, session.username)) return json({ message: "Access denied" }, 403);
  } else if (session.role !== "owner" && !(session.role === "administrator" && isAliAdministratorName(session.username))) {
    return json({ message: "Access denied" }, 403);
  }
  const id = url.searchParams.get("id");
  const missing = () => json({ message: "Cash Flow report unavailable." }, 404);
  if (id !== null && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return missing();
  const users = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON);
  if (!users) return json({ message: "Could not load Telegram recipients." }, 503);
  const login = normalizeFinanceUsername(preview ?? session.username);
  const recipient = users.find(user => user.normalizedUsername === login);
  if (!recipient) return id ? missing() : json({ rows: [], next: null });
  try {
    if (id) {
      const image = await env.PARTNER_UPDATES.getByName(id).receivedCashFlowImage(recipient.chatId);
      return image ? new Response(image, { headers: { ...headers, "Content-Type": "image/png" } }) : missing();
    }
    const result = await new ConvexHttpClient(env.CONVEX_URL).query(api.ownerReviews.receivedCashFlow, {
      serviceToken: env.CONVEX_SERVICE_TOKEN, chatId: recipient.chatId, cursor: url.searchParams.get("cursor")
    });
    return json(result);
  } catch {
    return json({ message: "Could not load the Cash Flow report. Try again." }, 502);
  }
}
