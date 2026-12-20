import type { Doc } from "./_generated/dataModel";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { ManagementReportDashboard } from "../shared/managementReport";
import { canPublishPeriod, monthLabel, reviewSigners, type ReviewBalance, type Owner } from "../shared/ownerReview";
import { link, reconcile, timestamp, type Task } from "./notificationStore";

export function latestWorkbook(ctx: QueryCtx) {
  return ctx.db.query("managementReportImports").withIndex("by_status_reporting_through_imported_at",
    q => q.eq("status", "complete")).order("desc").first();
}

export function sameDistribution(a: ReviewBalance | undefined, b: ReviewBalance) {
  return !!a && a.asOf === b.asOf && a.revision === b.revision && a.owed === b.owed;
}

export function latestBalanceSnapshot(ctx: QueryCtx) {
  return ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
}

export function statementReference(snapshot: Doc<"partnerBalanceSnapshots"> | null, owner: Owner): ReviewBalance | undefined {
  const statement = snapshot?.partners.find(p => p.name === owner);
  if (snapshot && statement && Number.isFinite(statement.owed)) {
    return { asOf: snapshot.asOf, revision: snapshot.revisions?.[owner] ?? 1, owed: statement.owed };
  }
}

export function balancesChanged(review: Doc<"ownerReviews">, snapshot: Doc<"partnerBalanceSnapshots"> | null) {
  return review.mail.some(m => m.distribution && !sameDistribution(statementReference(snapshot, m.owner), m.distribution));
}

export async function syncMonthly(ctx: MutationCtx) {
  const [source, snapshot, reviews] = await Promise.all([
    latestWorkbook(ctx), latestBalanceSnapshot(ctx),
    ctx.db.query("ownerReviews").withIndex("by_current_period", q => q.eq("current", true)).collect()
  ]);
  const dashboard: ManagementReportDashboard | undefined = source?.dashboard;
  const tasks: Task[] = [];
  const outcomes = new Map<string, string>();
  const target = (period: string) => link("management", { managementPeriod: period, financeReview: "open" });
  if (dashboard && source) {
    for (const { period } of dashboard.trend) {
      const review = reviews.find(r => r.period === period);
      if (!canPublishPeriod(dashboard, period) || review?.importId === source.importId) continue;
      tasks.push({ key: "publish:" + period + ":" + source.importId, audience: "finance", priority: period === dashboard.metadata.asOf ? 0 : 1,
        title: "Finance review", department: "Finance", period: monthLabel(period),
        status: "Waiting Finance Review", description: "Review the numbers and publish for owner approval.",
        submittedBy: source.submittedBy || "Workbook import", submittedAt: timestamp(source.importedAt, source._creationTime),
        href: target(period) });
    }
  }
  for (const r of reviews) {
    outcomes.set("publish:" + r.period + ":" + r.importId, "Published");
    if (r.signOffSource) continue;
    const base = { period: monthLabel(r.period), department: "Finance", priority: 0,
      submittedAt: r.publishedAt, submittedBy: r.publishedBy, href: target(r.period) };
    const stale = balancesChanged(r, snapshot);
    const changes = r.decisions.find(d => d.state === "changes");
    const current = source?.importId === r.importId;
    const missing = reviewSigners({ invitedOwners: r.mail.map(m => m.owner) }).filter(o => !r.mail.some(m => m.owner === o));
    if (current && (changes || stale || missing.length)) {
      tasks.push({ ...base, audience: "finance", key: r._id + (changes ? ":changes" : stale ? ":balance" : ":invite"),
        title: changes ? "Revise financial report" : stale ? "Review updated distribution" : "Invite remaining owners",
        status: changes ? "Changes requested" : stale ? "Balance changed" : "Awaiting invitations",
        submittedBy: changes?.owner ?? r.publishedBy, submittedAt: changes?.at ?? r.publishedAt,
        description: changes ? "Review owner feedback and upload a corrected workbook." :
          stale ? "Check the new statement and republish the review." : "Send sign-off invitations to " + missing.join(", ") + "." });
    }
    for (const m of r.mail) {
      const key = r._id + ":" + m.owner;
      const decision = r.decisions.find(d => d.owner === m.owner);
      if (decision) {
        outcomes.set(key, decision.state === "approved" ? "Approved" : "Changes requested");
        continue;
      }
      if (m.distribution && (!current || !sameDistribution(statementReference(snapshot, m.owner), m.distribution))) continue;
      tasks.push({ ...base, key, audience: "owner:" + m.owner, status: "Awaiting approval",
        title: m.distribution ? "Report and balance sign-off" : "Management report review",
        description: "Review the submitted figures and approve or request changes.",
        href: link("owner", { review: r._id, ownerView: "sign-off" }) });
      if (!stale && (m.state === "failed" || m.state === "unconfirmed")) {
        tasks.push({ ...base, audience: "finance", key: key + ":delivery", submittedAt: m.updatedAt,
          title: "Check sign-off email", status: "Delivery " + m.state, description: "Confirm delivery or resend to " + m.owner + "." });
      }
    }
  }
  await reconcile(ctx, "monthly", tasks, row => outcomes.get(row.key) ??
    (row.audience.startsWith("owner:") || row.key.startsWith("publish:") ? "Superseded" : "Resolved"));
}
