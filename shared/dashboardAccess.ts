import type { DashboardAccessRole } from "./types";

export const financeOperatorPages = ["banks", "documents", "analytics", "management"] as const;

export function isAliAdministratorName(username: string | undefined): boolean {
  const name = username?.trim().toLowerCase().replace(/\s+/g, " ");
  return name === "ali" || name === "ali m";
}

export const previewTargets = ["Meet", "Hetarth"] as const;

export type PreviewTarget = typeof previewTargets[number];
export function previewTarget(slug: string): PreviewTarget | undefined {
  return previewTargets.find(name => name.toLowerCase() === slug);
}

export function canAccessPreviews(role: DashboardAccessRole, username: string | undefined): boolean {
  return role === "administrator" && isAliAdministratorName(username);
}

export function dashboardPageAllowed(role: DashboardAccessRole, page: string, username?: string): boolean {
  if (page === "cash-flow-received" || page === "activity-log") return role === "administrator" && isAliAdministratorName(username);
  if (page === "preview" || page === "amin-preview") return canAccessPreviews(role, username);
  if (page === "owner" || role === "owner") return role === "owner" && (page === "owner" || page === "distribution");
  if (role === "top-up-reviewer") return page === "top-ups" || page === "documents";
  if (role === "administrator") return true;
  if (role === "transaction-reviewer") return page === "banks";
  if (role === "media-spend-reviewer") return page === "media-spend" || page === "media-funding";
  return financeOperatorPages.some((allowed) => allowed === page);
}

export function dashboardHomePage(role: DashboardAccessRole): "owner" | "overview" | "banks" | "media-spend" | "top-ups" {
  if (role === "owner") return "owner";
  if (role === "top-up-reviewer") return "top-ups";
  if (role === "administrator") return "overview";
  return role === "media-spend-reviewer" ? "media-spend" : "banks";
}

export function canRequestCognitiveFunds(role: DashboardAccessRole, username: string): boolean {
  return role === "media-spend-reviewer" && username.trim().toLowerCase() === "hetarth";
}

export function mediaSpendReviewerCanAccess(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (request.method === "GET") {
    return ["/api/session", "/api/media-spend", "/api/media-spend/assignments",
      "/api/media-spend/wagner", "/api/media-spend/wagner/dimensions", "/api/media-funding", "/api/media-funding/companies", "/api/media-funding/flex-cognitive"].includes(path);
  }
  if (request.method === "POST") {
    return ["/api/media-funding/flex-cognitive", "/api/media-spend/sync", "/api/media-funding/assignments", "/api/media-funding/payment-methods", "/api/media-funding/providers"].includes(path);
  }
  if (request.method === "PATCH") return /^\/api\/media-funding\/providers\/[^/]+$/u.test(path);
  if (request.method === "DELETE") return /^\/api\/media-funding\/(?:providers|assignments)\/[^/]+$/u.test(path);
  return false;
}

export function financeOperatorCanAccess(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/monthly-review/")) return financeReviewAccess(request);
  if (request.method === "GET") {
    return ["/api/finance-book", "/api/session", "/api/dashboard", "/api/manual-bank-transactions", "/api/analytics", "/api/analytics/category-companies",
      "/api/transactions", "/api/transactions/export", "/api/transactions/lookup", "/api/transactions/summary", "/api/transactions/sync",
      "/api/management-report", "/api/documents", "/api/documents/config", "/api/documents/folders",
      "/api/amex/statements", "/api/amex/statements/accounts", "/api/invoice-payment-candidates"].includes(path)
      || /^\/api\/documents\/[^/]+(?:\/(?:file|candidates))?$/u.test(path)
      || /^\/api\/amex\/statements\/[^/]+(?:\/file)?$/u.test(path)
      || /^\/api\/expense-documents\/[^/]+$/u.test(path)
      || /^\/api\/invoices\/[^/]+\/(?:pdf|backup)$/u.test(path)
      || /^\/api\/invoices\/[^/]+\/payment-suggestions$/u.test(path);
  }
  if (request.method === "POST") {
    return ["/api/finance-book", "/api/manual-bank-transactions", "/api/sync", "/api/transactions/sync", "/api/transactions/slash-metadata-repair",
      "/api/transactions/auto-categorize", "/api/matches", "/api/invoices/auto-match-payments",
      "/api/wise/import-statement", "/api/holdings", "/api/fx/refresh", "/api/management-report/upload",
      "/api/documents/upload", "/api/documents/trash", "/api/documents/restore", "/api/amex/statements/upload",
      "/api/invoices", "/api/expenses", "/api/expense-documents/upload"].includes(path)
      || /^\/api\/transactions\/[^/]+\/(?:category|company|team|invoice-match)$/u.test(path)
      || /^\/api\/documents\/[^/]+\/(?:review|retry|match|candidates)$/u.test(path)
      || /^\/api\/amex\/statements\/[^/]+\/import$/u.test(path)
      || /^\/api\/expenses\/[^/]+\/match-payment$/u.test(path)
      || /^\/api\/invoices\/[^/]+\/replacement$/u.test(path);
  }
  if (request.method === "PATCH") return /^\/api\/manual-bank-transactions\/[^/]+$/u.test(path);
  if (request.method === "PUT") {
    return path === "/api/documents/config" || /^\/api\/(?:holdings|invoices)\/[^/]+$/u.test(path);
  }
  if (request.method === "DELETE") {
    return /^\/api\/(?:holdings|documents|manual-bank-transactions)\/[^/]+$/u.test(path)
      || /^\/api\/amex\/statements\/[^/]+$/u.test(path);
  }
  return false;
}

export function topUpReviewerCanAccess(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (request.method === "GET") return ["/api/session", "/api/top-ups", "/api/top-ups/summary", "/api/documents", "/api/documents/folders", "/api/documents/recheck"].includes(path)
    || /^\/api\/top-ups\/[^/]+(?:\/invoice)?$/u.test(path)
    || /^\/api\/documents\/[^/]+(?:\/(?:file|candidates))?$/u.test(path);
  if (request.method === "POST") return ["/api/documents/upload", "/api/documents/trash", "/api/documents/restore", "/api/documents/recheck"].includes(path)
    || /^\/api\/documents\/[^/]+\/(?:review|retry|match|candidates|purchase|references)$/u.test(path);
  return false;
}

export function financeReviewAccess(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (request.method === "GET") return ["/api/monthly-review/list", "/api/monthly-review/contacts", "/api/monthly-review/partner-balances"].includes(path);
  return request.method === "POST" && ["publish", "invite", "contacts", "retry-email"].some(action => path === "/api/monthly-review/" + action);
}

export function ownerReviewAccess(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (request.method === "GET") return ["/api/session", "/api/monthly-review/cash-flow", "/api/monthly-review/partner-balances", "/api/monthly-review/bank-balances", "/api/monthly-review/imported", "/api/monthly-review/list", "/api/monthly-review/report", "/api/monthly-review/transactions"].includes(path);
  return request.method === "POST" && path === "/api/monthly-review/decision";
}
