import { defineTable } from "convex/server";
import { v } from "convex/values";

export const policy = v.object({
  time: v.string(), firstDays: v.number(), interval: v.number(), escalateAfter: v.number(), escalatedInterval: v.number(),
  paused: v.boolean(), subject: v.string(), first: v.string(), follow: v.string(), escalated: v.string()
});
export const contact = v.object({
  to: v.array(v.string()), cc: v.array(v.string()), verified: v.boolean(), paused: v.boolean(),
  timing: v.union(v.object({ kind: v.literal("terms") }), v.object({ kind: v.literal("history") }), v.object({ kind: v.literal("weekly"), day: v.number() }),
    v.object({ kind: v.literal("after"), days: v.number() }), v.object({ kind: v.literal("cycle"), days: v.number(), start: v.string() }),
    v.object({ kind: v.literal("monthly"), day: v.number() })),
  terms: v.union(v.object({ kind: v.literal("invoice") }), v.object({ kind: v.literal("receipt") }),
    v.object({ kind: v.literal("net"), days: v.number() }), v.object({ kind: v.literal("eom"), days: v.number() })),
  override: v.union(policy, v.null())
});
export const message = v.object({ subject: v.string(), body: v.string() });
export const hold = v.union(v.literal(""), v.literal("Paused"), v.literal("Disputed"), v.literal("Reply received"));
export const record = v.object({
  invoiceId: v.string(), identity: v.string(), revision: v.number(), proof: v.string(), deliveredOn: v.string(),
  promised: v.string(), hold, attempts: v.number(), lastContact: v.string(), closed: v.boolean(),
  draft: message, draftBasis: v.string(), basis: v.string(), reviewedBy: v.string(), edited: v.boolean(), updatedAt: v.string()
});
export const event = v.object({
  invoiceId: v.string(), actor: v.string(), at: v.string(), action: v.string(), note: v.string()
});
export const change = v.union(
  v.object({ kind: v.literal("policy"), value: policy, revision: v.number() }),
  v.object({ kind: v.literal("contact"), providerId: v.string(), value: contact, revision: v.number() }),
  v.object({ kind: v.literal("invoice"), invoiceId: v.string(), revision: v.number(), basis: v.string(),
    action: v.union(...(["review", "edit", "reset", "pause", "resume", "dispute", "reply", "contact", "promise", "date", "clearDate", "delivery", "unconfirm", "note"] as const).map(v.literal)),
    note: v.string(), date: v.string(), draft: v.optional(message) })
);
export const collectionTables = {
  collectionPolicy: defineTable({ key: v.string(), value: policy, revision: v.number() }).index("by_key", ["key"]),
  collectionContacts: defineTable({ providerId: v.string(), value: contact, revision: v.number() }).index("by_provider", ["providerId"]),
  collectionCases: defineTable(record).index("by_invoice", ["invoiceId"]).index("by_closed", ["closed"]),
  collectionMailbox: defineTable({
    email: v.string(), actor: v.string(), attempt: v.string(), verifier: v.string(), expires: v.number(),
    encrypted: v.string(), cursor: v.string(), page: v.string(), nextCheck: v.number(), lastSuccess: v.number(),
    lease: v.string(), failures: v.number(), issue: v.string(), reconnect: v.boolean()
  }).index("by_email", ["email"]),
  collectionReplies: defineTable({ messageId: v.string(), invoiceId: v.string(), at: v.string() }).index("by_message", ["messageId"]),
  collectionEvents: defineTable(event).index("by_invoice", ["invoiceId"])
};
