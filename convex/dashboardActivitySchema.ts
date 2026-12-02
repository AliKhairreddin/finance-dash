import { defineTable } from "convex/server";
import { v } from "convex/values";

export const activityKind = v.union(v.literal("login"), v.literal("logout"), v.literal("view"), v.literal("action"));
export const eventFields = {
  kind: activityKind, detail: v.string(), status: v.optional(v.number())
};
export const activityTables = {
  dashboardEvents: defineTable({ ...eventFields, username: v.string(), eventId: v.string() })
    .index("by_username_eventId", ["username", "eventId"]),
  dashboardUsage: defineTable({
    day: v.number(), username: v.string(), minutes: v.number(), lastMinute: v.number(),
    viewMinute: v.number(), viewsThisMinute: v.number()
  }).index("by_day_username", ["day", "username"])
};
