import { invalidateMediaActions } from "./notificationStore";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { mediaSpendContiguousCoverage, mediaSpendSyncLeaseMs } from "../shared/mediaSpend";
import type { Doc } from "./_generated/dataModel";

const source = v.literal("lemonmax");
const syncStatus = v.union(v.literal("running"), v.literal("healthy"), v.literal("failed"));

const mediaSpendRow = v.object({
  key: v.string(),
  source,
  workspace: v.number(),
  date: v.string(),
  platform: v.string(),
  businessManagerId: v.string(),
  businessManagerName: v.optional(v.string()),
  accountId: v.string(),
  accountName: v.optional(v.string()),
  agencyId: v.optional(v.number()),
  agencyName: v.optional(v.string()),
  reportedPaymentMethod: v.optional(v.union(v.string(), v.null())),
  spend: v.number(),
  currency: v.string(),
  syncedAt: v.string()
});

const publicSyncState = v.object({
  status: syncStatus,
  lastAttemptAt: v.string(),
  lastSuccessAt: v.optional(v.string()),
  coveredFrom: v.optional(v.string()),
  coveredThrough: v.optional(v.string()),
  requestedFrom: v.string(),
  requestedTo: v.string(),
  rowCount: v.optional(v.number()),
  totalSpend: v.optional(v.number()),
  lastError: v.optional(v.string()),
  consecutiveFailures: v.optional(v.number())
});

const maximumRowsPerDate = 3_500;
const syncStateKey = "lemonmax";
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;

function requireServiceToken(serviceToken: string): void {
  const expected = process.env.CONVEX_SERVICE_TOKEN;
  if (!expected || serviceToken !== expected) throw new ConvexError({ code: "UNAUTHORIZED" });
}

function requireIsoDate(value: string): void {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!isoDatePattern.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ConvexError({ code: "INVALID_MEDIA_SPEND_DATE" });
  }
}

function requireTimestamp(value: string): void {
  if (Number.isNaN(Date.parse(value))) throw new ConvexError({ code: "INVALID_MEDIA_SPEND_TIMESTAMP" });
}

function ownsSync(state: Doc<"mediaSpendSyncState"> | null, attemptId: string): boolean {
  return state?.status === "running" && state.attemptId === attemptId && (state.leaseExpiresAt ?? 0) > Date.now();
}

export const listDate = query({
  args: {
    serviceToken: v.string(),
    date: v.string(),
    includeZeroSpend: v.boolean()
  },
  returns: v.object({
    rows: v.array(mediaSpendRow),
    storedRowCount: v.number()
  }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.date);

    const rows = await ctx.db
      .query("mediaSpendDaily")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .take(maximumRowsPerDate + 1);
    if (rows.length > maximumRowsPerDate) {
      throw new ConvexError({ code: "MEDIA_SPEND_DAY_TOO_LARGE" });
    }

    const publicRows = args.includeZeroSpend ? rows : rows.filter((row) => row.spend !== 0);
    return {
      rows: publicRows.map((row) => ({
        key: row.key,
        source: row.source,
        workspace: row.workspace,
        date: row.date,
        platform: row.platform,
        businessManagerId: row.businessManagerId,
        ...(row.businessManagerName ? { businessManagerName: row.businessManagerName } : {}),
        accountId: row.accountId,
        ...(row.accountName ? { accountName: row.accountName } : {}),
        ...(row.agencyId !== undefined ? { agencyId: row.agencyId } : {}),
        ...(row.agencyName ? { agencyName: row.agencyName } : {}),
        ...(row.reportedPaymentMethod !== undefined ? { reportedPaymentMethod: row.reportedPaymentMethod } : {}),
        spend: row.spend,
        currency: row.currency,
        syncedAt: row.syncedAt
      })),
      storedRowCount: rows.length
    };
  }
});

export const getSyncState = query({
  args: { serviceToken: v.string() },
  returns: v.union(publicSyncState, v.null()),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const storedSync = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    const interrupted = storedSync?.status === "running" && (storedSync.leaseExpiresAt ?? 0) <= Date.now();
    return storedSync ? {
      status: interrupted ? "failed" as const : storedSync.status,
      lastAttemptAt: storedSync.lastAttemptAt,
      lastSuccessAt: storedSync.lastSuccessAt,
      coveredFrom: storedSync.coveredFrom,
      coveredThrough: storedSync.coveredThrough,
      requestedFrom: storedSync.requestedFrom,
      requestedTo: storedSync.requestedTo,
      rowCount: storedSync.rowCount,
      totalSpend: storedSync.totalSpend,
      lastError: interrupted ? "Media spend import was interrupted. The next daily pull will retry missing coverage." : storedSync.lastError,
      consecutiveFailures: storedSync.consecutiveFailures
    } : null;
  }
});

