import { calculatePaymentHistory } from "../shared/paymentForecasts";
import { validateMeritInvoiceCopy, verifyMeritCopyTaxes } from "../shared/meritInvoiceCopy";
import { draftKissterraWeek, existingKissterraInvoices, isKissterraPartner, kissterraBillingPartners, validateRevenueInvoiceEdit } from "../shared/kissterraBilling";
import { replaceLocalMeritInvoice, localInvoiceBackup, localReplacementRunning } from "./meritReplacement";
import { assertUnpaidInvoice } from "../shared/meritReplacement";
import { rejectZohoWiseCsvOverlap } from "../shared/zohoWise";
import type { AnalyticsResponse } from "../shared/analyticsRequest";
import { manualReceivableFromPayload, validateOpenItemDeletion } from "../shared/manualReceivables";
import { cashFlowSectionKeys, evaluateCashFlowAmount } from "../shared/cashFlow";
import crypto from "node:crypto";
import type {
  AiPromptPayload,
  AiPromptResult,
  AssignTransactionTeamPayload,
  AutomationRun,
  CashFlowLine,
  CashFlowSnapshot,
  AutoMatchInvoicePaymentsResult,
  AutoCategorizeTransactionsPayload,
  AutoCategorizeTransactionsResult,
  BankAnalyticsCategoryCompaniesPage,
  BankTransactionSource,
  BulkRecordInvoicePaymentsPayload,
  CreateHoldingPayload,
  CreateExpensePayload,
  CreateInvoicePayload,
  CreateManualReceivablePayload,
  CreateProviderPayload,
  CreateRevenuePartnerPayload,
  CreateTeamPayload,
  CreateTransactionCategoryPayload,
  DashboardSnapshot,
  DraftRevenueRunPayload,
  ExpenseDocument,
  ExpenseRecord,
  FxRate,
  Holding,
  ImportWiseStatementPayload,
  ImportWiseStatementResult,
  ImportWiseStatementSummary,
  Invoice,
  LedgerItem,
  MeritTax,
  MatchTransactionPayload,
  MatchInvoicePaymentPayload,
  MatchExpensePaymentPayload,
  PaymentAllocation,
  PersistedAiSettings,
  ProfitDistributionAdjustment,
  Provider,
  RecordInvoicePaymentPayload,
  RevenueAccrual,
  RevenuePartner,
  RevenuePullResult,
  RevenueRun,
  SaveProfitDistributionAdjustmentPayload,
  SaveAiSettingsPayload,
  SaveCashFlowSnapshotPayload,
  SendInvoicesPayload,
  SendInvoicesResult,
  StoredAiSettings,
  SyncRevenuePayload,
  Team,
  Transaction,
  TransactionCategory,
  TransactionCategoryRule,
  TransactionMatchFilter,
  TransactionTeamAssignment,
  TransactionPage,
  TransactionSortKey,
  UpdateHoldingPayload,
  UpdateInvoicePayload,
  UpdateProviderPayload,
  UpdateTransactionCategoryPayload,
  UpdateTransactionCategoryDefinitionPayload,
  UpdateRevenuePartnerPayload,
  WiseCardHolderTeamAssignment,
  WiseStatementImport
} from "../shared/types";
import { suggestInvoicePayments } from "../shared/invoicePaymentSuggestions";
import {
  summarizeBankActivity,
  transactionBankActivityGroupKey,
  type BankActivityGroupType,
  type BankActivitySummary
} from "../shared/bankMerchantGroups";
import { revolutEntityActivity } from "../shared/revolutActivity";
import { matchesBankChoices, transactionSourceLabel } from "../shared/banks";
import { type RevolutEntityView, revolutLabel } from "../shared/revolutBalances";
import { bankPeriodForTransactions, createBankAnalyticsAccumulator } from "../shared/analytics";
import { aggregateAnalyticsCategoryCompanies } from "../shared/categoryCompanies";
import {
  defaultAiSettings,
  listOpenRouterZdrModels,
  publicAiSettings,
  requireOpenRouterZdrModel,
  runOpenRouterPrompt,
  runOpenRouterInvoicePaymentMatching,
  runOpenRouterTransactionCategorization
} from "../shared/ai";
import { canonicalTeamId, canonicalTeamName } from "../shared/business";
import {
  initialTransactionCategories,
  isRequiredTransactionCategory,
  isReviewOnlyTransactionCategory,
  isTransactionCategoryColor,
  isTransactionCategoryDirection,
  isTransactionCategoryForDirection,
  normalizeTransactionCategoryName,
  transactionBusinessCategory,
  transactionNeedsCategoryReview
} from "../shared/categories";
import { dashboardInvoiceDeletionBatchBlockReason, unlinkDeletedInvoiceDrafts } from "../shared/invoiceDeletion";
import { financeOperatingDate } from "../shared/operatingDate";
import {
  maximumCashFlowLineIdLength,
  maximumCashFlowLineNameLength,
  maximumCashFlowLineNotesLength,
  maximumCashFlowLinesPerSection,
  maximumCashFlowLinesPerSnapshot,
  maximumCashFlowSnapshotNotesLength,
  maximumCashFlowSnapshots
} from "../shared/cashFlow";
import {
  expensePayables,
  nextExpenseRecordNumber,
  validateExpenseAmounts
} from "../shared/expenses";
import { generateMissingReceiptDeclarationPdf } from "../shared/missingReceiptPdf";
import { deleteProviderReferences } from "../shared/providerDeletion";
import { invoiceCopyPayload } from "../shared/invoiceCopies";
import { invoicePdfFileName } from "../shared/invoiceFiles";
import { assignMeritStyleDraftNumbers, nextMeritInvoiceNumber } from "../shared/invoiceNumbers";
import {
  linkMeritInvoiceProviders,
  reconcileMeritInvoices,
  reconcileMeritProviders
} from "../shared/merit";
import {
  bindRevenuePartnerCompany,
  calculateRevenueMetrics,
  mergeRevenuePartnerDirectory,
  revenueRuleId,
  resolveRevenuePeriod
} from "../shared/revenue";
import {
  applyPaymentState,
  buildRevenueDraft,
  calculateApproximateUsdTotals,
  currentMonthAccrualPeriod,
  currentWeekAccrualPeriod,
  incomeAutomationTimezone,
  invoicePaymentAiCandidates,
  invoiceOutstanding,
  isClosedBillingPeriod,
  isLiquidAccountBalance,
  isLebanonIncomeAutomationTime,
  mergeFxRates,
  openInvoiceReceivables,
  previousCalendarMonth,
  previousCompletedWeek,
  pruneSupersededAccrualRun,
  reconcileAiInvoicePayments,
  reconcileExactInvoicePayments,
  revenueInvoiceId
} from "../shared/income";
import {
  calculateProfitDistribution,
  profitDistributionAdjustmentFromPayload,
  shouldKeepProfitDistributionAdjustment
} from "../shared/distribution";
import type { SlashTransactionDateRange } from "../shared/slashApi";
import { calculateMetrics } from "./calculations";
import {
  assertMeritWriteConfiguration,
  createMeritInvoice,
  deliverMeritInvoice,
  fetchAmexActivity,
  fetchMeritInvoiceCopyDetails,
  fetchMeritInvoicePdf,
  fetchMeritInvoices,
  fetchMeritCustomers,
  fetchMeritTaxes,
  fetchMeritVendors,
  fetchRevolutActivity,
  fetchMercuryActivity,
  fetchSlashActivity,
  fetchRevenuePartnerRevenue,
  fetchWiseActivity,
  fetchCoinbaseUsdRates,
  getIntegrationStatus,
  meritConnectionIssue,
  wiseSyncIssue as describeWiseSyncIssue
} from "./integrations";
import {
  normalizeImportedWiseTransactions,
  validateWiseStatementImportPayload
} from "../shared/wiseStatements";
import {
  migrateLegacyWiseStatementImports,
  migrateLegacyWiseTransactions
} from "../shared/wiseEntities";
import {
  aiProviderDirectoryForTransactions,
  enrichTransactions,
  finalizeDeterministicCategorization,
  learnAliases,
  learnCategoryAliases,
  mergeWiseCardHolderTeamAssignments,
  mergeProviderDirectory,
  mergeTeamDirectory,
  normalizeName,
  providerMatchesTransactionDirection,
  providerTypeForTransactionDirection,
  semanticMatchThreshold,
  transactionAiGroupKey,
  transactionAliasCandidates,
  transactionMerchantKey,
  transactionsShareMerchant,
  uniqueProviderTags
} from "./matching";
import { loadPersistedState, savePersistedState } from "./persistence";
import { saveLocalExpenseDocument } from "./expenseDocuments";

let providers: Provider[] = [];
let invoices: Invoice[] = [];
let expenses: ExpenseRecord[] = [];
let manualReceivables: LedgerItem[] = [];
let paymentAllocations: PaymentAllocation[] = [];
let holdings: Holding[] = [];
let fxRates: FxRate[] = [];
let fxTrackedAssets: string[] = [];
let automationRuns: AutomationRun[] = [];
let meritTaxes: MeritTax[] = [];
let teams: Team[] = [];
let transactionCategories: TransactionCategory[] = initialTransactionCategories.map((category) => {
  const now = new Date().toISOString();
  return { ...category, createdAt: now, updatedAt: now };
});
let transactionCategoryRules: TransactionCategoryRule[] = [];
let revenuePartners: RevenuePartner[] = [];
let revenueRuns: RevenueRun[] = [];
let revenueAccruals: RevenueAccrual[] = [];
let cashFlowSnapshots: CashFlowSnapshot[] = [];
let aiSettings: PersistedAiSettings = { ...defaultAiSettings };
let transactionTeamAssignments: Array<{ transactionId: string; teamId: string; updatedAt: string }> = [];
let wiseCardHolderTeamAssignments: WiseCardHolderTeamAssignment[] = [];
let transactions: Transaction[] = [];
let wiseStatementTransactions: Transaction[] = [];
let wiseStatementImports: WiseStatementImport[] = [];
let profitDistributionAdjustments: ProfitDistributionAdjustment[] = [];
let accounts: DashboardSnapshot["accounts"] = [];
let lastSync = new Date().toISOString();
let wiseBalanceSyncIssue: string | undefined;
let meritSyncIssue: string | undefined;
let bankSyncIssues: Partial<Record<"revolut" | "slash" | "amex" | "mercury" | "flex", string>> = {};

function runtimeAiSettings(): StoredAiSettings {
  return {
    ...aiSettings,
    openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim() || undefined
  };
}

function mergeById<T extends { id: string }>(initial: T[], incoming?: T[]): T[] {
  const map = new Map(initial.map((item) => [item.id, item]));
  for (const item of incoming ?? []) {
    map.set(item.id, item);
  }
  return [...map.values()];
}

function normalizedTransactionText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function wiseStatementTransactionKey(transaction: Transaction): string {
  const sourceId = transaction.id.match(/^wise-(?:csv|pdf)-[^-]+-(.+)$/)?.[1];
  if (sourceId) return `${transaction.wiseEntity ?? "dn"}:${transaction.currency}:${sourceId}`;

  return [
    transaction.date,
    transaction.currency,
    transaction.direction,
    transaction.amount.toFixed(2),
    normalizedTransactionText(transaction.counterparty),
    normalizedTransactionText(transaction.description)
  ].join("|");
}

function mergeWiseStatementTransactions(initial: Transaction[], incoming: Transaction[]): Transaction[] {
  const map = new Map<string, Transaction>();
  for (const transaction of [...initial, ...incoming]) {
    map.set(wiseStatementTransactionKey(transaction), transaction);
  }
  return [...map.values()];
}

function summarizeWiseStatementImport(existing: Transaction[], incoming: Transaction[]): ImportWiseStatementSummary {
  const existingKeys = new Set(existing.map((transaction) => wiseStatementTransactionKey(transaction)));
  const incomingKeys = new Set<string>();
  let newTransactions = 0;
  let duplicateTransactions = 0;

  for (const transaction of incoming) {
    const key = wiseStatementTransactionKey(transaction);
    if (existingKeys.has(key) || incomingKeys.has(key)) {
      duplicateTransactions += 1;
    } else {
      newTransactions += 1;
      incomingKeys.add(key);
    }
  }

  return {
    processedTransactions: incoming.length,
    newTransactions,
    duplicateTransactions
  };
}

function mergeMeritInvoiceState(remoteInvoices: Invoice[], authoritative: boolean): void {
  invoices = applyPaymentState(reconcileMeritInvoices(remoteInvoices, invoices, authoritative), paymentAllocations);
}

function normalizedTeamAssignments(rows?: TransactionTeamAssignment[]): TransactionTeamAssignment[] {
  return (rows ?? []).map((assignment) => ({
    ...assignment,
    teamId: canonicalTeamId(assignment.teamId)
  }));
}

export async function initializeStore(): Promise<void> {
  const persisted = await loadPersistedState();
  providers = mergeProviderDirectory(persisted.providers ?? []);
  paymentAllocations = persisted.paymentAllocations ?? [];
  invoices = applyPaymentState(persisted.invoices ?? [], paymentAllocations);
  expenses = persisted.expenses ?? [];
  manualReceivables = persisted.manualReceivables ?? [];
  holdings = persisted.holdings ?? [];
  fxRates = persisted.fxRates ?? [];
  fxTrackedAssets = persisted.fxTrackedAssets ?? [];
  automationRuns = persisted.automationRuns ?? [];
  teams = mergeTeamDirectory(persisted.teams ?? []);
  const storedTransactionCategories = persisted.transactionCategories ?? [];
  const systemCategoryRenames = new Map<string, string>();
  const storedCategoryIds = new Set(storedTransactionCategories.map((category) => category.id));
  const now = new Date().toISOString();
  let systemCategoriesChanged = false;
  transactionCategories = [
    ...storedTransactionCategories.map((storedCategory) => {
      const definition = initialTransactionCategories.find((category) => category.id === storedCategory.id);
      if (!definition || !storedCategory.system) return storedCategory;
      if (
        storedCategory.name === definition.name
        && storedCategory.direction === definition.direction
        && storedCategory.system === definition.system
      ) {
        return storedCategory;
      }
      systemCategoriesChanged = true;
      if (storedCategory.name !== definition.name) {
        systemCategoryRenames.set(storedCategory.name, definition.name);
      }
      return {
        ...storedCategory,
        name: definition.name,
        direction: definition.direction,
        system: definition.system,
        updatedAt: now
      };
    }),
    ...initialTransactionCategories
      .filter((category) => !storedCategoryIds.has(category.id))
      .map((category) => {
        systemCategoriesChanged = true;
        return { ...category, createdAt: now, updatedAt: now };
      })
  ];
  const renamedSystemCategory = (category: string) => systemCategoryRenames.get(category) ?? category;
  expenses = expenses.map((expense) => ({ ...expense, category: renamedSystemCategory(expense.category) }));
  transactionCategoryRules = (persisted.transactionCategoryRules ?? []).map((rule) => ({
    ...rule,
    category: renamedSystemCategory(rule.category)
  }));
  revenuePartners = mergeRevenuePartnerDirectory(persisted.revenuePartners ?? []).map((partner) => ({
    ...partner,
    revenueCategory: partner.revenueCategory
      ? renamedSystemCategory(partner.revenueCategory)
      : undefined
  }));
  revenueRuns = persisted.revenueRuns ?? [];
  revenueAccruals = persisted.revenueAccruals ?? [];
  cashFlowSnapshots = persisted.cashFlowSnapshots ?? [];
  aiSettings = persisted.aiSettings ?? { ...defaultAiSettings };
  transactionTeamAssignments = normalizedTeamAssignments(persisted.transactionTeamAssignments);
  wiseCardHolderTeamAssignments = mergeWiseCardHolderTeamAssignments(persisted.wiseCardHolderTeamAssignments ?? []);
  transactions = (persisted.transactions ?? []).map((transaction) => ({
    ...transaction,
    category: renamedSystemCategory(transaction.category)
  }));
  const storedWiseStatementTransactions = persisted.wiseStatementTransactions ?? [];
  const storedWiseStatementImports = persisted.wiseStatementImports ?? [];
  wiseStatementTransactions = migrateLegacyWiseTransactions(storedWiseStatementTransactions).map((transaction) => ({
    ...transaction,
    category: renamedSystemCategory(transaction.category)
  }));
  wiseStatementImports = migrateLegacyWiseStatementImports(storedWiseStatementImports);
  profitDistributionAdjustments = persisted.profitDistributionAdjustments ?? [];
  if (
    JSON.stringify(wiseStatementTransactions) !== JSON.stringify(storedWiseStatementTransactions)
    || JSON.stringify(wiseStatementImports) !== JSON.stringify(storedWiseStatementImports)
    || systemCategoriesChanged
  ) {
    await persist();
  }
}

