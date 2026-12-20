import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import type { Notice } from "../shared/notifications";

export type Task = Omit<Notice, "id" | "read" | "kind" | "closedAt" | "startedAt" | "dueAt"> & {
  key: string; audience: string; startedAt?: number; dueAt?: number; priority?: number;
};
export const day = 86_400_000;
export const link = (page: string, params: Record<string, string> = {}) => "/?" + new URLSearchParams({ page, ...params });
export const timestamp = (iso: string, created: number) => Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : created;

async function increment(ctx: MutationCtx, audience: string, total: number, pending: number) {
  const row = await ctx.db.query("financeNotificationCounts").withIndex("by_audience", q => q.eq("audience", audience)).unique();
  if (row) await ctx.db.patch(row._id, { total: row.total + total, pending: row.pending + pending });
  else await ctx.db.insert("financeNotificationCounts", { audience, total, pending });
}

// A scope is a complete snapshot of one source, e.g. a request or a report.
// The indexed read serializes concurrent retries. A reopened stage gets a fresh receipt.
export async function reconcile(ctx: MutationCtx, scope: string, tasks: Task[],
  outcome: string | ((row: Doc<"financeNotifications">) => string) = "Completed") {
  const open = await ctx.db.query("financeNotifications").withIndex("by_scope", q => q.eq("scope", scope).eq("pending", true)).collect();
  const identity = (t: Task) => JSON.stringify([t.audience, t.key]);
  const wanted = new Map(tasks.map(t => [identity(t), t]));
  const deltas = new Map<string, { total: number; pending: number }>();
  const delta = (a: string) => {
    if (!deltas.has(a)) deltas.set(a, { total: 0, pending: 0 });
    return deltas.get(a)!;
  };
  for (const row of open) {
    if (wanted.has(identity(row))) continue;
    await ctx.db.patch(row._id, { closedAt: Date.now(), pending: false,
      status: typeof outcome === "string" ? outcome : outcome(row) });
    delta(row.audience).pending--;
  }
  const prior = new Map(open.map(row => [identity(row), row]));
  for (const [id, task] of wanted) {
    const { priority = 3, ...data } = task;
    const old = prior.get(id);
    const startedAt = old?.startedAt ?? task.startedAt ?? task.submittedAt;
    const dueAt = task.dueAt ?? startedAt + 3 * day;
    const sort = priority + ":" + String(Math.trunc(dueAt)).padStart(16, "0") + ":" + scope + ":" + task.key;
    const fields = { ...data, startedAt, dueAt, sort };
    if (old) {
      if (Object.entries(fields).some(([key, value]) => old[key as keyof typeof old] !== value))
        await ctx.db.patch(old._id, fields);
    } else {
      await ctx.db.insert("financeNotifications", { ...fields, scope, pending: true, kind: "action", readers: [] });
      delta(task.audience).pending++;
      delta(task.audience).total++;
    }
  }
  for (const [audience, d] of deltas) await increment(ctx, audience, d.total, d.pending);
}

export async function inform(ctx: MutationCtx, scope: string, task: Task) {
  const rows = await ctx.db.query("financeNotifications").withIndex("by_scope", q => q.eq("scope", scope)).collect();
  if (rows.some(r => r.key === task.key && r.audience === task.audience)) return;
  const { priority: _, ...fields } = task;
  await ctx.db.insert("financeNotifications", { ...fields, scope, sort: "", startedAt: task.submittedAt,
    dueAt: task.submittedAt, kind: "info", pending: false, readers: [] });
  await increment(ctx, task.audience, 1, 0);
}

// Coalesce spend imports and changes to effective-dated billing rules. A change
// during an in-progress pass requests another pass after its final page.
export async function invalidateMediaActions(ctx: MutationCtx) {
  const row = await ctx.db.query("financeNotificationBackfill").withIndex("by_source", q => q.eq("source", "media")).unique();
  if (row && !row.dirty) await ctx.db.patch(row._id, { dirty: true });
}
