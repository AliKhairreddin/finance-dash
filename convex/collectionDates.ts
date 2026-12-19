import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { expectedPayment } from "../shared/collections";
import { ConvexError } from "convex/values";

export async function collectionDates(ctx: QueryCtx, state: Doc<"dashboardState">, items: Doc<"receivableItems">[]) {
  const [profiles, active] = await Promise.all([
    ctx.db.query("collectionContacts").take(1001),
    ctx.db.query("collectionCases").withIndex("by_closed", q => q.eq("closed", false)).take(501)
  ]);
  if (active.length > 500 || profiles.length > 1000) throw new ConvexError("Collection date limit exceeded.");
  const dates = new Map<string, NonNullable<ReturnType<typeof expectedPayment>>>();
  for (const i of state.invoices) {
    if (i.status === "paid" || i.documentType !== "sales_invoice") continue;
    const date = expectedPayment(i, profiles.find(p => p.providerId === i.providerId)?.value,
      items.find(t => t.invoiceId === i.id && t.kind !== "monthly"), active.find(a => a.invoiceId === i.id));
    if (date) dates.set(i.id, date);
  }
  return dates;
}

export async function datedTrackerItems(ctx: QueryCtx, state: Doc<"dashboardState">, items: Doc<"receivableItems">[]) {
  const dates = await collectionDates(ctx, state, items);
  return items.map(item => {
    const d = item.invoiceId && item.kind !== "monthly" && dates.get(item.invoiceId);
    return d ? { ...item, expectedDate: d.date, dateBasis: d.label, dateConfidence: d.confidence } : item;
  });
}
