import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { dashboardPageAllowed, isAliAdministratorName } from "../shared/dashboardAccess";
import {
  activityDayMs, activityRetentionDays, activitySectionLabel, dashboardPageLabels, validActivityDays, type DashboardUsage, type ActivityKind, type DashboardPage
} from "../shared/dashboardActivity";
import type { DashboardSession } from "../shared/types";
import { boundedBytes } from "./documentIntake";
import { parseTelegramAuthUsers } from "./telegram";

type ActivityEnv = Pick<WorkerEnv, "CONVEX_SERVICE_TOKEN" | "CONVEX_URL" | "TELEGRAM_AUTH_USERS_JSON"
  | "TELEGRAM_TOPUP_USERS_JSON"> & { TELEGRAM_MEDIA_SPEND_USERS_JSON?: string; TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON?: string };
type EventInput = { kind: ActivityKind; detail: string; status?: number; eventId: string };
type Background = { waitUntil(promise: Promise<unknown>): void };

// Only explicit dashboard operations belong here. Automatic report reads and bank-history synchronization run in the background.
const actions: Record<string, string> = {
  "GET transactions/export": "Export transactions",
  "POST transactions/:id/category": "Change transaction category",
  "POST transactions/:id/company": "Change transaction company",
  "POST transactions/:id/team": "Assign transaction team",
  "POST transactions/:id/invoice-match": "Match transaction to invoice",
  "POST transactions/auto-categorize": "Categorize transactions",
  "POST matches": "Match payment",
  "POST manual-bank-transactions": "Add bank transaction",
  "PATCH manual-bank-transactions/:id": "Edit bank transaction",
  "DELETE manual-bank-transactions/:id": "Delete bank transaction",
  "POST media-spend/sync": "Refresh media spend",
  "POST media-funding/flex-cognitive": "Request Flex Cognitive top-up",
  "POST media-funding/assignments": "Save ad account assignment",
  "DELETE media-funding/assignments/:id": "Remove ad account assignment",
  "POST media-funding/payment-methods": "Change payment method",
  "POST media-funding/providers": "Add funding provider",
  "PATCH media-funding/providers/:id": "Edit funding provider",
  "DELETE media-funding/providers/:id": "Remove funding provider",
  "POST media-funding/entries": "Add funding entry",
  "POST management-report/upload": "Upload management report",
  "POST wise/import-statement": "Import Wise statement",
  "POST amex/statements/upload": "Upload Amex statement",
  "POST amex/statements/:id/import": "Import Amex statement",
  "DELETE amex/statements/:id": "Delete Amex statement",
  "POST documents/upload": "Upload document",
  "POST documents/trash": "Move documents to trash",
  "POST documents/restore": "Restore documents",
  "POST documents/recheck": "Recheck documents",
  "DELETE documents/:id": "Delete document",
  "POST documents/:id/review": "Review document",
  "POST documents/:id/retry": "Retry document processing",
  "POST documents/:id/match": "Match document",
  "POST documents/:id/purchase": "Review purchase match",
  "POST documents/:id/references": "Edit document references",
  "POST expense-documents/upload": "Upload expense document",
  "GET documents/:id/file": "Open document file",
  "POST invoices": "Create invoice",
  "PUT invoices/:id": "Edit invoice",
  "POST invoices/send": "Send invoice",
  "POST invoices/:id/replacement": "Replace invoice",
  "POST invoices/auto-match-payments": "Match invoice payments",
  "POST invoices/:id/payments": "Record invoice payment",
  "POST expenses": "Create expense",
  "POST expenses/:id/match-payment": "Match expense payment",
  "POST holdings": "Add holding",
  "PUT holdings/:id": "Edit holding",
  "DELETE holdings/:id": "Delete holding",
  "POST fx/refresh": "Refresh exchange rates",
  "POST sync": "Sync dashboard",
  "POST monthly-review/decision": "Submit monthly sign-off decision",
  "POST top-ups/:id/action": "Review top-up request",
  "POST top-ups/:id/draft": "Create top-up draft",
  "POST top-ups/:id/reconcile-draft": "Reconcile top-up draft",
  "POST top-ups/:id/delete": "Delete top-up request",
  "POST top-ups/:id/restore": "Restore top-up request",
  "POST top-ups/delete-batch": "Delete top-up requests",
  "POST monthly-review/publish": "Publish monthly review",
  "POST monthly-review/invite": "Invite partners to review",
  "POST monthly-review/contacts": "Update sign-off contacts",
  "POST contracts/upload": "Upload contract",
  "POST contracts/:id/assign": "Assign contract",
  "POST contracts/:id/retry": "Retry contract processing",
  "GET contracts/:id/file": "Open contract file",
  "POST providers": "Add company",
  "PUT providers/:id": "Edit company",
  "DELETE providers/:id": "Delete company",
  "POST teams": "Create team",
  "DELETE media-funding/entries/:id": "Delete funding entry",
  "POST cash-flow/snapshots": "Save cash flow snapshot",
  "POST distribution/adjustments": "Adjust distribution",
  "POST revenue/sync": "Sync revenue",
  "POST revenue/draft": "Draft revenue invoice",
  "POST redtrack/sync": "Refresh RedTrack",
  "PUT redtrack/links": "Update advertiser link",
  "POST receivables": "Create receivable",
  "PUT receivables/:id": "Edit receivable",
  "DELETE receivables/:id": "Delete receivable",
  "POST receivables-tracker/item": "Edit tracked receivable",
  "POST receivables-tracker/checked": "Mark receivable checked",
  "POST receivables-tracker/receipt": "Allocate receipt",
  "POST receivables-tracker/reject": "Reject receipt match",
  "POST receivables-tracker/reverse": "Reverse receipt allocation",
  "POST receivables-tracker/link": "Link receivable to invoice",
  "POST receivables-tracker/upload": "Upload receivables report",
  "POST receivables-tracker/save-report": "Save receivables report",
  "POST invoices/payments/bulk": "Record invoice payments",
  "DELETE invoices": "Delete invoice drafts",
  "GET invoices/:id/pdf": "Open invoice PDF",
  "POST settings/categories": "Create transaction category",
  "PUT settings/categories/:id": "Edit transaction category",
  "DELETE settings/categories/:id": "Delete transaction category",
  "POST settings/ai": "Update AI settings",
  "PUT documents/config": "Update document settings"
};

