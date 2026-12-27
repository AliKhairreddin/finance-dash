import { invalidateMediaActions } from "./notificationStore";
import { requireSyncLease } from "./integrationSync";
import { type CognitiveReport, cognitiveReport, mediaFundingSourceReference } from "./mediaFundingSourceSchema";
import { convexToJson, ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, mutation, query } from "./_generated/server";
import {
  calculateMediaFundingBalance,
  emptyMediaFundingBillingSpend,
  calculateMediaFundingBankTransactionCredit,
  mediaFundingBankCategory,
  mediaFundingAccountKey,
  mediaFundingBusinessManagerKey,
  mediaFundingCurrency,
  mediaFundingTargetKey,
  roundMediaFundingMoney,
  resolveMediaFundingAssignment,
  type MediaFundingBillingSpend
} from "../shared/mediaFunding";
import { financeOperatingDate } from "../shared/operatingDate";
import { inferMediaFundingAssignments } from "../shared/mediaFundingAutomation";

import { emptyMediaClassifiedSpend, resolveMediaPaymentMethod, type MediaClassifiedSpend } from "../shared/mediaPaymentMethods";

const paymentMethod = v.union(v.literal("needs_review"), v.literal("provider_funded"), v.literal("own_card"), v.literal("meta_credit_line"));
const classifiedSpendValidator = v.object({ provider_funded: v.number(), own_card: v.number(), meta_credit_line: v.number() });
const billingSpendValidator = v.object({ card: v.number(), credit_line: v.number(), unclassified: v.number(), unclassifiedRows: v.number() });
const billingSpendKeys = ["card", "credit_line", "unclassified", "unclassifiedRows"] as const;
const billingRevisionResult = v.object({ providerId: v.id("mediaFundingProviders"), revision: v.number() });
const paymentMethodResult = v.object({ providerId: v.optional(v.id("mediaFundingProviders")), id: v.id("mediaAccountPaymentMethods"), platform: v.string(), accountId: v.string(), method: paymentMethod, reference: v.optional(v.string()), effectiveFrom: v.string(), effectiveTo: v.optional(v.string()) });
const entryType = v.literal("adjustment");
const assignmentScope = v.union(v.literal("business_manager"), v.literal("ad_account"));
const billingType = v.union(v.literal("card"), v.literal("credit_line"));
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const maximumProviders = 200;
const maximumEntries = 4_000;
const maximumAssignments = 4_000;
const maximumAssignmentsPerTarget = 100;
const maximumAssignmentsPerBusinessManager = 1_000;
const maximumSpendRowsPerDate = 3_500;
const maximumProviderDays = 4_000;
const maximumBankFundingTransactions = 8_000;

const providerResult = v.object({
  balanceVerified: v.boolean(),
  sourceReference: v.optional(mediaFundingSourceReference),
  id: v.id("mediaFundingProviders"),
  companyProviderId: v.string(),
  name: v.string(),
  defaultFeePercent: v.number(),
  currency: v.string(),
  openingBalance: v.number(),
  openingBalanceDate: v.string(),
  grossFunding: v.number(),
  fees: v.number(),
  netFunding: v.number(),
  adjustments: v.number(),
  spend: v.number(),
  estimatedBalance: v.union(v.number(), v.null()),
  bankFundingPaused: v.boolean(),
  classifiedSpend: classifiedSpendValidator,
  billingSpend: v.union(billingSpendValidator, v.null()),
  billingRebuildPending: v.boolean(),
  needsReviewSpend: v.number(),
  assignmentCount: v.number(),
  bankFundingCount: v.number(),
  excludedFundingCount: v.number(),
  createdAt: v.string(),
  updatedAt: v.string()
});

const bankFundingResult = v.object({
  id: v.string(),
  providerId: v.id("mediaFundingProviders"),
  companyProviderId: v.string(),
  source: v.union(v.literal("wise"), v.literal("revolut"), v.literal("slash"), v.literal("amex"), v.literal("mercury"), v.literal("flex")),
  accountName: v.string(),
  date: v.string(),
  counterparty: v.string(),
  description: v.string(),
  grossAmount: v.number(),
  feePercent: v.number(),
  feeAmount: v.number(),
  netAmount: v.number(),
  currency: v.string()
});

const entryResult = v.object({
  id: v.id("mediaFundingEntries"),
  providerId: v.id("mediaFundingProviders"),
  type: entryType,
  date: v.string(),
  netAmount: v.number(),
  note: v.optional(v.string()),
  createdAt: v.string(),
  updatedAt: v.string()
});

const assignmentResult = v.object({
  id: v.id("mediaFundingAssignments"),
  providerId: v.id("mediaFundingProviders"),
  scope: assignmentScope,
  targetKey: v.string(),
  businessManagerKey: v.string(),
  platform: v.string(),
  businessManagerId: v.string(),
  businessManagerName: v.optional(v.string()),
  accountId: v.optional(v.string()),
  accountName: v.optional(v.string()),
  billingType: v.optional(billingType),
  effectiveFrom: v.string(),
  effectiveTo: v.optional(v.string()),
  autoPattern: v.optional(v.string()),
  createdAt: v.string(),
  updatedAt: v.string()
});

const mutationResult = v.object({
  rebuildFrom: v.optional(v.string()),
  rebuildTo: v.optional(v.string()),
  billingRevisions: v.optional(v.array(billingRevisionResult))
});

const assignmentTarget = v.object({
  scope: assignmentScope,
  billingType: v.optional(billingType),
  platform: v.string(),
  businessManagerId: v.string(),
  businessManagerName: v.optional(v.string()),
  accountId: v.optional(v.string()),
  accountName: v.optional(v.string())
});

function fundingError(code: string, message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code, message });
}

function requireServiceToken(serviceToken: string): void {
  const expected = process.env.CONVEX_SERVICE_TOKEN;
  if (!expected || serviceToken !== expected) throw fundingError("UNAUTHORIZED", "Media funding access is unauthorized");
}

function requireIsoDate(value: string, label: string): void {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!isoDatePattern.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw fundingError("INVALID_MEDIA_FUNDING", `${label} must be a valid date`);
  }
}

function requireFeePercent(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value >= 100) {
    throw fundingError("INVALID_MEDIA_FUNDING", "Provider fee must be between 0% and 99.99%");
  }
}

function requireOpeningBalance(value: number, label: string): void {
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000_000) {
    throw fundingError("INVALID_MEDIA_FUNDING", `${label} must be a finite amount between -1 billion and 1 billion`);
  }
}

function cleanNote(value: string | undefined, required = false): string | undefined {
  const note = value?.trim().replace(/\s+/g, " ");
  if (required && !note) throw fundingError("INVALID_MEDIA_FUNDING", "Adjustment note is required");
  if (note && note.length > 500) throw fundingError("INVALID_MEDIA_FUNDING", "Note is too long");
  return note || undefined;
}

function cleanLabel(value: string | undefined): string | undefined {
  const label = value?.trim().replace(/\s+/g, " ");
  if (!label) return undefined;
  if (label.length > 500 || /[\u0000-\u001f\u007f-\u009f]/u.test(label)) {
    throw fundingError("INVALID_MEDIA_FUNDING", "Assignment label is invalid");
  }
  return label;
}

function requireExternalId(value: string, label: string): string {
  const id = value.trim();
  if (!id || id.length > 160 || /[\u0000-\u001f\u007f-\u009f]/u.test(id)) {
    throw fundingError("INVALID_MEDIA_FUNDING", `${label} is invalid`);
  }
  return id;
}

function shiftIsoDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function assignmentOverlapsFrom(
  assignment: Pick<Doc<"mediaFundingAssignments">, "effectiveTo">,
  effectiveFrom: string
): boolean {
  return !assignment.effectiveTo || assignment.effectiveTo >= effectiveFrom;
}

function zeroTotals(providerId: Id<"mediaFundingProviders">, updatedAt: string) {
  return {
    providerId,
    currency: mediaFundingCurrency,
    adjustments: 0,
    spend: 0,
    billingSpend: emptyMediaFundingBillingSpend(),
    billingRevision: 0,
    classifiedSpend: emptyMediaClassifiedSpend(),
    updatedAt
  };
}

async function totalsForProvider(
  ctx: QueryCtx | MutationCtx,
  providerId: Id<"mediaFundingProviders">
): Promise<Doc<"mediaFundingProviderTotals"> | null> {
  return ctx.db
    .query("mediaFundingProviderTotals")
    .withIndex("by_provider", (q) => q.eq("providerId", providerId))
    .unique();
}

async function requireProvider(
  ctx: QueryCtx | MutationCtx,
  providerId: Id<"mediaFundingProviders">
): Promise<Doc<"mediaFundingProviders">> {
  const provider = await ctx.db.get(providerId);
  if (!provider) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Funding provider was not found");
  return provider;
}

async function companyDirectory(ctx: QueryCtx | MutationCtx): Promise<Doc<"dashboardState">["providers"]> {
  const state = await ctx.db
    .query("dashboardState")
    .withIndex("by_key", (q) => q.eq("key", "default"))
    .unique();
  return state?.providers ?? [];
}

async function requireCompanyProvider(
  ctx: QueryCtx | MutationCtx,
  companyProviderId: string
): Promise<Doc<"dashboardState">["providers"][number]> {
  const id = requireExternalId(companyProviderId, "Company ID");
  const company = (await companyDirectory(ctx)).find((item) => item.id === id);
  if (!company) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Linked company was not found");
  if (company.type !== "supplier") {
    throw fundingError("INVALID_MEDIA_FUNDING", "Funding providers must be linked to a supplier company");
  }
  return company;
}

