import type { DashboardSession } from "./types";
import { dashboardPageAllowed } from "./dashboardAccess";
import { canManageCollections } from "./collections";
import { ownerForLogin } from "./ownerReview";

export const principal = (name: string) => name.trim().toLowerCase().replace(/\s+/gu, " ");

export function inboxAudiences({ role, username }: DashboardSession): string[] {
  const owner = ownerForLogin(username);
  switch (role) {
    case "administrator": return ["admin", "finance", "documents", "purchase", "bank", "media", "author:" + principal(username),
      ...(canManageCollections(username, role) ? ["collections"] : [])];
    case "owner": return owner ? ["owner:" + owner] : [];
    case "finance-operator": return ["finance", "documents", "bank"];
    case "top-up-reviewer": return ["documents", "purchase"];
    case "transaction-reviewer": return ["bank"];
    case "media-spend-reviewer": return ["media"];
    default: return [];
  }
}

export type Notice = {
  id: string; title: string; description: string; status: string; submittedBy: string;
  company?: string; department: string; period?: string; submittedAt: number;
  startedAt: number; dueAt: number; href: string; read: boolean; closedAt?: number;
  kind: "action" | "info";
};
export type InboxPage = { topUps?:number; pending: number; unread: number; items: Notice[]; next: string | null; indexing: boolean };

export function permittedDestination(session: DashboardSession, href: string) {
  if (href.startsWith("/statements?")) return session.role === "administrator" && ["ali", "ali m", "alaa"].includes(principal(session.username));
  if (!href.startsWith("/?")) return false;
  const page = new URLSearchParams(href.slice(2)).get("page");
  return !!page && dashboardPageAllowed(session.role, page, session.username);
}
