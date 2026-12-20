import { statementAdapters } from "./statementActions";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { principal } from "../shared/notifications";
import { day, link, reconcile, timestamp, type Task } from "./notificationStore";

export function topUpActions(r: Doc<"topUpRequests">): Task[] {
  if (r.deletedAt) return [];
  const tasks: Task[] = [];
  const submittedAt = timestamp(r.createdAt, r._creationTime);
  const base = { audience: "admin", href: link("top-ups", { topUpRequest: r._id }),
    submittedAt, submittedBy: r.member, department: r.team, company: r.companyName };
  if (r.status === "pending" || r.status === "approved") {
    const pending = r.status === "pending";
    const startedAt = pending ? submittedAt : timestamp(r.events.find(e => e.action === "approve")?.at ?? r.updatedAt, submittedAt);
    const draft = !pending && ["needs_review", "failed", "uncertain"].includes(r.draftStatus);
    const urgent = r.priority === "Urgent";
    tasks.push({ ...base, key: r.status, startedAt, priority: urgent ? 0 : 1, dueAt: startedAt + (urgent ? day : 3 * day),
      title: "Top-up #" + r.number,
      status: pending ? "Pending approval" : draft ? "Approved · draft " + r.draftStatus.replace("_", " ") : "Approved · awaiting payment",
      description: (pending ? "Approve, adjust or reject " : draft ? "Review the Revolut draft for " : "Confirm payment of ") +
        r.amount + " " + r.currency + "." });
  }
  if (r.notificationError) tasks.push({ ...base, key: "delivery", title: "Top-up #" + r.number + " delivery",
    status: "Delivery failed", description: "Check the Telegram delivery and retry.", startedAt: timestamp(r.updatedAt, submittedAt) });
  return tasks;
}

export function documentActions(r: Doc<"financialDocuments">): Task[] {
  if (r.deletedAt) return [];
  if (r.referenceError) return [{ key: "references", audience: "purchase", title: r.fileName,
    status: "References need review", department: "Documents", period: r.month, company: r.extraction?.counterparty || r.entity,
    submittedBy: r.sender || r.source, submittedAt: timestamp(r.createdAt, r._creationTime),
    description: "Review the purchase references in this file.",
    href: link("documents", { documentKind: r.kind, documentFiles: "all", reviewDocument: r._id }) }];
  if (!["needs_review", "failed", "unmatched"].includes(r.status)) return [];
  const match = r.status === "unmatched";
  return [{ key: match ? "match" : "review", audience: r.purchaseReviewIds?.length ? "purchase" : "documents",
    href: link("documents", { documentKind: r.kind, documentFiles: "all", reviewDocument: r._id }),
    title: r.fileName, department: "Documents", company: r.extraction?.counterparty || r.entity, period: r.month,
    status: match ? "Awaiting match" : r.status === "failed" ? "Processing failed" : "Needs review",
    description: match ? "Check the bank payment match." : r.purchaseReviewIds?.length ?
      "Confirm whether these files describe the same purchase." : "Check the document details and confirm or retry.",
    submittedBy: r.sender || r.source, submittedAt: timestamp(r.createdAt, r._creationTime) }];
}

export function contractActions(r: Doc<"companyDocuments">): Task[] {
  return r.status !== "needs_review" ? [] : [{ key: "assign", audience: "admin", title: r.fileName,
    description: "Check the contract and assign a company.", department: "Contracts", status: "Needs assignment",
    submittedBy: r.sender || r.source, submittedAt: timestamp(r.createdAt, r._creationTime),
    href: link("contracts", { assignContract: r._id }) }];
}

export function amexActions(r: Doc<"amexStatementImports">): Task[] {
  return r.status !== "ready" && r.status !== "failed" ? [] : [{ key: "import", audience: "finance",
    title: r.fileName, description: "Review the Amex statement and confirm import.", department: "Banking",
    status: r.status === "failed" ? "Import failed" : "Ready to import", period: [r.periodStart, r.periodEnd].filter(Boolean).join(" – "),
    submittedBy: r.source, submittedAt: timestamp(r.createdAt, r._creationTime),
    href: link("banks", { bankView: "amex", amexStatement: r._id }) }];
}

export function reportActions(r: Doc<"receivableReports">): Task[] {
  const count = r.rows.length - r.accepted.length;
  return count <= 0 ? [] : [{ key: "review", audience: "author:" + principal(r.actor),
    title: "Weekly report", description: "Review and save the remaining rows (" + count + ").", department: "Receivables",
    period: r.week, status: "Draft", submittedBy: r.actor, submittedAt: timestamp(r.createdAt, r._creationTime),
    href: link("cash-flow-invoices", { receivablesView: "tracker", trackerView: "Needs review", trackerReport: r.key }) }];
}

export function deliveryActions(d: Doc<"receivableDeliveries">): Task[] {
  if (d.state !== "uncertain" && d.state !== "disabled") return [];
  return [{ audience: "admin", key: "delivery", department: "Receivables", title: "Check delivery to " + d.recipient,
    description: "Confirm whether the message arrived before retrying.", status: "Delivery " + d.state,
    submittedBy: "Receivables tracker", submittedAt: timestamp(d.createdAt, d._creationTime),
    href: link("cash-flow-invoices", { receivablesView: "tracker", trackerDelivery: d.key }) }];
}

export const adapters = {
  receivableDeliveries: deliveryActions,
  topUpRequests: topUpActions, financialDocuments: documentActions, companyDocuments: contractActions,
  amexStatementImports: amexActions, receivableReports: reportActions, ...statementAdapters
};
export type Source = keyof typeof adapters;

export async function project(ctx: MutationCtx, table: Source, id: string, row: Doc<Source> | null) {
  const adapter = adapters[table] as (row: Doc<Source>) => Task[];
  const tasks = row ? adapter(row) : [];
  let outcome = "Completed";
  if (!row || ("deletedAt" in row && row.deletedAt)) outcome = "Removed";
  else if ("draftStatus" in row) outcome = { approved: "Approved", rejected: "Rejected", paid: "Paid", pending: "Updated" }[row.status];
  else if ("state" in row) outcome = row.state === "pending" ? "Retry queued" : row.state === "ready" ? "Ready" : "Resolved";
  else if ("status" in row) outcome = row.status === "completed" ? "Completed" : row.status === "approved" ? "Approved" :
    row.status === "discarded" ? "Discarded" : row.status === "imported" ? "Imported" : row.status === "matched" ? "Matched" : row.status === "unmatched" ? "Reviewed" :
    row.status === "assigned" ? "Assigned" : row.status === "importing" ? "Import confirmed" : "Updated";
  await reconcile(ctx, table + ":" + id, tasks, outcome);
}