async function requireBoundedRows<T>(rows: T[] | Promise<T[]>, maximum: number, message: string): Promise<T[]> {
  const resolved = await rows;
  if (resolved.length > maximum) throw fundingError("MEDIA_FUNDING_LIMIT", message);
  return resolved;
}

async function rebuildRange(
  ctx: QueryCtx | MutationCtx,
  requestedFrom: string
): Promise<{ rebuildFrom?: string; rebuildTo?: string }> {
  const earliestSpend = await ctx.db
    .query("mediaSpendDaily")
    .withIndex("by_date")
    .order("asc")
    .first();
  const sync = await ctx.db
    .query("mediaSpendSyncState")
    .withIndex("by_key", (q) => q.eq("key", "lemonmax"))
    .unique();
  if (!earliestSpend || !sync?.coveredThrough) return {};
  const from = requestedFrom > earliestSpend.date ? requestedFrom : earliestSpend.date;
  if (from > sync.coveredThrough) return {};
  return { rebuildFrom: from, rebuildTo: sync.coveredThrough };
}

async function recalculateProviderTotals(
  ctx: MutationCtx,
  provider: Pick<Doc<"mediaFundingProviders">, "_id" | "openingBalanceDate">,
  updatedAt: string
): Promise<void> {
  const entries = await requireBoundedRows(
    await ctx.db
      .query("mediaFundingEntries")
      .withIndex("by_provider_and_date", (q) => q.eq("providerId", provider._id).gt("date", provider.openingBalanceDate))
      .take(maximumEntries + 1),
    maximumEntries,
    "This provider has too many funding entries to recalculate"
  );
  const days = await requireBoundedRows(
    await ctx.db
      .query("mediaFundingSpendDaily")
      .withIndex("by_provider_and_date", (q) => q.eq("providerId", provider._id).gt("date", provider.openingBalanceDate))
      .take(maximumProviderDays + 1),
    maximumProviderDays,
    "This provider has too many spend days to recalculate"
  );
  const next = zeroTotals(provider._id, updatedAt);
  for (const entry of entries) {
    next.adjustments += entry.netAmount;
  }
  for (const day of days) {
    for (const method of ["provider_funded", "own_card", "meta_credit_line"] as const) next.classifiedSpend[method] += day.classifiedSpend?.[method] ?? 0;
    if (day.billingSpend) for (const key of billingSpendKeys) next.billingSpend[key] += day.billingSpend[key];
  }
  next.spend = days.reduce((total, day) => total + day.spend, 0);
  next.adjustments = roundMediaFundingMoney(next.adjustments);
  next.spend = roundMediaFundingMoney(next.spend);
  const existing = await totalsForProvider(ctx, provider._id);
  const recalculated = {
    ...next,
    billingSpend: days.every((day) => day.billingSpend !== undefined) ? roundBillingSpend(next.billingSpend) : undefined,
    billingRevision: existing?.billingRevision ?? 0,
    ...(existing?.billingRebuildFrom ? { billingRebuildFrom: existing.billingRebuildFrom } : {})
  };
  if (existing) await ctx.db.replace(existing._id, recalculated);
  else await ctx.db.insert("mediaFundingProviderTotals", recalculated);
}

function roundBillingSpend(spend: MediaFundingBillingSpend): MediaFundingBillingSpend {
  return { card: roundMediaFundingMoney(spend.card), credit_line: roundMediaFundingMoney(spend.credit_line), unclassified: roundMediaFundingMoney(spend.unclassified), unclassifiedRows: spend.unclassifiedRows };
}

function allocateBillingCents(spend: MediaFundingBillingSpend, roundedTotal: number): MediaFundingBillingSpend {
  // Source spend can have fractions of a cent. Use largest remainders to split
  // the rounded daily total, including refunds. The fixed order breaks ties.
  const categories = (["card", "credit_line", "unclassified"] as const).map(key => {
    const rawCents = spend[key] * 100;
    const cents = Math.floor(rawCents);
    return { key, cents, remainder: rawCents - cents };
  });
  const extraCents = Math.round(roundedTotal * 100) - categories.reduce((sum, item) => sum + item.cents, 0);
  if (extraCents < 0 || extraCents > categories.length) throw fundingError("MEDIA_FUNDING_STATE", "Billing categories do not cover daily spend");
  categories.sort((a, b) => b.remainder - a.remainder);
  const result = { ...spend };
  for (const [index, category] of categories.entries()) {
    result[category.key] = (category.cents + (index < extraCents ? 1 : 0)) / 100;
  }
  return result;
}

async function requestBillingRebuild(ctx: MutationCtx, providerIds: Set<Id<"mediaFundingProviders">>, from: string, updatedAt: string) {
  await invalidateMediaActions(ctx);
  const totals = await Promise.all([...providerIds].map(async (providerId) => {
    const total = await totalsForProvider(ctx, providerId);
    if (!total) throw fundingError("MEDIA_FUNDING_STATE", "Funding provider totals are missing");
    return total;
  }));
  for (const total of totals) if (total.billingRebuildFrom && total.billingRebuildFrom < from) from = total.billingRebuildFrom;
  const range = await rebuildRange(ctx, from);
  const billingRevisions = [];
  for (const total of totals) {
    if (!range.rebuildFrom) {
      if (total.billingRebuildFrom || (!total.billingSpend && total.spend !== 0)) {
        throw fundingError("MEDIA_FUNDING_STATE", "Saved media history is unavailable for provider balance recalculation");
      }
      if (!total.billingSpend) await recalculateProviderTotals(ctx, await requireProvider(ctx, total.providerId), updatedAt);
      continue;
    }
    const revision = (total.billingRevision ?? 0) + 1;
    await ctx.db.patch(total._id, { billingRevision: revision, billingRebuildFrom: range.rebuildFrom, updatedAt });
    billingRevisions.push({ providerId: total.providerId, revision });
  }
  return { ...range, billingRevisions };
}

export const billingRebuildStatus = query({
  args: { serviceToken: v.string() },
  returns: v.object({ pendingProviders: v.number() }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const totals = await requireBoundedRows(ctx.db.query("mediaFundingProviderTotals").take(maximumProviders + 1), maximumProviders, "There are too many provider totals");
    return { pendingProviders: totals.filter((total) => !total.billingSpend || total.billingRebuildFrom).length };
  }
});

export const prepareBillingRebuild = mutation({
  args: { serviceToken: v.string(), updatedAt: v.string() },
  returns: mutationResult,
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const providers = await requireBoundedRows(ctx.db.query("mediaFundingProviders").take(maximumProviders + 1), maximumProviders, "There are too many funding providers");
    return requestBillingRebuild(ctx, new Set(providers.map((provider) => provider._id)), "1970-01-01", args.updatedAt);
  }
});

export const backdateAssignmentHistory = mutation({
  args: {
    serviceToken: v.string(),
    effectiveFrom: v.string(),
    updatedAt: v.string(),
    expectedAssignments: v.array(v.object({ id: v.id("mediaFundingAssignments"), updatedAt: v.string() }))
  },
  returns: v.object({
    updatedAssignments: v.number(), consolidatedRows: v.number(),
    rebuildFrom: v.optional(v.string()), rebuildTo: v.optional(v.string()),
    billingRevisions: v.optional(v.array(billingRevisionResult))
  }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.effectiveFrom, "Assignment effective date");
    const assignments = await requireBoundedRows(ctx.db.query("mediaFundingAssignments").take(maximumAssignments + 1), maximumAssignments, "There are too many funding assignments");
    const expected = new Map(args.expectedAssignments.map((item) => [item.id, item.updatedAt]));
    if (expected.size !== args.expectedAssignments.length || expected.size !== assignments.length
      || assignments.some((item) => expected.get(item._id) !== item.updatedAt)) {
      throw fundingError("MEDIA_FUNDING_CONFLICT", "Assignment history changed since the backup; refresh the backup before backdating");
    }
    const groups = new Map<string, Doc<"mediaFundingAssignments">[]>();
    for (const assignment of assignments) {
      const group = groups.get(assignment.targetKey) ?? [];
      group.push(assignment);
      groups.set(assignment.targetKey, group);
    }
    const changes: { current: Doc<"mediaFundingAssignments">; history: Doc<"mediaFundingAssignments">[] }[] = [];
    const currentAssignments: Doc<"mediaFundingAssignments">[] = [];
    for (const history of groups.values()) {
      const current = history.filter((item) => !item.effectiveTo);
      if (current.length !== 1 || history.some((item) => item.providerId !== current[0].providerId || item.billingType !== current[0].billingType)) {
        throw fundingError("MEDIA_FUNDING_CONFLICT", "Backdating would erase a provider or billing-type change; review this account's history first");
      }
      if (history.some((item) => item.effectiveFrom < args.effectiveFrom)) {
        throw fundingError("INVALID_MEDIA_FUNDING", "Backdating cannot remove earlier assignment coverage");
      }
      currentAssignments.push(current[0]);
      if (history.length > 1 || current[0].effectiveFrom !== args.effectiveFrom) changes.push({ current: current[0], history });
    }
    const assignedBms = new Set(currentAssignments.filter((item) => item.scope === "business_manager").map((item) => item.businessManagerKey));
    if (currentAssignments.some((item) => item.scope === "ad_account" && assignedBms.has(item.businessManagerKey))) {
      throw fundingError("MEDIA_FUNDING_CONFLICT", "Backdating would overlap business-manager and account assignments");
    }
    let consolidatedRows = 0;
    for (const { current, history } of changes) {
      for (const old of history) if (old._id !== current._id) {
        await ctx.db.delete(old._id);
        consolidatedRows += 1;
      }
      await ctx.db.patch(current._id, {
        effectiveFrom: args.effectiveFrom, updatedAt: args.updatedAt,
        ...(history.some((item) => !item.autoPattern) ? { autoPattern: undefined } : {})
      });
    }
    const range = changes.length ? await requestBillingRebuild(ctx, new Set(changes.map(({ current }) => current.providerId)), args.effectiveFrom, args.updatedAt) : {};
    return { ...range, updatedAssignments: changes.length, consolidatedRows };
  }
});

