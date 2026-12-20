import { normalizeStatementActor, statementCompanies, type StatementPermission } from "../shared/statements";
import type { DashboardSession } from "../shared/types";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { canReadScope } from "./statementAccess";
import { timestamp, type Task } from "./notificationStore";

type Scope = { companyId?: string; financialAccountId?: string };
const prefix = "statement:";
function statementTask(row: Scope & { _id: string }, view: string, permission: StatementPermission, extra: Scope[] = []) {
  // Imports can cross account boundaries. Require every source scope, just as getImport does.
  const scopes = [...new Set([row, ...extra].map(r => JSON.stringify([r.companyId, r.financialAccountId])))].sort();
  return {
    audience: prefix + JSON.stringify([permission, ...scopes]), department: "Statements",
    company: statementCompanies.find(c => c.id === row.companyId)?.name,
    key: permission, priority: 4, href: "/statements?" + new URLSearchParams({ view, item: row._id })
  };
}

// Resolve live membership on every request, including reads of historical entries.
export async function statementAudiences(ctx: QueryCtx, session: DashboardSession) {
  if (session.role !== "administrator") return [];
  let actor;
  try { actor = normalizeStatementActor(session.username); } catch { return []; }
  const member = await ctx.db.query("statementMembers").withIndex("by_actor", q => q.eq("actor", actor)).unique();
  if (!member?.permissions?.includes("view")) return [];
  const groups = await ctx.db.query("financeNotificationCounts").withIndex("by_audience",
    q => q.gte("audience", prefix).lt("audience", "statement;")).collect();
  return groups.map(g => g.audience).filter(audience => {
    const [permission, ...scopes]: string[] = JSON.parse(audience.slice(prefix.length));
    return member.permissions!.includes(permission) && scopes.every(scope => {
      const [companyId, financialAccountId] = JSON.parse(scope);
      return canReadScope(member, { companyId, financialAccountId });
    });
  });
}

export const statementAdapters = {
  statementMerchants(r: Doc<"statementMerchants">): Task[] {
    if (r.status !== "suggested" || !r.suggestionJson) return [];
    return [{ ...statementTask(r, "contacts", "contacts"), title: r.name, status: "Suggested details",
      description: "Review the merchant sources and approve or discard the suggestion.",
      submittedBy: "Merchant research", submittedAt: r.researchedAt ?? r.createdAt }];
  },
  statementTransactions(r: Doc<"statementTransactions">): Task[] {
    if (r.deletedAt || r.hiddenAt || r.forgottenAt || r.doneAt || r.completedAt || r.status === "completed") return [];
    const edit = !r.companyId || (r.companyId === "lovemedo" && !r.financialAccountId) || r.reviewReasons.length > 0 || r.reviewState === "unresolved";
    return [{ ...statementTask(r, "transactions", edit ? "edit" : "complete"),
      href: "/statements?" + new URLSearchParams({ view: "transactions", from: r.date, to: r.date, search: r._id }),
      title: r.counterparty || r.description || "Statement transaction", department: "Statements", period: r.date,
      submittedBy: r.createdBy, submittedAt: timestamp(r.createdAt, r._creationTime),
      description: edit ? "Check the transaction details and resolve review flags." : "Check payment evidence and complete the transaction.",
      status: edit ? "Needs review" : r.status === "reconciled" ? "Reconciled" : "Pending completion" }];
  },
  statementDocuments(r: Doc<"statementDocuments">): Task[] {
    if (r.cancelledAt || !["failed", "needs_review"].includes(r.status)) return [];
    return [{ ...statementTask(r, "pending", "documents"), title: r.fileName,
      submittedBy: r.sender || r.origin, submittedAt: timestamp(r.createdAt, r._creationTime),
      status: r.status === "failed" ? "Processing failed" : "Needs review", description: "Check the statement document and confirm or retry." }];
  },
  statementImports(r: Doc<"statementImports">): Task[] {
    if (!["failed", "ready"].includes(r.status)) return [];
    return [{ ...statementTask(r, "imports", "import", r.rows), title: r.fileName,
      submittedBy: r.createdBy, submittedAt: timestamp(r.createdAt, r._creationTime),
      status: r.status === "failed" ? "Import failed" : "Ready to import", description: "Check the statement rows before importing." }];
  },
  statementInvoices(r: Doc<"statementInvoices">): Task[] {
    if (!["draft", "failed", "stale"].includes(r.state) || r.supersededBy) return [];
    return [{ ...statementTask(r, "invoices", "generate"), title: "Invoice " + r.number,
      submittedBy: r.actor, submittedAt: r.createdAt, status: r.state === "draft" ? "Draft" : r.state === "stale" ? "Out of date" : "Generation failed",
      description: "Review the invoice and finish generation." }];
  }
};