export function dashboardActionLabel(request: Request) {
  const parts = new URL(request.url).pathname.slice("/api/".length).split("/");
  const key = (path: string) => actions[request.method + " " + path];
  const exact = key(parts.join("/"));
  if (exact) return exact;
  for (let i = 1; i < parts.length; i++) {
    const template = [...parts]; template[i] = ":id";
    const label = key(template.join("/"));
    if (label) return label;
  }
  return null;
}

function write(env: ActivityEnv, username: string, event: EventInput | null) {
  return new ConvexHttpClient(env.CONVEX_URL).mutation(api.dashboardActivity.record, {
    serviceToken: env.CONVEX_SERVICE_TOKEN, username, event
  });
}

export async function recordServerActivity(env: ActivityEnv, context: Background | undefined,
  username: string, kind: "login" | "logout" | "action", detail: string, status?: number) {
  if (isAliAdministratorName(username)) return;
  const event = { kind, detail, status, eventId: crypto.randomUUID() };
  async function save() {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { await write(env, username, event); return; } catch { /* Retry with the same event ID. */ }
    }
    console.error(JSON.stringify({ event: "dashboard_activity_write_failed", kind }));
  }
  if (context) context.waitUntil(save());
  else await save();
}

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

async function periodUsage(db: ConvexHttpClient, args: { serviceToken: string; viewer: string; fromDay: number; toDay: number }) {
  const totals = new Map<string, DashboardUsage>();
  let cursor: string | null = null;
  do {
    const page: { usage: DashboardUsage[]; cursor: string | null } = await db.query(api.dashboardActivity.usagePage, { ...args, cursor });
    for (const row of page.usage) {
      const prior = totals.get(row.username);
      totals.set(row.username, { username: row.username, minutes: (prior?.minutes ?? 0) + row.minutes,
        lastActiveAt: Math.max(prior?.lastActiveAt ?? 0, row.lastActiveAt) });
    }
    cursor = page.cursor;
  } while (cursor);
  return [...totals.values()];
}