export const completeBillingRebuild = mutation({
  args: { serviceToken: v.string(), providerId: v.id("mediaFundingProviders"), revision: v.number(), updatedAt: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const totals = await totalsForProvider(ctx, args.providerId);
    if (!totals || totals.billingRevision !== args.revision || !totals.billingRebuildFrom) return false;
    const provider = await requireProvider(ctx, args.providerId);
    const days = await requireBoundedRows(ctx.db.query("mediaFundingSpendDaily")
      .withIndex("by_provider_and_date", (q) => q.eq("providerId", args.providerId).gt("date", provider.openingBalanceDate))
      .take(maximumProviderDays + 1), maximumProviderDays, "Too many provider spend days");
    if (days.some((day) => !day.billingSpend || (day.date >= totals.billingRebuildFrom! && day.billingRevision !== args.revision))) {
      throw fundingError("MEDIA_FUNDING_STATE", "Provider balance recalculation is incomplete; retry the saved-data reconciliation");
    }
    await recalculateProviderTotals(ctx, provider, args.updatedAt);
    await ctx.db.patch(totals._id, { billingRebuildFrom: undefined });
    return true;
  }
});

export const listSpendAssignments = query({
  args: { serviceToken: v.string() },
  returns: v.object({
    providers: v.array(v.object({ id: v.id("mediaFundingProviders"), name: v.string() })),
    assignments: v.array(assignmentResult),
    paymentMethods: v.array(paymentMethodResult)
  }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const [providers, companies, assignments, paymentMethods] = await Promise.all([
      requireBoundedRows(ctx.db.query("mediaFundingProviders").take(maximumProviders + 1), maximumProviders, "There are too many media funding providers"),
      companyDirectory(ctx),
      requireBoundedRows(ctx.db.query("mediaFundingAssignments").order("desc").take(maximumAssignments + 1), maximumAssignments, "There are too many media funding assignments"),
      requireBoundedRows(ctx.db.query("mediaAccountPaymentMethods").take(maximumAssignments + 1), maximumAssignments, "There are too many account payment methods")
    ]);
    const companiesById = new Map(companies.map((company) => [company.id, company]));
    return {
      providers: providers.map((provider) => {
        const company = companiesById.get(provider.companyProviderId);
        if (!company) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Funding provider company was not found");
        return { id: provider._id, name: company.name };
      }),
      assignments: assignments.map(({ _id, _creationTime: _created, ...assignment }) => ({ id: _id, ...assignment })),
      paymentMethods: paymentMethods.map(({ _id, _creationTime: _created, updatedAt: _updated, ...payment }) => ({ id: _id, ...payment }))
    };
  }
});

// Finance imports a reviewed workbook in one transaction. Keep prior snapshots for
// corrections, independent of supplier opening dates, bank funding and live spend.
export const importOpenBalances = mutation({
  args: {
    serviceToken: v.string(), report: cognitiveReport, sourceTabIds: v.array(v.number()),
    expectedModifiedAt: v.union(v.null(), v.string())
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    return storeOpenBalances(ctx, args.report, args.sourceTabIds, args.expectedModifiedAt);
  }
});

function sameSource(a: CognitiveReport, b: CognitiveReport) {
  return JSON.stringify(convexToJson(a)) === JSON.stringify(convexToJson(b));
}

async function storeOpenBalances(ctx: MutationCtx, report: CognitiveReport, sourceTabIds: number[], expectedModifiedAt: string | null) {
  const previous = (await ctx.db.query("mediaFundingOpenBalances").order("desc").first())?.report;
  if (previous && sameSource(previous, report)) return false;
  const modified = Date.parse(report.modifiedAt);
  if (!/^[\w-]{20,128}$/.test(report.spreadsheetId) || !Number.isFinite(modified)
    || new Date(modified).toISOString() !== report.modifiedAt || modified > Date.now() + 60000
    || (previous?.modifiedAt ?? null) !== expectedModifiedAt
    || (previous && (previous.spreadsheetId !== report.spreadsheetId || previous.modifiedAt >= report.modifiedAt))) {
    throw fundingError("MEDIA_FUNDING_CONFLICT", "Check the workbook and the latest imported revision");
  }
  const ids = new Set(report.rows.map(row => row.sheetId));
  if (!ids.size || ids.size > maximumProviders || ids.size !== report.rows.length
    || new Set(sourceTabIds).size !== ids.size || sourceTabIds.length !== ids.size
    || sourceTabIds.some(id => !ids.has(id)) || previous?.rows.some(row => !ids.has(row.sheetId))) {
    throw fundingError("INVALID_MEDIA_FUNDING", "Missing or duplicate provider tabs");
  }
  for (const row of report.rows) {
    if (!Number.isSafeInteger(row.sheetId) || row.sheetId < 0 || !cleanLabel(row.account)
      || (row.providerId && !(await ctx.db.get(row.providerId)))) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Check the account and supplier mapping");
    }
    cleanNote(row.note);
    for (const date of [row.spendThrough, row.lastPayment]) {
      if (date !== undefined) requireIsoDate(date, "Source date");
    }
    for (const amount of [row.topUps, row.commission, row.paid, row.spend, row.cardSpend,
      row.spendCommission, row.settlement, row.balance]) {
      if (amount !== undefined) requireOpeningBalance(amount, "Workbook amount");
    }
    // With fees on both sides the workbook compares gross payments with gross spend.
    const funding = row.spendCommission === undefined ? row.topUps : row.paid;
    const expected = funding - row.spend - (row.spendCommission ?? 0) - (row.settlement ?? 0);
    if (Math.abs(expected - row.balance) > 0.005001
      || (!row.note && Math.abs(row.topUps + row.commission - row.paid) > 0.011)) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Review the workbook totals for " + row.account);
    }
  }
  await ctx.db.insert("mediaFundingOpenBalances", { report });
  return true;
}

const syncKey = "cognitive-open-balances";
const minute = 60_000;
const latestReport = async (ctx: QueryCtx) => (await ctx.db.query("mediaFundingOpenBalances").order("desc").first())?.report;
const syncJob = (ctx: QueryCtx) => ctx.db.query("integrationSyncJobs").withIndex("by_key", q => q.eq("key", syncKey)).unique();

export const claimOpenBalanceSync = internalMutation({
  args: { leaseId: v.string() },
  returns: v.union(v.null(), v.object({
    report: cognitiveReport, etag: v.optional(v.string()), lastModified: v.optional(v.string())
  })),
  handler: async (ctx, { leaseId }) => {
    const job = await syncJob(ctx);
    const now = Date.now();
    if (job && Math.max(job.nextAllowedAt, job.leaseExpiresAt) > now) return null;
    const report = await latestReport(ctx);
    if (!report) return null;
    const update = { key: syncKey, leaseId, leaseExpiresAt: now + 4 * minute,
      nextAllowedAt: now + 14 * minute, lastAttemptAt: new Date(now).toISOString() };
    if (job) await ctx.db.patch(job._id, update);
    else await ctx.db.insert("integrationSyncJobs", update);
    const validators = job?.cognitive?.version === report.modifiedAt ? job.cognitive : undefined;
    return { report, etag: validators?.etag, lastModified: validators?.lastModified };
  }
});

export const finishOpenBalanceSync = internalMutation({
  args: {
    leaseId: v.string(), expectedVersion: v.string(),
    result: v.union(
      v.object({ kind: v.literal("failed"), retryAt: v.number() }),
      v.object({ kind: v.literal("unchanged") }),
      v.object({ kind: v.literal("downloaded"), rows: cognitiveReport.fields.rows, extraTabs: v.number(),
        etag: v.optional(v.string()), lastModified: v.optional(v.string()) })
    )
  },
  returns: v.boolean(),
  handler: async (ctx, { leaseId, expectedVersion, result }) => {
    const job = await requireSyncLease(ctx, syncKey, leaseId);
    const previous = await latestReport(ctx);
    if (result.kind === "failed" || !previous || previous.modifiedAt !== expectedVersion) {
      await ctx.db.patch(job._id, { leaseExpiresAt: 0, error: "Refresh failed",
        nextAllowedAt: Math.max(job.nextAllowedAt, result.kind === "failed" ? result.retryAt : 0) });
      return false;
    }
    const now = new Date().toISOString();
    let cognitive = job.cognitive;
    let changed = false;
    if (result.kind === "downloaded") {
      // An automatic check can update figures but never assign or relabel an account.
      if (previous.rows.length !== result.rows.length || result.rows.some((r, i) => {
        const old = previous.rows[i];
        return r.sheetId !== old.sheetId || r.account !== old.account || r.providerId !== old.providerId;
      })) throw fundingError("MEDIA_FUNDING_CONFLICT", "Account mapping changed");
      const next = { ...previous, rows: result.rows };
      if (!sameSource(previous, next)) {
        next.modifiedAt = now;
        changed = await storeOpenBalances(ctx, next, previous.rows.map(row => row.sheetId), expectedVersion);
      }
      cognitive = { version: next.modifiedAt, extraTabs: result.extraTabs, etag: result.etag, lastModified: result.lastModified };
    } else if (cognitive?.version !== expectedVersion || !(cognitive.etag || cognitive.lastModified)) {
      throw fundingError("MEDIA_FUNDING_CONFLICT", "Missing workbook validator");
    }
    await ctx.db.patch(job._id, { leaseExpiresAt: 0, lastSuccessAt: now, error: undefined, cognitive });
    return changed;
  }
});

