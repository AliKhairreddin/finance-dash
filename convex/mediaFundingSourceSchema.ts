import { v, type Infer } from "convex/values";

// Observations for review, never a reconciled opening balance.
export const mediaFundingSourceReference = v.object({
  url: v.string(),
  observedAt: v.string(),
  balances: v.array(v.object({ label: v.string(), amount: v.union(v.number(), v.null()) })),
  commissionTerms: v.string(),
  notes: v.string()
});

// Each account tab is a separate observation, even when two tabs share a supplier.
export const cognitiveReport = v.object({
  spreadsheetId: v.string(),
  modifiedAt: v.string(),
  rows: v.array(v.object({
    sheetId: v.number(),
    account: v.string(),
    providerId: v.optional(v.id("mediaFundingProviders")),
    lastPayment: v.optional(v.string()),
    spendThrough: v.optional(v.string()),
    topUps: v.number(),
    commission: v.number(),
    paid: v.number(),
    spend: v.number(),
    cardSpend: v.optional(v.number()),
    spendCommission: v.optional(v.number()),
    settlement: v.optional(v.number()),
    balance: v.number(),
    note: v.optional(v.string())
  }))
});

export type CognitiveReport = Infer<typeof cognitiveReport>;