export async function handleDashboardActivity(request: Request, env: ActivityEnv, session: DashboardSession) {
  const url = new URL(request.url);
  if (url.pathname === "/api/activity-log/visit") {
    if (request.method !== "POST") return json({ message: "Method not allowed" }, 405);
    if (request.headers.get("Origin") !== url.origin) return json({ message: "Origin mismatch" }, 403);
    let input;
    try { input = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 512))); }
    catch { return json({ message: "Invalid activity signal" }, 400); }
    if (!input || typeof input.page !== "string" || !Object.hasOwn(dashboardPageLabels, input.page) ||
        !["view", "pulse"].includes(input.kind) || (input.kind === "view" &&
          (typeof input.visitId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.visitId)))) {
      return json({ message: "Invalid activity signal" }, 400);
    }
    if (!dashboardPageAllowed(session.role, input.page, session.username)) return json({ message: "Access denied" }, 403);
    const page = input.page as DashboardPage;
    const section = activitySectionLabel(page, input.section);
    if (input.section != null && !section) return json({ message: "Invalid page section" }, 400);
    if (!isAliAdministratorName(session.username)) {
      try {
        await write(env, session.username, input.kind === "view" ? {
          kind: "view", detail: [dashboardPageLabels[page], section].filter(Boolean).join(" · "), eventId: input.visitId
        } : null);
      } catch { return json({ message: "Could not record dashboard activity" }, 503); }
    }
    return json({ ok: true });
  }
  if (!dashboardPageAllowed(session.role, "activity-log", session.username)) return json({ message: "Access denied" }, 403);
  if (request.method !== "GET") return json({ message: "Method not allowed" }, 405);
  const end = url.searchParams.get("end") ?? "", days = url.searchParams.get("days") ?? "7";
  const date = Date.parse(end + "T00:00:00Z");
  const today = Math.floor(Date.now() / activityDayMs), toDay = date / activityDayMs, fromDay = toDay - Number(days) + 1;
  if (!/^\d{4}-\d\d-\d\d$/.test(end) || !Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== end ||
    !validActivityDays(days) || toDay > today || fromDay <= today - activityRetentionDays) {
    return json({ message: "Choose a period within the last " + activityRetentionDays + " days." }, 400);
  }
  const cursor = url.searchParams.get("cursor");
  if (cursor && cursor.length > 8192) return json({ message: "Invalid cursor" }, 400);
  try {
    const db = new ConvexHttpClient(env.CONVEX_URL);
    const args = { serviceToken: env.CONVEX_SERVICE_TOKEN, viewer: session.username, fromDay, toDay };
    const [result, usage] = await Promise.all([
      db.query(api.dashboardActivity.report, { ...args, cursor }),
      cursor ? [] : periodUsage(db, args)
    ]);
    const users = cursor ? [] : [env.TELEGRAM_AUTH_USERS_JSON, env.TELEGRAM_TOPUP_USERS_JSON,
      env.TELEGRAM_MEDIA_SPEND_USERS_JSON, env.TELEGRAM_TRANSACTION_REVIEWER_USERS_JSON].flatMap(config =>
      (parseTelegramAuthUsers(config) ?? []).filter(u => !isAliAdministratorName(u.username)).map(u => u.username));
    return json({ ...result, usage, users });
  } catch { return json({ message: "Could not load the activity log." }, 503); }
}