const openBalanceFields = {
  cognitive: v.optional(cognitiveReport),
  cognitiveSync: v.optional(v.object({ checkedAt: v.optional(v.string()), failed: v.boolean(), extraTabs: v.number() }))
};
async function openBalanceData(ctx: QueryCtx) {
  const [cognitive, job] = await Promise.all([latestReport(ctx), syncJob(ctx)]);
  return { cognitive, cognitiveSync: { checkedAt: job?.lastSuccessAt, failed: !!job?.error, extraTabs: job?.cognitive?.extraTabs ?? 0 } };
}
export const openBalances = query({
  args: { serviceToken: v.string() }, returns: v.object(openBalanceFields),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    return openBalanceData(ctx);
  }
});

export const listOverview = query({
  args: { serviceToken: v.string(), includeOpenBalances: v.optional(v.boolean()) },
  returns: v.object({
    ...openBalanceFields,
    version: v.literal(1),
    currency: v.string(),
    coveredThrough: v.optional(v.string()),
    providers: v.array(providerResult),
    bankFunding: v.array(bankFundingResult),
    entries: v.array(entryResult),
    assignments: v.array(assignmentResult),
    paymentMethods: v.array(paymentMethodResult),
    summary: v.object({
      providers: v.number(),
      grossFunding: v.number(),
      fees: v.number(),
      netFunding: v.number(),
      spend: v.number(),
      estimatedBalance: v.union(v.number(), v.null())
    })
  }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const [providers, entries, assignments, sync, companies, postedFunding, settledFunding] = await Promise.all([
      requireBoundedRows(
        ctx.db.query("mediaFundingProviders").order("desc").take(maximumProviders + 1),
        maximumProviders,
        "There are too many media funding providers"
      ),
      requireBoundedRows(
        ctx.db.query("mediaFundingEntries").order("desc").take(maximumEntries + 1),
        maximumEntries,
        "There are too many media funding adjustments"
      ),
      requireBoundedRows(
        ctx.db.query("mediaFundingAssignments").order("desc").take(maximumAssignments + 1),
        maximumAssignments,
        "There are too many media funding assignments"
      ),
      ctx.db
        .query("mediaSpendSyncState")
        .withIndex("by_key", (q) => q.eq("key", "lemonmax"))
        .unique(),
      companyDirectory(ctx),
      ctx.db
        .query("bankTransactions")
        .withIndex("by_category_direction_status_date_id", (q) =>
          q.eq("category", mediaFundingBankCategory).eq("direction", "out").eq("status", "posted")
        )
        .take(maximumBankFundingTransactions + 1),
      ctx.db
        .query("bankTransactions")
        .withIndex("by_category_direction_status_date_id", (q) =>
          q.eq("category", mediaFundingBankCategory).eq("direction", "out").eq("status", "settled")
        )
        .take(maximumBankFundingTransactions + 1)
    ]);
    const fundingTransactions = await requireBoundedRows(
      [...postedFunding, ...settledFunding],
      maximumBankFundingTransactions,
      "There are too many classified ad account funding transactions"
    );
    const companiesById = new Map(companies.map((company) => [company.id, company]));
    const providerByCompanyId = new Map(providers.map((provider) => [provider.companyProviderId, provider]));
    const activeDate = sync?.coveredThrough ?? new Date().toISOString().slice(0, 10);
    const paymentMethods = await requireBoundedRows(ctx.db.query("mediaAccountPaymentMethods").take(maximumAssignments + 1), maximumAssignments, "There are too many account payment methods");
    const activeAssignmentCounts = new Map<string, number>();
    for (const assignment of assignments) {
      if (assignment.effectiveFrom <= activeDate && (!assignment.effectiveTo || assignment.effectiveTo >= activeDate)) {
        const key = String(assignment.providerId);
        activeAssignmentCounts.set(key, (activeAssignmentCounts.get(key) ?? 0) + 1);
      }
    }
    const bankFunding = [];
    const bankTotals = new Map<string, {
      count: number;
      excluded: number;
      fees: number;
      gross: number;
      net: number;
    }>();
    for (const transaction of fundingTransactions) {
      if (!transaction.matchedProviderId || transaction.amount <= 0) continue;
      const provider = providerByCompanyId.get(transaction.matchedProviderId);
      if (!provider || provider.bankFundingPaused) continue;
      const key = String(provider._id);
      const totals = bankTotals.get(key) ?? { count: 0, excluded: 0, fees: 0, gross: 0, net: 0 };
      const credit = calculateMediaFundingBankTransactionCredit(transaction, provider);
      if (!credit) continue;
      if (credit.status === "currency_mismatch") {
        totals.excluded += 1;
        bankTotals.set(key, totals);
        continue;
      }
      totals.count += 1;
      totals.gross += transaction.amount;
      totals.fees += credit.feeAmount;
      totals.net += credit.netAmount;
      bankTotals.set(key, totals);
      bankFunding.push({
        id: transaction.id,
        providerId: provider._id,
        companyProviderId: provider.companyProviderId,
        source: transaction.source,
        accountName: transaction.accountName,
        date: transaction.date,
        counterparty: transaction.counterparty,
        description: transaction.description,
        grossAmount: roundMediaFundingMoney(transaction.amount),
        feePercent: provider.defaultFeePercent,
        feeAmount: credit.feeAmount,
        netAmount: credit.netAmount,
        currency: transaction.currency
      });
    }
    const publicProviders = await Promise.all(providers.map(async (provider) => {
      const totals = await totalsForProvider(ctx, provider._id);
      if (!totals) throw fundingError("MEDIA_FUNDING_STATE", "Funding provider totals are missing");
      const company = companiesById.get(provider.companyProviderId);
      if (!company || company.type !== "supplier") {
        throw fundingError("MEDIA_FUNDING_STATE", "A funding provider is no longer linked to a supplier company");
      }
      const funding = bankTotals.get(String(provider._id)) ?? { count: 0, excluded: 0, fees: 0, gross: 0, net: 0 };
      const grossFunding = roundMediaFundingMoney(funding.gross);
      const fees = roundMediaFundingMoney(funding.fees);
      const netFunding = roundMediaFundingMoney(funding.net);
      const classifiedSpend = totals.classifiedSpend ?? emptyMediaClassifiedSpend();
      const billingRebuildPending = !totals.billingSpend || Boolean(totals.billingRebuildFrom);
      const billingSpend = billingRebuildPending ? null : totals.billingSpend!;
      const needsReviewSpend = billingSpend?.unclassified ?? 0;
      return {
        id: provider._id,
        companyProviderId: provider.companyProviderId,
        name: company.name,
        balanceVerified: Boolean(provider.balanceVerifiedAt),
        ...(provider.sourceReference ? { sourceReference: provider.sourceReference } : {}),
        defaultFeePercent: provider.defaultFeePercent,
        currency: provider.currency,
        openingBalance: provider.openingBalance,
        openingBalanceDate: provider.openingBalanceDate,
        grossFunding,
        fees,
        netFunding,
        adjustments: totals.adjustments,
        spend: totals.spend,
        bankFundingPaused: provider.bankFundingPaused === true,
        classifiedSpend,
        billingSpend,
        billingRebuildPending,
        needsReviewSpend,
        estimatedBalance: !provider.balanceVerifiedAt || provider.bankFundingPaused || funding.excluded > 0 || !billingSpend || billingSpend.unclassifiedRows > 0 ? null : calculateMediaFundingBalance({
          openingBalance: provider.openingBalance,
          netFunding,
          adjustments: totals.adjustments,
          spend: billingSpend.credit_line
        }),
        assignmentCount: activeAssignmentCounts.get(String(provider._id)) ?? 0,
        bankFundingCount: funding.count,
        excludedFundingCount: funding.excluded,
        createdAt: provider.createdAt,
        updatedAt: provider.updatedAt
      };
    }));
    return {
      ...(args.includeOpenBalances ? await openBalanceData(ctx) : {}),
      version: 1 as const,
      currency: mediaFundingCurrency,
      ...(sync?.coveredThrough ? { coveredThrough: sync.coveredThrough } : {}),
      providers: publicProviders,
      bankFunding: bankFunding.sort((left, right) => right.date.localeCompare(left.date) || left.id.localeCompare(right.id)),
      entries: entries.map((entry) => ({
        id: entry._id,
        providerId: entry.providerId,
        type: entry.type,
        date: entry.date,
        netAmount: entry.netAmount,
        ...(entry.note ? { note: entry.note } : {}),
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt
      })),
      paymentMethods: paymentMethods.map(({ _id, providerId, platform, accountId, method, reference, effectiveFrom, effectiveTo }) => ({ id: _id, ...(providerId ? { providerId } : {}), platform, accountId, method, ...(reference ? { reference } : {}), effectiveFrom, ...(effectiveTo ? { effectiveTo } : {}) })),
      assignments: assignments.map((assignment) => ({
        id: assignment._id,
        providerId: assignment.providerId,
        scope: assignment.scope,
        targetKey: assignment.targetKey,
        businessManagerKey: assignment.businessManagerKey,
        platform: assignment.platform,
        businessManagerId: assignment.businessManagerId,
        ...(assignment.businessManagerName ? { businessManagerName: assignment.businessManagerName } : {}),
        ...(assignment.accountId ? { accountId: assignment.accountId } : {}),
        ...(assignment.accountName ? { accountName: assignment.accountName } : {}),
        ...(assignment.billingType ? { billingType: assignment.billingType } : {}),
        effectiveFrom: assignment.effectiveFrom,
        ...(assignment.effectiveTo ? { effectiveTo: assignment.effectiveTo } : {}),
        ...(assignment.autoPattern ? { autoPattern: assignment.autoPattern } : {}),
        createdAt: assignment.createdAt,
        updatedAt: assignment.updatedAt
      })),
      summary: {
        providers: publicProviders.length,
        grossFunding: roundMediaFundingMoney(publicProviders.reduce((total, provider) => total + provider.grossFunding, 0)),
        fees: roundMediaFundingMoney(publicProviders.reduce((total, provider) => total + provider.fees, 0)),
        netFunding: roundMediaFundingMoney(publicProviders.reduce((total, provider) => total + provider.netFunding, 0)),
        spend: roundMediaFundingMoney(publicProviders.reduce((total, provider) => total + provider.spend, 0)),
        estimatedBalance: publicProviders.some((provider) => provider.estimatedBalance === null) ? null : roundMediaFundingMoney(publicProviders.reduce((total, provider) => total + (provider.estimatedBalance ?? 0), 0))
      }
    };
  }
});

