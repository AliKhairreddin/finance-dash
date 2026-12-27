import type { MediaAccountPaymentMethod, MediaClassifiedSpend } from "./mediaPaymentMethods";
import type { MediaSpendRow } from "./mediaSpend";

export const mediaFundingCurrency = "USD" as const;
export const mediaFundingBankCategory = "Ad account funding" as const;

export type MediaFundingAssignmentScope = "business_manager" | "ad_account";
export type MediaFundingBillingType = "card" | "credit_line";
export const mediaFundingDefaultEffectiveFrom = "2026-01-01";
export const mediaFundingBillingTypeLabels: Record<MediaFundingBillingType, string> = {
  card: "Card",
  credit_line: "Credit line"
};
export interface MediaFundingBillingSpend {
  card: number;
  credit_line: number;
  unclassified: number;
  unclassifiedRows: number;
}
export function emptyMediaFundingBillingSpend(): MediaFundingBillingSpend {
  return { card: 0, credit_line: 0, unclassified: 0, unclassifiedRows: 0 };
}
export type MediaFundingEntryType = "adjustment";

export interface MediaFundingSourceReference {
  url: string;
  observedAt: string;
  balances: { label: string; amount: number | null }[];
  commissionTerms: string;
  notes: string;
}

export interface MediaFundingProvider {
  balanceVerified: boolean;
  sourceReference?: MediaFundingSourceReference;
  id: string;
  companyProviderId: string;
  name: string;
  defaultFeePercent: number;
  currency: string;
  openingBalance: number;
  openingBalanceDate: string;
  grossFunding: number;
  fees: number;
  netFunding: number;
  adjustments: number;
  spend: number;
  estimatedBalance: number | null;
  bankFundingPaused?: boolean;
  classifiedSpend: MediaClassifiedSpend;
  billingSpend: MediaFundingBillingSpend | null;
  billingRebuildPending: boolean;
  needsReviewSpend: number;
  assignmentCount: number;
  bankFundingCount: number;
  excludedFundingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFundingEntry {
  id: string;
  providerId: string;
  type: MediaFundingEntryType;
  date: string;
  netAmount: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFundingBankFunding {
  id: string;
  providerId: string;
  companyProviderId: string;
  source: "wise" | "revolut" | "slash" | "amex" | "mercury" | "flex";
  accountName: string;
  date: string;
  counterparty: string;
  description: string;
  grossAmount: number;
  feePercent: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
}

export interface MediaFundingAssignment {
  id: string;
  providerId: string;
  scope: MediaFundingAssignmentScope;
  targetKey: string;
  businessManagerKey: string;
  platform: string;
  businessManagerId: string;
  businessManagerName?: string;
  accountId?: string;
  accountName?: string;
  billingType?: MediaFundingBillingType;
  effectiveFrom: string;
  effectiveTo?: string;
  autoPattern?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaFundingSummary {
  providers: number;
  grossFunding: number;
  fees: number;
  netFunding: number;
  spend: number;
  estimatedBalance: number | null;
}

export interface MediaFundingApiResponse {
  cognitive?: import("../convex/mediaFundingSourceSchema").CognitiveReport;
  cognitiveSync?: { checkedAt?: string; failed: boolean; extraTabs: number };
  version: 1;
  currency: string;
  coveredThrough?: string;
  providers: MediaFundingProvider[];
  bankFunding: MediaFundingBankFunding[];
  entries: MediaFundingEntry[];
  assignments: MediaFundingAssignment[];
  paymentMethods: MediaAccountPaymentMethod[];
  summary: MediaFundingSummary;
}

export type MediaSpendProvider = Pick<MediaFundingProvider, "id" | "name">;

export interface MediaSpendAssignmentsResponse {
  providers: MediaSpendProvider[];
  assignments: MediaFundingAssignment[];
  paymentMethods: MediaAccountPaymentMethod[];
}

export interface MediaFundingProviderSpendGroup {
  accountCount: number;
  businessManagerCount: number;
  currency: string;
  dayCount: number;
  key: string;
  platforms: string[];
  provider: MediaSpendProvider | null;
  rows: MediaSpendRow[];
  searchText: string;
  spend: number;
  workspaces: number[];
}

export interface CreateMediaFundingProviderPayload {
  balanceVerified: boolean;
  newSupplierName?: string;
  companyProviderId: string;
  defaultFeePercent: number;
  openingBalance: number;
  openingBalanceDate: string;
}

export type UpdateMediaFundingProviderPayload = CreateMediaFundingProviderPayload;

export interface CreateMediaFundingEntryPayload {
  providerId: string;
  type: "adjustment";
  date: string;
  adjustmentAmount: number;
  note: string;
}

export interface MediaFundingAssignmentTarget {
  scope: MediaFundingAssignmentScope;
  platform: string;
  businessManagerId: string;
  businessManagerName?: string;
  accountId?: string;
  accountName?: string;
}

export interface AssignMediaFundingTargetsPayload {
  providerId: string;
  effectiveFrom: string;
  targets: (MediaFundingAssignmentTarget & { billingType: MediaFundingBillingType })[];
}

export interface MediaFundingMutationResult {
  rebuildFrom?: string;
  rebuildTo?: string;
  billingRevisions?: { providerId: string; revision: number }[];
}

export function roundMediaFundingMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateMediaFundingCredit(
  grossAmount: number,
  feePercent: number
): { feeAmount: number; netAmount: number } {
  const feeAmount = roundMediaFundingMoney(grossAmount * feePercent / 100);
  return {
    feeAmount,
    netAmount: roundMediaFundingMoney(grossAmount - feeAmount)
  };
}

export function calculateMediaFundingBankTransactionCredit(
  transaction: {
    amount: number;
    category: string;
    currency: string;
    date: string;
    direction: string;
    matchedProviderId?: string;
    status: string;
  },
  provider: {
    companyProviderId: string;
    currency: string;
    defaultFeePercent: number;
    openingBalanceDate: string;
  }
): { status: "included"; feeAmount: number; netAmount: number } | { status: "currency_mismatch" } | null {
  if (
    transaction.amount <= 0
    || transaction.category !== mediaFundingBankCategory
    || transaction.direction !== "out"
    || (transaction.status !== "posted" && transaction.status !== "settled")
    || transaction.matchedProviderId !== provider.companyProviderId
    || transaction.date <= provider.openingBalanceDate
  ) {
    return null;
  }
  if (transaction.currency !== provider.currency) return { status: "currency_mismatch" };
  return { status: "included", ...calculateMediaFundingCredit(transaction.amount, provider.defaultFeePercent) };
}

export function calculateMediaFundingBalance(values: {
  openingBalance: number;
  netFunding: number;
  adjustments: number;
  spend: number;
}): number {
  return roundMediaFundingMoney(
    values.openingBalance + values.netFunding + values.adjustments - values.spend
  );
}

function encodedMediaFundingKey(parts: readonly string[]): string {
  return parts.map(encodeURIComponent).join(":");
}

export function mediaFundingBusinessManagerKey(
  platform: string,
  businessManagerId: string
): string {
  return encodedMediaFundingKey([platform, businessManagerId]);
}

export function mediaFundingAccountKey(platform: string, accountId: string): string {
  return encodedMediaFundingKey([platform, accountId]);
}

export function mediaFundingTargetKey(target: MediaFundingAssignmentTarget): string {
  return target.scope === "business_manager"
    ? `business_manager:${mediaFundingBusinessManagerKey(target.platform, target.businessManagerId)}`
    : `ad_account:${mediaFundingAccountKey(target.platform, target.accountId ?? "")}`;
}

export function mediaFundingAssignmentIsActive(
  assignment: Pick<MediaFundingAssignment, "effectiveFrom" | "effectiveTo">,
  date: string
): boolean {
  return assignment.effectiveFrom <= date && (!assignment.effectiveTo || assignment.effectiveTo >= date);
}

function latestActiveAssignment(
  assignments: readonly MediaFundingAssignment[],
  targetKey: string,
  date: string
): MediaFundingAssignment | undefined {
  return assignments
    .filter((assignment) => assignment.targetKey === targetKey && mediaFundingAssignmentIsActive(assignment, date))
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
}

export function resolveMediaFundingAssignment(
  assignments: readonly MediaFundingAssignment[],
  row: Pick<MediaSpendRow, "accountId" | "businessManagerId" | "date" | "platform">
): MediaFundingAssignment | undefined {
  const accountAssignment = latestActiveAssignment(
    assignments,
    `ad_account:${mediaFundingAccountKey(row.platform, row.accountId)}`,
    row.date
  );
  if (accountAssignment) return accountAssignment;
  return latestActiveAssignment(
    assignments,
    `business_manager:${mediaFundingBusinessManagerKey(row.platform, row.businessManagerId)}`,
    row.date
  );
}

export function groupMediaSpendByFundingProvider(
  rows: readonly MediaSpendRow[],
  assignments: readonly MediaFundingAssignment[],
  providers: readonly MediaSpendProvider[]
): MediaFundingProviderSpendGroup[] {
  const providersById = new Map(providers.map((provider) => [provider.id, provider]));
  const groups = new Map<string, {
    accountKeys: Set<string>;
    businessManagerKeys: Set<string>;
    dates: Set<string>;
    platforms: Set<string>;
    provider: MediaSpendProvider | null;
    rows: MediaSpendRow[];
    searchTerms: Set<string>;
    spend: number;
    workspaces: Set<number>;
  }>();

  for (const row of rows) {
    const assignment = resolveMediaFundingAssignment(assignments, row);
    const provider = assignment ? providersById.get(assignment.providerId) : undefined;
    const key = provider?.id ?? "unassigned";

    const existing = groups.get(key) ?? {
      accountKeys: new Set<string>(),
      businessManagerKeys: new Set<string>(),
      dates: new Set<string>(),
      platforms: new Set<string>(),
      provider: provider ?? null,
      rows: [],
      searchTerms: new Set<string>([key, provider?.name ?? "Unassigned provider"]),
      spend: 0,
      workspaces: new Set<number>()
    };
    existing.accountKeys.add(mediaFundingAccountKey(row.platform, row.accountId));
    existing.businessManagerKeys.add(mediaFundingBusinessManagerKey(row.platform, row.businessManagerId));
    existing.dates.add(row.date);
    existing.platforms.add(row.platform);
    existing.rows.push(row);
    existing.searchTerms.add(row.accountId);
    if (row.accountName) existing.searchTerms.add(row.accountName);
    existing.searchTerms.add(row.businessManagerId);
    if (row.businessManagerName) existing.searchTerms.add(row.businessManagerName);
    existing.searchTerms.add(row.platform);
    existing.searchTerms.add(String(row.workspace));
    existing.spend += row.spend;
    existing.workspaces.add(row.workspace);
    groups.set(key, existing);
  }

  return [...groups.values()].map((group) => ({
    accountCount: group.accountKeys.size,
    businessManagerCount: group.businessManagerKeys.size,
    currency: mediaFundingCurrency,
    dayCount: group.dates.size,
    key: group.provider?.id ?? "unassigned",
    platforms: [...group.platforms].sort((left, right) => left.localeCompare(right)),
    provider: group.provider,
    rows: group.rows,
    searchText: [...group.searchTerms].join(" ").toLowerCase(),
    spend: group.spend,
    workspaces: [...group.workspaces].sort((left, right) => left - right)
  }));
}