export const startSync = mutation({
  args: {
    serviceToken: v.string(),
    attemptId: v.string(),
    fromDate: v.string(),
    toDate: v.string(),
    startedAt: v.string()
  },
  returns: v.union(v.literal("started"), v.literal("busy")),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.fromDate);
    requireIsoDate(args.toDate);
    requireTimestamp(args.startedAt);
    if (!args.attemptId || args.fromDate > args.toDate) {
      throw new ConvexError({ code: "INVALID_MEDIA_SPEND_SYNC" });
    }

    const existing = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    if (existing?.status === "running" && (existing.leaseExpiresAt ?? 0) > Date.now()) return "busy";
    const next = {
      key: syncStateKey,
      source: "lemonmax" as const,
      status: "running" as const,
      attemptId: args.attemptId,
      leaseExpiresAt: Date.now() + mediaSpendSyncLeaseMs,
      requestedFrom: args.fromDate,
      requestedTo: args.toDate,
      lastAttemptAt: args.startedAt,
      ...(existing?.lastSuccessAt ? { lastSuccessAt: existing.lastSuccessAt } : {}),
      ...(existing?.coveredFrom ? { coveredFrom: existing.coveredFrom } : {}),
      ...(existing?.coveredThrough ? { coveredThrough: existing.coveredThrough } : {}),
      ...(existing?.rowCount !== undefined ? { rowCount: existing.rowCount } : {}),
      ...(existing?.totalSpend !== undefined ? { totalSpend: existing.totalSpend } : {}),
      ...(existing?.consecutiveFailures !== undefined ? { consecutiveFailures: existing.consecutiveFailures } : {}),
      updatedAt: args.startedAt
    };
    if (existing) await ctx.db.replace(existing._id, next);
    else await ctx.db.insert("mediaSpendSyncState", next);
    return "started";
  }
});

export const initializeCoverageFromStorage = mutation({
  args: { serviceToken: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const storedSync = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    if (!storedSync) return null;

    const earliestRow = await ctx.db
      .query("mediaSpendDaily")
      .withIndex("by_date")
      .order("asc")
      .first();
    if (!earliestRow) return null;
    await ctx.db.patch(storedSync._id, {
      coveredFrom: earliestRow.date,
      updatedAt: new Date().toISOString()
    });
    return earliestRow.date;
  }
});

export const advanceCoverage = mutation({
  args: {
    serviceToken: v.string(),
    attemptId: v.string(),
    date: v.string(),
    direction: v.union(v.literal("backward"), v.literal("forward")),
    updatedAt: v.string()
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.date);
    requireTimestamp(args.updatedAt);
    const storedSync = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    if (!storedSync || !ownsSync(storedSync, args.attemptId)) return false;
    await ctx.db.patch(storedSync._id, {
      ...mediaSpendContiguousCoverage(storedSync.coveredFrom, storedSync.coveredThrough, args.date),
      leaseExpiresAt: Date.now() + mediaSpendSyncLeaseMs,
      updatedAt: args.updatedAt
    });
    return true;
  }
});