export const listSupplierCompanies = query({
  args: { serviceToken: v.string() },
  returns: v.array(v.object({ id: v.string(), name: v.string(), type: v.literal("supplier"), tags: v.array(v.string()), aliases: v.array(v.string()) })),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    return (await companyDirectory(ctx)).filter(company => company.type === "supplier")
      .map(company => ({ id: company.id, name: company.name, type: "supplier" as const, tags: [], aliases: [] }));
  }
});

export const createProvider = mutation({
  args: {
    serviceToken: v.string(),
    companyProviderId: v.string(),
    newSupplierName: v.optional(v.string()),
    defaultFeePercent: v.number(),
    openingBalance: v.number(),
    openingBalanceDate: v.string(),
    balanceVerified: v.boolean(),
    createdAt: v.string()
  },
  returns: v.id("mediaFundingProviders"),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    let company;
    if (args.newSupplierName !== undefined) {
      if (args.companyProviderId) throw fundingError("INVALID_MEDIA_FUNDING", "Choose an existing supplier or enter a new name");
      const name = cleanLabel(args.newSupplierName);
      if (!name) throw fundingError("INVALID_MEDIA_FUNDING", "Supplier name is required");
      const state = await ctx.db.query("dashboardState").withIndex("by_key", q => q.eq("key", "default")).unique();
      if (!state) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Dashboard is not initialized");
      if (state.providers.some(item => item.name.trim().toLowerCase() === name.toLowerCase())) {
        throw fundingError("MEDIA_FUNDING_CONFLICT", "A company with this name already exists; select that supplier");
      }
      company = { id: `supplier-${crypto.randomUUID()}`, name, type: "supplier" as const, tags: [], aliases: [], source: "manual" as const, createdAt: args.createdAt };
      await ctx.db.patch(state._id, { providers: [...state.providers, company],
        updatedAt: new Date(Math.max(Date.now(), Date.parse(state.updatedAt) + 1)).toISOString() });
    } else company = await requireCompanyProvider(ctx, args.companyProviderId);
    requireFeePercent(args.defaultFeePercent);
    requireOpeningBalance(args.openingBalance, "Opening balance");
    requireIsoDate(args.openingBalanceDate, "Opening balance date");
    if (args.openingBalanceDate > financeOperatingDate()) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Opening balance date cannot be in the future");
    }
    if (Number.isNaN(Date.parse(args.createdAt))) throw fundingError("INVALID_MEDIA_FUNDING", "Creation timestamp is invalid");
    const duplicate = await ctx.db
      .query("mediaFundingProviders")
      .withIndex("by_company_provider_id", (q) => q.eq("companyProviderId", company.id))
      .unique();
    if (duplicate) throw fundingError("MEDIA_FUNDING_CONFLICT", "This supplier company is already a funding provider");
    const providerId = await ctx.db.insert("mediaFundingProviders", {
      companyProviderId: company.id,
      defaultFeePercent: args.defaultFeePercent,
      currency: mediaFundingCurrency,
      openingBalance: roundMediaFundingMoney(args.openingBalance),
      openingBalanceDate: args.openingBalanceDate,
      ...(args.balanceVerified ? { balanceVerifiedAt: args.createdAt } : {}),
      createdAt: args.createdAt,
      updatedAt: args.createdAt
    });
    await ctx.db.insert("mediaFundingProviderTotals", zeroTotals(providerId, args.createdAt));
    return providerId;
  }
});

export const updateProvider = mutation({
  args: {
    serviceToken: v.string(),
    providerId: v.id("mediaFundingProviders"),
    companyProviderId: v.string(),
    defaultFeePercent: v.number(),
    openingBalance: v.number(),
    openingBalanceDate: v.string(),
    balanceVerified: v.boolean(),
    updatedAt: v.string()
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const provider = await requireProvider(ctx, args.providerId);
    const company = await requireCompanyProvider(ctx, args.companyProviderId);
    requireFeePercent(args.defaultFeePercent);
    requireOpeningBalance(args.openingBalance, "Opening balance");
    requireIsoDate(args.openingBalanceDate, "Opening balance date");
    if (args.openingBalanceDate > financeOperatingDate()) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Opening balance date cannot be in the future");
    }
    if (Number.isNaN(Date.parse(args.updatedAt))) throw fundingError("INVALID_MEDIA_FUNDING", "Update timestamp is invalid");
    const duplicate = await ctx.db
      .query("mediaFundingProviders")
      .withIndex("by_company_provider_id", (q) => q.eq("companyProviderId", company.id))
      .unique();
    if (duplicate && duplicate._id !== provider._id) {
      throw fundingError("MEDIA_FUNDING_CONFLICT", "This supplier company is already a funding provider");
    }
    const next = {
      companyProviderId: company.id,
      ...(provider.bankFundingPaused !== undefined ? { bankFundingPaused: provider.bankFundingPaused } : {}),
      defaultFeePercent: args.defaultFeePercent,
      currency: mediaFundingCurrency,
      openingBalance: roundMediaFundingMoney(args.openingBalance),
      openingBalanceDate: args.openingBalanceDate,
      balanceVerifiedAt: args.balanceVerified ? args.updatedAt : undefined,
      createdAt: provider.createdAt,
      updatedAt: args.updatedAt
    };
    await ctx.db.patch(provider._id, next);
    await recalculateProviderTotals(ctx, { _id: provider._id, openingBalanceDate: next.openingBalanceDate }, args.updatedAt);
    return null;
  }
});

export const saveSourceReference = mutation({
  args: { serviceToken: v.string(), providerId: v.id("mediaFundingProviders"), expectedUpdatedAt: v.string(), reference: mediaFundingSourceReference, updatedAt: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const provider = await requireProvider(ctx, args.providerId);
    if (provider.updatedAt !== args.expectedUpdatedAt) throw fundingError("MEDIA_FUNDING_CONFLICT", "Provider changed since the source review was prepared");
    const reference = args.reference;
    if (!reference.url.startsWith("https://docs.google.com/spreadsheets/d/") || reference.url.length > 500
      || !Number.isFinite(Date.parse(reference.observedAt)) || !Number.isFinite(Date.parse(args.updatedAt))
      || reference.balances.length > 20 || reference.commissionTerms.length > 4000 || reference.notes.length > 4000) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Invalid spreadsheet source reference");
    }
    for (const balance of reference.balances) {
      if (!cleanLabel(balance.label)) throw fundingError("INVALID_MEDIA_FUNDING", "Reported balance needs a label");
      if (balance.amount !== null) requireOpeningBalance(balance.amount, "Reported balance");
    }
    await ctx.db.patch(provider._id, { sourceReference: reference, updatedAt: args.updatedAt });
    return null;
  }
});

