import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

const args = { serviceToken: v.string(), release: v.number() };

function authorize(serviceToken: string) {
  if (!process.env.CONVEX_SERVICE_TOKEN || serviceToken !== process.env.CONVEX_SERVICE_TOKEN) {
    throw new ConvexError("Unauthorized");
  }
}

// A single record fences off overlapping cron ticks and superseded Worker versions.
export const claim = mutation({
  args,
  handler: async (ctx, { serviceToken, release }) => {
    authorize(serviceToken);
    const current = await ctx.db.query("releaseChecks").unique();
    if (current && current.release >= release) return false;
    const next = { release, state: "running" as const };
    if (current) await ctx.db.replace(current._id, next);
    else await ctx.db.insert("releaseChecks", next);
    return true;
  }
});

export const finish = mutation({
  args: { ...args, failure: v.optional(v.string()), topUpsReady: v.boolean() },
  handler: async (ctx, { serviceToken, release, failure, topUpsReady }) => {
    authorize(serviceToken);
    const current = await ctx.db.query("releaseChecks").unique();
    if (current?.release !== release || current.state !== "running") return;
    await ctx.db.patch(current._id, { state: failure ? "failed" : "passed", failure, topUpsReady });
  }
});

export const status = query({
  args,
  handler: async (ctx, { serviceToken, release }) => {
    authorize(serviceToken);
    const current = await ctx.db.query("releaseChecks").unique();
    return current?.release === release ? current : null;
  }
});
