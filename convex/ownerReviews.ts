import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { addresses, decisionState, distributionReference, mailReceipt, owner } from "./ownerReviewSchema";
import { canPublishPeriod, ownerReport, owners, ownerTransaction, type Owner, type ReviewBalance } from "../shared/ownerReview";
import { recordReviewedBalance } from "./partnerBalances";
import type { ManagementReportDashboard } from "../shared/managementReport";
import type { Doc, Id } from "./_generated/dataModel";

import type { MutationCtx, QueryCtx } from "./_generated/server";

const service = { serviceToken: v.string() };
const reviewId = v.id("ownerReviews");
const readTarget = v.union(reviewId, v.object({ importId: v.string(), period: v.string() }));
const attemptArgs = { id: reviewId, owner, attempt: v.number() };
const pageArgs = { cursor: v.union(v.string(), v.null()) };

function authorize(token: string) {
  if (!process.env.CONVEX_SERVICE_TOKEN || token !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized");
}

function summary(row: Doc<"ownerReviews">, finance: boolean, viewer?: Owner) {
  const { _id: id, period, revision, importId, current, publishedAt, decisions } = row;
  const balances = row.mail.flatMap(m => m.distribution && (finance || m.owner === viewer) ? [[m.owner, m.distribution]] : []);
  return { id, period, revision, importId, current, publishedAt, decisions, invitedOwners: row.mail.map(m => m.owner),
    ...(balances.length && { combinedBalances: Object.fromEntries(balances) }),
    ...(row.signOffSource ? { priorConfirmation: { by: row.publishedBy, at: publishedAt } } : {}),
    ...(finance ? { mail: row.mail.map(({ owner, state, error }) => ({ owner, state, error })) } : {}) };
}

export const list = query({
  args: { ...service, ...pageArgs, finance: v.boolean(), viewer: v.optional(owner) }, returns: v.any(),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const result = await ctx.db.query("ownerReviews").withIndex("by_period_revision").order("desc")
      .paginate({ cursor: args.cursor, numItems: 40 });
    const snapshot = args.finance && result.page.some(row => row.current && row.mail.some(m => m.distribution))
      ? await latestBalanceSnapshot(ctx) : null;
    return { rows: result.page.map(row => ({ ...summary(row, args.finance, args.viewer),
      ...(snapshot && row.current && balancesChanged(row, snapshot) && { balanceUpdateAvailable: true })
    })), next: result.isDone ? null : result.continueCursor };
  }
});

export const recordCashFlowDeliveries = mutation({
  args: { ...service, jobId: v.string(), reportDate: v.string(), deliveries: v.array(v.object({ chatId: v.string(), sentAt: v.string() })) },
  returns: v.null(),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    for (const { chatId, sentAt } of args.deliveries) {
      const existing = await ctx.db.query("receivedCashFlowReports").withIndex("by_chatId_jobId",
        q => q.eq("chatId", chatId).eq("jobId", args.jobId)).unique();
      if (!existing) await ctx.db.insert("receivedCashFlowReports", { chatId, sentAt, jobId: args.jobId, reportDate: args.reportDate });
    }
    return null;
  }
});

export const receivedCashFlow = query({
  args: { ...service, ...pageArgs, chatId: v.string() },
  returns: v.object({ rows: v.array(v.object({ id: v.string(), reportDate: v.string(), sentAt: v.string() })), next: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const result = await ctx.db.query("receivedCashFlowReports").withIndex("by_chatId_sentAt",
      q => q.eq("chatId", args.chatId)).order("desc").paginate({ cursor: args.cursor, numItems: 40 });
    return { rows: result.page.map(({ jobId: id, reportDate, sentAt }) => ({ id, reportDate, sentAt })),
      next: result.isDone ? null : result.continueCursor };
  }
});

export const contacts = query({
  args: service, returns: v.union(addresses, v.null()), handler: async (ctx, args) => {
    authorize(args.serviceToken);
    return (await ctx.db.query("ownerReviewContacts").unique())?.addresses ?? null;
  }
});

export const saveContacts = mutation({
  args: { ...service, addresses: v.object({
    Amin: v.optional(v.string()), Sanjin: v.optional(v.string()), Ben: v.optional(v.string()), Ishan: v.optional(v.string())
  }) }, returns: v.null(), handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const old = await ctx.db.query("ownerReviewContacts").unique();
    const next = { Amin: "", Sanjin: "", Ben: "", ...old?.addresses, ...args.addresses };
    for (const owner of owners) {
      const email = next[owner]?.trim().toLowerCase();
      if (owner === "Ishan" && !email) {
        delete next.Ishan;
        continue;
      }
      if (!email || email.length > 254 || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)) throw new ConvexError("Enter a valid email address for " + owner);
      next[owner] = email;
    }
    const emails = Object.values(next);
    if (new Set(emails).size !== emails.length) throw new ConvexError("Use a separate email address for each owner");
    if (old) await ctx.db.patch(old._id, { addresses: next });
    else await ctx.db.insert("ownerReviewContacts", { addresses: next });
    return null;
  }
});