// Explicit reconciliation only: the user must establish that billing did not change historically.
// Existing ownership, dates and nonempty classifications cannot be overwritten by this operation.
export const classifyAssignmentHistory = mutation({
  args: {
    serviceToken: v.string(), providerId: v.id("mediaFundingProviders"),
    accounts: v.array(v.object({ platform: v.string(), accountId: v.string(), billingType })),
    updatedAt: v.string()
  },
  returns: mutationResult,
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    await requireProvider(ctx, args.providerId);
    if (args.accounts.length < 1 || args.accounts.length > 200 || !Number.isFinite(Date.parse(args.updatedAt))) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Select between 1 and 200 accounts with a valid timestamp");
    }
    const changes: Doc<"mediaFundingAssignments">[] = [];
    const choices = new Map<string, "card" | "credit_line">();
    for (const account of args.accounts) {
      const key = mediaFundingTargetKey({ scope: "ad_account", platform: requireExternalId(account.platform, "Platform"), accountId: requireExternalId(account.accountId, "Account ID"), businessManagerId: "unused" });
      if (choices.has(key)) throw fundingError("INVALID_MEDIA_FUNDING", "Duplicate account");
      choices.set(key, account.billingType);
      const history = await requireBoundedRows(ctx.db.query("mediaFundingAssignments").withIndex("by_target_and_effective_from", q => q.eq("targetKey", key)).take(maximumAssignmentsPerTarget + 1), maximumAssignmentsPerTarget, "Too much account history");
      if (!history.length || history.some(item => item.providerId !== args.providerId || (item.billingType && item.billingType !== account.billingType))) {
        throw fundingError("MEDIA_FUNDING_CONFLICT", "Account ownership or billing conflicts with the reviewed sheet");
      }
      changes.push(...history.filter(item => !item.billingType));
    }
    if (!changes.length) return {};
    for (const item of changes) await ctx.db.patch(item._id, { billingType: choices.get(item.targetKey)!, updatedAt: args.updatedAt });
    return requestBillingRebuild(ctx, new Set([args.providerId]), changes.map(item => item.effectiveFrom).sort()[0], args.updatedAt);
  }
});

export const setBankFundingPaused = mutation({
  args: { serviceToken: v.string(), providerId: v.id("mediaFundingProviders"), paused: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    await requireProvider(ctx, args.providerId);
    await ctx.db.patch(args.providerId, { bankFundingPaused: args.paused, updatedAt: new Date().toISOString() });
    return null;
  }
});

export const deleteProvider = mutation({
  args: {
    serviceToken: v.string(),
    providerId: v.id("mediaFundingProviders")
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const provider = await requireProvider(ctx, args.providerId);
    const [entry, assignment, spendDay, bankFunding, totals] = await Promise.all([
      ctx.db
        .query("mediaFundingEntries")
        .withIndex("by_provider_and_date", (q) => q.eq("providerId", provider._id))
        .first(),
      ctx.db
        .query("mediaFundingAssignments")
        .withIndex("by_provider_and_effective_from", (q) => q.eq("providerId", provider._id))
        .first(),
      ctx.db
        .query("mediaFundingSpendDaily")
        .withIndex("by_provider_and_date", (q) => q.eq("providerId", provider._id))
        .first(),
      ctx.db
        .query("bankTransactions")
        .withIndex("by_matched_provider_category_date_id", (q) =>
          q.eq("matchedProviderId", provider.companyProviderId).eq("category", mediaFundingBankCategory)
        )
        .first(),
      totalsForProvider(ctx, provider._id)
    ]);
    if (entry || assignment || spendDay || bankFunding) {
      throw fundingError(
        "MEDIA_FUNDING_CONFLICT",
        "Remove this provider's adjustments and assignments, and reclassify its bank funding, before deleting it"
      );
    }
    if (totals) await ctx.db.delete(totals._id);
    await ctx.db.delete(provider._id);
    return null;
  }
});

export const createEntry = mutation({
  args: {
    serviceToken: v.string(),
    providerId: v.id("mediaFundingProviders"),
    type: entryType,
    date: v.string(),
    adjustmentAmount: v.number(),
    note: v.string(),
    createdAt: v.string()
  },
  returns: v.id("mediaFundingEntries"),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const provider = await requireProvider(ctx, args.providerId);
    requireIsoDate(args.date, "Entry date");
    if (args.date <= provider.openingBalanceDate) {
      throw fundingError(
        "INVALID_MEDIA_FUNDING",
        `Entry date must be after the opening balance date (${provider.openingBalanceDate})`
      );
    }
    if (args.date > financeOperatingDate()) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Adjustment date cannot be in the future");
    }
    if (Number.isNaN(Date.parse(args.createdAt))) throw fundingError("INVALID_MEDIA_FUNDING", "Creation timestamp is invalid");
    const note = cleanNote(args.note, true);
    const totals = await totalsForProvider(ctx, provider._id);
    if (!totals) throw fundingError("MEDIA_FUNDING_STATE", "Funding provider totals are missing");
    const adjustmentAmount = args.adjustmentAmount;
    if (!Number.isFinite(adjustmentAmount) || adjustmentAmount === 0 || Math.abs(adjustmentAmount) > 1_000_000_000) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Adjustment amount must be a non-zero number");
    }
    const netAmount = roundMediaFundingMoney(adjustmentAmount);
    const entryId = await ctx.db.insert("mediaFundingEntries", {
      providerId: provider._id,
      type: "adjustment",
      date: args.date,
      netAmount,
      note,
      createdAt: args.createdAt,
      updatedAt: args.createdAt
    });
    await ctx.db.patch(totals._id, {
      adjustments: roundMediaFundingMoney(totals.adjustments + netAmount),
      updatedAt: args.createdAt
    });
    return entryId;
  }
});

export const deleteEntry = mutation({
  args: {
    serviceToken: v.string(),
    entryId: v.id("mediaFundingEntries"),
    updatedAt: v.string()
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Funding entry was not found");
    const provider = await requireProvider(ctx, entry.providerId);
    const totals = await totalsForProvider(ctx, provider._id);
    await ctx.db.delete(entry._id);
    if (!totals || entry.date <= provider.openingBalanceDate) return null;
    await ctx.db.patch(totals._id, {
      adjustments: roundMediaFundingMoney(totals.adjustments - entry.netAmount),
      updatedAt: args.updatedAt
    });
    return null;
  }
});

export const providerForCompany = query({
  args: {
    serviceToken: v.string(),
    companyProviderId: v.string()
  },
  returns: v.union(v.null(), v.object({ id: v.id("mediaFundingProviders") })),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const companyProviderId = requireExternalId(args.companyProviderId, "Company ID");
    const provider = await ctx.db
      .query("mediaFundingProviders")
      .withIndex("by_company_provider_id", (q) => q.eq("companyProviderId", companyProviderId))
      .unique();
    return provider ? { id: provider._id } : null;
  }
});

export const assignTargets = mutation({
  args: {
    serviceToken: v.string(),
    providerId: v.id("mediaFundingProviders"),
    onlyUnassigned: v.optional(v.boolean()),
    effectiveFrom: v.string(),
    targets: v.array(assignmentTarget),
    updatedAt: v.string()
  },
  returns: mutationResult,
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    await requireProvider(ctx, args.providerId);
    requireIsoDate(args.effectiveFrom, "Assignment effective date");
    if (args.targets.length === 0 || args.targets.length > 200) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Select between 1 and 200 funding targets");
    }
    if (args.targets.some((target) => target.billingType !== undefined && target.billingType !== "card" && target.billingType !== "credit_line")) {
      throw fundingError("INVALID_MEDIA_FUNDING", "Invalid account billing type");
    }
    const targetKeys = new Set<string>();
    const affectedProviders = new Set<Id<"mediaFundingProviders">>([args.providerId]);
    for (const rawTarget of args.targets) {
      const platform = requireExternalId(rawTarget.platform, "Platform");
      const businessManagerId = requireExternalId(rawTarget.businessManagerId, "Business manager ID");
      const accountId = rawTarget.scope === "ad_account"
        ? requireExternalId(rawTarget.accountId ?? "", "Ad account ID")
        : undefined;
      const target = {
        scope: rawTarget.scope,
        platform,
        businessManagerId,
        ...(cleanLabel(rawTarget.businessManagerName) ? { businessManagerName: cleanLabel(rawTarget.businessManagerName) } : {}),
        ...(accountId ? { accountId } : {}),
        ...(cleanLabel(rawTarget.accountName) ? { accountName: cleanLabel(rawTarget.accountName) } : {})
      };
      const targetKey = mediaFundingTargetKey(target);
      if (targetKeys.has(targetKey)) throw fundingError("INVALID_MEDIA_FUNDING", "Funding targets contain a duplicate");
      targetKeys.add(targetKey);
      const exclusions = await requireBoundedRows(
        await ctx.db.query("mediaFundingAutomationExclusions").withIndex("by_target", (q) => q.eq("targetKey", targetKey)).take(maximumAssignmentsPerTarget + 1),
        maximumAssignmentsPerTarget, "This target has too many automatic-assignment exclusions"
      );
      for (const exclusion of exclusions) {
        if (!exclusion.effectiveTo || exclusion.effectiveTo >= args.effectiveFrom) {
          if (exclusion.effectiveFrom >= args.effectiveFrom) await ctx.db.delete(exclusion._id);
          else await ctx.db.patch(exclusion._id, { effectiveTo: shiftIsoDate(args.effectiveFrom, -1) });
        }
      }
      const businessManagerKey = mediaFundingBusinessManagerKey(platform, businessManagerId);

      if (target.scope === "ad_account") {
        const parentKey = `business_manager:${businessManagerKey}`;
        const parentAssignments = await requireBoundedRows(
          await ctx.db
            .query("mediaFundingAssignments")
            .withIndex("by_target_and_effective_from", (q) => q.eq("targetKey", parentKey))
            .take(maximumAssignmentsPerTarget + 1),
          maximumAssignmentsPerTarget,
          "This business manager has too much assignment history"
        );
        if (parentAssignments.some((assignment) => assignmentOverlapsFrom(assignment, args.effectiveFrom))) {
          throw fundingError(
            "MEDIA_FUNDING_CONFLICT",
            "This ad account is already controlled by a business manager assignment. Remove the BM assignment first."
          );
        }
      } else {
        const children = await requireBoundedRows(
          await ctx.db
            .query("mediaFundingAssignments")
            .withIndex("by_business_manager_and_effective_from", (q) => q.eq("businessManagerKey", businessManagerKey))
            .take(maximumAssignmentsPerBusinessManager + 1),
          maximumAssignmentsPerBusinessManager,
          "This business manager has too many account assignments"
        );
        if (children.some((assignment) => assignment.scope === "ad_account" && assignmentOverlapsFrom(assignment, args.effectiveFrom))) {
          throw fundingError(
            "MEDIA_FUNDING_CONFLICT",
            "This business manager contains account-level assignments. Remove them before assigning the whole BM."
          );
        }
      }

      const existingTargetAssignments = await requireBoundedRows(
        await ctx.db
          .query("mediaFundingAssignments")
          .withIndex("by_target_and_effective_from", (q) => q.eq("targetKey", targetKey))
          .take(maximumAssignmentsPerTarget + 1),
        maximumAssignmentsPerTarget,
        "This target has too much assignment history"
      );
      if (args.onlyUnassigned && existingTargetAssignments.length) {
        throw fundingError("MEDIA_FUNDING_CONFLICT", "Account was assigned after the import was prepared");
      }
      for (const existing of existingTargetAssignments) {
        if (!assignmentOverlapsFrom(existing, args.effectiveFrom)) continue;
        affectedProviders.add(existing.providerId);
        if (existing.effectiveFrom >= args.effectiveFrom) {
          await ctx.db.delete(existing._id);
        } else {
          await ctx.db.patch(existing._id, {
            effectiveTo: shiftIsoDate(args.effectiveFrom, -1),
            updatedAt: args.updatedAt
          });
        }
      }
      await ctx.db.insert("mediaFundingAssignments", {
        providerId: args.providerId,
        ...(rawTarget.billingType ? { billingType: rawTarget.billingType } : {}),
        scope: target.scope,
        targetKey,
        businessManagerKey,
        platform,
        businessManagerId,
        ...(target.businessManagerName ? { businessManagerName: target.businessManagerName } : {}),
        ...(target.accountId ? { accountId: target.accountId } : {}),
        ...(target.accountName ? { accountName: target.accountName } : {}),
        effectiveFrom: args.effectiveFrom,
        createdAt: args.updatedAt,
        updatedAt: args.updatedAt
      });
    }
    return requestBillingRebuild(ctx, affectedProviders, args.effectiveFrom, args.updatedAt);
  }
});