async function persist(): Promise<void> {
  await savePersistedState({
    providers,
    invoices,
    expenses,
    manualReceivables,
    paymentAllocations,
    holdings,
    fxRates,
    fxTrackedAssets,
    automationRuns,
    teams,
    transactionCategories,
    transactionCategoryRules,
    revenuePartners,
    transactionTeamAssignments,
    wiseCardHolderTeamAssignments,
    transactions,
    wiseStatementTransactions,
    wiseStatementImports,
    profitDistributionAdjustments,
    revenueRuns,
    revenueAccruals,
    cashFlowSnapshots,
    aiSettings
  });
}

function bankAliasNames(transaction: Transaction): string[] {
  return transactionAliasCandidates(transaction);
}

function cleanOptional(value?: string): string | undefined {
  return value?.trim() || undefined;
}

function cleanOptionalNumber(value?: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function companyDetails(payload: CreateProviderPayload | UpdateProviderPayload): Pick<
  Provider,
  | "defaultAccount"
  | "legalName"
  | "email"
  | "country"
  | "address"
  | "taxId"
  | "defaultCurrency"
  | "paymentTermsDays"
  | "receiptFee"
  | "meritCustomerId"
  | "meritSupplierId"
  | "defaultMeritTaxId"
  | "defaultMeritTaxSource"
  | "defaultMeritTaxSampleSize"
  | "defaultMeritTaxUpdatedAt"
> {
  const defaultMeritTaxId = cleanOptional(payload.defaultMeritTaxId);
  return {
    defaultAccount: cleanOptional(payload.defaultAccount),
    legalName: cleanOptional(payload.legalName),
    email: cleanOptional(payload.email),
    country: cleanOptional(payload.country),
    address: cleanOptional(payload.address),
    taxId: cleanOptional(payload.taxId),
    defaultCurrency: cleanOptional(payload.defaultCurrency),
    paymentTermsDays: cleanOptionalNumber(payload.paymentTermsDays),
    receiptFee: payload.receiptFee && /^[a-z]{2,20}$/.test(payload.receiptFee.source)
      && /^[A-Z]{3}$/.test(payload.receiptFee.currency) && Number.isFinite(payload.receiptFee.amount)
      && payload.receiptFee.amount > 0 ? {source:payload.receiptFee.source,currency:payload.receiptFee.currency,amount:payload.receiptFee.amount} : undefined,
    meritCustomerId: cleanOptional(payload.meritCustomerId),
    meritSupplierId: cleanOptional(payload.meritSupplierId),
    defaultMeritTaxId,
    defaultMeritTaxSource: defaultMeritTaxId ? "manual" : undefined,
    defaultMeritTaxSampleSize: undefined,
    defaultMeritTaxUpdatedAt: defaultMeritTaxId ? new Date().toISOString() : undefined
  };
}

function providerType(payload: CreateProviderPayload | UpdateProviderPayload): Provider["type"] {
  if (payload.type !== "client" && payload.type !== "supplier") {
    throw new Error("Company relationship must be client or supplier");
  }
  return payload.type;
}

function providerTypeForInvoiceDocument(documentType: CreateInvoicePayload["documentType"]): Provider["type"] {
  return documentType === "sales_invoice" ? "client" : "supplier";
}

function providerTags(payload: CreateProviderPayload | UpdateProviderPayload): string[] {
  return uniqueProviderTags(Array.isArray(payload.tags) ? payload.tags : []);
}

function applyTeamAssignments(rows: Transaction[]): Transaction[] {
  const teamByTransaction = new Map(transactionTeamAssignments.map((assignment) => [assignment.transactionId, assignment.teamId]));
  return rows.map((transaction) => {
    const teamId = teamByTransaction.get(transaction.id) ?? transaction.teamId;
    return teamId ? { ...transaction, teamId } : transaction;
  });
}

function getMatchedTransactions(): Transaction[] {
  const invoiceByTransaction = new Map(invoices.filter((invoice) => invoice.transactionId).map((invoice) => [invoice.transactionId!, invoice]));
  const allocationsByTransaction = new Map<string, PaymentAllocation[]>();
  for (const allocation of paymentAllocations) {
    if (!allocation.transactionId) continue;
    allocationsByTransaction.set(allocation.transactionId, [
      ...(allocationsByTransaction.get(allocation.transactionId) ?? []),
      allocation
    ]);
  }
  const withInvoiceMatches = mergeById(wiseStatementTransactions, transactions).map((transaction) => {
    const linkedAllocations = allocationsByTransaction.get(transaction.id) ?? [];
    const allocatedInvoice =
      linkedAllocations.length === 1
        ? invoices.find((invoice) => invoice.id === linkedAllocations[0].invoiceId)
        : undefined;
    const invoice = allocatedInvoice ?? invoiceByTransaction.get(transaction.id);
    return invoice
      ? { ...transaction, matchedInvoiceId: invoice.id, matchedProviderId: invoice.providerId ?? transaction.matchedProviderId }
      : transaction;
  });
  return enrichTransactions(applyTeamAssignments(withInvoiceMatches), providers, transactionCategoryRules);
}

function getKnownTransactions(): Transaction[] {
  return mergeById(wiseStatementTransactions, transactions);
}

function findKnownTransaction(transactionId: string): Transaction | undefined {
  return getKnownTransactions().find((transaction) => transaction.id === transactionId);
}

function updateStoredTransaction(updated: Transaction): boolean {
  let stored = false;
  wiseStatementTransactions = wiseStatementTransactions.map((transaction) => {
    if (transaction.id !== updated.id) return transaction;
    stored = true;
    return { ...transaction, ...updated };
  });
  transactions = transactions.map((transaction) => {
    if (transaction.id !== updated.id) return transaction;
    stored = true;
    return { ...transaction, ...updated };
  });
  return stored;
}

function reconcileStoredPayments(now = new Date()): number {
  const result = reconcileExactInvoicePayments({
    invoices: applyPaymentState(invoices, paymentAllocations),
    transactions: getKnownTransactions(),
    allocations: paymentAllocations,
    fxRates,
    providers,
    now
  });
  const transactionById = new Map(result.transactions.map((transaction) => [transaction.id, transaction]));
  wiseStatementTransactions = wiseStatementTransactions.map(
    (transaction) => transactionById.get(transaction.id) ?? transaction
  );
  transactions = transactions.map((transaction) => transactionById.get(transaction.id) ?? transaction);
  invoices = result.invoices;
  paymentAllocations = result.allocations;
  return result.matched;
}

function transactionCategoryNeedsReview(transaction: Transaction): boolean {
  return transactionNeedsCategoryReview(transaction, transactionCategories);
}

function transactionNeedsCategorization(transaction: Transaction): boolean {
  return transaction.status !== "voided"
    && (
      transaction.classificationComplete !== true
      || transactionCategoryNeedsReview(transaction)
      || !transaction.merchantName?.trim()
    );
}

function applySemanticCategorization(transaction: Transaction): { transaction: Transaction; matched: boolean; categorizedOnly: boolean } {
  const categorized = finalizeDeterministicCategorization(
    transaction,
    providers,
    transactionCategoryRules,
    transactionCategories
  );
  return {
    transaction: categorized,
    matched: Boolean(categorized.matchedProviderId && categorized.matchedProviderId !== transaction.matchedProviderId),
    categorizedOnly: !categorized.matchedProviderId && categorized.category !== transaction.category
  };
}

function applyAiCategorization(
  transaction: Transaction,
  match: { providerId?: string; category: string; merchantName: string; confidence: number; reason: string }
): Transaction {
  const provider = match.providerId ? providers.find((item) => item.id === match.providerId) : undefined;
  const matchedProvider =
    match.confidence >= 0.72
    && provider
    && providerMatchesTransactionDirection(transaction, provider)
      ? provider
      : undefined;
  const keepEstablishedCategory =
    (transaction.categorySource === "manual" || transaction.categorySource === "rule")
    && isRequiredTransactionCategory(transaction.category, transaction.direction, transactionCategories);
  return {
    ...transaction,
    matchedProviderId: matchedProvider?.id ?? transaction.matchedProviderId,
    category: keepEstablishedCategory ? transaction.category : match.category,
    merchantName: match.merchantName,
    merchantKey: transactionMerchantKey({ merchantName: match.merchantName }),
    classificationComplete: true,
    ...(keepEstablishedCategory
      ? {}
      : {
          categorySource: "ai" as const,
          categoryConfidence: match.confidence,
          categoryReason: match.reason
        }),
    ...(matchedProvider
      ? {
          companyMatchSource: "ai" as const,
          companyConfidence: match.confidence,
          companyMatchReason: match.reason,
          confidence: match.confidence,
          matchReason: `AI: ${match.reason}`
        }
      : {})
  };
}

export async function autoCategorizeTransactions(
  payload: AutoCategorizeTransactionsPayload = {}
): Promise<AutoCategorizeTransactionsResult> {
  providers = mergeProviderDirectory(providers);
  const targetIds = payload.transactionIds?.length ? new Set(payload.transactionIds) : undefined;
  let semanticMatches = 0;
  let categorizedOnly = 0;
  let reviewed = 0;

  const categorizeRow = (transaction: Transaction): Transaction => {
    if (targetIds && !targetIds.has(transaction.id)) return transaction;
    if (!transactionNeedsCategorization(transaction)) return transaction;
    reviewed += 1;
    const result = applySemanticCategorization(transaction);
    if (result.matched) semanticMatches += 1;
    if (result.categorizedOnly) categorizedOnly += 1;
    return result.transaction;
  };

  wiseStatementTransactions = wiseStatementTransactions.map(categorizeRow);
  transactions = transactions.map(categorizeRow);

  let aiMatches = 0;
  const activeAiSettings = runtimeAiSettings();
  const shouldUseAi = payload.useAi !== false && Boolean(activeAiSettings.openRouterApiKey);
  const remaining = getKnownTransactions().filter((transaction) => {
    if (targetIds && !targetIds.has(transaction.id)) return false;
    return transactionNeedsCategorization(transaction);
  });

  if (shouldUseAi && remaining.length > 0) {
    const transactionsByGroup = new Map<string, Transaction[]>();
    for (const transaction of remaining) {
      const key = transactionAiGroupKey(transaction);
      transactionsByGroup.set(key, [...(transactionsByGroup.get(key) ?? []), transaction]);
    }
    const aiTargetsByRepresentativeId = new Map<string, Transaction[]>();
    const representatives = [...transactionsByGroup.values()].map((group) => {
      const representative = group[0];
      aiTargetsByRepresentativeId.set(representative.id, group);
      return representative;
    });
    const aiResults = await runOpenRouterTransactionCategorization(
      activeAiSettings,
      representatives,
      aiProviderDirectoryForTransactions(remaining, providers),
      process.env.PUBLIC_APP_URL,
      transactionCategories
    );
    for (const aiResult of aiResults) {
      for (const target of aiTargetsByRepresentativeId.get(aiResult.transactionId) ?? []) {
        const transaction = findKnownTransaction(target.id);
        if (!transaction) continue;
        const updated = applyAiCategorization(transaction, aiResult);
        if (!updateStoredTransaction(updated)) continue;
        if (updated.matchedProviderId) {
          aiMatches += 1;
          const provider = providers.find((item) => item.id === updated.matchedProviderId);
          if (provider) {
            providers = providers.map((item) => (item.id === provider.id ? learnAliases(item, bankAliasNames(transaction)) : item));
          }
        } else {
          categorizedOnly += 1;
        }
      }
    }
  }

  await persist();
  return {
    dashboard: getSnapshot(),
    semanticMatches,
    aiMatches,
    categorizedOnly,
    reviewed
  };
}

export async function autoMatchInvoicePayments(): Promise<AutoMatchInvoicePaymentsResult> {
  const knownTransactions = getKnownTransactions();
  const exact = reconcileExactInvoicePayments({
    invoices: applyPaymentState(invoices, paymentAllocations),
    transactions: knownTransactions,
    allocations: paymentAllocations,
    fxRates,
    providers
  });
  const eligibleForAi = invoicePaymentAiCandidates({
    invoices: exact.invoices,
    transactions: exact.transactions,
    allocations: exact.allocations,
    fxRates,
    providers
  });
  const activeAiSettings = runtimeAiSettings();
  const aiMatches = activeAiSettings.openRouterApiKey && eligibleForAi.length > 0
    ? await runOpenRouterInvoicePaymentMatching(
        activeAiSettings,
        exact.transactions,
        exact.invoices,
        exact.allocations,
        providers,
        process.env.PUBLIC_APP_URL,
        fxRates
      )
    : [];
  const ai = reconcileAiInvoicePayments({
    invoices: exact.invoices,
    transactions: exact.transactions,
    allocations: exact.allocations,
    fxRates,
    providers,
    matches: aiMatches
  });
  const transactionById = new Map(ai.transactions.map((transaction) => [transaction.id, transaction]));
  wiseStatementTransactions = wiseStatementTransactions.map(
    (transaction) => transactionById.get(transaction.id) ?? transaction
  );
  transactions = transactions.map((transaction) => transactionById.get(transaction.id) ?? transaction);
  invoices = ai.invoices;
  paymentAllocations = ai.allocations;
  if (exact.matched > 0 || ai.matched > 0 || exact.paid > 0 || ai.paid > 0) await persist();
  return {
    dashboard: getSnapshot(),
    exactMatches: exact.exactMatched,
    toleranceMatches: exact.toleranceMatched,
    aiMatches: ai.matched,
    paidInvoices: exact.paid + ai.paid,
    reviewed: eligibleForAi.length
  };
}

export function getSnapshot(): DashboardSnapshot {
  const matchedTransactions = getMatchedTransactions();
  const paymentAwareInvoices = applyPaymentState(invoices, paymentAllocations);
  const paymentHistory = calculatePaymentHistory({ invoices: paymentAwareInvoices, allocations: paymentAllocations, providers, transactions: getKnownTransactions(), asOfDate: financeOperatingDate() });
  const receivables = [...openInvoiceReceivables(paymentAwareInvoices, paymentAllocations), ...manualReceivables];
  const payables = expensePayables(expenses);
  const metrics = calculateMetrics(accounts, receivables, [], payables, []);
  const approximateUsdTotals = calculateApproximateUsdTotals(accounts, holdings, fxRates);
  return {
    asOf: new Date().toISOString(),
    accounts,
    receivables,
    openBalances: [],
    payables,
    investments: [],
    providers,
    teams,
    revenuePartners,
    revenueRuns,
    revenueAccruals,
    revenueMetrics: calculateRevenueMetrics(revenuePartners, revenueRuns),
    aiSettings: publicAiSettings(runtimeAiSettings()),
    transactionReviewPreview: matchedTransactions.slice(0, 5),
    invoices: paymentAwareInvoices,
    expenses,
    paymentAllocations,
    invoicePredictions: paymentHistory.predictions,
    paymentHistory,
    holdings,
    fxRates,
    approximateUsdTotals,
    automationRuns,
    meritTaxes,
    transactionCategories,
    transactionCategoryRules,
    wiseStatementImports,
    integrationStatus: getIntegrationStatus(
      wiseBalanceSyncIssue,
      revenuePartners,
      meritSyncIssue,
      bankSyncIssues,
      fxRates,
      approximateUsdTotals.excludedAssets,
      approximateUsdTotals.staleAssets
    ),
    metrics,
    profitDistribution: calculateProfitDistribution(matchedTransactions, profitDistributionAdjustments),
    cashFlowSnapshots,
    lastSync
  };
}

function normalizedCashFlowLine(line: CashFlowLine, field: string): CashFlowLine {
  const name = line.name?.trim();
  if (!name) throw new Error(`${field} name is required`);
  if (name.length > maximumCashFlowLineNameLength) throw new Error(`${field} name is too long`);
  if (!Number.isFinite(line.amount)) throw new Error(`${field} amount must be a number`);
  const id = line.id?.trim() || `cash-flow-line-${crypto.randomUUID()}`;
  if (id.length > maximumCashFlowLineIdLength) throw new Error(`${field} ID is too long`);
  const notes = cleanOptional(line.notes);
  if (notes && notes.length > maximumCashFlowLineNotesLength) throw new Error(`${field} note is too long`);
  return {
    id,
    name,
    amount: line.formula !== undefined ? evaluateCashFlowAmount(line.formula) : Number(line.amount.toFixed(2)),
    formula: line.formula?.trim() || undefined,
    currency: normalizedCurrency(line.currency),
    notes,
    dueDate: line.dueDate ? normalizedDate(line.dueDate, `${field} due date`) : undefined,
    excludedFromTotals: line.excludedFromTotals || undefined
  };
}

function normalizedCashFlowGrowth(value: number | undefined, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value)) throw new Error(`${field} must be a number`);
  return Number(value.toFixed(4));
}

