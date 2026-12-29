import { statementAudiences } from "./statementActions";
import { bankDirectory, syncBank } from "./queueActions";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { inboxAudiences, permittedDestination, principal, type InboxPage } from "../shared/notifications";
import { noticeFields } from "./notificationSchema";
import { adapters, project, type Source } from "./actionSources";
import { syncMonthly } from "./monthlyActions";
import { trackerAuth } from "./receivablesCore";

const auth = { serviceToken: v.string(), username: v.string(), role: v.union(v.literal("administrator"),
  v.literal("finance-operator"), v.literal("owner"), v.literal("top-up-reviewer"),
  v.literal("media-spend-reviewer"), v.literal("transaction-reviewer")) };
const sources = Object.keys(adapters) as Source[];
const limit = 20;

export const list = query({
  args: { ...auth, history: v.boolean(), cursor: v.string(), section:v.optional(v.union(v.literal("review"),v.literal("top-ups"))) },
  returns: v.object({ topUps:v.optional(v.number()),pending: v.number(), unread: v.number(), indexing: v.boolean(), next: v.union(v.string(), v.null()),
    items: v.array(v.object({ ...noticeFields, id: v.string(), read: v.boolean() })) }),
  handler: async (ctx, args): Promise<InboxPage> => {
    trackerAuth(args.serviceToken);
    const { history, cursor } = args;
    const user = principal(args.username);
    const topRows=args.section&&args.role==="administrator" ? await ctx.db.query("financeNotifications").withIndex("by_top_up",q=>q.eq("audience","admin").eq("pending",true).gte("scope","topUpRequests:").lt("scope","topUpRequests;")).collect():[];
    const visibleTop=topRows.filter(r=>r.key==="pending"&&!r.readers.includes(user));
    const groups = await Promise.all([...inboxAudiences(args), ...await statementAudiences(ctx, args)].map(async audience => {
      const [counts, read, rows] = await Promise.all([
        ctx.db.query("financeNotificationCounts").withIndex("by_audience", q => q.eq("audience", audience)).unique(),
        ctx.db.query("financeNotificationReads").withIndex("by_user", q => q.eq("user", user).eq("audience", audience)).unique(),
        history ? ctx.db.query("financeNotifications").withIndex("by_audience", q =>
          q.eq("audience", audience).lt("_creationTime", cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER)).order("desc").take(limit + 1)
          : args.section==="top-ups"? (audience==="admin"?visibleTop.filter(r=>r.sort>cursor):[])
          : ctx.db.query("financeNotifications").withIndex("by_pending", q =>
            q.eq("audience", audience).eq("pending", true).gt("sort", cursor)).take(limit + 1 + (audience==="admin"?topRows.length:0))
      ]);
      const scoped=!!args.section&&!history&&audience==="admin";
      return { rows:scoped&&args.section==="review"?rows.filter(r=>!r.scope.startsWith("topUpRequests:")||r.key==="delivery"):rows, pending: (counts?.pending ?? 0)-(scoped?topRows.filter(r=>r.key!=="delivery").length:0), unread: (counts?.total ?? 0) - (read?.count ?? 0) };
    }));
    const rows = groups.flatMap(g => g.rows).filter(row => permittedDestination(args, row.href))
      .sort((a, b) => history ? b._creationTime - a._creationTime : a.sort < b.sort ? -1 : a.sort === b.sort ? 0 : 1);
    const last = rows[limit - 1];
    const progress = await ctx.db.query("financeNotificationBackfill").collect();
    return {
      indexing: !["monthly", ...sources, "bankTransactions", "media"].every(source => progress.some(p => p.source === source && p.done)),
      ...(args.section?{topUps:visibleTop.length}:{}), pending: groups.reduce((sum, g) => sum + g.pending, 0), unread: groups.reduce((sum, g) => sum + g.unread, 0),
      next: rows.length > limit ? history ? String(last._creationTime) : last.sort : null,
      items: rows.slice(0, limit).map(({ _id, _creationTime, audience, scope, key, sort, readers, pending, ...data }) =>
        ({ ...data, id: _id, read: readers.includes(user) }))
    };
  }
});