export const deleteAssignment = mutation({
  args: {
    serviceToken: v.string(),
    assignmentId: v.id("mediaFundingAssignments")
  },
  returns: mutationResult,
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    const assignment = await ctx.db.get(args.assignmentId);
    if (!assignment) throw fundingError("MEDIA_FUNDING_NOT_FOUND", "Funding assignment was not found");
    await ctx.db.insert("mediaFundingAutomationExclusions", {
      targetKey: assignment.targetKey,
      effectiveFrom: assignment.effectiveFrom,
      ...(assignment.effectiveTo ? { effectiveTo: assignment.effectiveTo } : {}),
      createdAt: new Date().toISOString()
    });
    await ctx.db.delete(assignment._id);
    return requestBillingRebuild(ctx, new Set([assignment.providerId]), assignment.effectiveFrom, new Date().toISOString());
  }
});

export const rebuildDate = mutation({
  args: {
    serviceToken: v.string(),
    date: v.string(),
    updatedAt: v.string()
  },
  returns: v.object({ providers: v.number(), spend: v.number(), automaticallyAssigned: v.number() }),
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.date, "Rebuild date");
    const spendRows = await requireBoundedRows(
      await ctx.db
        .query("mediaSpendDaily")
        .withIndex("by_date", (q) => q.eq("date", args.date))
        .take(maximumSpendRowsPerDate + 1),
      maximumSpendRowsPerDate,
      "Media spend day is too large to allocate"
    );
    const assignments = await requireBoundedRows(
      await ctx.db
        .query("mediaFundingAssignments")
        .withIndex("by_effective_from")
        .take(maximumAssignments + 1),
      maximumAssignments,
      "There are too many media funding assignments to allocate"
    );
    const exclusions = await requireBoundedRows(
      await ctx.db.query("mediaFundingAutomationExclusions").withIndex("by_effective_from", (q) => q.lte("effectiveFrom", args.date)).take(maximumAssignments + 1),
      maximumAssignments, "There are too many automatic-assignment exclusions"
    );
    const inferred = inferMediaFundingAssignments(spendRows, assignments.map((assignment) => ({ ...assignment, id: assignment._id })), args.date, exclusions);
    if (assignments.length + inferred.filter((item) => !item.extendAssignmentId).length > maximumAssignments) {
      throw fundingError("MEDIA_FUNDING_LIMIT", "There are too many media funding assignments to allocate");
    }
    if (inferred.length) await invalidateMediaActions(ctx);
    for (const item of inferred) {
      if (item.extendAssignmentId) {
        const existing = assignments.find((assignment) => assignment._id === item.extendAssignmentId)!;
        await ctx.db.patch(existing._id, { effectiveFrom: args.date, updatedAt: args.updatedAt });
        existing.effectiveFrom = args.date;
        continue;
      }
      const assignment = {
        ...item.target,
        providerId: item.providerId as Id<"mediaFundingProviders">,
        targetKey: mediaFundingTargetKey(item.target),
        businessManagerKey: mediaFundingBusinessManagerKey(item.target.platform, item.target.businessManagerId),
        effectiveFrom: item.effectiveFrom,
        ...(item.effectiveTo ? { effectiveTo: item.effectiveTo } : {}),
        autoPattern: item.pattern,
        createdAt: args.updatedAt,
        updatedAt: args.updatedAt
      };
      const id = await ctx.db.insert("mediaFundingAssignments", assignment);
      assignments.push({ ...assignment, _id: id, _creationTime: Date.parse(args.updatedAt) });
    }
    const paymentMethods = (await requireBoundedRows(ctx.db.query("mediaAccountPaymentMethods").withIndex("by_effective_from", (q) => q.lte("effectiveFrom", args.date)).take(maximumAssignments + 1), maximumAssignments, "There are too many account payment methods")).map((item) => ({ ...item, id: item._id }));
    const activeAssignments = assignments.filter((assignment) => assignment.effectiveFrom <= args.date && (!assignment.effectiveTo || assignment.effectiveTo >= args.date));
    const accountAssignments = new Map<string, Doc<"mediaFundingAssignments">>();
    const businessManagerAssignments = new Map<string, Doc<"mediaFundingAssignments">>();
    for (const assignment of activeAssignments) {
      const destination = assignment.scope === "ad_account" ? accountAssignments : businessManagerAssignments;
      if (destination.has(assignment.targetKey)) {
        throw fundingError("MEDIA_FUNDING_CONFLICT", "Overlapping funding assignments must be resolved before spend can be allocated");
      }
      destination.set(assignment.targetKey, assignment);
    }

    type Allocation = {
      providerId: Id<"mediaFundingProviders">;
      currency: string;
      spend: number;
      classifiedSpend: MediaClassifiedSpend;
      billingSpend: MediaFundingBillingSpend;
      accountIds: Set<string>;
      businessManagerIds: Set<string>;
    };
    const allocations = new Map<string, Allocation>();
    const providerCache = new Map<string, Doc<"mediaFundingProviders">>();
    const providerTotalsCache = new Map<string, Doc<"mediaFundingProviderTotals">>();
    for (const row of spendRows) {
      const accountTargetKey = `ad_account:${mediaFundingAccountKey(row.platform, row.accountId)}`;
      const businessManagerTargetKey = `business_manager:${mediaFundingBusinessManagerKey(row.platform, row.businessManagerId)}`;
      const assignment = accountAssignments.get(accountTargetKey) ?? businessManagerAssignments.get(businessManagerTargetKey);
      if (!assignment) continue;
      let provider = providerCache.get(String(assignment.providerId));
      if (!provider) {
        provider = await requireProvider(ctx, assignment.providerId);
        providerCache.set(String(provider._id), provider);
        const totals = await totalsForProvider(ctx, provider._id);
        if (!totals) throw fundingError("MEDIA_FUNDING_STATE", "Funding provider totals are missing");
        providerTotalsCache.set(String(provider._id), totals);
      }
      if (provider.currency !== row.currency) {
        throw fundingError(
          "MEDIA_FUNDING_CURRENCY_CONFLICT",
          `The funding provider is ${provider.currency}, but assigned media spend is ${row.currency}`
        );
      }
      const key = `${String(provider._id)}:${row.currency}`;
      const allocation = allocations.get(key) ?? {
        providerId: provider._id,
        currency: row.currency,
        spend: 0,
        classifiedSpend: emptyMediaClassifiedSpend(),
        billingSpend: emptyMediaFundingBillingSpend(),
        accountIds: new Set<string>(),
        businessManagerIds: new Set<string>()
      };
      allocation.spend += row.spend;
      if (assignment.billingType) allocation.billingSpend[assignment.billingType] += row.spend;
      else {
        allocation.billingSpend.unclassified += row.spend;
        if (row.spend !== 0) allocation.billingSpend.unclassifiedRows += 1;
      }
      const payment = resolveMediaPaymentMethod(paymentMethods, row);
      const method = payment?.method;
      if (method && method !== "needs_review" && (method !== "provider_funded" || payment?.providerId === assignment.providerId)) allocation.classifiedSpend[method] += row.spend;
      allocation.accountIds.add(`${row.platform}:${row.accountId}`);
      allocation.businessManagerIds.add(`${row.platform}:${row.businessManagerId}`);
      allocations.set(key, allocation);
    }

    const existingRows = await requireBoundedRows(
      await ctx.db
        .query("mediaFundingSpendDaily")
        .withIndex("by_date", (q) => q.eq("date", args.date))
        .take(maximumProviders + 1),
      maximumProviders,
      "There are too many provider summaries for this date"
    );
    const nextRows = new Map([...allocations.values()].map((allocation) => {
      const key = [String(allocation.providerId), args.date, allocation.currency].map(encodeURIComponent).join(":");
      const spend = roundMediaFundingMoney(allocation.spend);
      return [key, {
        key,
        providerId: allocation.providerId,
        date: args.date,
        currency: allocation.currency,
        spend,
        billingSpend: allocateBillingCents(allocation.billingSpend, spend),
        billingRevision: providerTotalsCache.get(String(allocation.providerId))!.billingRevision ?? 0,
        classifiedSpend: Object.fromEntries(Object.entries(allocation.classifiedSpend).map(([method, spend]) => [method, roundMediaFundingMoney(spend)])) as unknown as MediaClassifiedSpend,
        accountCount: allocation.accountIds.size,
        businessManagerCount: allocation.businessManagerIds.size,
        updatedAt: args.updatedAt
      }] as const;
    }));
    const classificationDeltas = new Map<string, MediaClassifiedSpend>();
    const billingDeltas = new Map<string, MediaFundingBillingSpend>();
    for (const [sign, rows] of [[-1, existingRows], [1, [...nextRows.values()]]] as const) {
      for (const row of rows) {
        const delta = classificationDeltas.get(String(row.providerId)) ?? emptyMediaClassifiedSpend();
        for (const method of ["provider_funded", "own_card", "meta_credit_line"] as const) delta[method] += sign * (row.classifiedSpend?.[method] ?? 0);
        classificationDeltas.set(String(row.providerId), delta);
        const billingDelta = billingDeltas.get(String(row.providerId)) ?? emptyMediaFundingBillingSpend();
        for (const key of billingSpendKeys) billingDelta[key] += sign * (row.billingSpend?.[key] ?? 0);
        billingDeltas.set(String(row.providerId), billingDelta);
      }
    }
    const spendDeltas = new Map<string, { providerId: Id<"mediaFundingProviders">; delta: number }>();
    for (const existing of existingRows) {
      spendDeltas.set(String(existing.providerId), {
        providerId: existing.providerId,
        delta: (spendDeltas.get(String(existing.providerId))?.delta ?? 0) - existing.spend
      });
      const next = nextRows.get(existing.key);
      if (next) await ctx.db.replace(existing._id, next);
      else await ctx.db.delete(existing._id);
    }
    const existingKeys = new Set(existingRows.map((row) => row.key));
    for (const next of nextRows.values()) {
      const current = spendDeltas.get(String(next.providerId));
      spendDeltas.set(String(next.providerId), {
        providerId: next.providerId,
        delta: (current?.delta ?? 0) + next.spend
      });
      if (!existingKeys.has(next.key)) await ctx.db.insert("mediaFundingSpendDaily", next);
    }
    for (const { providerId, delta } of spendDeltas.values()) {
      const classificationDelta = classificationDeltas.get(String(providerId)) ?? emptyMediaClassifiedSpend();
      const billingDelta = billingDeltas.get(String(providerId)) ?? emptyMediaFundingBillingSpend();
      if (Math.abs(delta) < 0.000001 && [...Object.values(classificationDelta), ...Object.values(billingDelta)].every((value) => Math.abs(value) < 0.000001)) continue;
      const provider = await requireProvider(ctx, providerId);
      if (args.date <= provider.openingBalanceDate) continue;
      const totals = await totalsForProvider(ctx, providerId);
      if (!totals) throw fundingError("MEDIA_FUNDING_STATE", "Funding provider totals are missing");
      const classifiedSpend = { ...(totals.classifiedSpend ?? emptyMediaClassifiedSpend()) };
      for (const method of ["provider_funded", "own_card", "meta_credit_line"] as const) classifiedSpend[method] = roundMediaFundingMoney(classifiedSpend[method] + classificationDelta[method]);
      const billingSpend = totals.billingSpend ? { ...totals.billingSpend } : undefined;
      if (billingSpend) for (const key of billingSpendKeys) billingSpend[key] += billingDelta[key];
      await ctx.db.patch(totals._id, {
        spend: roundMediaFundingMoney(totals.spend + delta),
        classifiedSpend,
        ...(billingSpend ? { billingSpend: roundBillingSpend(billingSpend) } : {}),
        updatedAt: args.updatedAt
      });
    }
    return {
      providers: nextRows.size,
      automaticallyAssigned: inferred.length,
      spend: roundMediaFundingMoney([...nextRows.values()].reduce((total, row) => total + row.spend, 0))
    };
  }
});