export async function saveCashFlowSnapshot(
  payload: SaveCashFlowSnapshotPayload
): Promise<CashFlowSnapshot> {
  const asOfDate = normalizedDate(payload.asOfDate, "Cash flow date");
  const existing = cashFlowSnapshots.find((snapshot) =>
    snapshot.id === payload.id || snapshot.asOfDate === asOfDate
  );
  if (payload.section) {
    if (!cashFlowSectionKeys.includes(payload.section)) throw new Error("Invalid cash flow section");
    if (existing) payload = { ...existing, [payload.section]: payload[payload.section], asOfDate: payload.asOfDate };
  }
  const sections = [
    ["cashAccounts", payload.cashAccounts],
    ["receivables", payload.receivables],
    ["openBalances", payload.openBalances],
    ["payables", payload.payables],
    ["investments", payload.investments]
  ] as const;
  if (sections.some(([, lines]) => !Array.isArray(lines) || lines.length > maximumCashFlowLinesPerSection)) {
    throw new Error(`Each cash flow section is limited to ${maximumCashFlowLinesPerSection} rows`);
  }
  if (sections.reduce((total, [, lines]) => total + lines.length, 0) > maximumCashFlowLinesPerSnapshot) {
    throw new Error(`A cash flow snapshot is limited to ${maximumCashFlowLinesPerSnapshot} rows`);
  }
  if (asOfDate > financeOperatingDate()) throw new Error("Cash flow date cannot be in the future");
  const notes = cleanOptional(payload.notes);
  if (notes && notes.length > maximumCashFlowSnapshotNotesLength) {
    throw new Error("Cash flow snapshot note is too long");
  }
  const updatedAt = new Date().toISOString();
  const snapshot: CashFlowSnapshot = {
    id: existing?.id ?? `cash-flow-${crypto.randomUUID()}`,
    asOfDate,
    cashAccounts: payload.cashAccounts.map((line, index) => normalizedCashFlowLine(line, `Cash account ${index + 1}`)),
    receivables: payload.receivables.map((line, index) => normalizedCashFlowLine(line, `Receivable ${index + 1}`)),
    openBalances: payload.openBalances.map((line, index) => normalizedCashFlowLine(line, `Open balance ${index + 1}`)),
    payables: payload.payables.map((line, index) => normalizedCashFlowLine(line, `Payable ${index + 1}`)),
    investments: payload.investments.map((line, index) => normalizedCashFlowLine(line, `Investment ${index + 1}`)),
    cashGrowthPercent: normalizedCashFlowGrowth(payload.cashGrowthPercent, "Cash growth"),
    spendGrowthPercent: normalizedCashFlowGrowth(payload.spendGrowthPercent, "Spend growth"),
    profitGrowthPercent: normalizedCashFlowGrowth(payload.profitGrowthPercent, "Profit growth"),
    notes,
    createdAt: existing?.createdAt ?? updatedAt,
    updatedAt
  };
  cashFlowSnapshots = [snapshot, ...cashFlowSnapshots.filter((item) => item.id !== snapshot.id)]
    .sort((left, right) => right.asOfDate.localeCompare(left.asOfDate))
    .slice(0, maximumCashFlowSnapshots);
  await persist();
  return snapshot;
}

function wiseImportId(payload: ImportWiseStatementPayload): string {
  return `wise-import-${payload.balanceId}-${payload.currency}-${payload.periodStart}-${payload.periodEnd}`;
}

export async function importWiseStatement(payload: ImportWiseStatementPayload): Promise<ImportWiseStatementResult> {
  rejectZohoWiseCsvOverlap(payload);
  validateWiseStatementImportPayload(payload, wiseStatementImports);
  const importedTransactions = normalizeImportedWiseTransactions(payload);
  const summary = summarizeWiseStatementImport(wiseStatementTransactions, importedTransactions);
  const importedAt = new Date().toISOString();
  const importRecord: WiseStatementImport = {
    id: wiseImportId(payload),
    balanceId: payload.balanceId,
    wiseEntity: payload.wiseEntity,
    accountName: payload.accountName,
    currency: payload.currency,
    periodStart: payload.periodStart,
    periodEnd: payload.periodEnd,
    fileName: payload.fileName,
    transactionCount: importedTransactions.length,
    importedAt
  };

  wiseStatementTransactions = mergeWiseStatementTransactions(wiseStatementTransactions, importedTransactions).sort((left, right) =>
    right.date.localeCompare(left.date)
  );
  wiseStatementImports = migrateLegacyWiseStatementImports([
    importRecord,
    ...wiseStatementImports.filter((item) => item.id !== importRecord.id)
  ]);
  await autoCategorizeTransactions({
    transactionIds: importedTransactions.map((transaction) => transaction.id),
    useAi: true
  });
  reconcileStoredPayments();
  await persist();
  return {
    dashboard: getSnapshot(),
    summary
  };
}

export async function assignTransactionTeam(payload: AssignTransactionTeamPayload): Promise<Transaction> {
  const transaction = findKnownTransaction(payload.transactionId);
  const teamId = payload.teamId ? canonicalTeamId(payload.teamId) : undefined;
  if (!transaction) {
    throw new Error("Transaction not found");
  }
  if (teamId && !teams.some((team) => team.id === teamId)) {
    throw new Error("Owner not found");
  }

  transactionTeamAssignments = transactionTeamAssignments.filter((assignment) => assignment.transactionId !== payload.transactionId);
  if (teamId) {
    transactionTeamAssignments = [
      { transactionId: payload.transactionId, teamId, updatedAt: new Date().toISOString() },
      ...transactionTeamAssignments
    ];
  }

  await persist();
  return getMatchedTransactions().find((item) => item.id === payload.transactionId)!;
}

export async function createTeam(payload: CreateTeamPayload): Promise<Team> {
  const name = canonicalTeamName(payload.name.trim());
  if (!name) {
    throw new Error("Owner name is required");
  }
  if (teams.some((team) => normalizeName(team.name) === normalizeName(name))) {
    throw new Error("Owner already exists");
  }

  const team: Team = {
    id: `team-${crypto.randomUUID()}`,
    name,
    createdAt: new Date().toISOString()
  };
  teams = mergeTeamDirectory([...teams, team]);
  await persist();
  return team;
}

function sortedTransactionCategories(): TransactionCategory[] {
  return [...transactionCategories].sort((left, right) => left.name.localeCompare(right.name));
}

function validatedTransactionCategoryFields(payload: CreateTransactionCategoryPayload) {
  const name = normalizeTransactionCategoryName(payload.name);
  if (!name) throw new Error("Category name is required");
  if (!isTransactionCategoryDirection(payload.direction)) throw new Error("Category type is invalid");
  if (!isTransactionCategoryColor(payload.color)) throw new Error("Category color must be a six-digit hex value");
  return { name, direction: payload.direction, color: payload.color.toLowerCase() };
}

export async function createTransactionCategory(
  payload: CreateTransactionCategoryPayload
): Promise<TransactionCategory[]> {
  const fields = validatedTransactionCategoryFields(payload);
  if (transactionCategories.some((category) => normalizeName(category.name) === normalizeName(fields.name))) {
    throw new Error("A category with this name already exists");
  }
  const now = new Date().toISOString();
  transactionCategories = [
    ...transactionCategories,
    {
      id: `category-${crypto.randomUUID()}`,
      ...fields,
      system: false,
      createdAt: now,
      updatedAt: now
    }
  ];
  await persist();
  return sortedTransactionCategories();
}

export async function updateTransactionCategoryDefinition(
  categoryId: string,
  payload: UpdateTransactionCategoryDefinitionPayload
): Promise<TransactionCategory[]> {
  const existing = transactionCategories.find((category) => category.id === categoryId);
  if (!existing) throw new Error("Category not found");
  const fields = validatedTransactionCategoryFields(payload);
  if (existing.system && (fields.name !== existing.name || fields.direction !== existing.direction)) {
    throw new Error("Built-in category names and types are locked because reporting rules depend on them");
  }
  if (
    transactionCategories.some(
      (category) => category.id !== categoryId && normalizeName(category.name) === normalizeName(fields.name)
    )
  ) {
    throw new Error("A category with this name already exists");
  }

  if (fields.name !== existing.name) {
    transactionCategoryRules = transactionCategoryRules.map((rule) =>
      rule.category === existing.name ? { ...rule, category: fields.name, updatedAt: new Date().toISOString() } : rule
    );
    wiseStatementTransactions = wiseStatementTransactions.map((transaction) =>
      transaction.category === existing.name ? { ...transaction, category: fields.name } : transaction
    );
    transactions = transactions.map((transaction) =>
      transaction.category === existing.name ? { ...transaction, category: fields.name } : transaction
    );
    revenuePartners = revenuePartners.map((partner) =>
      partner.revenueCategory === existing.name ? { ...partner, revenueCategory: fields.name } : partner
    );
  }

  transactionCategories = transactionCategories.map((category) =>
    category.id === categoryId ? { ...category, ...fields, updatedAt: new Date().toISOString() } : category
  );
  await persist();
  return sortedTransactionCategories();
}

export async function deleteTransactionCategoryDefinition(categoryId: string): Promise<TransactionCategory[]> {
  const existing = transactionCategories.find((category) => category.id === categoryId);
  if (!existing) throw new Error("Category not found");
  if (existing.system) throw new Error("Built-in categories cannot be deleted");
  const referenceCount =
    getKnownTransactions().filter((transaction) => transaction.category === existing.name).length
    + transactionCategoryRules.filter((rule) => rule.category === existing.name).length
    + revenuePartners.filter((partner) => partner.revenueCategory === existing.name).length;
  if (referenceCount > 0) {
    throw new Error(
      `Reassign ${referenceCount} ${referenceCount === 1 ? "reference" : "references"} before deleting this category`
    );
  }
  transactionCategories = transactionCategories.filter((category) => category.id !== categoryId);
  await persist();
  return sortedTransactionCategories();
}

export async function createProvider(payload: CreateProviderPayload): Promise<Provider> {
  const provider: Provider = {
    id: `provider-${crypto.randomUUID()}`,
    name: payload.name.trim(),
    type: providerType(payload),
    tags: providerTags(payload),
    aliases: payload.aliases.map((alias) => alias.trim()).filter(Boolean),
    ...companyDetails(payload),
    source: "manual",
    createdAt: new Date().toISOString()
  };
  providers = mergeProviderDirectory([...providers, provider]);
  await persist();
  return provider;
}

export async function updateProvider(providerId: string, payload: UpdateProviderPayload): Promise<Provider> {
  let updated: Provider | undefined;
  providers = providers.map((provider) => {
    if (provider.id !== providerId) return provider;
    updated = {
      ...provider,
      name: payload.name.trim(),
      type: providerType(payload),
      tags: providerTags(payload),
      aliases: payload.aliases.map((alias) => alias.trim()).filter(Boolean),
      ...companyDetails(payload)
    };
    return updated;
  });
  if (!updated) throw new Error("Provider not found");
  providers = mergeProviderDirectory(providers);
  await persist();
  return updated;
}

export async function deleteProvider(providerId: string): Promise<Provider> {
  const deletion = deleteProviderReferences(
    {
      providers,
      invoices,
      revenuePartners,
      revenueRuns,
      transactions,
      wiseStatementTransactions
    },
    providerId
  );
  if (!deletion) throw new Error("Company not found");

  providers = deletion.providers;
  invoices = deletion.invoices;
  revenuePartners = deletion.revenuePartners;
  revenueRuns = deletion.revenueRuns;
  expenses = expenses.map((expense) => {
    if (expense.providerId !== providerId) return expense;
    const { providerId: _providerId, ...withoutProvider } = expense;
    return withoutProvider;
  });
  transactions = deletion.transactions;
  wiseStatementTransactions = deletion.wiseStatementTransactions;
  await persist();
  return deletion.deletedProvider;
}

function normalizedTimezone(value: string, field: string): string {
  const timezone = value?.trim();
  if (!timezone) throw new Error(`${field} is required`);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date(0));
  } catch {
    throw new Error(`${field} is invalid`);
  }
  return timezone;
}

function normalizedEnvironmentName(value: string | undefined, field: string, required: boolean): string | undefined {
  const name = value?.trim();
  if (!name) {
    if (required) throw new Error(`${field} is required`);
    return undefined;
  }
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`${field} must be an uppercase environment variable name`);
  return name;
}

function revenuePartnerFields(
  payload: CreateRevenuePartnerPayload | UpdateRevenuePartnerPayload
): RevenuePartner extends infer Partner
  ? Partner extends RevenuePartner
    ? Omit<Partner, "id" | "createdAt">
    : never
  : never {
  const name = payload.name?.trim();
  if (!name) throw new Error("Revenue rule name is required");
  if (payload.source === "tune" && payload.teamId && !payload.affiliateId?.trim()) {
    throw new Error("Owner-specific TUNE revenue rules require an affiliate ID");
  }
  const company = providers.find((provider) => provider.id === payload.providerId);
  if (!company || company.type !== "client") throw new Error("Revenue rules require a client company");
  if (payload.autoDraft && !company.meritCustomerId) {
    throw new Error("Automatic revenue drafts require a customer imported from Merit");
  }
  if (payload.teamId && !teams.some((team) => team.id === payload.teamId)) {
    throw new Error("Revenue rule owner not found");
  }
  if (payload.billingCadence !== "weekly" && payload.billingCadence !== "monthly") {
    throw new Error("Billing cadence must be weekly or monthly");
  }
  if (!Number.isInteger(payload.invoiceDueDays) || payload.invoiceDueDays < 0) {
    throw new Error("Invoice due days must be a non-negative whole number");
  }
  if (typeof payload.autoDraft !== "boolean" || typeof payload.enabled !== "boolean") {
    throw new Error("autoDraft and enabled must be boolean values");
  }
  if (!payload.currency?.trim()) throw new Error("Revenue currency is required");
  const revenueCategory = transactionBusinessCategory(payload.revenueCategory);
  if (!isTransactionCategoryForDirection(revenueCategory, "in", transactionCategories)) {
    throw new Error(`Category "${revenueCategory}" is not valid for money in`);
  }

  const common = {
    name,
    providerId: company.id,
    teamId: cleanOptional(payload.teamId),
    revenueCategory,
    currency: normalizedCurrency(payload.currency),
    timezone: normalizedTimezone(payload.timezone, "Revenue timezone"),
    apiBaseUrlEnv: normalizedEnvironmentName(payload.apiBaseUrlEnv, "API base URL environment name", false),
    meritCustomerName: cleanOptional(payload.meritCustomerName),
    invoiceDueDays: payload.invoiceDueDays,
    billingCadence: payload.billingCadence,
    billingTimezone: normalizedTimezone(payload.billingTimezone, "Billing timezone"),
    autoDraft: payload.autoDraft,
    defaultMeritTaxId: cleanOptional(payload.defaultMeritTaxId),
    defaultMeritItemCode: cleanOptional(payload.defaultMeritItemCode),
    enabled: payload.enabled
  };

  if (payload.source === "tune") {
    const affiliateId = payload.affiliateId?.trim() ?? "";
    return {
      ...common,
      source: "tune",
      affiliateId,
      externalId: cleanOptional(payload.externalId),
      networkTimezone: normalizedTimezone(payload.networkTimezone, "Network timezone"),
      networkIdEnv: normalizedEnvironmentName(payload.networkIdEnv, "Network ID environment name", true)!,
      apiKeyEnv: normalizedEnvironmentName(payload.apiKeyEnv, "API key environment name", true)!
    };
  }

  const publisherName = payload.publisherName?.trim();
  const revenueField = payload.revenueField?.trim();
  const categoryField = payload.categoryField?.trim();
  const categoryValue = payload.categoryValue?.trim();
  if (!publisherName) throw new Error("QuinStreet publisher name is required");
  if (!revenueField) throw new Error("QuinStreet revenue column is required");
  if (!categoryField || !categoryValue) throw new Error("QuinStreet category column and value are required");
  return {
    ...common,
    source: "quinstreet",
    publisherName,
    reportKeyEnv: normalizedEnvironmentName(payload.reportKeyEnv, "QMP report key environment name", true)!,
    clientIdEnv: normalizedEnvironmentName(payload.clientIdEnv, "QMP client ID environment name", true)!,
    clientSecretEnv: normalizedEnvironmentName(payload.clientSecretEnv, "QMP client secret environment name", true)!,
    revenueField,
    categoryField,
    categoryValue
  };
}