function recipientEmail(contacts: Doc<"ownerReviewContacts"> | null, owner: Owner) {
  const email = contacts?.addresses[owner];
  if (!email) throw new ConvexError("Save an email address for " + owner + " before sending.");
  return email;
}

function latestWorkbook(ctx: QueryCtx) {
  return ctx.db.query("managementReportImports").withIndex("by_status_reporting_through_imported_at",
    q => q.eq("status", "complete")).order("desc").first();
}

export const imported = query({
  args: service, returns: v.object({ importId: v.string(), periods: v.array(v.string()) }),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const source = await latestWorkbook(ctx);
    const dashboard: ManagementReportDashboard | undefined = source?.dashboard;
    return { importId: source?.importId ?? "", periods: dashboard?.trend
      .map(point => point.period).filter(period => canPublishPeriod(dashboard, period)) ?? [] };
  }
});

async function readableMonth(ctx: QueryCtx, id: Id<"ownerReviews"> | { importId: string; period: string }) {
  if (typeof id !== "string") {
    const source = await latestWorkbook(ctx);
    if (!source?.dashboard || source.importId !== id.importId || !canPublishPeriod(source.dashboard, id.period)) {
      throw new ConvexError("This imported month is unavailable. Reload the dashboard.");
    }
    return { review: null, source, period: id.period };
  }
  const review = await ctx.db.get(id);
  if (!review) throw new ConvexError("Published month not found");
  const source = await ctx.db.query("managementReportImports").withIndex("by_import_id", q => q.eq("importId", review.importId)).unique();
  if (!source?.dashboard || source.status !== "complete") throw new ConvexError("Published workbook unavailable");
  return { review, source, period: review.period };
}

async function queueInvitations(ctx: MutationCtx, id: Id<"ownerReviews">, recipients: Owner[]) {
  if (!recipients.length) throw new ConvexError("Select at least one partner.");
  const review = await ctx.db.get(id);
  if (!review?.current) throw new ConvexError("Open the current report version before inviting partners.");
  const { mail } = review;
  const added = owners.filter(name => recipients.includes(name) && !mail.some(item => item.owner === name));
  if (!added.length) return added;
  const contacts = await ctx.db.query("ownerReviewContacts").unique();
  const updatedAt = Date.now();
  const latest = await latestWorkbook(ctx);
  if (mail.some(m => m.distribution) && latest?.importId !== review.importId) {
    throw new ConvexError("Publish the latest Management workbook before inviting partners.");
  }
  const snapshot = latest?.reportingThrough === review.period && latest.importId === review.importId ? await latestBalanceSnapshot(ctx) : null;
  const invitations = added.map(owner => {
    const distribution = statementReference(snapshot, owner);
    return { owner, email: recipientEmail(contacts, owner), state: "queued" as const, attempt: 1, updatedAt, error: "",
      ...(distribution && { distribution }) };
  });
  await ctx.db.patch(id, { mail: [...mail, ...invitations] });
  for (const owner of added) await ctx.scheduler.runAfter(0, internal.ownerReviewMail.deliver, { id, owner, attempt: 1 });
  return added;
}

