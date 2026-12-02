import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { noticeAdmin, owner } from "./ownerReviewSchema";

export const deliver = internalAction({
  args: { id: v.id("ownerReviews"), owner, attempt: v.number() }, returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.runMutation(internal.ownerReviews.claimMail, args);
    if (!job) return null;
    let state: "sent" | "failed" | "unconfirmed" = "failed";
    let error = "Email processor is not configured.";
    let receipt: { messageId: string; cc: string[] } | undefined;
    const base = process.env.DOCUMENT_PROCESSOR_URL;
    const token = process.env.CONVEX_SERVICE_TOKEN;
    if (base && token) {
      try {
        const response = await fetch(new URL("/api/internal/owner-review/email", base), {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ ...job, id: args.id, owner: args.owner }), signal: AbortSignal.timeout(45000)
        });
        const result = await response.json().catch(() => null);
        if (response.ok && result?.accepted === true && typeof result.messageId === "string" && result.messageId &&
          Array.isArray(result.cc) && result.cc.every((address: unknown) => typeof address === "string")) {
          state = "sent";
          receipt = { messageId: result.messageId, cc: result.cc };
          error = "";
        } else {
          state = response.ok || response.status === 502 ? "unconfirmed" : "failed";
          error = result?.message?.slice(0, 160) || "Email acceptance could not be confirmed.";
        }
      } catch {
        state = "unconfirmed";
        error = "Delivery was not confirmed. Check with the owner before resending.";
      }
    }
    await ctx.runMutation(internal.ownerReviews.finishMail, { ...args, state, error, ...(receipt && { receipt }) });
    return null;
  }
});

const noticeAttempt = { id: v.id("ownerReviewAdminNotices"), attempt: v.number() };

export const claimNotice = internalMutation({
  args: noticeAttempt, handler: async (ctx, args) => {
    const notice = await ctx.db.get(args.id);
    if (!notice || notice.state !== "queued" || notice.attempt !== args.attempt) return null;
    const review = await ctx.db.get(notice.reviewId);
    const mail = review?.mail.find(m => m.owner === notice.owner && m.attempt === notice.emailAttempt);
    if (!review || mail?.state !== "sent" || !mail.receipt) throw new Error("Missing accepted sign-off email.");
    await ctx.db.patch(notice._id, { state: "sending", updatedAt: Date.now() });
    await ctx.scheduler.runAfter(120000, internal.ownerReviewMail.finishNotice,
      { ...args, state: "unconfirmed", error: "Private Telegram delivery could not be confirmed." });
    return { admin: notice.admin, owner: notice.owner, period: review.period, revision: review.revision,
      ...(mail.distribution && { distributionAsOf: mail.distribution.asOf }) };
  },
  returns: v.union(v.null(), v.object({ admin: noticeAdmin, owner, period: v.string(), revision: v.number(), distributionAsOf: v.optional(v.string()) }))
});

export const finishNotice = internalMutation({
  args: { ...noticeAttempt, state: v.union(v.literal("sent"), v.literal("failed"), v.literal("unconfirmed")), error: v.string(),
    messageId: v.optional(v.number()), retryAfterSeconds: v.optional(v.number()) }, returns: v.null(),
  handler: async (ctx, args) => {
    const notice = await ctx.db.get(args.id);
    if (notice?.state !== "sending" || notice.attempt !== args.attempt) return null;
    if (args.state === "failed" && args.retryAfterSeconds !== undefined && args.attempt < 3) {
      const attempt = args.attempt + 1;
      await ctx.db.patch(notice._id, { state: "queued", attempt, error: args.error, updatedAt: Date.now() });
      await ctx.scheduler.runAfter(Math.max(1, args.retryAfterSeconds) * 1000, internal.ownerReviewMail.notifyAdmin, { id: notice._id, attempt });
    } else {
      await ctx.db.patch(notice._id, { state: args.state, updatedAt: Date.now(), error: args.error,
        ...(args.messageId !== undefined && { messageId: args.messageId }) });
    }
    return null;
  }
});

export const retryNotice = internalMutation({
  args: noticeAttempt, returns: v.boolean(), handler: async (ctx, args) => {
    const notice = await ctx.db.get(args.id);
    if (notice?.attempt !== args.attempt || (notice.state !== "failed" && notice.state !== "unconfirmed")) return false;
    const attempt = notice.attempt + 1;
    await ctx.db.patch(notice._id, { attempt, state: "queued", updatedAt: Date.now(), error: "" });
    await ctx.scheduler.runAfter(0, internal.ownerReviewMail.notifyAdmin, { id: notice._id, attempt });
    return true;
  }
});

export const notifyAdmin = internalAction({
  args: noticeAttempt, returns: v.null(),
  handler: async (ctx, args) => {
    const job = await ctx.runMutation(internal.ownerReviewMail.claimNotice, args);
    if (!job) return null;
    let state: "failed" | "unconfirmed" | "sent" = "failed";
    let error = "Telegram processor is not configured.";
    let messageId: number | undefined;
    let retryAfterSeconds: number | undefined;
    const base = process.env.DOCUMENT_PROCESSOR_URL;
    const token = process.env.CONVEX_SERVICE_TOKEN;
    if (base && token) {
      try {
        const response = await fetch(new URL("/api/internal/owner-review/admin-notice", base), {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify(job), signal: AbortSignal.timeout(45000)
        });
        const result = await response.json().catch(() => null);
        if (response.ok && Number.isSafeInteger(result?.messageId) && result.messageId > 0) {
          state = "sent"; messageId = result.messageId; error = "";
        } else {
          state = response.ok || response.status === 502 ? "unconfirmed" : "failed";
          error = result?.message?.slice(0, 160) || "Telegram delivery could not be confirmed.";
          if (response.status === 429) retryAfterSeconds = Number.isSafeInteger(result?.retryAfterSeconds) ? result.retryAfterSeconds : 60;
        }
      } catch {
        state = "unconfirmed"; error = "Telegram delivery could not be confirmed.";
      }
    }
    await ctx.runMutation(internal.ownerReviewMail.finishNotice, { ...args, state, error,
      ...(messageId !== undefined && { messageId }), ...(retryAfterSeconds !== undefined && { retryAfterSeconds }) });
    return null;
  }
});

export const deliveryStatus = internalQuery({
  args: { id: v.id("ownerReviews") }, returns: v.any(), handler: async (ctx, { id }) => {
    const review = await ctx.db.get(id);
    if (!review) return null;
    const telegram = await ctx.db.query("ownerReviewAdminNotices").withIndex("by_review", q => q.eq("reviewId", id)).take(8);
    return { period: review.period, revision: review.revision, mail: review.mail, telegram };
  }
});