export const replaceDate = mutation({
  args: {
    serviceToken: v.string(),
    attemptId: v.string(),
    date: v.string(),
    rows: v.array(mediaSpendRow)
  },
  returns: v.object({
    inserted: v.number(), replaced: v.number(), deleted: v.number(), unchanged: v.number(), retainedZeroRows: v.number()
  }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.date);
    if (args.rows.length === 0) {
      throw new ConvexError({ code: "EMPTY_MEDIA_SPEND_DATE" });
    }
    if (args.rows.length > maximumRowsPerDate) {
      throw new ConvexError({ code: "MEDIA_SPEND_DAY_TOO_LARGE" });
    }

    const incomingKeys = new Set<string>();
    for (const row of args.rows) {
      if (row.date !== args.date || incomingKeys.has(row.key)) {
        throw new ConvexError({ code: "INVALID_MEDIA_SPEND_ROWS" });
      }
      incomingKeys.add(row.key);
    }

    const sync = await ctx.db.query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey)).unique();
    if (!ownsSync(sync, args.attemptId)) throw new ConvexError({ code: "MEDIA_SPEND_SYNC_SUPERSEDED" });

    const existing = await ctx.db
      .query("mediaSpendDaily")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .take(maximumRowsPerDate + 1);
    if (existing.length > maximumRowsPerDate) {
      throw new ConvexError({ code: "MEDIA_SPEND_DAY_TOO_LARGE" });
    }
    const existingByKey = new Map(existing.map((row) => [row.key, row]));
    if (existingByKey.size !== existing.length) {
      throw new ConvexError({ code: "DUPLICATE_MEDIA_SPEND_STORAGE_KEYS" });
    }
    const omitted = existing.filter((row) => !incomingKeys.has(row.key));
    const retainedZeroRows = omitted.filter((row) => row.spend === 0).length;
    if (args.rows.length + retainedZeroRows > maximumRowsPerDate) {
      throw new ConvexError({ code: "MEDIA_SPEND_DAY_TOO_LARGE" });
    }

    let inserted = 0;
    let replaced = 0;
    let deleted = 0;
    let unchanged = 0;
    for (const row of args.rows) {
      const stored = existingByKey.get(row.key);
      if (stored) {
        const changed = (Object.keys(row) as (keyof typeof row)[])
          .filter((key) => key !== "syncedAt").some((key) => stored[key] !== row[key])
          || stored.accountName !== row.accountName || stored.businessManagerName !== row.businessManagerName
          || stored.agencyId !== row.agencyId || stored.agencyName !== row.agencyName;
        if (changed) {
          await ctx.db.replace(stored._id, row);
          replaced += 1;
        } else unchanged += 1;
      } else {
        await ctx.db.insert("mediaSpendDaily", row);
        inserted += 1;
      }
    }
    for (const row of omitted) {
      if (row.spend !== 0) {
        await ctx.db.delete(row._id);
        deleted += 1;
      }
    }
    if (inserted || replaced || deleted) await invalidateMediaActions(ctx);
    return { inserted, replaced, deleted, unchanged, retainedZeroRows };
  }
});

export const completeSync = mutation({
  args: {
    serviceToken: v.string(),
    attemptId: v.string(),
    completedAt: v.string(),
    coveredThrough: v.string(),
    rowCount: v.number(),
    totalSpend: v.number()
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireTimestamp(args.completedAt);
    requireIsoDate(args.coveredThrough);
    const existing = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    if (!existing || !ownsSync(existing, args.attemptId)) return false;
    await ctx.db.replace(existing._id, {
      key: syncStateKey,
      source: "lemonmax",
      status: "healthy",
      requestedFrom: existing.requestedFrom,
      requestedTo: existing.requestedTo,
      lastAttemptAt: existing.lastAttemptAt,
      lastSuccessAt: args.completedAt,
      ...(existing.coveredFrom ? { coveredFrom: existing.coveredFrom } : {}),
      ...(existing.coveredThrough ? { coveredThrough: existing.coveredThrough } : {}),
      rowCount: args.rowCount,
      totalSpend: args.totalSpend,
      consecutiveFailures: 0,
      updatedAt: args.completedAt
    });
    return true;
  }
});

export const failSync = mutation({
  args: {
    serviceToken: v.string(),
    attemptId: v.string(),
    failedAt: v.string(),
    error: v.string()
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireTimestamp(args.failedAt);
    const existing = await ctx.db
      .query("mediaSpendSyncState")
      .withIndex("by_key", (q) => q.eq("key", syncStateKey))
      .unique();
    if (!existing || !ownsSync(existing, args.attemptId)) return false;
    await ctx.db.replace(existing._id, {
      key: syncStateKey,
      source: "lemonmax",
      status: "failed",
      requestedFrom: existing.requestedFrom,
      requestedTo: existing.requestedTo,
      lastAttemptAt: existing.lastAttemptAt,
      ...(existing.lastSuccessAt ? { lastSuccessAt: existing.lastSuccessAt } : {}),
      ...(existing.coveredFrom ? { coveredFrom: existing.coveredFrom } : {}),
      ...(existing.coveredThrough ? { coveredThrough: existing.coveredThrough } : {}),
      ...(existing.rowCount !== undefined ? { rowCount: existing.rowCount } : {}),
      ...(existing.totalSpend !== undefined ? { totalSpend: existing.totalSpend } : {}),
      lastError: args.error.slice(0, 500),
      consecutiveFailures: (existing.consecutiveFailures ?? 0) + 1,
      updatedAt: args.failedAt
    });
    return true;
  }
});