export const invite = mutation({
  args: { ...service, id: reviewId, recipients: v.array(owner) }, returns: v.array(owner),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const review = await ctx.db.get(args.id);
    if (!review?.current) throw new ConvexError("Open the current report version before inviting partners.");
    if (review.signOffSource) throw new ConvexError("This report was already signed off.");
    return await queueInvitations(ctx, review._id, args.recipients);
  }
});

export const publish = mutation({
  args: { ...service, importId: v.string(), period: v.string(), actor: v.string(), expectedRevision: v.number(), recipients: v.array(owner) },
  returns: reviewId, handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const latest = await latestWorkbook(ctx);
    if (!latest?.dashboard || latest.importId !== args.importId) throw new ConvexError("The workbook changed. Reload Management Report before publishing.");
    if (!canPublishPeriod(latest.dashboard, args.period)) throw new ConvexError("This month needs a validated report with revenue, gross profit and net profit.");
    const previous = await ctx.db.query("ownerReviews").withIndex("by_current_period", q => q.eq("current", true).eq("period", args.period)).unique();
    if (previous?.importId === latest.importId) {
      if (!args.recipients.length) throw new ConvexError("Select at least one partner.");
      if (previous.revision === args.expectedRevision + 1 && args.recipients.every(owner => previous.mail.some(m => m.owner === owner))) return previous._id;
      if (previous.revision !== args.expectedRevision) throw new ConvexError("A newer review was published. Reload before continuing.");
      if (!balancesChanged(previous, await latestBalanceSnapshot(ctx))) {
        if (!previous.signOffSource) await queueInvitations(ctx, previous._id, args.recipients);
        return previous._id;
      }
    }
    if ((previous?.revision ?? 0) !== args.expectedRevision) throw new ConvexError("A newer review was published. Reload before continuing.");
    if (previous) await ctx.db.patch(previous._id, { current: false });
    const publishedAt = Date.now();
    const id = await ctx.db.insert("ownerReviews", {
      period: args.period, revision: args.expectedRevision + 1, importId: latest.importId,
      current: true, publishedAt, publishedBy: args.actor, decisions: [], mail: []
    });
    await queueInvitations(ctx, id, args.recipients);
    return id;
  }
});

function sameDistribution(a: ReviewBalance | undefined, b: ReviewBalance) {
  return !!a && a.asOf === b.asOf && a.revision === b.revision && a.owed === b.owed;
}

function latestBalanceSnapshot(ctx: QueryCtx) {
  return ctx.db.query("partnerBalanceSnapshots").withIndex("by_asOf").order("desc").first();
}

function statementReference(snapshot: Doc<"partnerBalanceSnapshots"> | null, owner: Owner): ReviewBalance | undefined {
  const statement = snapshot?.partners.find(p => p.name === owner);
  if (snapshot && statement && Number.isFinite(statement.owed)) {
    return { asOf: snapshot.asOf, revision: snapshot.revisions?.[owner] ?? 1, owed: statement.owed };
  }
}

function balancesChanged(review: Doc<"ownerReviews">, snapshot: Doc<"partnerBalanceSnapshots"> | null) {
  return review.mail.some(m => m.distribution && !sameDistribution(statementReference(snapshot, m.owner), m.distribution));
}

export const reopenLatestForAmin = internalMutation({
  args: { previousId: reviewId, distribution: distributionReference }, returns: reviewId,
  handler: async (ctx, { previousId, distribution }) => {
    const previous = await ctx.db.get(previousId);
    const source = await latestWorkbook(ctx);
    if (!previous?.signOffSource || !source?.dashboard || source.importId !== previous.importId ||
      source.reportingThrough !== previous.period || !canPublishPeriod(source.dashboard, previous.period)) {
      throw new ConvexError("The selected review must be the historical sign-off for the latest validated reporting close.");
    }
    const current = await ctx.db.query("ownerReviews").withIndex("by_current_period", q =>
      q.eq("current", true).eq("period", previous.period)).unique();
    if (current?.reopenedFrom === previousId && sameDistribution(current.mail.find(m => m.owner === "Amin")?.distribution, distribution)) return current._id;
    if (current?._id !== previousId) throw new ConvexError("The selected review has already been superseded.");
    if (!sameDistribution(statementReference(await latestBalanceSnapshot(ctx), "Amin"), distribution)) {
      throw new ConvexError("The latest Distribution statement differs from the selected balance.");
    }
    await ctx.db.patch(previousId, { current: false });
    const id = await ctx.db.insert("ownerReviews", {
      period: previous.period, revision: previous.revision + 1, importId: previous.importId, current: true,
      publishedAt: Date.now(), publishedBy: "Finance", decisions: [], mail: [], reopenedFrom: previousId
    });
    await queueInvitations(ctx, id, ["Amin"]);
    return id;
  }
});