export async function createRevenuePartner(payload: CreateRevenuePartnerPayload): Promise<RevenuePartner> {
  const fields = revenuePartnerFields(payload);
  const partner: RevenuePartner = {
    id: revenueRuleId(fields.name, fields.teamId),
    ...fields,
    createdAt: new Date().toISOString()
  };
  if (revenuePartners.some((item) => item.id === partner.id)) {
    throw new Error("A revenue rule already exists for this company and owner");
  }
  revenuePartners = [partner, ...revenuePartners];
  const provider = providers.find((item) => item.id === partner.providerId)!;
  const rebound = bindRevenuePartnerCompany(partner, provider, revenueRuns, invoices);
  revenueRuns = rebound.runs;
  invoices = rebound.invoices;
  await persist();
  return partner;
}

export async function updateRevenuePartner(partnerId: string, payload: UpdateRevenuePartnerPayload): Promise<RevenuePartner> {
  const fields = revenuePartnerFields(payload);
  let updated: RevenuePartner | undefined;
  revenuePartners = revenuePartners.map((partner) => {
    if (partner.id !== partnerId) return partner;
    updated = { id: partner.id, createdAt: partner.createdAt, ...fields };
    return updated;
  });
  if (!updated) throw new Error("Revenue partner not found");
  revenuePartners = mergeRevenuePartnerDirectory(revenuePartners);
  const provider = providers.find((item) => item.id === updated!.providerId)!;
  const rebound = bindRevenuePartnerCompany(updated, provider, revenueRuns, invoices);
  revenueRuns = rebound.runs;
  invoices = rebound.invoices;
  await persist();
  return updated;
}

export async function deleteRevenuePartner(partnerId: string): Promise<RevenuePartner> {
  const deleted = revenuePartners.find((partner) => partner.id === partnerId);
  if (!deleted) throw new Error("Revenue partner not found");
  revenuePartners = revenuePartners.filter((partner) => partner.id !== partnerId);
  await persist();
  return deleted;
}

export async function saveAiSettings(payload: SaveAiSettingsPayload): Promise<DashboardSnapshot> {
  const model = await requireOpenRouterZdrModel(payload.model);

  aiSettings = {
    provider: "openrouter",
    model,
    updatedAt: new Date().toISOString()
  };
  await persist();
  return getSnapshot();
}

export async function getOpenRouterZdrModels() {
  return listOpenRouterZdrModels();
}

export async function runAiPrompt(payload: AiPromptPayload): Promise<AiPromptResult> {
  return runOpenRouterPrompt(runtimeAiSettings(), payload, process.env.PUBLIC_APP_URL);
}

export async function matchTransaction(
  payload: MatchTransactionPayload,
  preserveInvoiceMatch = false
): Promise<Transaction> {
  const provider = providers.find((item) => item.id === payload.providerId);
  const transaction = findKnownTransaction(payload.transactionId);
  if (!provider || !transaction) {
    throw new Error("Company or transaction not found");
  }
  if (!providerMatchesTransactionDirection(transaction, provider)) {
    throw new Error(`Money-${transaction.direction} transactions can only be matched to ${providerTypeForTransactionDirection(transaction.direction)}s`);
  }

  const matchedTransaction: Transaction = {
    ...transaction,
    matchedProviderId: payload.providerId,
    matchedInvoiceId: preserveInvoiceMatch ? transaction.matchedInvoiceId : payload.invoiceId,
    companyMatchSource: "manual",
    companyConfidence: 1,
    companyMatchReason: "Approved company match",
    confidence: 1,
    matchReason: "Approved company match"
  };
  updateStoredTransaction(matchedTransaction);

  if (payload.scope === "merchant") {
    if (!transaction.merchantName?.trim()) {
      throw new Error("This transaction needs an AI merchant name before a merchant-wide company rule can be saved");
    }
    providers = providers.map((item) => (item.id === payload.providerId ? learnAliases(item, bankAliasNames(transaction)) : item));
    const applyCompany = (item: Transaction): Transaction =>
      transactionsShareMerchant(item, transaction)
        ? {
            ...item,
            matchedProviderId: payload.providerId,
            companyMatchSource: "manual",
            companyConfidence: 1,
            companyMatchReason: `Manual rule for ${transaction.merchantName}`,
            confidence: 1,
            matchReason: `Manual rule for ${transaction.merchantName}`
          }
        : item;
    wiseStatementTransactions = wiseStatementTransactions.map(applyCompany);
    transactions = transactions.map(applyCompany);
  }

  await persist();
  return enrichTransactions([matchedTransaction], providers, transactionCategoryRules)[0];
}

export async function updateTransactionCategory(payload: UpdateTransactionCategoryPayload): Promise<Transaction> {
  const transaction = findKnownTransaction(payload.transactionId);
  if (!transaction) {
    throw new Error("Transaction not found");
  }

  const category = transactionBusinessCategory(payload.category);
  if (!isRequiredTransactionCategory(category, transaction.direction, transactionCategories)) {
    throw new Error(`Category "${category}" is not valid for money ${transaction.direction === "in" ? "in" : "out"}`);
  }
  const updated: Transaction = {
    ...transaction,
    category,
    categorySource: "manual",
    categoryConfidence: 1,
    categoryReason: "Manual category",
    matchReason: "Manual category"
  };
  updateStoredTransaction(updated);

  if (payload.scope === "merchant") {
    if (!transaction.merchantName?.trim()) {
      throw new Error("This transaction needs an AI merchant name before a merchant-wide category rule can be saved");
    }
    transactionCategoryRules = learnCategoryAliases(transactionCategoryRules, transaction, category);
    const applyCategory = (item: Transaction): Transaction =>
      transactionsShareMerchant(item, transaction)
        ? {
            ...item,
            category,
            categorySource: "manual",
            categoryConfidence: 1,
            categoryReason: `Manual rule for ${transaction.merchantName}`,
            matchReason: `Manual rule for ${transaction.merchantName}`
          }
        : item;
    wiseStatementTransactions = wiseStatementTransactions.map(applyCategory);
    transactions = transactions.map(applyCategory);
  }

  await persist();
  return enrichTransactions([updated], providers, transactionCategoryRules)[0];
}

export async function saveProfitDistributionAdjustment(
  payload: SaveProfitDistributionAdjustmentPayload
): Promise<DashboardSnapshot> {
  const adjustment = profitDistributionAdjustmentFromPayload(payload, new Date().toISOString());
  profitDistributionAdjustments = profitDistributionAdjustments.filter((item) => item.id !== adjustment.id);
  if (shouldKeepProfitDistributionAdjustment(adjustment)) {
    profitDistributionAdjustments = [adjustment, ...profitDistributionAdjustments];
  }
  await persist();
  return getSnapshot();
}

function normalizedCurrency(value: string): string {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(currency)) throw new Error("Currency or asset code is invalid");
  return currency;
}

function normalizedDate(value: string, field: string): string {
  const date = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) {
    throw new Error(`${field} must be a valid YYYY-MM-DD date`);
  }
  return date;
}

function validateInvoiceCompany(providerId: string | undefined, documentType: Invoice["documentType"]): Provider | undefined {
  const provider = providerId ? providers.find((item) => item.id === providerId) : undefined;
  if (providerId && !provider) throw new Error("Company not found");
  if (provider && provider.type !== providerTypeForInvoiceDocument(documentType)) {
    const requiredType = providerTypeForInvoiceDocument(documentType);
    throw new Error(`${documentType === "sales_invoice" ? "Sales invoice" : "Supplier bill"} requires a ${requiredType}`);
  }
  return provider;
}

function validateInvoiceAmount(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invoice amount must be positive");
  return Number(amount.toFixed(2));
}

export async function createManualReceivable(payload: CreateManualReceivablePayload): Promise<LedgerItem> {
  const receivable = manualReceivableFromPayload(payload, `manual-receivable-${crypto.randomUUID()}`);
  manualReceivables = [receivable, ...manualReceivables];
  await persist();
  return receivable;
}

export async function updateManualReceivable(id: string, payload: CreateManualReceivablePayload): Promise<LedgerItem> {
  if (!manualReceivables.some(item => item.id === id)) throw new Error("Manual receivable not found");
  const receivable = manualReceivableFromPayload(payload, id);
  manualReceivables = manualReceivables.map(item => item.id === id ? receivable : item);
  await persist();
  return receivable;
}

export async function deleteOpenItems(ids: string[]): Promise<void> {
  const selected = validateOpenItemDeletion(ids, invoices, manualReceivables, paymentAllocations);
  const selectedInvoices = invoices.filter(item => selected.has(item.id));
  manualReceivables = manualReceivables.filter(item => !selected.has(item.id));
  invoices = invoices.filter(item => !selected.has(item.id));
  ({ revenueRuns, revenueAccruals } = unlinkDeletedInvoiceDrafts(selectedInvoices, revenueRuns, revenueAccruals, new Date().toISOString()));
  for (const transaction of getKnownTransactions()) {
    if (transaction.matchedInvoiceId && selected.has(transaction.matchedInvoiceId)) updateStoredTransaction({ ...transaction, matchedInvoiceId: undefined, matchReason: undefined, confidence: undefined });
  }
  await persist();
}

export async function deleteManualReceivable(receivableId: string): Promise<void> {
  const existing = manualReceivables.find((item) => item.id === receivableId);
  if (!existing) throw new Error("Manual receivable not found");
  manualReceivables = manualReceivables.filter((item) => item.id !== receivableId);
  await persist();
}

function validateExpensePayload(payload: CreateExpensePayload): {
  provider?: Provider;
  transaction?: Transaction;
  category: string;
} {
  const supplierName = payload.supplierName.trim();
  const businessPurpose = payload.businessPurpose.trim();
  const description = payload.description.trim();
  if (!supplierName || !businessPurpose || !description) {
    throw new Error("Supplier, economic content, and business purpose are required");
  }
  if (!/^[A-Z]{3}$/.test(payload.currency.trim().toUpperCase())) {
    throw new Error("Expense currency must be a three-letter ISO code");
  }
  validateExpenseAmounts(payload);
  const category = transactionBusinessCategory(payload.category);
  if (!isTransactionCategoryForDirection(category, "out", transactionCategories)) {
    throw new Error(`Category "${category}" is not valid for money out`);
  }
  const provider = payload.providerId ? providers.find((item) => item.id === payload.providerId) : undefined;
  if (payload.providerId && (!provider || provider.type !== "supplier")) {
    throw new Error("Expense records require a supplier company");
  }
  if (payload.teamId && !teams.some((team) => team.id === payload.teamId)) {
    throw new Error("Expense owner not found");
  }
  const transaction = payload.transactionId ? findKnownTransaction(payload.transactionId) : undefined;
  if (payload.transactionId && (!transaction || transaction.direction !== "out")) {
    throw new Error("Paid expenses require an outgoing bank transaction");
  }
  if (transaction) {
    if (payload.recordType !== "paid_expense" || payload.paymentStatus !== "paid") {
      throw new Error("An outgoing bank transaction can only create a paid expense");
    }
    if (transaction.currency !== payload.currency.trim().toUpperCase() || Math.abs(transaction.amount - payload.grossAmount) > 0.01) {
      throw new Error("Expense currency and gross amount must match the outgoing bank transaction");
    }
    if (expenses.some((expense) => expense.transactionId === transaction.id)) {
      throw new Error("This bank transaction already has an expense record");
    }
  } else if (payload.recordType !== "supplier_bill" || payload.paymentStatus !== "unpaid" || !payload.dueDate) {
    throw new Error("Records without a bank transaction must be unpaid supplier bills with a due date");
  }
  if (payload.document.mode === "upload" && !payload.sourceDocumentNumber?.trim()) {
    throw new Error("Supplier receipt or invoice number is required");
  }
  if (payload.sourceDocumentNumber?.trim()) {
    const normalizedDocumentNumber = payload.sourceDocumentNumber.trim().toLowerCase();
    const duplicate = expenses.some((expense) =>
      expense.sourceDocumentNumber?.toLowerCase() === normalizedDocumentNumber
      && (provider ? expense.providerId === provider.id : expense.supplierName.toLowerCase() === supplierName.toLowerCase())
    );
    if (duplicate) throw new Error("This supplier document number is already recorded");
  }
  if (payload.document.mode === "generate_missing_receipt") {
    if (!transaction || !payload.document.reason.trim()) {
      throw new Error("A linked bank transaction and missing-document reason are required");
    }
    if (payload.document.confirmation !== "MISSING_SOURCE_DOCUMENT_CONFIRMED") {
      throw new Error("Missing source document confirmation is required");
    }
    if (payload.vatAmount !== 0 || payload.vatTreatment !== "not_applicable") {
      throw new Error("Input VAT cannot be recorded from an internally generated missing-document declaration");
    }
  }
  return { provider, transaction, category };
}

export async function createExpense(payload: CreateExpensePayload): Promise<ExpenseRecord> {
  const { provider, transaction, category } = validateExpensePayload(payload);
  const createdAt = new Date().toISOString();
  const issueDate = normalizedDate(payload.issueDate, "Issue date");
  const transactionDate = payload.transactionDate
    ? normalizedDate(payload.transactionDate, "Transaction date")
    : transaction?.date;
  const dueDate = payload.dueDate ? normalizedDate(payload.dueDate, "Due date") : undefined;
  if (dueDate && dueDate < issueDate) throw new Error("Due date cannot be before issue date");
  const expense: ExpenseRecord = {
    id: `expense-${crypto.randomUUID()}`,
    recordNumber: nextExpenseRecordNumber(expenses, issueDate),
    recordType: payload.recordType,
    paymentStatus: payload.paymentStatus,
    transactionId: transaction?.id,
    providerId: provider?.id,
    teamId: cleanOptional(payload.teamId),
    supplierName: payload.supplierName.trim(),
    supplierRegistrationNumber: cleanOptional(payload.supplierRegistrationNumber),
    supplierVatNumber: cleanOptional(payload.supplierVatNumber)?.toUpperCase(),
    sourceDocumentNumber: cleanOptional(payload.sourceDocumentNumber),
    issueDate,
    transactionDate,
    dueDate,
    paidAt: payload.paymentStatus === "paid" ? transaction?.date ?? issueDate : undefined,
    category,
    businessPurpose: payload.businessPurpose.trim(),
    description: payload.description.trim(),
    netAmount: Number(payload.netAmount.toFixed(2)),
    vatAmount: Number(payload.vatAmount.toFixed(2)),
    grossAmount: Number(payload.grossAmount.toFixed(2)),
    vatRate: payload.vatRate,
    vatTreatment: payload.vatTreatment,
    currency: payload.currency.trim().toUpperCase(),
    missingDocumentReason: payload.document.mode === "generate_missing_receipt" ? payload.document.reason.trim() : undefined,
    declarationConfirmedAt: payload.document.mode === "generate_missing_receipt" ? createdAt : undefined,
    documents: [],
    createdAt,
    updatedAt: createdAt
  };

  let document: ExpenseDocument;
  if (payload.document.mode === "upload") {
    const file = payload.document.file;
    document = {
      id: `expense-document-${crypto.randomUUID()}`,
      kind: file.kind,
      fileName: file.fileName.trim(),
      contentType: file.contentType,
      size: file.size,
      storageId: file.storageId,
      createdAt
    };
  } else {
    const bytes = await generateMissingReceiptDeclarationPdf(expense, transaction!);
    const fileName = `${expense.recordNumber}-missing-source-document.pdf`;
    document = {
      id: `expense-document-${crypto.randomUUID()}`,
      kind: "missing_receipt_declaration",
      fileName,
      contentType: "application/pdf",
      size: bytes.byteLength,
      storageId: await saveLocalExpenseDocument(bytes, fileName, "application/pdf"),
      createdAt
    };
  }
  expense.documents = [document];
  expenses = [expense, ...expenses];

  if (transaction) {
    updateStoredTransaction({
      ...transaction,
      matchedProviderId: provider?.id ?? transaction.matchedProviderId,
      category,
      teamId: expense.teamId ?? transaction.teamId,
      confidence: 1,
      matchReason: "Paid expense reviewed with source document"
    });
    if (expense.teamId) {
      transactionTeamAssignments = [
        { transactionId: transaction.id, teamId: expense.teamId, updatedAt: createdAt },
        ...transactionTeamAssignments.filter((assignment) => assignment.transactionId !== transaction.id)
      ];
    }
    if (provider) {
      providers = providers.map((item) =>
        item.id === provider.id ? learnAliases(item, bankAliasNames(transaction)) : item
      );
    }
  }
  await persist();
  return expense;
}

