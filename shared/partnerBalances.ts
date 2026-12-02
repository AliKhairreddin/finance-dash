import { v, type Infer } from "convex/values";

export const partnerNames = ["Amin", "Ben", "Sanjin", "Ishan"] as const;
export type BalancePartner = typeof partnerNames[number];
export const balancePartner = v.union(v.literal("Amin"), v.literal("Ben"), v.literal("Sanjin"), v.literal("Ishan"));
export const paymentKinds = ["Salary", "Expenses", "Distributions"] as const;
export type PaymentKind = typeof paymentKinds[number];
const payment = v.object({
  id: v.string(), kind: v.union(v.literal("Salary"), v.literal("Expenses"), v.literal("Distributions")),
  date: v.string(), amount: v.union(v.number(), v.null()), currency: v.union(v.literal("EUR"), v.literal("USD")), note: v.string()
});
export const partnerStatement = v.object({
  name: balancePartner, opening: v.number(), movement: v.number(), salaryRemaining: v.number(), distributionRemaining: v.number(),
  crypto: v.number(), owed: v.number(), paid: v.object({ Salary: v.number(), Expenses: v.number(), Distributions: v.number() }),
  payments: v.array(payment)
});
export const balanceSnapshot = v.object({
  asOf: v.string(), coverage: v.string(), openingPeriod: v.string(), total: v.number(), partners: v.array(partnerStatement)
});
const reviewedStatement = v.object({
  ...partnerStatement.fields,
  revision: v.number(),
  review: v.union(v.null(), v.object({
    id: v.string(), period: v.string(), state: v.union(v.literal("pending"), v.literal("approved"), v.literal("changes")),
    decidedAt: v.union(v.number(), v.null())
  }))
});
export type ReviewedStatement = Infer<typeof reviewedStatement>;

export const balanceView = v.object({
  checkedAt: v.union(v.number(), v.null()), failed: v.boolean(),
  snapshot: v.union(v.null(), v.object({
    asOf: v.string(), coverage: v.string(), openingPeriod: v.string(), total: v.union(v.number(), v.null()), partners: v.array(reviewedStatement)
  }))
});
export type BalanceSnapshot = Infer<typeof balanceSnapshot>;
export type BalanceView = Infer<typeof balanceView>;
export type PartnerStatement = Infer<typeof partnerStatement>;