export const recordConfirmedMonthsThroughOctober2026 = internalMutation({
  args: {}, returns: v.number(),
  handler: async ctx => {
    const source = await latestWorkbook(ctx);
    const confirmedImport = "management-c4de092aded41763e3d2d34d";
    if (source?.importId !== confirmedImport || !source.dashboard || source.reportingThrough !== "2026-10-31") {
      throw new ConvexError("The current workbook differs from the confirmed October snapshot.");
    }
    const recordedAt = Date.now();
    let inserted = 0;
    for (let month = 1; month <= 10; month++) {
      const period = new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10);
      if (!canPublishPeriod(source.dashboard, period)) throw new ConvexError("Missing confirmed figures for " + period);
      const existing = await ctx.db.query("ownerReviews").withIndex("by_period_revision", q => q.eq("period", period)).order("desc").first();
      if (existing) {
        if (existing.current && existing.importId === confirmedImport && existing.signOffSource === "historical-confirmation") continue;
        throw new ConvexError("A review already exists for " + period);
      }
      await ctx.db.insert("ownerReviews", {
        period, revision: 1, importId: confirmedImport, current: true, publishedAt: recordedAt,
        publishedBy: "Ali", signOffSource: "historical-confirmation", decisions: [], mail: []
      });
      inserted++;
    }
    return inserted;
  }
});

export const report = query({
  args: { ...service, id: readTarget, owner }, returns: v.any(), handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const { review, source, period } = await readableMonth(ctx, args.id);
    return { review: review ? summary(review, false, args.owner) : null, report: ownerReport(source.dashboard, period, args.owner) };
  }
});

export const transactions = query({
  args: { ...service, id: readTarget, ...pageArgs }, returns: v.any(), handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const { source, period } = await readableMonth(ctx, args.id);
    const result = await ctx.db.query("managementReportBankEntries").withIndex("by_import_date", q =>
      q.eq("importId", source.importId).gte("date", period.slice(0, 7) + "-01").lte("date", period)).order("desc")
      .paginate({ cursor: args.cursor, numItems: 150 });
    return { rows: result.page.map(entry => ownerTransaction(entry.payload)), next: result.isDone ? null : result.continueCursor };
  }
});

export const decide = mutation({
  args: { ...service, id: reviewId, owner, state: decisionState, comment: v.string(),
    expectedBalance: v.optional(v.object({ asOf: v.string(), revision: v.number() })) }, returns: v.null(),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const row = await ctx.db.get(args.id);
    if (!row?.current) throw new ConvexError("Finance published a newer version. Open the current version to sign off.");
    if (row.signOffSource) throw new ConvexError("This version was already signed off.");
    const invitation = row.mail.find(m => m.owner === args.owner);
    if (!invitation) throw new ConvexError("Finance has not invited you to sign off on this version yet.");
    const balance = invitation.distribution;
    if (balance && args.state === "approved" &&
      (args.expectedBalance?.asOf !== balance.asOf || args.expectedBalance.revision !== balance.revision)) {
      throw new ConvexError("Review the linked Distribution statement before approving.");
    }
    const comment = args.comment.trim();
    if (comment.length > 2000 || (args.state === "changes" && !comment)) throw new ConvexError("Describe the requested changes in 1 to 2,000 characters.");
    const existing = row.decisions.find(d => d.owner === args.owner);
    if (existing?.state === args.state && existing.comment === comment) return null;
    if (existing) throw new ConvexError("Your decision has already been recorded for this version.");
    const at = Date.now();
    if (balance) {
      const source = await latestWorkbook(ctx);
      if (source?.importId !== row.importId || !sameDistribution(statementReference(await latestBalanceSnapshot(ctx), args.owner), balance)) {
        throw new ConvexError("The Management report or Distribution statement changed. Finance must publish a current review.");
      }
      if (args.state === "approved") await recordReviewedBalance(ctx, {
        reviewId: row._id, login: args.owner, partner: args.owner, asOf: balance.asOf, revision: balance.revision, signedAt: at
      });
    }
    await ctx.db.patch(row._id, { decisions: [...row.decisions, { owner: args.owner, state: args.state, comment, at }] });
    return null;
  }
});