export async function matchExpensePayment(expenseId: string, payload: MatchExpensePaymentPayload): Promise<ExpenseRecord> {
  const expense = expenses.find((item) => item.id === expenseId);
  if (!expense || expense.recordType !== "supplier_bill" || expense.paymentStatus !== "unpaid") {
    throw new Error("Unpaid supplier bill not found");
  }
  const transaction = findKnownTransaction(payload.transactionId);
  if (!transaction || transaction.direction !== "out") throw new Error("Outgoing bank transaction not found");
  if (expenses.some((item) => item.id !== expense.id && item.transactionId === transaction.id)) {
    throw new Error("This bank transaction already has an expense record");
  }
  if (expense.currency !== transaction.currency || Math.abs(expense.grossAmount - transaction.amount) > 0.01) {
    throw new Error("Supplier bill currency and gross amount must match the bank transaction");
  }
  const updatedAt = new Date().toISOString();
  const updated: ExpenseRecord = {
    ...expense,
    paymentStatus: "paid",
    transactionId: transaction.id,
    transactionDate: expense.transactionDate ?? transaction.date,
    paidAt: transaction.date,
    updatedAt
  };
  expenses = expenses.map((item) => item.id === expense.id ? updated : item);
  updateStoredTransaction({
    ...transaction,
    matchedProviderId: expense.providerId ?? transaction.matchedProviderId,
    category: expense.category,
    teamId: expense.teamId ?? transaction.teamId,
    confidence: 1,
    matchReason: `Matched to supplier bill ${expense.recordNumber}`
  });
  if (expense.teamId) {
    transactionTeamAssignments = [
      { transactionId: transaction.id, teamId: expense.teamId, updatedAt },
      ...transactionTeamAssignments.filter((assignment) => assignment.transactionId !== transaction.id)
    ];
  }
  await persist();
  return updated;
}

export function expenseDocumentById(documentId: string): ExpenseDocument | undefined {
  return expenses.flatMap((expense) => expense.documents).find((document) => document.id === documentId);
}

export async function createInvoice(payload: CreateInvoicePayload): Promise<Invoice> {
  const selectedProvider = validateInvoiceCompany(payload.providerId, payload.documentType);
  const amount = validateInvoiceAmount(payload.amount);
  const issueDate = normalizedDate(payload.issueDate ?? new Date().toISOString().slice(0, 10), "Issue date");
  const dueDate = normalizedDate(payload.dueDate, "Due date");
  if (dueDate < issueDate) throw new Error("Due date cannot be before issue date");
  if (!payload.customerName.trim()) throw new Error("Customer name is required");
  if (!payload.description.trim()) throw new Error("Invoice description is required");
  const createdAt = new Date().toISOString();
  const id = `local-${payload.documentType}-${crypto.randomUUID()}`;
  const invoiceNumber = payload.documentType === "sales_invoice"
    ? nextMeritInvoiceNumber(invoices, issueDate)
    : `BILL-${issueDate.replaceAll("-", "")}-${id.slice(-8).toUpperCase()}`;

  const invoice: Invoice = {
    id,
    providerId: payload.providerId,
    documentType: payload.documentType,
    origin: "manual",
    customerName: payload.customerName.trim(),
    amount,
    currency: normalizedCurrency(payload.currency),
    status: "draft",
    meritDeliveryStatus: "not-sent",
    invoiceNumber,
    issueDate,
    dueDate,
    source: "manual",
    description: payload.description.trim(),
    transactionId: payload.transactionId,
    revenueRunIds: [],
    periodStart: payload.periodStart ? normalizedDate(payload.periodStart, "Period start") : undefined,
    periodEnd: payload.periodEnd ? normalizedDate(payload.periodEnd, "Period end") : undefined,
    taxId: cleanOptional(payload.taxId) ?? (payload.documentType === "sales_invoice" ? selectedProvider?.defaultMeritTaxId : undefined),
    ...(payload.meritCopy ? { meritCopy: validateMeritInvoiceCopy(payload.meritCopy, payload.amount, payload.currency) } : {}),
    createdAt,
    updatedAt: createdAt
  };
  if (Boolean(invoice.periodStart) !== Boolean(invoice.periodEnd)) {
    throw new Error("Revenue period start and end must be provided together");
  }
  if (invoice.periodStart && invoice.periodEnd && invoice.periodEnd < invoice.periodStart) {
    throw new Error("Revenue period end cannot be before its start");
  }

  if (payload.transactionId && selectedProvider) {
    const sourceTransaction = findKnownTransaction(payload.transactionId);
    if (sourceTransaction) {
      providers = providers.map((provider) =>
        provider.id === selectedProvider.id ? learnAliases(provider, bankAliasNames(sourceTransaction)) : provider
      );
      const provider = providers.find((item) => item.id === selectedProvider.id);
      if (provider) {
        updateStoredTransaction({
          ...sourceTransaction,
          matchedProviderId: selectedProvider.id,
          matchedInvoiceId: invoice.id,
          confidence: 1,
          matchReason: payload.documentType === "sales_invoice" ? "Sales invoice draft created" : "Supplier bill draft created"
        });
      }
    }
  }
  invoices = [invoice, ...invoices];
  await persist();
  return invoice;
}

export async function previewInvoiceDuplicate(invoiceId: string): Promise<CreateInvoicePayload> {
  const source = invoices.find((invoice) => invoice.id === invoiceId);
  if (!source) throw new Error("Invoice not found");
  if (source.meritReplacementId) throw new Error("Invoice replacement pending; check its status on the Invoices page");
  const copySource = source.externalId && source.documentType === "sales_invoice"
    ? { ...source, ...(await fetchMeritInvoiceCopyDetails(source)) }
    : source;
  return invoiceCopyPayload(copySource);
}

export async function deleteInvoiceDrafts(invoiceIds: string[]): Promise<Invoice[]> {
  const requestedIds = [...new Set(invoiceIds.filter((invoiceId) => typeof invoiceId === "string" && invoiceId.trim()).map((invoiceId) => invoiceId.trim()))];
  const selectedInvoices = requestedIds.map((invoiceId) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) throw new Error(`Invoice not found: ${invoiceId}`);
    return invoice;
  });
  const blockReason = dashboardInvoiceDeletionBatchBlockReason(selectedInvoices, paymentAllocations);
  if (blockReason) throw new Error(blockReason);
  const selectedIds = new Set(requestedIds);
  invoices = invoices.filter((item) => !selectedIds.has(item.id));
  ({ revenueRuns, revenueAccruals } = unlinkDeletedInvoiceDrafts(selectedInvoices, revenueRuns, revenueAccruals, new Date().toISOString()));
  for (const transaction of getKnownTransactions()) {
    if (transaction.matchedInvoiceId && selectedIds.has(transaction.matchedInvoiceId)) updateStoredTransaction({ ...transaction, matchedInvoiceId: undefined, matchReason: undefined, confidence: undefined });
  }
  await persist();
  return selectedInvoices;
}

export async function updateInvoice(invoiceId: string, payload: UpdateInvoicePayload): Promise<Invoice> {
  const existing = invoices.find((invoice) => invoice.id === invoiceId);
  if (!existing) throw new Error("Invoice not found");
  validateRevenueInvoiceEdit(existing, payload);
  const editableLocalDraft = existing.status === "draft" && !existing.externalId;
  const editableOpenSalesInvoice = existing.documentType === "sales_invoice" && existing.status === "open";
  if (!editableLocalDraft && !editableOpenSalesInvoice) {
    throw new Error("Only local drafts and open sales invoices can be edited");
  }
  validateInvoiceCompany(payload.providerId, existing.documentType);
  const issueDate = normalizedDate(payload.issueDate, "Issue date");
  const dueDate = normalizedDate(payload.dueDate, "Due date");
  if (dueDate < issueDate) throw new Error("Due date cannot be before issue date");
  if (!payload.customerName.trim()) throw new Error("Customer name is required");
  if (!payload.description.trim()) throw new Error("Invoice description is required");
  const periodStart = payload.periodStart ? normalizedDate(payload.periodStart, "Period start") : undefined;
  const periodEnd = payload.periodEnd ? normalizedDate(payload.periodEnd, "Period end") : undefined;
  if (Boolean(periodStart) !== Boolean(periodEnd)) {
    throw new Error("Revenue period start and end must be provided together");
  }
  if (periodStart && periodEnd && periodEnd < periodStart) {
    throw new Error("Revenue period end cannot be before its start");
  }

  const updated: Invoice = {
    ...existing,
    providerId: payload.providerId,
    customerName: payload.customerName.trim(),
    amount: validateInvoiceAmount(payload.amount),
    currency: normalizedCurrency(payload.currency),
    issueDate,
    dueDate,
    description: payload.description.trim(),
    taxId: cleanOptional(payload.taxId),
    ...((payload.meritCopy ?? existing.meritCopy) ? { meritCopy: validateMeritInvoiceCopy((payload.meritCopy ?? existing.meritCopy)!, payload.amount, payload.currency) } : {}),
    periodStart,
    periodEnd,
    sendError: undefined,
    meritCreationReservedAt: undefined,
    updatedAt: new Date().toISOString()
  };
  if (existing.externalId) {
    assertMeritWriteConfiguration();
    assertUnpaidInvoice(existing, paymentAllocations);
    const taxes = await fetchMeritTaxes();
    if (meritSyncPromise) throw new Error("Merit sync is running; save after it finishes");
    return replaceLocalMeritInvoice(existing, updated, providers, taxes, saveLocalReplacement);
  }
  invoices = invoices.map((invoice) => (invoice.id === invoiceId ? updated : invoice));
  await persist();
  return updated;
}

async function saveLocalReplacement(invoice: Invoice) {
  const current = invoices.find(i => i.id === invoice.id);
  if (current?.meritReplacementId && !invoice.meritReplacementId && current.externalId !== invoice.externalId) assertUnpaidInvoice(current, paymentAllocations);
  invoices = invoices.map(i => i.id === invoice.id ? invoice : i);
  revenueRuns = revenueRuns.map(r => invoice.revenueRunIds.includes(r.id) || r.invoiceId === invoice.id ? { ...r, externalInvoiceId: invoice.externalId } : r);
  await persist();
}
export async function recoverInvoiceReplacement(invoiceId: string) {
  assertMeritWriteConfiguration();
  const invoice = invoices.find(i => i.id === invoiceId);
  if (!invoice?.meritReplacementId) throw new Error("No pending invoice replacement");
  const taxes = await fetchMeritTaxes();
  if (meritSyncPromise) throw new Error("Merit sync is running; check replacement after it finishes");
  return replaceLocalMeritInvoice(invoice, undefined, providers, taxes, saveLocalReplacement);
}
export async function downloadInvoiceBackup(invoiceId: string, json: boolean) {
  const invoice = invoices.find(i => i.id === invoiceId);
  const id = invoice?.meritReplacementId ?? invoice?.meritBackupId;
  if (!id) throw new Error("Original backup unavailable");
  return localInvoiceBackup(id, json);
}

export async function downloadInvoicePdf(invoiceId: string): Promise<{
  bytes: Uint8Array<ArrayBuffer>;
  fileName: string;
}> {
  const invoice = invoices.find((item) => item.id === invoiceId);
  if (!invoice || invoice.documentType !== "sales_invoice") throw new Error("Sales invoice not found");
  if (invoice.meritReplacementId) throw new Error("Invoice replacement pending; check its status first");
  if (!invoice.externalId) throw new Error("Save this invoice in Merit before downloading its PDF");
  return {
    bytes: await fetchMeritInvoicePdf(invoice.externalId),
    fileName: invoicePdfFileName(invoice)
  };
}

function validPaymentSource(source: string): source is PaymentAllocation["source"] {
  return ["wise", "revolut", "slash", "amex", "mercury", "flex", "cash", "kraken", "trust", "other"].includes(source);
}

function bulkPaymentAllocationId(operationId: string, invoiceId: string): string {
  const safeOperationId = operationId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100);
  const safeInvoiceId = invoiceId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100);
  return `payment-bulk-${safeOperationId}-${safeInvoiceId}`;
}

export async function recordBulkInvoicePayments(
  payload: BulkRecordInvoicePaymentsPayload
): Promise<DashboardSnapshot> {
  const invoiceIds = [...new Set(payload.invoiceIds)];
  if (
    payload.confirmation !== "RECORD_DASHBOARD_PAYMENTS"
    || invoiceIds.length === 0
    || invoiceIds.length !== payload.invoiceIds.length
    || invoiceIds.length > 200
    || !/^[a-zA-Z0-9_-]{8,100}$/.test(payload.operationId)
    || !validPaymentSource(payload.source)
  ) {
    throw new Error("Unique invoice IDs, operation ID, payment source, and explicit confirmation are required");
  }
  const paidAt = normalizedDate(payload.paidAt, "Paid date");
  const selected = invoiceIds.map((invoiceId) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) throw new Error(`Invoice ${invoiceId} was not found`);
    if (invoice.meritReplacementId) throw new Error("Invoice replacement pending; payments cannot be recorded yet");
    const allocationId = bulkPaymentAllocationId(payload.operationId, invoiceId);
    const existingAllocation = paymentAllocations.find((allocation) => allocation.id === allocationId);
    if (existingAllocation) return { invoice, allocationId, outstanding: 0, alreadyRecorded: true };
    if (invoice.documentType !== "sales_invoice" || (invoice.status !== "open" && invoice.status !== "draft")) {
      throw new Error(`Invoice ${invoice.invoiceNumber} is not an unpaid sales invoice`);
    }
    const outstanding = invoiceOutstanding(invoice, paymentAllocations);
    if (outstanding <= 0) throw new Error(`Invoice ${invoice.invoiceNumber} has no outstanding balance`);
    return { invoice, allocationId, outstanding, alreadyRecorded: false };
  });
  const createdAt = new Date().toISOString();
  const additions: PaymentAllocation[] = selected.flatMap(({ invoice, allocationId, outstanding, alreadyRecorded }) =>
    alreadyRecorded
      ? []
      : [{
          id: allocationId,
          invoiceId: invoice.id,
          amount: Number(outstanding.toFixed(2)),
          currency: invoice.currency,
          source: payload.source,
          accountName: cleanOptional(payload.accountName),
          note: cleanOptional(payload.note),
          mode: "manual" as const,
          matchReason: "Bulk dashboard payment",
          paidAt,
          createdAt
        }]
  );
  if (additions.length > 0) {
    paymentAllocations = [...additions, ...paymentAllocations];
    const selectedIds = new Set(invoiceIds);
    invoices = applyPaymentState(invoices, paymentAllocations).map((invoice) =>
      selectedIds.has(invoice.id) ? { ...invoice, updatedAt: createdAt } : invoice
    );
    await persist();
  }
  return getSnapshot();
}

