import { defineTable } from "convex/server";
import { v } from "convex/values";

export const owner = v.union(v.literal("Amin"), v.literal("Sanjin"), v.literal("Ben"), v.literal("Ishan"));
export const addresses = v.object({ Amin: v.string(), Sanjin: v.string(), Ben: v.string(), Ishan: v.optional(v.string()) });
export const decisionState = v.union(v.literal("approved"), v.literal("changes"));
export const mailState = v.union(v.literal("queued"), v.literal("sending"), v.literal("sent"), v.literal("failed"), v.literal("unconfirmed"));
export const distributionReference = v.object({ asOf: v.string(), revision: v.number(), owed: v.number() });
export const mailReceipt = v.object({ messageId: v.string(), cc: v.array(v.string()) });
export const noticeAdmin = v.union(v.literal("Ali"), v.literal("Ali M"));

export const ownerReviewTables = {
  receivedCashFlowReports: defineTable({
    chatId: v.string(), jobId: v.string(), reportDate: v.string(), sentAt: v.string()
  }).index("by_chatId_jobId", ["chatId", "jobId"])
    .index("by_chatId_sentAt", ["chatId", "sentAt"]),
  ownerReviewContacts: defineTable({ addresses }),
  ownerReviewAdminNotices: defineTable({
    reviewId: v.id("ownerReviews"), owner, emailAttempt: v.number(), admin: noticeAdmin,
    state: mailState, attempt: v.number(), updatedAt: v.number(), error: v.string(), messageId: v.optional(v.number())
  }).index("by_review", ["reviewId"]),
  ownerReviews: defineTable({
    period: v.string(), revision: v.number(), importId: v.string(), current: v.boolean(),
    publishedAt: v.number(), publishedBy: v.string(),
    signOffSource: v.optional(v.literal("historical-confirmation")),
    reopenedFrom: v.optional(v.id("ownerReviews")),
    decisions: v.array(v.object({ owner, state: decisionState, comment: v.string(), at: v.number() })),
    mail: v.array(v.object({ owner, email: v.string(), state: mailState, attempt: v.number(), updatedAt: v.number(), error: v.string(),
      distribution: v.optional(distributionReference), receipt: v.optional(mailReceipt) }))
  }).index("by_period_revision", ["period", "revision"]).index("by_current_period", ["current", "period"])
};