export const retryEmail = mutation({
  args: { ...service, id: reviewId, owner }, returns: v.null(), handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const row = await ctx.db.get(args.id);
    if (!row?.current) throw new ConvexError("Open the current version.");
    const item = row.mail.find(m => m.owner === args.owner);
    if (!item || (item.state !== "failed" && item.state !== "unconfirmed")) return null;
    const contacts = await ctx.db.query("ownerReviewContacts").unique();
    const email = recipientEmail(contacts, args.owner);
    const attempt = item.attempt + 1;
    await ctx.db.patch(row._id, { mail: row.mail.map(m => m.owner === args.owner ? { ...m, state: "queued", error: "", attempt, updatedAt: Date.now(), email } : m) });
    await ctx.scheduler.runAfter(0, internal.ownerReviewMail.deliver, { id: row._id, owner: args.owner, attempt });
    return null;
  }
});

export const claimMail = internalMutation({
  args: attemptArgs, returns: v.union(v.null(), v.object({ email: v.string(), period: v.string(), revision: v.number(), distribution: v.optional(distributionReference) })),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    const item = row?.mail.find(m => m.owner === args.owner);
    if (!row?.current || item?.attempt !== args.attempt || item.state !== "queued") return null;
    const distribution = item.distribution;
    if (distribution && ((await latestWorkbook(ctx))?.importId !== row.importId ||
      !sameDistribution(statementReference(await latestBalanceSnapshot(ctx), args.owner), distribution))) {
      await ctx.db.patch(row._id, { mail: row.mail.map(m => m.owner === args.owner
        ? { ...m, state: "failed", updatedAt: Date.now(), error: "The report or Distribution statement changed. Publish the current figures before sending." } : m) });
      return null;
    }
    await ctx.db.patch(row._id, { mail: row.mail.map(m => m.owner === args.owner ? { ...m, state: "sending", updatedAt: Date.now() } : m) });
    await ctx.scheduler.runAfter(120000, internal.ownerReviews.finishMail, { ...args, state: "unconfirmed", error: "Delivery was not confirmed. Check with the owner before resending." });
    return { email: item.email, period: row.period, revision: row.revision, ...(distribution && { distribution }) };
  }
});

export const finishMail = internalMutation({
  args: { ...attemptArgs, state: v.union(v.literal("sent"), v.literal("failed"), v.literal("unconfirmed")), error: v.string(), receipt: v.optional(mailReceipt) },
  returns: v.null(), handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row?.mail.some(m => m.owner === args.owner && m.attempt === args.attempt && m.state === "sending")) return null;
    await ctx.db.patch(row._id, { mail: row.mail.map(m =>
      m.owner === args.owner && m.attempt === args.attempt && m.state === "sending"
        ? { ...m, state: args.state, updatedAt: Date.now(), error: args.error, ...(args.receipt && { receipt: args.receipt }) } : m) });
    if (args.state === "sent" && args.receipt) {
      for (const admin of ["Ali", "Ali M"] as const) {
        const id = await ctx.db.insert("ownerReviewAdminNotices", { reviewId: row._id, owner: args.owner, emailAttempt: args.attempt,
          admin, state: "queued", attempt: 1, updatedAt: Date.now(), error: "" });
        await ctx.scheduler.runAfter(0, internal.ownerReviewMail.notifyAdmin, { id, attempt: 1 });
      }
    }
    return null;
  }
});