export async function matchInvoicePayment(
  transactionId: string,
  payload: MatchInvoicePaymentPayload
): Promise<DashboardSnapshot> {
  if (payload.confirmation !== "REVIEWED_INVOICE_MATCH") {
    throw new Error("Explicit invoice match confirmation is required");
  }
  const transaction = findKnownTransaction(transactionId);
  if (!transaction) throw new Error("Bank transaction not found");
  if (
    transaction.direction !== "in"
    || (transaction.status !== "posted" && transaction.status !== "settled")
    || !validPaymentSource(transaction.source)
  ) {
    throw new Error("Only posted or settled incoming bank transactions can be matched to invoices");
  }
  if (invoices.some(i => i.meritReplacementId && (i.id === payload.invoiceId || paymentAllocations.some(a => a.invoiceId === i.id && a.transactionId === transaction.id)))) throw new Error("Invoice replacement pending; payments cannot be changed yet");
  const removedInvoiceIds = new Set(
    paymentAllocations
      .filter((allocation) => allocation.transactionId === transaction.id)
      .map((allocation) => allocation.invoiceId)
  );
  paymentAllocations = paymentAllocations.filter((allocation) => allocation.transactionId !== transaction.id);
  const invoice = payload.invoiceId ? invoices.find((item) => item.id === payload.invoiceId) : undefined;
  if (payload.invoiceId && !invoice) throw new Error("Invoice not found");
  if (invoice) {
    if (invoice.documentType !== "sales_invoice" || invoice.status === "draft") {
      throw new Error("Only saved sales invoices can receive bank payments");
    }
    if (invoice.currency.toUpperCase() !== transaction.currency.toUpperCase()) {
      throw new Error("The invoice and bank transaction currencies must match");
    }
    const outstanding = invoiceOutstanding(invoice, paymentAllocations);
    if (outstanding <= 0) throw new Error("The selected invoice has no outstanding balance");
    const createdAt = new Date().toISOString();
    paymentAllocations = [{
      id: `payment-manual-${crypto.randomUUID()}`,
      invoiceId: invoice.id,
      transactionId: transaction.id,
      amount: Number(Math.min(outstanding, Math.abs(transaction.amount)).toFixed(2)),
      currency: invoice.currency,
      source: transaction.source,
      accountName: transaction.accountName,
      reference: transaction.description,
      mode: "manual",
      confidence: 1,
      matchReason: "Manually matched bank transaction",
      paidAt: transaction.date,
      createdAt
    }, ...paymentAllocations];
    removedInvoiceIds.add(invoice.id);
    if (invoice.providerId) {
      providers = providers.map((provider) =>
        provider.id === invoice.providerId ? learnAliases(provider, bankAliasNames(transaction)) : provider
      );
    }
  }
  const updatedAt = new Date().toISOString();
  invoices = applyPaymentState(invoices, paymentAllocations).map((item) =>
    removedInvoiceIds.has(item.id) ? { ...item, updatedAt } : item
  );
  const {
    matchedInvoiceId: _matchedInvoiceId,
    invoiceMatchConfidence: _invoiceMatchConfidence,
    invoiceMatchReason: _invoiceMatchReason,
    ...withoutInvoiceMatch
  } = transaction;
  updateStoredTransaction({
    ...withoutInvoiceMatch,
    matchedInvoiceId: invoice?.id,
    ...(invoice?.providerId ? { matchedProviderId: invoice.providerId } : {}),
    invoiceMatchSource: "manual",
    invoiceMatchConfidence: 1,
    invoiceMatchReason: invoice ? "Manually matched bank transaction" : "Manually left unmatched"
  });
  await persist();
  return getSnapshot();
}

export async function recordInvoicePayment(
  invoiceId: string,
  payload: RecordInvoicePaymentPayload
): Promise<DashboardSnapshot> {
  const invoice = invoices.find((item) => item.id === invoiceId);
  if (!invoice) throw new Error("Invoice not found");
  if (invoice.meritReplacementId) throw new Error("Invoice replacement pending; payments cannot be recorded yet");
  const outstanding = invoiceOutstanding(invoice, paymentAllocations);
  const amount = validateInvoiceAmount(payload.amount);
  if (amount - outstanding > 0.01) throw new Error("Payment allocation exceeds the invoice outstanding amount");
  if (!validPaymentSource(payload.source)) throw new Error("Payment source is invalid");
  const transaction = payload.transactionId ? findKnownTransaction(payload.transactionId) : undefined;
  if (payload.transactionId && !transaction) throw new Error("Payment transaction not found");
  if (transaction) {
    if (transaction.direction !== "in" || (transaction.status !== "posted" && transaction.status !== "settled")) {
      throw new Error("Only posted incoming transactions can be allocated to an invoice");
    }
    if (transaction.currency.toUpperCase() !== invoice.currency.toUpperCase()) {
      throw new Error("Payment transaction currency does not match the invoice");
    }
    if (transaction.source !== payload.source) {
      throw new Error("Payment source must match the linked transaction source");
    }
    if (
      paymentAllocations.some(
        (allocation) => allocation.transactionId === transaction.id && allocation.invoiceId === invoice.id
      )
    ) {
      throw new Error("This transaction is already allocated to the invoice");
    }
    const allocatedTransactionAmount = paymentAllocations
      .filter((allocation) => allocation.transactionId === transaction.id)
      .reduce((total, allocation) => total + allocation.amount, 0);
    if (allocatedTransactionAmount + amount - transaction.amount > 0.01) {
      throw new Error("Payment allocation exceeds the linked transaction amount");
    }
  }
  const paidAt = transaction?.date ?? normalizedDate(payload.paidAt, "Paid date");

  const createdAt = new Date().toISOString();
  paymentAllocations = [
    {
      id: `payment-${crypto.randomUUID()}`,
      invoiceId: invoice.id,
      transactionId: transaction?.id,
      amount,
      currency: invoice.currency,
      source: payload.source,
      accountName: cleanOptional(payload.accountName) ?? transaction?.accountName,
      reference: cleanOptional(payload.reference) ?? transaction?.description,
      note: cleanOptional(payload.note),
      mode: "manual",
      paidAt,
      createdAt
    },
    ...paymentAllocations
  ];
  invoices = applyPaymentState(invoices, paymentAllocations).map((item) =>
    item.id === invoice.id ? { ...item, updatedAt: createdAt } : item
  );

  if (transaction) {
    const linkedInvoiceIds = new Set(
      paymentAllocations
        .filter((allocation) => allocation.transactionId === transaction.id)
        .map((allocation) => allocation.invoiceId)
    );
    const { matchedInvoiceId: _matchedInvoiceId, ...withoutInvoiceMatch } = transaction;
    updateStoredTransaction({
      ...withoutInvoiceMatch,
      ...(linkedInvoiceIds.size === 1 ? { matchedInvoiceId: invoice.id } : {}),
      matchedProviderId: invoice.providerId ?? transaction.matchedProviderId,
      invoiceMatchSource: "manual",
      invoiceMatchConfidence: 1,
      invoiceMatchReason: linkedInvoiceIds.size === 1 ? "Manually allocated to invoice" : "Manually split across invoices",
      confidence: 1,
      matchReason: "Confirmed invoice payment allocation"
    });
    if (invoice.providerId) {
      providers = providers.map((provider) =>
        provider.id === invoice.providerId ? learnAliases(provider, bankAliasNames(transaction)) : provider
      );
    }
  }
  await persist();
  return getSnapshot();
}

function holdingFromPayload(id: string, payload: CreateHoldingPayload | UpdateHoldingPayload): Holding {
  const name = payload.name.trim();
  if (!name) throw new Error("Holding name is required");
  if (payload.kind !== "cash" && payload.kind !== "exchange" && payload.kind !== "wallet") {
    throw new Error("Holding kind is invalid");
  }
  if (payload.assetType !== "fiat" && payload.assetType !== "crypto") {
    throw new Error("Holding asset type is invalid");
  }
  if (!Number.isFinite(payload.balance) || payload.balance < 0) {
    throw new Error("Holding balance cannot be negative");
  }
  return {
    id,
    name,
    kind: payload.kind,
    assetType: payload.assetType,
    asset: normalizedCurrency(payload.asset),
    balance: payload.balance,
    notes: cleanOptional(payload.notes),
    updatedAt: new Date().toISOString()
  };
}

export async function createHolding(payload: CreateHoldingPayload): Promise<DashboardSnapshot> {
  holdings = [holdingFromPayload(`holding-${crypto.randomUUID()}`, payload), ...holdings];
  await updateCurrentFxRates();
  await persist();
  return getSnapshot();
}

export async function updateHolding(holdingId: string, payload: UpdateHoldingPayload): Promise<DashboardSnapshot> {
  if (!holdings.some((holding) => holding.id === holdingId)) throw new Error("Holding not found");
  const updated = holdingFromPayload(holdingId, payload);
  holdings = holdings.map((holding) => (holding.id === holdingId ? updated : holding));
  await updateCurrentFxRates();
  await persist();
  return getSnapshot();
}

export async function deleteHolding(holdingId: string): Promise<DashboardSnapshot> {
  if (!holdings.some((holding) => holding.id === holdingId)) throw new Error("Holding not found");
  holdings = holdings.filter((holding) => holding.id !== holdingId);
  await persist();
  return getSnapshot();
}

async function updateCurrentFxRates(): Promise<void> {
  const trackedAssets = new Set([
    ...fxTrackedAssets,
    ...fxRates.map((rate) => rate.asset),
    ...accounts.map((account) => account.currency),
    ...holdings.map((holding) => holding.asset),
    ...invoices.map((invoice) => invoice.currency),
    ...expenses.map((expense) => expense.currency),
    ...manualReceivables.map((receivable) => receivable.currency),
    ...revenuePartners.map((partner) => partner.currency),
    ...revenueRuns.map((run) => run.currency),
    ...revenueAccruals.map((accrual) => accrual.currency),
    ...transactions.map((transaction) => transaction.currency),
    ...wiseStatementTransactions.map((transaction) => transaction.currency)
  ]);
  const checkedAt = new Date().toISOString();
  fxTrackedAssets = [...trackedAssets].map((asset) => asset.trim().toUpperCase()).filter(Boolean).sort();
  let refreshedRates: FxRate[] = [];
  try {
    refreshedRates = await fetchCoinbaseUsdRates(trackedAssets);
  } catch {
    // A conversion feed outage must not block bank/invoice sync; retained rates are visibly marked stale.
  }
  fxRates = mergeFxRates(fxRates, refreshedRates, trackedAssets, checkedAt);
}

export async function refreshFxRates(): Promise<DashboardSnapshot> {
  await updateCurrentFxRates();
  await persist();
  return getSnapshot();
}

function mergeRevenueRun(run: RevenueRun): void {
  const protectedExisting = revenueRuns.find(
    (item) =>
      item.id === run.id &&
      (item.status === "drafted" || item.status === "invoicing" || item.status === "invoiced")
  );
  if (protectedExisting) return;
  const previous = revenueRuns.find(item => item.id === run.id);
  revenueRuns = [{ ...run, ...(previous?.draftDeletedAt && run.status !== "drafted" ? { draftDeletedAt: previous.draftDeletedAt } : {}) }, ...revenueRuns.filter((item) => item.id !== run.id)].slice(0, 250);
}

function updateRevenueAccrual(
  partner: RevenuePartner,
  run: RevenueRun,
  periodEnd: string,
  accruedThrough: string,
  invoiceId?: string
): boolean {
  const updatedAt = new Date().toISOString();
  const id = `revenue-accrual-${partner.id}-${run.periodStart}-${periodEnd}`;
  const previousAccrual = revenueAccruals.find((item) => item.id === id);
  if (
    previousAccrual &&
    !invoiceId &&
    (previousAccrual.invoiceId || previousAccrual.accruedThrough > accruedThrough)
  ) {
    return false;
  }
  const accrual: RevenueAccrual = {
    id,
    partnerId: partner.id,
    providerId: run.providerId ?? partner.providerId,
    partnerName: partner.name,
    billingCadence: partner.billingCadence,
    periodStart: run.periodStart,
    periodEnd,
    accruedThrough,
    amount: run.revenue,
    currency: run.currency,
    status: invoiceId ? "drafted" : "accruing",
    revenueRunId: run.id,
    invoiceId,
    updatedAt
  };
  revenueRuns = pruneSupersededAccrualRun(revenueRuns, previousAccrual, run.id);
  revenueAccruals = [accrual, ...revenueAccruals.filter((item) => item.id !== id)];
  return true;
}

function removeClosedRevenueAccrual(partner: RevenuePartner, run: RevenueRun): void {
  const id = `revenue-accrual-${partner.id}-${run.periodStart}-${run.periodEnd}`;
  const previousAccrual = revenueAccruals.find((item) => item.id === id);
  revenueRuns = pruneSupersededAccrualRun(revenueRuns, previousAccrual, run.id);
  revenueAccruals = revenueAccruals.filter((item) => item.id !== id);
}

function draftRevenueRunInternal(run: RevenueRun, partner: RevenuePartner, automatic: boolean, now = new Date()): Invoice {
  const invoiceId = revenueInvoiceId(partner.id, run.periodStart, run.periodEnd);
  const existing = invoices.find((invoice) => invoice.id === invoiceId);
  if (existing) {
    removeClosedRevenueAccrual(partner, run);
    return existing;
  }
  if (run.status !== "pulled" || run.revenue <= 0) {
    throw new Error("Only a positive, pulled revenue run can be drafted");
  }
  if (automatic && !partner.autoDraft) throw new Error(`Automatic drafting is disabled for ${partner.name}`);
  if (!isClosedBillingPeriod(partner, run, now)) throw new Error("Revenue run is not a closed billing period");

  const provider = providers.find((item) => item.id === partner.providerId);
  if (!provider) throw new Error("Revenue rule customer no longer exists");
  const invoiceNumber = nextMeritInvoiceNumber(invoices, now.toISOString().slice(0, 10));
  const draft = buildRevenueDraft(automatic ? partner : { ...partner, autoDraft: true }, run, provider, invoiceNumber, now);
  invoices = [draft, ...invoices];
  const { error: _error, draftDeletedAt: _deletedAt, ...withoutError } = run;
  const draftedRun: RevenueRun = { ...withoutError, status: "drafted", invoiceId: draft.id };
  revenueRuns = [draftedRun, ...revenueRuns.filter((item) => item.id !== run.id)].slice(0, 250);
  if (partner.billingCadence === "monthly") {
    updateRevenueAccrual(partner, draftedRun, run.periodEnd, run.periodEnd, draft.id);
  } else {
    removeClosedRevenueAccrual(partner, draftedRun);
  }
  return draft;
}

export async function draftRevenueRun(payload: DraftRevenueRunPayload): Promise<Invoice> {
  const partner = revenuePartners.find((item) => item.id === payload.partnerId);
  if (!partner) throw new Error("Revenue partner not found");
  if (!partner.enabled) throw new Error("Revenue rule is disabled");
  if (payload.timezone !== partner.timezone && payload.timezone !== partner.billingTimezone) {
    throw new Error("Revenue draft timezone does not match the revenue rule");
  }
  const period = resolveRevenuePeriod({
    periodPreset: "custom",
    periodStart: payload.periodStart,
    periodEnd: payload.periodEnd,
    timezone: payload.timezone
  });
  if (isKissterraPartner(partner)) {
    const invoice = await draftKissterraPeriod(period, new Date(), true);
    await persist();
    if (!invoice) throw new Error("No positive unbilled Kissterra revenue is available for this week");
    return invoice;
  }
  const run: RevenueRun = {
    ...(await fetchRevenuePartnerRevenue(partner, period, revenuePartners)),
    ...(partner.teamId
      ? { teamName: teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId }
      : {})
  };
  const invoice = draftRevenueRunInternal(run, partner, false);
  await persist();
  return invoice;
}

async function fetchAutomationRevenue(
  partner: RevenuePartner,
  period: { periodStart: string; periodEnd: string },
  timezone: string
): Promise<RevenueRun> {
  const run: RevenueRun = {
    ...(await fetchRevenuePartnerRevenue(partner, { ...period, timezone, preset: "custom" }, revenuePartners)),
    ...(partner.teamId
      ? { teamName: teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId }
      : {})
  };
  mergeRevenueRun(run);
  return revenueRuns.find((item) => item.id === run.id) ?? run;
}

function failedAutomationRevenueRun(
  partner: RevenuePartner,
  period: { periodStart: string; periodEnd: string },
  timezone: string,
  error: unknown
): void {
  const baseId = `revenue-${partner.id}-${period.periodStart}-${period.periodEnd}`;
  const existing = revenueRuns.find((run) => run.id === baseId);
  mergeRevenueRun({
    id: existing && existing.status !== "failed" ? `${baseId}-failed-${Date.now()}` : baseId,
    partnerId: partner.id,
    partnerName: partner.name,
    providerId: partner.providerId,
    ...(partner.teamId
      ? {
          teamId: partner.teamId,
          teamName: teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId
        }
      : {}),
    revenueCategory: partner.revenueCategory,
    source: partner.source,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    timezone,
    revenue: 0,
    currency: partner.currency,
    status: "failed",
    error: error instanceof Error ? error.message : "Revenue automation failed",
    createdAt: new Date().toISOString()
  });
}