export const markRead = mutation({
  args: { ...auth, id: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    trackerAuth(args.serviceToken);
    const id = ctx.db.normalizeId("financeNotifications", args.id);
    const row = id && await ctx.db.get(id);
    if (!row || ![...inboxAudiences(args), ...await statementAudiences(ctx, args)].includes(row.audience) || !permittedDestination(args, row.href))
      throw new ConvexError("Notification unavailable");
    const user = principal(args.username);
    if (row.readers.includes(user)) return null;
    const counts = await ctx.db.query("financeNotificationReads").withIndex("by_user", q =>
      q.eq("user", user).eq("audience", row.audience)).unique();
    await ctx.db.patch(row._id, { readers: [...row.readers, user] });
    if (counts) await ctx.db.patch(counts._id, { count: counts.count + 1 });
    else await ctx.db.insert("financeNotificationReads", { user, audience: row.audience, count: 1 });
    return null;
  }
});

export const markBatch = mutation({
  args: { ...auth, ids: v.array(v.string()), requests:v.optional(v.boolean()) }, returns: v.null(),
  handler: async (ctx, args) => {
    trackerAuth(args.serviceToken);
    if(args.ids.length>25)throw new ConvexError("Select up to 25 at a time.");
    const audiences=[...inboxAudiences(args), ...await statementAudiences(ctx, args)];
    for(const raw of new Set(args.ids)){
    if(args.requests&&args.role!=="administrator")throw new ConvexError("Administrator required");
    const id = args.requests ? (await ctx.db.query("financeNotifications").withIndex("by_scope",q=>q.eq("scope","topUpRequests:"+raw).eq("pending",true)).collect()).find(r=>r.key==="pending")?._id : ctx.db.normalizeId("financeNotifications", raw);
    if(args.requests&&!id)continue;
    const row = id && await ctx.db.get(id);
    if (!row || !audiences.includes(row.audience) || !permittedDestination(args, row.href))
      throw new ConvexError("Notification unavailable");
    const user = principal(args.username);
    if (row.readers.includes(user)) continue;
    const counts = await ctx.db.query("financeNotificationReads").withIndex("by_user", q =>
      q.eq("user", user).eq("audience", row.audience)).unique();
    await ctx.db.patch(row._id, { readers: [...row.readers, user] });
    if (counts) await ctx.db.patch(counts._id, { count: counts.count + 1 });
    else await ctx.db.insert("financeNotificationReads", { user, audience: row.audience, count: 1 });
    }
    return null;
  }
});

// One page per transaction. The cron also resumes a failed continuation.
export const backfill = internalMutation({
  args: {}, returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const progress = await ctx.db.query("financeNotificationBackfill").collect();
    const source = ["monthly" as const, ...sources, "bankTransactions" as const].find(name => !progress.some(p => p.source === name && p.done));
    if (!source) return null;
    const old = progress.find(p => p.source === source);
    let cursor = null;
    if (source === "monthly") await syncMonthly(ctx);
    else if (source === "bankTransactions") {
      const directory = await bankDirectory(ctx);
      const result = await ctx.db.query(source).order("desc").paginate({ cursor: old?.cursor ?? null, numItems: 250, maximumBytesRead: 3_000_000 });
      for (const row of result.page) await syncBank(ctx, directory, row._id, row, true);
      if (!result.isDone) cursor = result.continueCursor;
    } else {
      const result = await ctx.db.query(source).paginate({ cursor: old?.cursor ?? null, numItems: 64, maximumBytesRead: 3_000_000 });
      for (const row of result.page) await project(ctx, source, row._id, row);
      if (!result.isDone) cursor = result.continueCursor;
    }
    const state = { source, cursor, done: cursor === null };
    if (old) await ctx.db.replace(old._id, state);
    else await ctx.db.insert("financeNotificationBackfill", state);
    await ctx.scheduler.runAfter(250, internal.notifications.backfill, {});
    return null;
  }
});
