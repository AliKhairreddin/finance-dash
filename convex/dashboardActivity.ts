import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { eventFields } from "./dashboardActivitySchema";
import { activityDayMs, activityRetentionDays } from "../shared/dashboardActivity";
import { isAliAdministratorName } from "../shared/dashboardAccess";

function authorize(token: string) {
  if (!process.env.CONVEX_SERVICE_TOKEN || token !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized");
}

export const record = mutation({
  args: {
    serviceToken: v.string(), username: v.string(),
    event: v.union(v.null(), v.object({ ...eventFields, eventId: v.string() }))
  },
  returns: v.null(),
  handler: async (ctx, { serviceToken, username, event }) => {
    authorize(serviceToken);
    if (isAliAdministratorName(username)) return null;
    if (event) {
      const previous = await ctx.db.query("dashboardEvents").withIndex("by_username_eventId",
        q => q.eq("username", username).eq("eventId", event.eventId)).unique();
      if (previous) return null;
    }
    if (!event || event.kind === "view") {
      const now = Date.now(), minute = Math.floor(now / 60_000), day = Math.floor(now / activityDayMs);
      const row = await ctx.db.query("dashboardUsage").withIndex("by_day_username", q => q.eq("day", day).eq("username", username)).unique();
      const views = row?.viewMinute === minute ? row.viewsThisMinute : 0;
      if (event && views >= 60) throw new ConvexError("Page visit limit reached");
      if (!row || row.lastMinute !== minute || event) {
        const values = { day, username, lastMinute: minute, viewMinute: minute, viewsThisMinute: views + (event ? 1 : 0),
          minutes: (row?.minutes ?? 0) + (row?.lastMinute === minute ? 0 : 1) };
        if (row) await ctx.db.patch(row._id, values);
        else await ctx.db.insert("dashboardUsage", values);
      }
    }
    if (event) await ctx.db.insert("dashboardEvents", { ...event, username });
    return null;
  }
});

const reportArgs = { serviceToken: v.string(), viewer: v.string(), fromDay: v.number(), toDay: v.number(), cursor: v.union(v.null(), v.string()) };
function authorizePeriod(token: string, viewer: string, fromDay: number, toDay: number) {
  authorize(token);
  if (!isAliAdministratorName(viewer)) throw new ConvexError("Access denied");
  if (![fromDay, toDay].every(Number.isSafeInteger) || fromDay > toDay || toDay - fromDay >= activityRetentionDays) {
    throw new ConvexError("Invalid activity period");
  }
}

export const report = query({
  args: reportArgs,
  returns: v.object({
    events: v.array(v.object({ ...eventFields, username: v.string(), at: v.number(), id: v.string() })),
    cursor: v.union(v.null(), v.string())
  }),
  handler: async (ctx, { serviceToken, viewer, fromDay, toDay, cursor }) => {
    authorizePeriod(serviceToken, viewer, fromDay, toDay);
    const events = await ctx.db.query("dashboardEvents").withIndex("by_creation_time",
      q => q.gte("_creationTime", fromDay * activityDayMs).lt("_creationTime", (toDay + 1) * activityDayMs))
      .order("desc").paginate({ cursor, numItems: 250 });
    return {
      events: events.page.map(({ _id, _creationTime, username, kind, detail, status }) => ({
        id: _id, at: _creationTime, username, kind, detail, status
      })), cursor: events.isDone ? null : events.continueCursor
    };
  }
});

export const usagePage = query({
  args: reportArgs,
  returns: v.object({
    usage: v.array(v.object({ username: v.string(), minutes: v.number(), lastActiveAt: v.number() })),
    cursor: v.union(v.null(), v.string())
  }),
  handler: async (ctx, { serviceToken, viewer, fromDay, toDay, cursor }) => {
    authorizePeriod(serviceToken, viewer, fromDay, toDay);
    const usage = await ctx.db.query("dashboardUsage").withIndex("by_day_username",
      q => q.gte("day", fromDay).lte("day", toDay)).paginate({ cursor, numItems: 1000 });
    return {
      usage: usage.page.map(({ username, minutes, lastMinute }) => ({ username, minutes, lastActiveAt: lastMinute * 60_000 })),
      cursor: usage.isDone ? null : usage.continueCursor
    };
  }
});

export const prune = internalMutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    const cutoffDay = Math.floor(Date.now() / activityDayMs) - activityRetentionDays + 1;
    const events = await ctx.db.query("dashboardEvents").withIndex("by_creation_time", q => q.lt("_creationTime", cutoffDay * activityDayMs)).take(500);
    const days = await ctx.db.query("dashboardUsage").withIndex("by_day_username", q => q.lt("day", cutoffDay)).take(500);
    for (const row of [...events, ...days]) await ctx.db.delete(row._id);
    if (events.length === 500 || days.length === 500) await ctx.scheduler.runAfter(0, internal.dashboardActivity.prune, {});
    return null;
  }
});
