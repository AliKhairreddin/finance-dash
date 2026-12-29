import { defineTable } from "convex/server";
import { v } from "convex/values";

export const noticeFields = {
  title: v.string(), description: v.string(), status: v.string(), submittedBy: v.string(),
  company: v.optional(v.string()), department: v.string(), period: v.optional(v.string()),
  submittedAt: v.number(), startedAt: v.number(), dueAt: v.number(), href: v.string(),
  closedAt: v.optional(v.number()), kind: v.union(v.literal("action"), v.literal("info"))
};
export const notificationTables = {
  financeNotifications: defineTable({
    ...noticeFields, audience: v.string(), scope: v.string(), key: v.string(), pending: v.boolean(),
    sort: v.string(), readers: v.array(v.string())
  }).index("by_scope", ["scope", "pending"])
    .index("by_top_up",["audience","pending","scope"])
    .index("by_pending", ["audience", "pending", "sort"])
    .index("by_period", ["audience", "pending", "period"])
    .index("by_audience", ["audience"]),
  financeNotificationCounts: defineTable({
    audience: v.string(), total: v.number(), pending: v.number()
  }).index("by_audience", ["audience"]),
  financeNotificationReads: defineTable({
    audience: v.string(), user: v.string(), count: v.number()
  }).index("by_user", ["user", "audience"]),
  financeNotificationBackfill: defineTable({ source: v.string(), cursor: v.union(v.string(), v.null()), done: v.boolean(), dirty: v.optional(v.boolean()) })
    .index("by_source", ["source"])
};