async function draftKissterraPeriod(period: { periodStart: string; periodEnd: string }, now: Date, manual = false): Promise<Invoice | undefined> {
  const partners = kissterraBillingPartners(revenuePartners, manual);
  const state = { invoices, revenueRuns, revenueAccruals, providers };
  const existing = existingKissterraInvoices(state, partners, period);
  if (existing.length > 1) throw new Error("This Kissterra week already has multiple invoices; review existing invoices");
  if (existing[0]) return existing[0];
  if (!manual && revenueRuns.some(r => partners.some(p => p.id === r.partnerId) && r.periodStart === period.periodStart && r.periodEnd === period.periodEnd && r.draftDeletedAt)) return undefined;
  const runs: RevenueRun[] = [];
  for (const partner of partners) {
    try {
      const run = await fetchAutomationRevenue(partner, period, partner.timezone);
      const { draftDeletedAt: _deletedAt, ...unmarked } = run;
      runs.push(manual ? unmarked : run);
    }
    catch (error) { failedAutomationRevenueRun(partner, period, partner.timezone, error); }
  }
  const updated = { invoices, revenueRuns, revenueAccruals, providers };
  const invoice = draftKissterraWeek(updated, partners, runs, period, now);
  ({ invoices, revenueRuns, revenueAccruals } = updated);
  for (const run of runs) removeClosedRevenueAccrual(partners.find(p => p.id === run.partnerId)!, run);
  return invoice;
}

export async function runIncomeAutomation(now = new Date(), force = false): Promise<DashboardSnapshot> {
  if (!force && !isLebanonIncomeAutomationTime(now)) {
    throw new Error("Income automation only runs Monday at 09:00 Asia/Beirut");
  }
  const weeklyPeriod = previousCompletedWeek(now, incomeAutomationTimezone);
  const automationId = `weekly-income-${weeklyPeriod.periodStart}-${weeklyPeriod.periodEnd}`;
  if (automationRuns.some((run) => run.id === automationId && run.status === "completed")) return getSnapshot();

  const startedAt = new Date().toISOString();
  const running: AutomationRun = {
    id: automationId,
    type: "weekly-income",
    ...weeklyPeriod,
    timezone: incomeAutomationTimezone,
    status: "running",
    startedAt
  };
  automationRuns = [running, ...automationRuns.filter((run) => run.id !== automationId)].slice(0, 100);
  await persist();

  const errors: string[] = [];
  const kissterra = kissterraBillingPartners(revenuePartners);
  if (kissterra.length) {
    try { await draftKissterraPeriod(previousCompletedWeek(now, kissterra[0].billingTimezone), now); }
    catch (error) { errors.push(error instanceof Error ? error.message : "Kissterra weekly invoice failed"); }
  }
  for (const partner of revenuePartners.filter((item) => item.enabled)) {
    const timezone = partner.billingTimezone;
    if (partner.billingCadence === "weekly") {
      const period = (previousCompletedWeek as (date: Date, timezone: string) => ReturnType<typeof previousCompletedWeek>)(
        now,
        timezone
      );
      if (!(isKissterraPartner(partner) && partner.autoDraft)) {
        try {
          const run = await fetchAutomationRevenue(partner, period, timezone);
          removeClosedRevenueAccrual(partner, run);
          if (partner.autoDraft && !run.draftDeletedAt && run.status === "pulled" && run.revenue > 0) {
            draftRevenueRunInternal(run, partner, true, now);
          }
        } catch (error) {
          failedAutomationRevenueRun(partner, period, timezone, error);
          errors.push(`${partner.name}: ${error instanceof Error ? error.message : "weekly revenue failed"}`);
        }
      }

      const accrualPeriod = currentWeekAccrualPeriod(now, timezone);
      try {
        const accrualRun = await fetchAutomationRevenue(
          partner,
          { periodStart: accrualPeriod.periodStart, periodEnd: accrualPeriod.accruedThrough },
          timezone
        );
        updateRevenueAccrual(partner, accrualRun, accrualPeriod.periodEnd, accrualPeriod.accruedThrough);
      } catch (error) {
        failedAutomationRevenueRun(
          partner,
          { periodStart: accrualPeriod.periodStart, periodEnd: accrualPeriod.accruedThrough },
          timezone,
          error
        );
        errors.push(`${partner.name}: ${error instanceof Error ? error.message : "weekly accrual failed"}`);
      }
      continue;
    }

    const closedPeriod = (
      previousCalendarMonth as (date: Date, timezone: string) => ReturnType<typeof previousCalendarMonth>
    )(now, timezone);
    const closedRunId = `revenue-${partner.id}-${closedPeriod.periodStart}-${closedPeriod.periodEnd}`;
    const closedInvoiceId = revenueInvoiceId(partner.id, closedPeriod.periodStart, closedPeriod.periodEnd);
    try {
      let closedRun = revenueRuns.find((run) => run.id === closedRunId);
      if ((!closedRun || closedRun.status === "failed") && !invoices.some((invoice) => invoice.id === closedInvoiceId)) {
        closedRun = await fetchAutomationRevenue(partner, closedPeriod, timezone);
      }
      if (closedRun && !closedRun.draftDeletedAt && partner.autoDraft && closedRun.status === "pulled" && closedRun.revenue > 0) {
        draftRevenueRunInternal(closedRun, partner, true, now);
      }
    } catch (error) {
      failedAutomationRevenueRun(partner, closedPeriod, timezone, error);
      errors.push(`${partner.name}: ${error instanceof Error ? error.message : "monthly close failed"}`);
    }

    const accrualPeriod = (
      currentMonthAccrualPeriod as (date: Date, timezone: string) => ReturnType<typeof currentMonthAccrualPeriod>
    )(now, timezone);
    if (!accrualPeriod) continue;
    try {
      const accrualRun = await fetchAutomationRevenue(
        partner,
        { periodStart: accrualPeriod.periodStart, periodEnd: accrualPeriod.accruedThrough },
        timezone
      );
      updateRevenueAccrual(
        partner,
        accrualRun,
        accrualPeriod.periodEnd,
        accrualPeriod.accruedThrough
      );
    } catch (error) {
      failedAutomationRevenueRun(
        partner,
        { periodStart: accrualPeriod.periodStart, periodEnd: accrualPeriod.accruedThrough },
        timezone,
        error
      );
      errors.push(`${partner.name}: ${error instanceof Error ? error.message : "monthly accrual failed"}`);
    }
  }

  const completedAt = new Date().toISOString();
  const finished: AutomationRun = {
    ...running,
    status: errors.length > 0 ? "failed" : "completed",
    completedAt,
    ...(errors.length > 0 ? { error: errors.join("; ") } : {})
  };
  automationRuns = [
    finished,
    ...automationRuns.filter((run) => run.id !== automationId)
  ].slice(0, 100);
  lastSync = completedAt;
  await persist();
  return getSnapshot();
}

function replaceInvoice(updated: Invoice): void {
  invoices = invoices.map((invoice) => (invoice.id === updated.id ? updated : invoice));
}

function finalizeRevenueInvoiceState(invoice: Invoice): void {
  const runIds = new Set(invoice.revenueRunIds);
  revenueRuns = revenueRuns.map((run) => {
    if (!runIds.has(run.id)) return run;
    const { error: _error, draftDeletedAt: _deletedAt, ...withoutError } = run;
    return {
      ...withoutError,
      status: "invoiced",
      invoiceId: invoice.id,
      externalInvoiceId: invoice.externalId
    };
  });
  revenueAccruals = revenueAccruals.map((accrual) =>
    invoice.periodStart === accrual.periodStart &&
    invoice.periodEnd === accrual.periodEnd &&
    invoice.billingRuleId === accrual.partnerId
      ? { ...accrual, status: "drafted", invoiceId: invoice.id, updatedAt: invoice.updatedAt }
      : accrual
  );
}