export const setPaymentMethods = mutation({
  args: { serviceToken: v.string(), targets: v.array(v.object({ platform: v.string(), accountId: v.string() })), method: paymentMethod, reference: v.optional(v.string()), effectiveFrom: v.string(), updatedAt: v.string() },
  returns: mutationResult,
  handler: async (ctx, args) => {
    requireServiceToken(args.serviceToken);
    requireIsoDate(args.effectiveFrom, "Payment method effective date");
    if (!args.targets.length || args.targets.length > 200) throw fundingError("INVALID_MEDIA_FUNDING", "Select between 1 and 200 ad accounts");
    const reference = cleanLabel(args.reference);
    const assignments = args.method === "provider_funded" ? (await requireBoundedRows(ctx.db.query("mediaFundingAssignments").take(maximumAssignments + 1), maximumAssignments, "Too many provider assignments")).map((a) => ({ ...a, id: a._id })) : [];
    const seen = new Set<string>();
    for (const raw of args.targets) {
      const platform = requireExternalId(raw.platform, "Platform"), accountId = requireExternalId(raw.accountId, "Ad account ID");
      if (args.method === "meta_credit_line" && platform !== "Facebook") throw fundingError("INVALID_MEDIA_FUNDING", "Meta credit line is only available for Facebook accounts");
      const key = mediaFundingAccountKey(platform, accountId);
      if (seen.has(key)) throw fundingError("INVALID_MEDIA_FUNDING", "Duplicate account");
      seen.add(key);
      let providerId: Id<"mediaFundingProviders"> | undefined;
      if (args.method === "provider_funded") {
        const direct = assignments.filter((a) => a.scope === "ad_account" && a.platform === platform && a.accountId === accountId && a.effectiveFrom <= args.effectiveFrom && (!a.effectiveTo || a.effectiveTo >= args.effectiveFrom)).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
        if (direct) providerId = direct.providerId;
        else {
          const rows = await requireBoundedRows(ctx.db.query("mediaSpendDaily").withIndex("by_account_and_date", (q) => q.eq("accountId", accountId)).take(maximumSpendRowsPerDate + 1), maximumSpendRowsPerDate, "Too much account history to resolve its provider");
          const account = rows.filter((row) => row.platform === platform).sort((a, b) => b.date.localeCompare(a.date))[0];
          providerId = (account ? resolveMediaFundingAssignment(assignments, { ...account, date: args.effectiveFrom }) : undefined)?.providerId as Id<"mediaFundingProviders"> | undefined;
        }
        if (!providerId) throw fundingError("INVALID_MEDIA_FUNDING", "Assign an account provider before confirming provider funding");
      }
      const existing = await requireBoundedRows(ctx.db.query("mediaAccountPaymentMethods").withIndex("by_account", (q) => q.eq("platform", platform).eq("accountId", accountId)).take(maximumAssignmentsPerTarget + 1), maximumAssignmentsPerTarget, "Too much payment method history");
      for (const item of existing) {
        if (item.effectiveTo && item.effectiveTo < args.effectiveFrom) continue;
        if (item.effectiveFrom >= args.effectiveFrom) await ctx.db.delete(item._id);
        else await ctx.db.patch(item._id, { effectiveTo: shiftIsoDate(args.effectiveFrom, -1), updatedAt: args.updatedAt });
      }
      await ctx.db.insert("mediaAccountPaymentMethods", { ...(providerId ? { providerId } : {}), platform, accountId, method: args.method, ...(reference ? { reference } : {}), effectiveFrom: args.effectiveFrom, updatedAt: args.updatedAt });
    }
    await requireBoundedRows(ctx.db.query("mediaAccountPaymentMethods").take(maximumAssignments + 1), maximumAssignments, "There are too many account payment methods");
    await invalidateMediaActions(ctx);
    return rebuildRange(ctx, args.effectiveFrom);
  }
});