export async function sendInvoices(payload: SendInvoicesPayload): Promise<SendInvoicesResult> {
  if (payload.confirmation !== "SEND_TO_MERIT") {
    throw new Error("Explicit SEND_TO_MERIT confirmation is required");
  }
  if (payload.mode !== "save" && payload.mode !== "deliver") throw new Error("Merit send mode is invalid");
  const invoiceIds = [...new Set(payload.invoiceIds)];
  if (invoiceIds.length === 0) throw new Error("Choose at least one invoice");
  assertMeritWriteConfiguration();

  const requiresTaxVerification = invoiceIds.some((invoiceId) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    return invoice?.status === "draft" && !invoice.externalId;
  });
  let taxById = new Map<string, MeritTax>();
  if (requiresTaxVerification) {
    meritTaxes = await fetchMeritTaxes();
    taxById = new Map(meritTaxes.map((tax) => [tax.id, tax]));
  }

  const outcomes: SendInvoicesResult["outcomes"] = [];
  for (const invoiceId of invoiceIds) {
    let invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) {
      outcomes.push({ invoiceId, status: "failed", message: "Invoice not found" });
      continue;
    }
    if (invoice.documentType !== "sales_invoice") {
      outcomes.push({ invoiceId, status: "failed", message: "Only sales invoices can be sent to Merit" });
      continue;
    }
    if (invoice.meritReplacementId) { outcomes.push({ invoiceId, status: "failed", message: "Invoice replacement pending" }); continue; }
    if (invoice.status === "paid") {
      outcomes.push({ invoiceId, status: "failed", message: "Paid invoices cannot be sent again" });
      continue;
    }

    if (!invoice.externalId) {
      if (invoice.status !== "draft") {
        outcomes.push({ invoiceId, status: "failed", message: "Only draft invoices can be created in Merit" });
        continue;
      }
      if (invoice.meritCreationReservedAt || invoice.sendError) {
        outcomes.push({
          invoiceId,
          status: "failed",
          message: "Review Merit for a possible prior creation, then explicitly edit the draft before retrying"
        });
        continue;
      }
      const tax = invoice.taxId ? taxById.get(invoice.taxId) : undefined;
      if (!tax) {
        outcomes.push({ invoiceId, status: "failed", message: "Choose a current Merit tax rate" });
        continue;
      }
      if (invoice.meritCopy) {
        try { verifyMeritCopyTaxes(invoice.meritCopy, meritTaxes); }
        catch (error) { outcomes.push({ invoiceId, status: "failed", message: (error as Error).message }); continue; }
      }
      const itemCode = revenuePartners.find((partner) => partner.id === invoice?.billingRuleId)?.defaultMeritItemCode;
      const invoiceProvider = invoice.providerId
        ? providers.find((provider) => provider.id === invoice?.providerId)
        : undefined;
      if (invoice.origin === "revenue" && !invoiceProvider?.meritCustomerId) {
        outcomes.push({ invoiceId, status: "failed", message: "Revenue invoices require a customer imported from Merit" });
        continue;
      }
      invoice = {
        ...invoice,
        meritCreationReservedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      replaceInvoice(invoice);
      await persist();
      try {
        const created = await createMeritInvoice(invoice, tax, { itemCode, provider: invoiceProvider });
        const updatedAt = new Date().toISOString();
        const { meritCreationReservedAt: _reservation, ...unreservedInvoice } = invoice;
        invoice = {
          ...unreservedInvoice,
          status: "open",
          source: "merit",
          externalId: created.externalId,
          ...(invoice.meritCopy ? { amount: invoice.meritCopy.totalAmount } : {}),
          invoiceNumber: created.invoiceNumber,
          meritStatus: "open",
          meritDeliveryStatus: "saved",
          sendError: undefined,
          updatedAt
        };
        replaceInvoice(invoice);
        finalizeRevenueInvoiceState(invoice);
        // Creation is persisted before any delivery attempt. A failed delivery
        // therefore retries delivery against this externalId without recreating.
        await persist();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Merit invoice creation failed";
        invoice = {
          ...invoice,
          sendError: `Merit creation outcome needs review: ${message}`,
          updatedAt: new Date().toISOString()
        };
        replaceInvoice(invoice);
        await persist();
        outcomes.push({ invoiceId, status: "failed", message });
        continue;
      }
    }

    if (payload.mode === "save") {
      outcomes.push({ invoiceId, status: "saved" });
      continue;
    }
    if (invoice.meritDeliveryStatus === "delivered") {
      outcomes.push({ invoiceId, status: "delivered" });
      continue;
    }

    try {
      await deliverMeritInvoice(invoice.externalId!);
      const updatedAt = new Date().toISOString();
      const { meritDeliveryError: _deliveryError, ...withoutDeliveryError } = invoice;
      invoice = {
        ...withoutDeliveryError,
        meritDeliveryStatus: "delivered",
        sentAt: invoice.sentAt ?? updatedAt,
        updatedAt
      };
      replaceInvoice(invoice);
      await persist();
      outcomes.push({ invoiceId, status: "delivered" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Merit delivery failed";
      invoice = {
        ...invoice,
        meritDeliveryStatus: "delivery-failed",
        meritDeliveryError: message,
        updatedAt: new Date().toISOString()
      };
      replaceInvoice(invoice);
      await persist();
      outcomes.push({ invoiceId, status: "failed", message });
    }
  }

  return { dashboard: getSnapshot(), outcomes };
}

export async function syncRevenue(payload: SyncRevenuePayload = {}): Promise<RevenuePullResult> {
  const selectedPartners = revenuePartners.filter(
    (partner) =>
      partner.enabled &&
      (!payload.partnerId || partner.id === payload.partnerId) &&
      (!payload.teamId || partner.teamId === payload.teamId) &&
      (!payload.partnerLevelOnly || !partner.teamId)
  );
  if (selectedPartners.length === 0) {
    throw new Error("No revenue partner found for this sync");
  }

  const nextRuns: RevenueRun[] = [];
  for (const partner of selectedPartners) {
    const period = resolveRevenuePeriod({
      periodPreset: payload.periodPreset,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      timezone:
        payload.timezone ||
        (payload.periodPreset === "this-week" ? partner.billingTimezone : partner.timezone) ||
        process.env.REVENUE_TIMEZONE ||
        "UTC"
    });
    try {
      const run: RevenueRun = {
        ...(await fetchRevenuePartnerRevenue(partner, period, revenuePartners)),
        ...(partner.teamId ? { teamName: teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId } : {})
      };
      nextRuns.push(run);
    } catch (error) {
      nextRuns.push({
        id: `revenue-${partner.id}-${period.periodStart}-${period.periodEnd}-${Date.now()}`,
        partnerId: partner.id,
        partnerName: partner.name,
        providerId: partner.providerId,
        ...(partner.teamId
          ? {
              teamId: partner.teamId,
              teamName: teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId
            }
          : {}),
        revenueCategory: partner.revenueCategory,
        source: partner.source,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        timezone: period.timezone,
        revenue: 0,
        currency: partner.currency,
        status: "failed",
        error: error instanceof Error ? error.message : "Revenue sync failed",
        createdAt: new Date().toISOString()
      });
    }
  }

  return { runs: nextRuns };
}

let meritSyncPromise: Promise<void> | undefined;
let meritSyncLastAttempt = 0;
let meritSyncLastSuccess: string | undefined;
export function getMeritSyncStatus() {
  return { lastSuccessAt: meritSyncLastSuccess, error: meritSyncIssue, running: Boolean(meritSyncPromise), retryAt: meritSyncLastAttempt + 300_000 };
}
export async function syncMeritActivity(): Promise<void> {
  if (localReplacementRunning() || invoices.some(i => i.meritReplacementId)) throw new Error("Invoice replacement pending; check its status before syncing Merit");
  if (!process.env.MERIT_API_ID || !process.env.MERIT_API_KEY) throw new Error("Merit is not configured");
  if (meritSyncPromise) return meritSyncPromise;
  if (Date.now() < meritSyncLastAttempt + 300_000) return;
  meritSyncLastAttempt = Date.now();
  meritSyncPromise = (async () => {
    const results = await Promise.allSettled([fetchMeritInvoices(invoices), fetchMeritTaxes(), fetchMeritCustomers(), fetchMeritVendors()]);
    const failed = results.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
    const [merit, liveMeritTaxes, meritCustomers, meritVendors] = results;
    const meritConfigured = Boolean(process.env.MERIT_API_ID && process.env.MERIT_API_KEY);
    if (meritConfigured && meritCustomers.status === "fulfilled") {
      providers = reconcileMeritProviders(providers, meritCustomers.value, "customer");
    }
    if (meritConfigured && meritVendors.status === "fulfilled") {
      providers = reconcileMeritProviders(providers, meritVendors.value, "vendor");
    }
    providers = mergeProviderDirectory(providers);
    if (merit.status === "fulfilled") {
      mergeMeritInvoiceState(
        linkMeritInvoiceProviders(merit.value, providers),
        meritConfigured
      );
      const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
      paymentAllocations = paymentAllocations.filter((allocation) => invoiceIds.has(allocation.invoiceId));
      const clearDeletedInvoiceMatch = (transaction: Transaction): Transaction => {
        if (!transaction.matchedInvoiceId || invoiceIds.has(transaction.matchedInvoiceId)) return transaction;
        const { matchedInvoiceId: _matchedInvoiceId, ...withoutDeletedInvoice } = transaction;
        return withoutDeletedInvoice;
      };
      wiseStatementTransactions = wiseStatementTransactions.map(clearDeletedInvoiceMatch);
      transactions = transactions.map(clearDeletedInvoiceMatch);
      invoices = assignMeritStyleDraftNumbers(invoices, merit.value);
    }
    if (liveMeritTaxes.status === "fulfilled") {
      meritTaxes = liveMeritTaxes.value;
    }
    meritSyncIssue = undefined;
    reconcileStoredPayments();
    await persist();
    meritSyncLastSuccess = new Date().toISOString();
  })().catch(error => { meritSyncIssue = meritConnectionIssue(error); throw error; }).finally(() => { meritSyncPromise = undefined; });
  return meritSyncPromise;
}

export async function syncExternalActivity(
  slashDateRange?: SlashTransactionDateRange
): Promise<DashboardSnapshot> {
  const [wise, revolut, slash, amex, mercury] = await Promise.allSettled([
    fetchWiseActivity(),
    fetchRevolutActivity(),
    fetchSlashActivity(slashDateRange),
    fetchAmexActivity(),
    fetchMercuryActivity(slashDateRange)
  ]);
  const liveTransactions: Transaction[] = [];
  const bankIssue = (label: string, error: unknown): string => {
    const message = error instanceof Error ? error.message : String(error);
    return `${label} balance sync failed: ${message.slice(0, 240)}`;
  };
  bankSyncIssues = {
    ...(mercury.status === "rejected" ? { mercury: bankIssue("Mercury", mercury.reason) } : {}),
    ...(revolut.status === "rejected" ? { revolut: bankIssue("Revolut", revolut.reason) } : {}),
    ...(slash.status === "rejected" ? { slash: bankIssue("Slash", slash.reason) } : {}),
    ...(amex.status === "rejected" ? { amex: bankIssue("Amex", amex.reason) } : {})
  };

  if (wise.status === "fulfilled") {
    wiseBalanceSyncIssue = undefined;
    if (wise.value.accounts.length > 0) {
      accounts = [...accounts.filter((account) => account.source !== "wise"), ...wise.value.accounts];
    }
    liveTransactions.push(...wise.value.transactions);
  } else {
    wiseBalanceSyncIssue = describeWiseSyncIssue(wise.reason);
  }
  if (revolut.status === "fulfilled") {
    if (revolut.value.accounts.length > 0) {
      accounts = [...accounts.filter((account) => account.source !== "revolut"), ...revolut.value.accounts.map(account => ({ ...account, revolutEntity: "dn" as const, name: `${revolutLabel("dn")} · ${account.name}` }))];
    }
    liveTransactions.push(...revolut.value.transactions);
  }
  if (slash.status === "fulfilled") {
    if (slash.value.accounts.length > 0) {
      accounts = [...accounts.filter((account) => account.source !== "slash"), ...slash.value.accounts];
    }
    liveTransactions.push(...slash.value.transactions);
  }
  if (amex.status === "fulfilled") {
    if (amex.value.accounts.length > 0) {
      accounts = [...accounts.filter((account) => account.source !== "amex"), ...amex.value.accounts];
    }
    liveTransactions.push(...amex.value.transactions);
  }
  if (mercury.status === "fulfilled" && process.env.MERCURY_API_TOKEN) {
    accounts = [...accounts.filter(account => account.source !== "mercury"), ...mercury.value.accounts];
    liveTransactions.push(...mercury.value.transactions);
  }

  if (liveTransactions.length > 0) {
    const existingById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
    const incomingIds = new Set(liveTransactions.map((transaction) => transaction.id));
    const mergedLiveTransactions = liveTransactions.map((transaction) => {
      const existing = existingById.get(transaction.id);
      if (!existing) return transaction;
      return {
        ...transaction,
        category: existing.category,
        ...(existing.matchedProviderId ? { matchedProviderId: existing.matchedProviderId } : {}),
        ...(existing.matchedInvoiceId ? { matchedInvoiceId: existing.matchedInvoiceId } : {}),
        ...(existing.teamId ? { teamId: existing.teamId } : {}),
        ...(existing.confidence !== undefined ? { confidence: existing.confidence } : {}),
        ...(existing.matchReason ? { matchReason: existing.matchReason } : {})
      };
    });
    transactions = [
      ...mergedLiveTransactions,
      ...transactions.filter((transaction) => !incomingIds.has(transaction.id))
    ];
  }

  if (process.env.MERIT_API_ID && process.env.MERIT_API_KEY) await syncMeritActivity();
  reconcileStoredPayments();
  await updateCurrentFxRates();
  lastSync = new Date().toISOString();
  await persist();
  return getSnapshot();
}

type LocalTransactionPageOptions = {
  sourceChoices?: Set<string>;
  revolutEntity?: RevolutEntityView;
  sources?: BankTransactionSource[];
  slashVirtualAccountId?: string;
  fromDate: string;
  toDate: string;
  source?: BankTransactionSource;
  direction?: Transaction["direction"];
  wiseEntity?: "dn" | "lmd";
  mercuryEntity?: import("../shared/types").MercuryEntity;
  slashEntity?: import("../shared/types").SlashEntity;
  accountId?: string;
  category?: string;
  team?: string;
  groupType?: BankActivityGroupType;
  groupKey?: string;
  match: TransactionMatchFilter;
  search?: string;
  sortKey: TransactionSortKey;
  order: "asc" | "desc";
  cursor: string | null;
  limit: number;
};

function localTransactionOffset(cursor: string | null): number {
  if (!cursor) return 0;
  const match = /^activity-offset:(\d+)$/.exec(cursor);
  if (!match) throw new Error("Transaction cursor is stale");
  return Number(match[1]);
}

function localTransactionCursor(transaction: Transaction): string {
  return Buffer.from(`${transaction.date}\0${transaction.id}`, "utf8").toString("base64url");
}

function localTransactionPage(rows: Transaction[], options: LocalTransactionPageOptions): TransactionPage {
  const sorted = rows.sort((left, right) => {
    function sortValue(transaction: Transaction): boolean | number | string | undefined {
      if (options.sortKey === "account") return transaction.slashVirtualAccountName ?? transaction.accountName;
      if (options.sortKey === "amount") return transaction.amount;
      if (options.sortKey === "category") return transactionBusinessCategory(transaction.category);
      if (options.sortKey === "company") {
        return transaction.matchedProviderId
          ? providers.find((provider) => provider.id === transaction.matchedProviderId)?.name
          : transaction.merchantName ?? transaction.counterparty;
      }
      if (options.sortKey === "counterparty") return transaction.merchantName ?? transaction.counterparty;
      if (options.sortKey === "reference") return transaction.reference;
      if (options.sortKey === "date") return transaction.date;
      if (options.sortKey === "direction") return transaction.direction;
      if (options.sortKey === "document") {
        return Boolean(transaction.matchedInvoiceId || expenses.some((expense) => expense.transactionId === transaction.id));
      }
      if (options.sortKey === "match") return transaction.categoryConfidence ?? 0;
      if (options.sortKey === "period") return transaction.date.slice(0, 7);
      if (options.sortKey === "source") return transactionSourceLabel(transaction);
      return transaction.teamId ? teams.find((team) => team.id === transaction.teamId)?.name : undefined;
    }
    const leftValue = sortValue(left);
    const rightValue = sortValue(right);
    const comparison = typeof leftValue === "number" && typeof rightValue === "number"
      ? leftValue - rightValue
      : String(leftValue ?? "").localeCompare(String(rightValue ?? ""), "en", { numeric: true, sensitivity: "base" });
    const stableComparison = comparison || left.date.localeCompare(right.date) || left.id.localeCompare(right.id);
    return options.order === "asc" ? stableComparison : -stableComparison;
  });
  const start = localTransactionOffset(options.cursor);
  const page = sorted.slice(start, start + options.limit);
  const isDone = start + page.length >= sorted.length;
  return {
    fromDate: options.fromDate,
    toDate: options.toDate,
    ...(options.source ? { source: options.source } : {}),
    ...(options.direction ? { direction: options.direction } : {}),
    transactions: page,
    continueCursor: isDone || page.length === 0 ? null : `activity-offset:${start + page.length}`,
    isDone,
    totalCount: sorted.length
  };
}

function localPeriodTransactions(options: LocalTransactionPageOptions): Transaction[] {
  const rows = getMatchedTransactions().filter(row => row.date >= options.fromDate && row.date <= options.toDate);
  const choices = options.sourceChoices;
  if (choices) {
    if (choices.has("revolut:lmd") || choices.has("revolut")) throw new Error("LMD history is unavailable on the local server.");
    const owners = new Map(accounts.filter(account => account.source === "revolut").map(account => [account.id, account.revolutEntity]));
    return rows.map(row => row.source === "revolut" && row.accountId
      ? { ...row, revolutEntity: owners.get(row.accountId) ?? row.revolutEntity } : row)
      .filter(row => matchesBankChoices(choices, row));
  }
  if (!options.revolutEntity) return rows;
  // The Express store syncs the primary connection. The independent LMD feed lives in Convex.
  if (options.revolutEntity !== "dn") throw new Error("LMD history is unavailable on the local server. Select DN or use the deployed dashboard.");
  return revolutEntityActivity("dn", rows.filter(row => row.source === "revolut"), [], new Map());
}

function localScopedTransactions(options: LocalTransactionPageOptions, rows = localPeriodTransactions(options)): Transaction[] {
  const normalizedSearch = options.search?.trim().toLowerCase();
  return rows.filter((transaction) => {
      const categorized = !transactionNeedsCategoryReview(transaction, transactionCategories);
      const provider = transaction.matchedProviderId
        ? providers.find((item) => item.id === transaction.matchedProviderId)
        : undefined;
      const team = transaction.teamId ? teams.find((item) => item.id === transaction.teamId) : undefined;
      const matchesSearch = !normalizedSearch || [
        transactionSourceLabel(transaction),
        transaction.merchantName,
        transaction.counterparty,
        transaction.description,
        transaction.reference,
        transaction.rawName,
        transaction.accountName,
        transaction.slashVirtualAccountName,
        transaction.category,
        provider?.name,
        provider?.legalName,
        ...(provider?.aliases ?? []),
        team?.name
      ].filter(Boolean).join(" ").toLowerCase().includes(normalizedSearch);
      return (
      (transaction.source === "wise"
        || transaction.source === "revolut"
        || transaction.source === "slash"
        || transaction.source === "amex" || transaction.source === "mercury" || transaction.source === "flex")
      && (!options.source || transaction.source === options.source)
      && (!options.sources || options.sources.includes(transaction.source as BankTransactionSource))
      && (!options.direction || transaction.direction === options.direction)
      && (!options.wiseEntity || transaction.wiseEntity === options.wiseEntity)
      && (!options.mercuryEntity || transaction.mercuryEntity === options.mercuryEntity)
      && (!options.slashEntity || transaction.slashEntity === options.slashEntity)
      && (!options.accountId || transaction.accountId === options.accountId)
      && (!options.slashVirtualAccountId || (transaction.source === "slash" && transaction.slashVirtualAccountId === options.slashVirtualAccountId))
      && (!options.category || transactionBusinessCategory(transaction.category) === options.category)
      && (!options.team || (options.team === "unassigned" ? !transaction.teamId : transaction.teamId === options.team))
      && (!options.groupType || transactionBankActivityGroupKey(transaction, options.groupType, providers) === options.groupKey)
      && (options.match === "all" || (options.match === "matched" ? categorized : !categorized))
      && matchesSearch
      );
    });
}

export function getTransactionPage(options: LocalTransactionPageOptions): TransactionPage {
  const rows = localPeriodTransactions(options);
  const page = localTransactionPage(localScopedTransactions(options, rows), options);
  if (options.sourceChoices) page.sourcePeriod = bankPeriodForTransactions(rows);
  if (options.revolutEntity) page.revolutPeriod = bankPeriodForTransactions(rows);
  return page;
}

export function getTransactionExport(options: LocalTransactionPageOptions): TransactionPage {
  const rows = localScopedTransactions(options);
  if (rows.length > 50_000) throw new Error("Too many transactions to export. Select a shorter date range.");
  return localTransactionPage(rows, { ...options, cursor: null, limit: rows.length });
}

export function getBankActivitySummary(options: LocalTransactionPageOptions): BankActivitySummary {
  return summarizeBankActivity(localScopedTransactions(options), providers);
}

export function getAnalyticsSnapshot(fromDate: string, toDate: string): AnalyticsResponse {
  const accumulator = createBankAnalyticsAccumulator({
    fromDate,
    toDate,
    providers,
    teams
  });
  accumulator.addPage(
    getMatchedTransactions()
      .filter((transaction) =>
        (transaction.source === "wise"
          || transaction.source === "revolut"
          || transaction.source === "slash"
          || transaction.source === "amex" || transaction.source === "mercury" || transaction.source === "flex")
        && transaction.date >= fromDate
        && transaction.date <= toDate
      )
      .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))
  );
  // The local in-memory store has no verified history intervals.
  const sources: BankTransactionSource[] = ["wise", "revolut", "slash", "amex", "mercury", "flex"];
  return { ...accumulator.finish(), coverage: sources.map((source) => ({ source, missingRanges: [{ fromDate, toDate }] })) };
}

export function getAnalyticsCategoryCompaniesPage(options: {
  fromDate: string;
  toDate: string;
  direction: "in" | "out";
  currency: string;
  category: string;
  cursor: string | null;
  limit: number;
}): BankAnalyticsCategoryCompaniesPage {
  const category = transactionBusinessCategory(options.category);
  const currency = options.currency.trim().toUpperCase();
  const candidates = getMatchedTransactions()
    .filter((transaction) =>
      transaction.date >= options.fromDate
      && transaction.date <= options.toDate
      && transaction.direction === options.direction
      && transaction.currency.trim().toUpperCase() === currency
      && transactionBusinessCategory(transaction.category) === category
    )
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  const start = options.cursor
    ? candidates.findIndex((transaction) => localTransactionCursor(transaction) === options.cursor) + 1
    : 0;
  if (options.cursor && start === 0) throw new Error("Analytics category cursor is stale");
  const page = candidates.slice(start, start + options.limit);
  const isDone = start + page.length >= candidates.length;
  return {
    version: 1,
    fromDate: options.fromDate,
    toDate: options.toDate,
    direction: options.direction,
    currency,
    category,
    companies: aggregateAnalyticsCategoryCompanies(page, {
      fromDate: options.fromDate,
      toDate: options.toDate,
      direction: options.direction,
      currency,
      category
    }),
    continueCursor: isDone || page.length === 0 ? null : localTransactionCursor(page.at(-1)!),
    isDone
  };
}

export function getInvoicePaymentCandidates(
  currency: string,
  cursor: string | null,
  limit: number
): TransactionPage {
  return localTransactionPage(
    getMatchedTransactions().filter((transaction) =>
      transaction.direction === "in"
      && transaction.currency === currency
      && (transaction.status === "posted" || transaction.status === "settled")
    ),
    {
      fromDate: "1900-01-01",
      toDate: "9999-12-31",
      direction: "in",
      match: "all",
      sortKey: "date",
      order: "desc",
      cursor,
      limit
    }
  );
}

export function getInvoicePaymentSuggestions(invoiceId: string) {
  const invoice = invoices.find(item => item.id === invoiceId);
  if (!invoice) throw new Error("Invoice not found");
  return suggestInvoicePayments({ invoice, invoices, transactions: getMatchedTransactions(), allocations: paymentAllocations, providers });
}
