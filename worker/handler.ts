import {postReceipt} from "./receiptPosting";
import { checkRelease } from "./releaseChecks";
import { handleNotifications } from "./notifications";
import { collectionLanding, handleCollectionGmail } from "./collectionGmail";
import { handleCollections } from "./collections";
import { dashboardActionLabel, handleDashboardActivity, recordServerActivity } from "./dashboardActivity";
import { fetchFlexActivityBatch, flexRefreshMs, FlexRateLimitError } from "../shared/flexApi";
import { flexCardObservations, flexBalanceObservations } from "../shared/flexAlerts";
import { handleTrackerApi, runTrackerMaintenance, deliverTrackerNotifications, trackerTelegramCommand } from "./receivablesTracker";
import { isActiveBalanceSource, isBankSource, isBankSourceFilter, matchesBankChoices, selectedBankChoices, selectedBankSources, transactionSourceLabel } from "../shared/banks";
import { meritHistoryKey, validateMeritHistory } from "../shared/meritHistory";
import { assertSavedMercuryBalances, mercuryConnections, mercuryEntities, mercuryTokenNames } from "../shared/mercuryEntities";
import { syncStatementRevolutLmd } from "./statementRevolutLmd";
import { discoverStatementRevolut } from "./statementRevolut";
import { savedSlashVirtualBalances, slashEntities, slashEntityLabel } from "../shared/slashEntities";
import type { SlashEntity } from "../shared/types";
import { meritCopyRequest, validateMeritInvoiceCopy, verifyMeritCopyTaxes } from "../shared/meritInvoiceCopy";
import { draftKissterraWeek, existingKissterraInvoices, isKissterraPartner, kissterraBillingPartners, meritRevenueLinesRequest, validateRevenueInvoiceEdit } from "../shared/kissterraBilling";
import { fetchTuneTotals } from "../shared/tune";
import { handleRevolutAuthorization } from "./revolutAuthorization";
import { routeStatementSurface, statementsInbox } from "./statementRouting";
import { authorizeStatementsTest, redeemStatementsTest, testAuthorizationPath, testExchangePath } from "./statementsTestLogin";
import { fetchAppShell, isPublicTopUpPath } from "./appShell";
import { receiveStatementEmail } from "./statements";
import { handleCognitiveFunds, handlePublicTopUps, handleTopUpApi, handleTopUpTelegram, refreshTopUpButtons, sendTopUpNotification, testWagnerNotice, topUpSetup, WagnerNoticeError } from "./topUps";
import { prepareTopUpDraft } from "./topUpDrafts";
import { handleReceivedCashFlow } from "./receivedCashFlow";
import { handleOwnerReview, sendOwnerReviewAdminNotice, sendOwnerReviewEmail, sendOwnerReviewTest } from "./ownerReview";
import { ownerReviewAccess, topUpReviewerCanAccess } from "../shared/dashboardAccess";
import { replaceMeritInvoice, replacementRequest } from "./meritReplacement";
import { readQuinStreetMonthly, syncQuinStreetMonthly } from "../shared/quinstreetMonthly";
import { handleManualBankApi } from "./manualBankTransactions";
import { isManualBankSource, parseManualBankCommand } from "../shared/manualBankTransactions";
import { handleCompanyDocumentApi, receiveContractEmail, recognizeContract } from "./companyDocuments";
import { contractsInbox } from "../shared/companyDocuments";
import { fetchMercuryEntitiesActivityBatch } from "../shared/mercuryApi";
import { handleRedTrackApi } from "./redtrack";
import { handleWagnerSpendApi } from "../shared/wagnerSpendApi";
import { wagnerSpendStore } from "../shared/wagnerSpendStore";
import type { SetMediaPaymentMethodsPayload } from "../shared/mediaPaymentMethods";
import { handleAmexStatementApi } from "./amexStatements";
import { fetchZohoWiseActivity, rejectZohoWiseCsvOverlap, zohoWiseStartDate } from "../shared/zohoWise";
import { pendingInvoices } from "../shared/pendingInvoices";
import { buildPartnerReportData, canSharePartnerUpdates, validPartnerRecipients, type PartnerReportKind } from "../shared/partnerUpdates";
import { partnerRecipients, partnerSender } from "./partnerUpdateDelivery";
import { fetchSlashCashbackActivity, fetchSlashDailyCardActivity, fetchSlashRejectedCardActivity } from "../shared/slashApi";
import { buildTelegramSlashReport } from "./telegramSlashReport";
import { getTelegramFlexCashbackReport } from "./telegramFlexCashbackReport";
import { buildTelegramSlashCashbackReport } from "./telegramSlashCashbackReport";
import { slashPreviousDayReportPeriod } from "./telegramSlashDailyPeriod";
import { buildTelegramSlashRejectedCardsReport } from "./telegramSlashRejectedCardsReport";
import { handleSlashCardWebhook } from "./slashCardWebhook";
import { manualReceivableFromPayload } from "../shared/manualReceivables";
import { cashFlowSectionKeys, evaluateCashFlowAmount } from "../shared/cashFlow";
import { answerFinanceQuestion, type FinanceLookup } from "./telegramAssistant";
import { bankPeriodForTransactions } from "../shared/analytics";
import { revolutEntityActivity } from "../shared/revolutActivity";
import { isRevolutEntityView, type RevolutEntityView, revolutBalanceIssue, revolutEntities } from "../shared/revolutBalances";
import { accountBalanceGroups } from "../shared/accountBalanceGroups";
import { configureTelegramWebhook, telegramWebhookSecret, telegramUpdate, getTelegramWebhookInfo } from "./telegram";
import { handleDocumentApi, extractDocument, DocumentExtractionError, receiveDocumentEmail, secureHeaderMatches, boundedBytes, ingestDocument } from "./documentIntake";
type Env = WorkerEnv;
import type {
  AccountBalance,
  AiPromptPayload,
  AssignTransactionTeamPayload,
  AutomationRun,
  CashFlowLine,
  CashFlowSnapshot,
  AutoMatchInvoicePaymentsResult,
  AutoCategorizeTransactionsPayload,
  AutoCategorizeTransactionsResult,
  BankAnalyticsCategoryCompaniesPage,
  BankAnalyticsSnapshot,
  BankTransactionSource,
  BulkRecordInvoicePaymentsPayload,
  CreateExpensePayload,
  CreateHoldingPayload,
  CreateInvoicePayload,
  CreateManualReceivablePayload,
  CreateProviderPayload,
  CreateRevenuePartnerPayload,
  CreateTeamPayload,
  CreateTransactionCategoryPayload,
  DashboardSession,
  DashboardSnapshot,
  DataSource,
  DeleteInvoicesPayload,
  DraftRevenueRunPayload,
  ExpenseDocument,
  ExpenseRecord,
  FxRate,
  Holding,
  ImportWiseStatementPayload,
  ImportWiseStatementResult,
  ImportWiseStatementSummary,
  IntegrationStatus,
  Invoice,
  LedgerItem,
  MeritTax,
  MatchTransactionPayload,
  MatchInvoicePaymentPayload,
  MatchExpensePaymentPayload,
  PaymentAllocation,
  PersistedAiSettings,
  ProfitDistributionAdjustment,
  ProfitDistributionSnapshot,
  Provider,
  RecordInvoicePaymentPayload,
  RevenueAccrual,
  RevenuePartner,
  RevenuePullResult,
  RevenueRun,
  RevolutEntity,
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
  TransactionPage,
  TransactionSortKey,
  UpdateProviderPayload,
  UpdateHoldingPayload,
  UpdateInvoicePayload,
  UpdateTransactionCategoryPayload,
  UpdateTransactionCategoryDefinitionPayload,
  UpdateRevenuePartnerPayload,
  WiseCardHolderTeamAssignment,
  WiseStatementImport
} from "../shared/types";
import { loadInvoicePaymentSuggestions } from "../shared/invoicePaymentSuggestions";
import {
  summarizeBankActivity,
  transactionBankActivityGroupKey,
  type BankActivityGroupType,
  type BankActivitySummary,
  type BankMerchantProvider
} from "../shared/bankMerchantGroups";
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
  isTransactionCategoryForDirection,
  sanitizeStoredTransactionCategories,
  sanitizeStoredTransactionCategoryRules,
  transactionClassificationBasis,
  transactionBusinessCategory,
  transactionNeedsCategoryReview
} from "../shared/categories";
import { decodeMeritInvoicePdf, invoicePdfFileName } from "../shared/invoiceFiles";
import { financeOperatingDate } from "../shared/operatingDate";
import { pullProsper, pullConfiguredQuin, ReportFailure } from "../server/projectReports";
import { readLeadPierUsers } from "../server/leadPierUsers";
import { checkPeriod } from "../shared/projectReports";
import { fetchQuinStreetRevenue } from "../shared/quinstreetRevenue";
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
import { assignMeritStyleDraftNumbers, nextMeritInvoiceNumber } from "../shared/invoiceNumbers";
import {
  linkMeritInvoiceProviders,
  meritInvoiceCopyDetails,
  meritInvoiceLineDescription,
  meritInvoicePeriods,
  meritProviderId,
  meritProvidersFromResponse,
  reconcileMeritInvoices,
  reconcileMeritProviders
} from "../shared/merit";
import { inferMeritTaxDefault, type MeritInvoiceTaxSample } from "../shared/meritTaxDefaults";
import {
  bindRevenuePartnerCompany,
  calculateRevenueMetrics,
  calculateTuneHourOffset,
  mergeRevenuePartnerDirectory,
  revenueRuleId,
  resolveRevenuePeriod
} from "../shared/revenue";
import type { RevenuePeriod } from "../shared/revenue";
import {
  fetchRevolutActivityBatch
} from "../shared/revolutApi";
import {
  fetchSlashEntitiesActivityBatch,
  fetchSelectedSlashEntities,
  fetchSlashVirtualAccountBalancesForLegalEntity,
  parseSlashTransactionDateRange,
  type SlashTransactionDateRange
} from "../shared/slashApi";
import {
  emptyWiseActivity,
  fetchWiseBalancesForAccessibleBusinesses,
  parseWiseProfileIds,
  type WiseActivityResult
} from "../shared/wiseApi";
import {
  normalizeImportedWiseTransactions,
  validateWiseStatementImportPayload
} from "../shared/wiseStatements";
import { migrateLegacyWiseStatementImports } from "../shared/wiseEntities";
import {
  applyPaymentState,
  buildRevenueDraft,
  canCatchUpLebanonIncomeAutomation,
  calculateApproximateUsdTotals,
  currentMonthAccrualPeriod,
  currentWeekAccrualPeriod,
  incomeAutomationTimezone,
  invoicePaymentAiCandidates,
  invoiceOutstanding,
  isClosedBillingPeriod,
  isLiquidAccountBalance,
  automationHour, isLebanonIncomeAutomationTime,
  mergeFxRates,
  openInvoiceReceivables,
  previousCalendarMonth,
  previousCompletedWeek,
  pruneSupersededAccrualRun,
  reconcileAiInvoicePayments,
  reconcileExactInvoicePayments
} from "../shared/income";
import {
  mediaSpendMaximumResultRows,
  mediaSpendDates,
  mediaSpendMaximumSyncDays,
  mediaSpendRefreshRange,
  mediaSpendYesterdayInIndia,
  parseLemonMaxSpendSummaryRange,
  summarizeMediaSpend,
  validateMediaSpendDateRange,
  type MediaSpendApiResponse,
  type MediaSpendRow
} from "../shared/mediaSpend";
import type {
  AssignMediaFundingTargetsPayload,
  CreateMediaFundingEntryPayload,
  CreateMediaFundingProviderPayload,
  MediaFundingApiResponse,
  MediaFundingMutationResult,
  UpdateMediaFundingProviderPayload
} from "../shared/mediaFunding";
import {
  addProfitDistributionFactPage,
  createProfitDistributionAccumulator,
  finalizeProfitDistribution,
  profitDistributionAdjustmentFromPayload,
  shouldKeepProfitDistributionAdjustment,
  type ProfitDistributionFact
} from "../shared/distribution";
import type { BankAnalyticsAccumulatorState } from "../shared/analytics";
import {
  assertBankAnalyticsSnapshotSize,
  bankAnalyticsJobPageSize,
  buildBankAnalyticsPageBudget,
  createBankAnalyticsJobIdentity
} from "../shared/analyticsJob";
import { transactionReviewBootstrap } from "../shared/transactionReview";
import { financeOperatorCanAccess, mediaSpendReviewerCanAccess, previewTarget } from "../shared/dashboardAccess";
import { handleManagementReportUpload } from "./managementReportUpload";
import { buildTransactionCsv, transactionCsvFileName } from "../shared/transactionCsv";
import {
  createAuthSessionToken,
  enforceSiteAuthentication,
  getDashboardSession,
  transactionReviewerCanAccess
} from "./auth";
import {
  formatTelegramTimestamp,
  normalizeFinanceUsername,
  parseTelegramAuthUsers,
  pollTelegramOnboarding,
  sendTelegramMessage,
  type TelegramAuthUser,
  type TelegramCommandReply,
  type TelegramCommandRole
} from "./telegram";
import {
  financeTelegramCommands,
  telegramCommandUsage,
  parseTelegramCommandUsers,
  type FinanceTelegramCommand
} from "./telegramCommandCatalog";
import {
  buildSlashVirtualAccountBalanceAlertMessage,
  sendSlashVirtualAccountBalanceAlert,
  slashVirtualAccountAlertNames,
  slashVirtualAccountAlertRecipients,
  slashVirtualAccountAlertThreshold,
  slashVirtualAccountBalanceObservations,
  type TelegramAlertSettings
} from "./telegramAlerts";
import { buildTelegramCashReport, cashReportCopyButton, cashReportRecipient, isCashReportAccount, isCashReportCryptoAccount, sendTelegramCashReportIfDue, splitCashReport } from "./telegramCashReport";
import {
  appendAmexCursorFingerprint,
  amexCursorFingerprint,
  maximumAmexCursorHistory,
  normalizeAmexAccount,
  normalizeAmexTransactions,
  parseAmexAccountConfigs,
  type AmexAccountConfig
} from "../shared/amexApi";
import { decodeBankSyncCheckpoint, encodeBankSyncCheckpoint } from "../shared/bankSyncCheckpoint";
import {
  bankConnectionKey,
  requireBankConnectionKey
} from "../shared/bankConnectionIdentity";
import {
  bankProviderOAuthFetchPolicy,
  fetchBankProvider
} from "../shared/boundedHttp";
import { ConvexHttpClient } from "convex/browser";
import { slashAccountOwnership } from "../server/slashAccountOwnership";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { calculateMetrics } from "../server/calculations";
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
} from "../server/matching";

interface PersistedState {
  revision: string | null;
  providers: Provider[];
  invoices: Invoice[];
  expenses: ExpenseRecord[];
  manualReceivables: LedgerItem[];
  cashFlowSnapshots: CashFlowSnapshot[];
  teams: Team[];
  transactionCategories: TransactionCategory[];
  transactionCategoryRules: TransactionCategoryRule[];
  revenuePartners: RevenuePartner[];
  wiseCardHolderTeamAssignments: WiseCardHolderTeamAssignment[];
  pendingBankTransactions: Transaction[];
  wiseStatementImports: WiseStatementImport[];
  revenueRuns: RevenueRun[];
  revenueAccruals: RevenueAccrual[];
  paymentAllocations: PaymentAllocation[];
  holdings: Holding[];
  fxRates: FxRate[];
  fxTrackedAssets: string[];
  automationRuns: AutomationRun[];
  profitDistributionAdjustments: ProfitDistributionAdjustment[];
  profitDistributionCache?: ProfitDistributionSnapshot;
  meritTaxes: MeritTax[];
  aiSettings?: PersistedAiSettings;
  bankAccounts: AccountBalance[];
  bankSyncStates: Partial<Record<BankTransactionSource, BankSyncState>>;
  bankSyncHealth: Partial<Record<BankTransactionSource, BankSyncHealth>>;
  bankTransactionBaseline: Map<string, string>;
  dirtyBankTransactionIds: Set<string>;
}

interface BankSyncState {
  source: BankTransactionSource;
  coveredRanges: SlashTransactionDateRange[];
  lastSyncedAt: string;
}

interface BankSyncHealth {
  source: BankTransactionSource;
  status: "running" | "healthy" | "failed";
  lastAttemptAt: string;
  lastSuccessAt?: string;
  lastError?: string;
  consecutiveFailures: number;
}

interface StoredBankSyncCheckpoint {
  source: BankTransactionSource;
  connectionKey: string;
  laneKey: string;
  accountIds: string[];
  fromDate: string;
  toDate: string;
  checkpoint: string;
  updatedAt: string;
}

interface BankBackfillJob {
  key: string;
  source: BankTransactionSource;
  connectionKey: string;
  fromDate: string;
  toDate: string;
  status: "queued" | "running" | "complete" | "failed";
  attempts: number;
  consecutiveFailures: number;
  nextAttemptAt: string;
  lastAttemptAt?: string;
  lastError?: string;
  completedAt?: string;
  updatedAt: string;
}

const bankSources: BankTransactionSource[] = ["wise", "revolut", "slash", "amex", "mercury", "flex"];
export const automaticTransactionBankSources: readonly BankTransactionSource[] = [
  "wise",
  "revolut",
  "slash",
  "amex",
  "mercury",
  "flex"
];

export function hasSavedWiseBalanceAccounts(accounts: readonly AccountBalance[]): boolean {
  return accounts.some((account) => account.source === "wise");
}

async function bankConnectionDirectory(env: Env): Promise<Array<{
  source: BankTransactionSource;
  connectionKey: string;
}>> {
  return Promise.all(automaticTransactionBankSources.filter((source) => bankSourceConfigured(env, source)).map(async (source) => ({
    source,
    connectionKey: await requireBankConnectionKey(env, source)
  })));
}

async function bankStorageConnectionDirectory(env: Env): Promise<Array<{
  source: BankTransactionSource;
  connectionKey: string;
}>> {
  const connections = await Promise.all(bankSources.map(async (source) => {
    const connectionKey = await bankConnectionKey(env, source);
    return connectionKey ? { source, connectionKey } : null;
  }));
  return connections.filter((connection): connection is {
    source: BankTransactionSource;
    connectionKey: string;
  } => connection !== null);
}

function bankSourceConfigured(env: Env, source: BankTransactionSource): boolean {
  if (source === "flex") return Boolean(env.FLEX_API_KEY?.trim() && env.FLEX_ORGANIZATION_ID?.trim());
  if (source === "mercury") return Boolean(mercuryTokenNames.every(name => env[name]?.trim()) && env.MERCURY_CONNECTION_ID?.trim());
  if (source === "wise") {
    return Boolean(env.WISE_API_TOKEN?.trim() && env.WISE_PROFILE_IDS?.trim() && env.ZOHO_CLIENT_ID?.trim() && env.ZOHO_CLIENT_SECRET?.trim() && env.ZOHO_REFRESH_TOKEN?.trim());
  }
  if (source === "revolut") {
    return Boolean(
      env.REVOLUT_CLIENT_ID?.trim()
      && env.REVOLUT_ISSUER?.trim()
      && env.REVOLUT_PRIVATE_KEY_PEM?.trim()
      && env.REVOLUT_REFRESH_TOKEN?.trim()
    );
  }
  if (source === "slash") {
    return Boolean(
      env.SLASH_API_KEY?.trim()
      && env.SLASH_LEGAL_ENTITY_ID?.trim()
      && env.SLASH_BASE_URL?.trim()
    );
  }
  return Boolean(
    env.AMEX_TOKEN_URL?.trim()
    && env.AMEX_API_BASE_URL?.trim()
    && env.AMEX_CLIENT_ID?.trim()
    && env.AMEX_CLIENT_SECRET?.trim()
    && env.AMEX_REFRESH_TOKEN?.trim()
    && env.AMEX_ACCOUNT_IDS?.trim()
    && env.AMEX_ACCOUNT_PATH_TEMPLATE?.trim()
    && env.AMEX_TRANSACTIONS_PATH_TEMPLATE?.trim()
    && env.AMEX_TRANSACTIONS_ITEMS_PATH?.trim()
    && env.AMEX_TRANSACTIONS_NEXT_CURSOR_PATH?.trim()
    && env.AMEX_TRANSACTIONS_CURSOR_PARAM?.trim()
    && env.AMEX_TRANSACTIONS_PAGE_SIZE_PARAM?.trim()
    && env.AMEX_TRANSACTIONS_PAGE_SIZE?.trim()
  );
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
  }
}

function cleanOptional(value?: string): string | undefined {
  return value?.trim() || undefined;
}

function cleanOptionalNumber(value?: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isEnvironmentVariableName(value: string | undefined): boolean {
  return Boolean(value && /^[A-Z][A-Z0-9_]*$/.test(value));
}

function isValidTimezone(value: string | undefined): boolean {
  if (!value?.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function categoryMutationError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof ConvexError && isRecord(error.data)) {
    const message = typeof error.data.message === "string" ? error.data.message : "Category update failed";
    const code = typeof error.data.code === "string" ? error.data.code : "";
    const status = code === "CATEGORY_NOT_FOUND" ? 404 : code === "INVALID_CATEGORY" ? 400 : 409;
    throw new ApiError(status, message, { cause: error });
  }
  throw new ApiError(503, "Category storage is temporarily unavailable", { cause: error });
}

function meritWritesEnabled(env: Env): boolean {
  return env.MERIT_WRITES_ENABLED === "true";
}

function assertMeritWriteConfiguration(env: Env): void {
  if (!meritWritesEnabled(env)) {
    throw new ApiError(409, "Merit invoice sending is disabled by the deployment safety switch.");
  }

  const missing = ["MERIT_API_ID", "MERIT_API_KEY"].filter((name) => !env[name as keyof Env]);
  if (missing.length > 0) {
    throw new ApiError(503, `Merit invoice sending is missing ${missing.join(", ")}.`);
  }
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

const allowedExpenseDocumentContentTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp"
]);
const maximumExpenseDocumentBytes = 10 * 1024 * 1024;

function expenseDate(value: string | undefined, label: string): string {
  const normalized = value?.trim();
  if (!normalized || !/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(`${normalized}T00:00:00.000Z`))) {
    throw new ApiError(400, `${label} must use YYYY-MM-DD`);
  }
  return normalized;
}

function validateExpenseDocumentUpload(contentType: string, byteLength: number): void {
  if (!allowedExpenseDocumentContentTypes.has(contentType)) {
    throw new ApiError(415, "Expense documents must be PDF, JPEG, PNG, or WebP files");
  }
  if (byteLength <= 0 || byteLength > maximumExpenseDocumentBytes) {
    throw new ApiError(413, "Expense documents must be between 1 byte and 10 MB");
  }
}

async function uploadExpenseDocumentToConvex(
  env: Env,
  bytes: Uint8Array,
  contentType: string
): Promise<string> {
  validateExpenseDocumentUpload(contentType, bytes.byteLength);
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const uploadUrl = await convex.mutation(api.dashboard.generateExpenseDocumentUploadUrl, { serviceToken });
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: new Blob([bytes.slice().buffer as ArrayBuffer], { type: contentType })
  });
  const result = (await response.json().catch(() => null)) as { storageId?: string; message?: string } | null;
  if (!response.ok || !result?.storageId) {
    throw new ApiError(503, result?.message || "Expense document storage is temporarily unavailable");
  }
  return result.storageId;
}

async function expenseDocumentUrl(env: Env, storageId: string): Promise<string | null> {
  return getConvexClient(env).query(api.dashboard.getExpenseDocumentUrl, {
    serviceToken: getConvexServiceToken(env),
    storageId
  });
}

async function storedExpenseDocument(env: Env, documentId: string): Promise<ExpenseDocument | undefined> {
  const state = await getConvexClient(env).query(api.dashboard.getState, {
    serviceToken: getConvexServiceToken(env)
  });
  return state?.expenses.flatMap((expense) => expense.documents).find((document) => document.id === documentId);
}

function providerTags(payload: CreateProviderPayload | UpdateProviderPayload): string[] {
  return uniqueProviderTags(Array.isArray(payload.tags) ? payload.tags : []);
}

const wiseBaseUrlByEnvironment = {
  production: "https://api.wise.com",
  sandbox: "https://api.wise-sandbox.com"
};
const defaultMeritApiBaseUrl = "https://aktiva.merit.ee/api";
const defaultCoinbaseSpotPricesUrl = "https://api.coinbase.com/v2/prices";
const defaultMeritDeliverInvoicePath = "/v2/sendinvoicebyemail";
const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function json(data: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      ...jsonHeaders,
      ...init?.headers
    }
  });
}

function mergeById<T extends { id: string }>(initial: T[], incoming?: T[]): T[] {
  const map = new Map(initial.map((item) => [item.id, item]));
  for (const item of incoming ?? []) {
    map.set(item.id, item);
  }
  return [...map.values()];
}

export function mergeInvoices(liveInvoices: Invoice[], persistedInvoices: Invoice[], authoritative = true): Invoice[] {
  return reconcileMeritInvoices(liveInvoices, persistedInvoices, authoritative);
}

function normalizedTransactionText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function wiseStatementTransactionKey(transaction: Transaction): string {
  const sourceId = transaction.id.match(/^wise-(?:csv|pdf)-[^-]+-(.+)$/)?.[1];
  if (sourceId) return `${transaction.wiseEntity ?? "dn"}:${transaction.currency}:${sourceId}`;
  if (transaction.id) return `id:${transaction.id}`;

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
  for (const transaction of initial) {
    map.set(wiseStatementTransactionKey(transaction), transaction);
  }
  for (const transaction of incoming) {
    const key = wiseStatementTransactionKey(transaction);
    const existing = map.get(key);
    map.set(key, existing ? mergeBankTransaction(existing, transaction) : transaction);
  }
  return [...map.values()];
}

function mergeBankTransaction(existing: Transaction, fresh: Transaction): Transaction {
  return {
    ...existing,
    ...fresh,
    category: existing.category,
    matchedProviderId: existing.matchedProviderId ?? fresh.matchedProviderId,
    matchedInvoiceId: existing.matchedInvoiceId ?? fresh.matchedInvoiceId,
    teamId: existing.teamId ?? fresh.teamId,
    confidence: existing.confidence ?? fresh.confidence,
    matchReason: existing.matchReason ?? fresh.matchReason
  };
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

function bankAliasNames(transaction: Transaction): string[] {
  return transactionAliasCandidates(transaction);
}

function getConvexClient(env: Env): ConvexHttpClient {
  const url = env.CONVEX_URL?.trim();
  if (!url) throw new ApiError(503, "Dashboard storage is not configured");
  return new ConvexHttpClient(url);
}

function getConvexServiceToken(env: Env): string {
  const token = env.CONVEX_SERVICE_TOKEN?.trim();
  if (!token) throw new ApiError(503, "Dashboard storage authentication is not configured");
  return token;
}

async function getManagementReportDashboard(env: Env): Promise<unknown> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  try {
    return await convex.query(api.managementReport.getDashboard, { serviceToken });
  } catch (error) {
    throw new ApiError(503, "Management report storage is temporarily unavailable", { cause: error });
  }
}

const maximumExternalJsonBytes = 4 * 1024 * 1024;

async function boundedResponseText(response: Response, maximumBytes = maximumExternalJsonBytes): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`External API response exceeded ${maximumBytes} bytes`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maximumBytes) {
        throw new Error(`External API response exceeded ${maximumBytes} bytes`);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function fetchJson<T>(url: string, init: RequestInit, maximumBytes = maximumExternalJsonBytes): Promise<T> {
  const response = await fetch(url, init);
  const text = await boundedResponseText(response, maximumBytes);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

async function fetchBankJson<T>(
  url: string,
  init: RequestInit,
  provider: string,
  oauth = false
): Promise<T> {
  const response = await fetchBankProvider(fetch, url, init, {
    provider,
    ...(oauth ? bankProviderOAuthFetchPolicy : {})
  });
  const text = await boundedResponseText(response);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

const lemonMaxSpendEndpoint = "https://api.lemonmaxx.com/api/v1/account-spend/summary";
const lemonMaxConfigurationNames = [
  "LEMONMAX_AUTH_TOKEN",
  "LEMONMAX_BEARER_TOKEN",
  "LEMONMAX_SPEND_CURRENCY",
  "LEMONMAX_SYNC_START_DATE"
] as const;

function lemonMaxMissingConfiguration(env: Env): string[] {
  return lemonMaxConfigurationNames.filter((name) => !envString(env, name));
}

function lemonMaxSpendCurrency(env: Env): string {
  const currency = envString(env, "LEMONMAX_SPEND_CURRENCY");
  if (!currency || !/^[A-Z0-9]{2,12}$/.test(currency)) {
    throw new ApiError(503, "LemonMax spend currency is not configured");
  }
  return currency;
}

function lemonMaxSyncStartDate(env: Env): string {
  const startDate = envString(env, "LEMONMAX_SYNC_START_DATE");
  if (!startDate) throw new ApiError(503, "LemonMax sync start date is not configured");
  try {
    validateMediaSpendDateRange(startDate, startDate);
  } catch (error) {
    throw new ApiError(503, "LemonMax sync start date is invalid", { cause: error });
  }
  return startDate;
}

function requireLemonMaxCredentials(env: Env): {
  authToken: string;
  bearerToken: string;
  currency: string;
} {
  const missing = lemonMaxMissingConfiguration(env);
  if (missing.length > 0) {
    throw new ApiError(503, `LemonMax spend sync is missing ${missing.join(", ")}`);
  }
  return {
    authToken: envString(env, "LEMONMAX_AUTH_TOKEN") as string,
    bearerToken: envString(env, "LEMONMAX_BEARER_TOKEN") as string,
    currency: lemonMaxSpendCurrency(env)
  };
}

function cleanLemonMaxError(error: unknown, credentials: { authToken: string; bearerToken: string }): string {
  const message = error instanceof Error ? error.message : "Unknown LemonMax sync error";
  return message
    .replaceAll(credentials.authToken, "[redacted]")
    .replaceAll(credentials.bearerToken, "[redacted]")
    .replace(/\s+/g, " ")
    .slice(0, 500);
}

function mediaSpendRange(fromDate: string | undefined, toDate: string | undefined): {
  fromDate: string;
  toDate: string;
} {
  if (!fromDate || !toDate) throw new ApiError(400, "Media spend fromDate and toDate are required");
  try {
    validateMediaSpendDateRange(fromDate, toDate);
  } catch (error) {
    throw new ApiError(400, error instanceof Error ? error.message : "Media spend date range is invalid", { cause: error });
  }
  return { fromDate, toDate };
}

async function fetchLemonMaxSpend(
  env: Env,
  fromDate: string,
  toDate: string,
  syncedAt: string,
  credentials: ReturnType<typeof requireLemonMaxCredentials>
): Promise<MediaSpendRow[]> {
  const url = new URL(lemonMaxSpendEndpoint);
  url.searchParams.set("start_date", fromDate);
  url.searchParams.set("end_date", toDate);
  url.searchParams.set("auth_token", credentials.authToken);
  const response = await fetchJson<unknown>(url.toString(), {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${credentials.bearerToken}`
    },
    signal: AbortSignal.timeout(45_000)
  }, 16 * 1024 * 1024);
  return parseLemonMaxSpendSummaryRange(
    response,
    fromDate,
    toDate,
    credentials.currency,
    syncedAt
  );
}

async function readMediaSpend(
  env: Env,
  fromDate: string,
  toDate: string
): Promise<MediaSpendApiResponse> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const includeZeroSpend = fromDate === toDate;
  const syncPromise = convex.query(api.mediaSpend.getSyncState, { serviceToken });
  const dates = mediaSpendDates(fromDate, toDate);
  const rows: MediaSpendRow[] = [];
  const missingDates: string[] = [];
  let reportedDays = 0;
  for (let index = 0; index < dates.length; index += 6) {
    const results = await Promise.all(dates.slice(index, index + 6).map((date) =>
      convex.query(api.mediaSpend.listDate, { serviceToken, date, includeZeroSpend })
    ));
    for (const [offset, result] of results.entries()) {
      if (result.storedRowCount > 0) reportedDays += 1;
      else missingDates.push(dates[index + offset]);
      rows.push(...result.rows);
      if (rows.length > mediaSpendMaximumResultRows) {
        throw new ApiError(
          400,
          `Media spend period exceeds ${mediaSpendMaximumResultRows.toLocaleString("en-US")} active account-day rows; choose a shorter period`
        );
      }
    }
  }
  const summary = summarizeMediaSpend(rows);
  summary.days = reportedDays;
  const missingConfiguration = lemonMaxMissingConfiguration(env);
  return {
    version: 1,
    fromDate,
    toDate,
    currency: lemonMaxSpendCurrency(env),
    configured: missingConfiguration.length === 0,
    missingConfiguration,
    rows,
    summary,
    missingDates,
    sync: (await syncPromise) ?? { status: "never" }
  };
}

export async function syncMediaSpend(
  env: Env,
  fromDate: string,
  toDate: string,
  options: { scheduled?: boolean } = {}
): Promise<{ rowCount: number; totalSpend: number; retainedZeroRows: number } | false> {
  const dates = mediaSpendDates(fromDate, toDate);
  if (dates.length > mediaSpendMaximumSyncDays) throw new ApiError(400, `Choose at most ${mediaSpendMaximumSyncDays} days per LemonMax import`);
  const credentials = requireLemonMaxCredentials(env);
  const serviceToken = getConvexServiceToken(env);
  const convex = getConvexClient(env);
  const attemptId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const acquired = await convex.mutation(api.mediaSpend.startSync, {
    serviceToken,
    attemptId,
    fromDate,
    toDate,
    startedAt
  });
  if (acquired === "busy") {
    if (options.scheduled) return false;
    throw new ApiError(409, "Media spend is already syncing");
  }

  try {
    let rowCount = 0;
    let totalSpend = 0;
    let retainedZeroRows = 0;
    // Each import uses one unfiltered range request for every platform/account.
    const fetchedRows = await fetchLemonMaxSpend(env, fromDate, toDate, startedAt, credentials);
    const rowsByDate = new Map<string, MediaSpendRow[]>();
    for (const row of fetchedRows) {
      const rows = rowsByDate.get(row.date) ?? [];
      rows.push(row);
      rowsByDate.set(row.date, rows);
    }
    const missingDates: string[] = [];
    for (const date of dates) {
      const rows = rowsByDate.get(date) ?? [];
      if (rows.length === 0) {
        missingDates.push(date);
        continue;
      }
      const changes = await convex.mutation(api.mediaSpend.replaceDate, {
        serviceToken,
        attemptId,
        date,
        rows
      });
      await convex.mutation(api.mediaFunding.rebuildDate, {
        serviceToken,
        date,
        updatedAt: startedAt
      });
      const coverageAdvanced = await convex.mutation(api.mediaSpend.advanceCoverage, {
        serviceToken,
        attemptId,
        date,
        direction: "forward",
        updatedAt: new Date().toISOString()
      });
      if (!coverageAdvanced) throw new Error("Media spend sync attempt was superseded");
      console.log(JSON.stringify({ event: "media_spend_date_reconciled", date, accounts: new Set(rows.map((row) => `${row.platform}:${row.accountId}`)).size, ...changes }));
      retainedZeroRows += changes.retainedZeroRows;
      rowCount += rows.length;
      totalSpend += rows.reduce((total, row) => total + row.spend, 0);
    }
    if (missingDates.length) throw new Error(`LemonMax returned no account rows for ${missingDates.join(", ")}; stored data was preserved and missing days will be included in the next daily pull`);
    const completedAt = new Date().toISOString();
    const completed = await convex.mutation(api.mediaSpend.completeSync, {
      serviceToken,
      attemptId,
      completedAt,
      coveredThrough: toDate,
      rowCount,
      totalSpend
    });
    if (!completed) throw new Error("Media spend sync attempt was superseded");
    console.log(JSON.stringify({
      event: "media_spend_sync_completed",
      fromDate,
      toDate,
      rows: rowCount
    }));
    return { rowCount, totalSpend, retainedZeroRows };
  } catch (error) {
    const message = cleanLemonMaxError(error, credentials);
    await convex.mutation(api.mediaSpend.failSync, {
      serviceToken,
      attemptId,
      failedAt: new Date().toISOString(),
      error: message
    }).catch(() => false);
    throw new ApiError(502, `LemonMax spend sync failed: ${message}`, { cause: error });
  }
}

function mediaFundingStorageError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof ConvexError && isRecord(error.data)) {
    const message = typeof error.data.message === "string"
      ? error.data.message
      : "Media funding update failed";
    const code = typeof error.data.code === "string" ? error.data.code : "";
    const status = code === "MEDIA_FUNDING_NOT_FOUND"
      ? 404
      : code === "INVALID_MEDIA_FUNDING"
        ? 400
        : code.includes("CONFLICT") || code === "MEDIA_FUNDING_STATE"
          ? 409
          : 503;
    throw new ApiError(status, message, { cause: error });
  }
  throw new ApiError(503, "Media funding storage is temporarily unavailable", { cause: error });
}

async function readMediaFunding(env: Env, includeOpenBalances = false): Promise<MediaFundingApiResponse> {
  try {
    return await getConvexClient(env).query(api.mediaFunding.listOverview, {
      serviceToken: getConvexServiceToken(env), includeOpenBalances
    }) as MediaFundingApiResponse;
  } catch (error) {
    return mediaFundingStorageError(error);
  }
}

async function rebuildMediaFundingRange(
  env: Env,
  range: MediaFundingMutationResult
): Promise<void> {
  if (!range.rebuildFrom || !range.rebuildTo) return;
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const updatedAt = new Date().toISOString();
  for (const date of mediaSpendDates(range.rebuildFrom, range.rebuildTo)) {
    await convex.mutation(api.mediaFunding.rebuildDate, {
      serviceToken,
      date,
      updatedAt
    });
  }
  for (const { providerId, revision } of range.billingRevisions ?? []) {
    await convex.mutation(api.mediaFunding.completeBillingRebuild, {
      serviceToken, providerId: providerId as Id<"mediaFundingProviders">, revision, updatedAt
    });
  }
}

async function createMediaFundingProvider(
  env: Env,
  payload: CreateMediaFundingProviderPayload
): Promise<{ id: string }> {
  try {
    const id = await getConvexClient(env).mutation(api.mediaFunding.createProvider, {
      serviceToken: getConvexServiceToken(env),
      companyProviderId: payload.companyProviderId,
      newSupplierName: payload.newSupplierName,
      defaultFeePercent: payload.defaultFeePercent,
      openingBalance: payload.openingBalance,
      openingBalanceDate: payload.openingBalanceDate,
      balanceVerified: payload.balanceVerified,
      createdAt: new Date().toISOString()
    });
    return { id };
  } catch (error) {
    return mediaFundingStorageError(error);
  }
}

async function updateMediaFundingProvider(
  env: Env,
  providerId: string,
  payload: UpdateMediaFundingProviderPayload
): Promise<void> {
  try {
    await getConvexClient(env).mutation(api.mediaFunding.updateProvider, {
      serviceToken: getConvexServiceToken(env),
      providerId: providerId as Id<"mediaFundingProviders">,
      companyProviderId: payload.companyProviderId,
      defaultFeePercent: payload.defaultFeePercent,
      openingBalance: payload.openingBalance,
      openingBalanceDate: payload.openingBalanceDate,
      balanceVerified: payload.balanceVerified,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    mediaFundingStorageError(error);
  }
}

async function deleteMediaFundingProvider(env: Env, providerId: string): Promise<void> {
  try {
    await getConvexClient(env).mutation(api.mediaFunding.deleteProvider, {
      serviceToken: getConvexServiceToken(env),
      providerId: providerId as Id<"mediaFundingProviders">
    });
  } catch (error) {
    mediaFundingStorageError(error);
  }
}

async function createMediaFundingEntry(
  env: Env,
  payload: CreateMediaFundingEntryPayload
): Promise<{ id: string }> {
  try {
    const id = await getConvexClient(env).mutation(api.mediaFunding.createEntry, {
      serviceToken: getConvexServiceToken(env),
      providerId: payload.providerId as Id<"mediaFundingProviders">,
      type: payload.type,
      date: payload.date,
      adjustmentAmount: payload.adjustmentAmount,
      note: payload.note,
      createdAt: new Date().toISOString()
    });
    return { id };
  } catch (error) {
    return mediaFundingStorageError(error);
  }
}

async function deleteMediaFundingEntry(env: Env, entryId: string): Promise<void> {
  try {
    await getConvexClient(env).mutation(api.mediaFunding.deleteEntry, {
      serviceToken: getConvexServiceToken(env),
      entryId: entryId as Id<"mediaFundingEntries">,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    mediaFundingStorageError(error);
  }
}

async function assignMediaFundingTargets(
  env: Env,
  payload: AssignMediaFundingTargetsPayload
): Promise<MediaFundingMutationResult> {
  try {
    const result = await getConvexClient(env).mutation(api.mediaFunding.assignTargets, {
      serviceToken: getConvexServiceToken(env),
      providerId: payload.providerId as Id<"mediaFundingProviders">,
      effectiveFrom: payload.effectiveFrom,
      targets: payload.targets,
      updatedAt: new Date().toISOString()
    });
    await rebuildMediaFundingRange(env, result);
    return result;
  } catch (error) {
    return mediaFundingStorageError(error);
  }
}

async function deleteMediaFundingAssignment(
  env: Env,
  assignmentId: string
): Promise<MediaFundingMutationResult> {
  try {
    const result = await getConvexClient(env).mutation(api.mediaFunding.deleteAssignment, {
      serviceToken: getConvexServiceToken(env),
      assignmentId: assignmentId as Id<"mediaFundingAssignments">
    });
    await rebuildMediaFundingRange(env, result);
    return result;
  } catch (error) {
    return mediaFundingStorageError(error);
  }
}

function wiseBaseUrl(env: Env): string {
  return env.WISE_ENVIRONMENT === "sandbox" ? wiseBaseUrlByEnvironment.sandbox : wiseBaseUrlByEnvironment.production;
}

function meritConnectionIssue(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unknown Merit API error";
  if (/\b401\b/.test(message)) {
    return "Merit rejected API access (401). Confirm this company has Merit API access on its plan and that these credentials belong to it.";
  }
  if (/\b400\b/.test(message)) {
    return "Merit rejected the API credentials (400). Regenerate the API ID and key in Merit, then update both Worker secrets.";
  }
  return `Merit read failed: ${message.replace(/\s+/g, " ").slice(0, 180)}`;
}

async function fetchAmexAccessToken(env: Env): Promise<string | undefined> {
  if (!env.AMEX_TOKEN_URL || !env.AMEX_CLIENT_ID || !env.AMEX_CLIENT_SECRET || !env.AMEX_REFRESH_TOKEN) return undefined;

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: env.AMEX_REFRESH_TOKEN,
    client_id: env.AMEX_CLIENT_ID,
    client_secret: env.AMEX_CLIENT_SECRET
  });

  const response = await fetchBankJson<{ access_token?: string }>(env.AMEX_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json"
    },
    body
  }, "Amex", true);

  if (
    typeof response.access_token !== "string"
    || !response.access_token.trim()
    || response.access_token !== response.access_token.trim()
    || response.access_token.length > 16_384
    || /[\u0000-\u0020\u007f-\u009f]/u.test(response.access_token)
  ) {
    throw new Error("Amex token response did not include access_token");
  }
  return response.access_token;
}

function amexEndpoint(env: Env, template: string, accountId: string, query?: URLSearchParams): string {
  if (!env.AMEX_API_BASE_URL) throw new Error("AMEX_API_BASE_URL is not configured");
  const path = template.replaceAll("{accountId}", encodeURIComponent(accountId));
  const separator = path.startsWith("/") ? "" : "/";
  const suffix = query ? `?${query.toString()}` : "";
  return `${env.AMEX_API_BASE_URL.replace(/\/+$/, "")}${separator}${path}${suffix}`;
}

type AmexCheckpointCursor = {
  accountIds: string[];
  accountIndex: number;
  providerCursor: string | null;
  seenCursorFingerprints: string[];
};

type AmexActivityBatchResult = {
  accounts: AccountBalance[];
  nextCheckpoint: string | null;
  complete: boolean;
  pagesFetched: number;
  providerTransactionsRead: number;
};

const maximumAmexTransactionPageSize = 200;

function amexTransactionPageSize(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new Error("AMEX_TRANSACTIONS_PAGE_SIZE must be a whole number");
  }
  const pageSize = Number(value);
  if (pageSize < 1 || pageSize > maximumAmexTransactionPageSize) {
    throw new Error(`AMEX_TRANSACTIONS_PAGE_SIZE must be between 1 and ${maximumAmexTransactionPageSize}`);
  }
  return pageSize;
}

function amexResponseValue(payload: unknown, path: string, label: string): unknown {
  const normalizedPath = path.trim();
  if (normalizedPath === "$") return payload;
  const segments = normalizedPath.split(".");
  if (
    segments.length === 0
    || segments.length > 10
    || segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))
  ) {
    throw new Error(`${label} must be a dot-separated response path or $`);
  }
  let value = payload;
  for (const segment of segments) {
    if (!isRecord(value)) return undefined;
    value = value[segment];
  }
  return value;
}

function amexTransactionItems(payload: unknown, path: string): Array<Record<string, unknown>> {
  const value = amexResponseValue(payload, path, "AMEX_TRANSACTIONS_ITEMS_PATH");
  if (!Array.isArray(value) || value.some((item) => !isRecord(item))) {
    throw new Error("Amex transaction response did not contain the configured item array");
  }
  return value as Array<Record<string, unknown>>;
}

function amexNextCursor(payload: unknown, path: string): string | null {
  const value = amexResponseValue(payload, path, "AMEX_TRANSACTIONS_NEXT_CURSOR_PATH");
  if (value === undefined || value === null || value === "") return null;
  const cursor = typeof value === "string"
    ? value
    : typeof value === "number" && Number.isSafeInteger(value)
      ? String(value)
      : "";
  if (
    !cursor
    || cursor !== cursor.trim()
    || cursor.length > 4_096
    || /[\u0000-\u001f\u007f-\u009f]/u.test(cursor)
  ) {
    throw new Error("Amex transaction response returned an invalid pagination cursor");
  }
  return cursor;
}

async function amexCheckpointCursor(value: string, accountIds: string[]): Promise<AmexCheckpointCursor> {
  let payload: unknown;
  try {
    payload = JSON.parse(value) as unknown;
  } catch {
    throw new Error("Amex sync checkpoint cursor is invalid");
  }
  if (!isRecord(payload)) throw new Error("Amex sync checkpoint cursor is invalid");
  const storedAccountIds = payload.accountIds;
  const accountIndex = payload.accountIndex;
  const providerCursor = payload.providerCursor;
  const seenCursorFingerprints = payload.seenCursorFingerprints;
  if (
    !Array.isArray(storedAccountIds)
    || storedAccountIds.some((id) => typeof id !== "string")
    || JSON.stringify(storedAccountIds) !== JSON.stringify(accountIds)
    || !Number.isInteger(accountIndex)
    || (accountIndex as number) < 0
    || (accountIndex as number) >= accountIds.length
    || (providerCursor !== null && (
      typeof providerCursor !== "string"
      || !providerCursor
      || providerCursor !== providerCursor.trim()
      || providerCursor.length > 4_096
      || /[\u0000-\u001f\u007f-\u009f]/u.test(providerCursor)
    ))
    || !Array.isArray(seenCursorFingerprints)
    || seenCursorFingerprints.length > maximumAmexCursorHistory
    || seenCursorFingerprints.some((fingerprint) => typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint))
    || new Set(seenCursorFingerprints).size !== seenCursorFingerprints.length
    || (providerCursor === null && seenCursorFingerprints.length !== 0)
    || (providerCursor !== null && seenCursorFingerprints.length === 0)
  ) {
    throw new Error("Amex sync checkpoint cursor is invalid");
  }
  if (
    typeof providerCursor === "string"
    && seenCursorFingerprints.at(-1) !== await amexCursorFingerprint(providerCursor)
  ) {
    throw new Error("Amex sync checkpoint cursor is invalid");
  }
  return {
    accountIds,
    accountIndex: accountIndex as number,
    providerCursor: providerCursor as string | null,
    seenCursorFingerprints: seenCursorFingerprints as string[]
  };
}

function encodeAmexCheckpoint(
  windowStart: string,
  windowEnd: string,
  cursor: AmexCheckpointCursor
): string {
  return encodeBankSyncCheckpoint({
    provider: "amex",
    windowStart,
    windowEnd,
    cursor: JSON.stringify(cursor)
  });
}

async function fetchAmexActivityBatch(
  env: Env,
  options: {
    dateRange?: SlashTransactionDateRange;
    checkpoint?: string;
    pageBudget?: number;
    onAccountsDiscovered?: (accounts: AccountBalance[]) => void | Promise<void>;
    onTransactionPage: (transactions: Transaction[]) => void | Promise<void>;
  }
): Promise<AmexActivityBatchResult> {
  if (options.dateRange && options.checkpoint) {
    throw new Error("Amex sync accepts either a date range or a checkpoint, not both");
  }
  const pageBudget = options.pageBudget ?? 5;
  if (!Number.isInteger(pageBudget) || pageBudget < 1 || pageBudget > 10) {
    throw new Error("Amex sync page budget must be an integer from 1 to 10");
  }
  const accountConfigs = parseAmexAccountConfigs(env.AMEX_ACCOUNT_IDS);
  const accessToken = await fetchAmexAccessToken(env);
  if (
    !accessToken ||
    !env.AMEX_API_BASE_URL ||
    !env.AMEX_ACCOUNT_PATH_TEMPLATE ||
    !env.AMEX_TRANSACTIONS_PATH_TEMPLATE ||
    !env.AMEX_TRANSACTIONS_ITEMS_PATH ||
    !env.AMEX_TRANSACTIONS_NEXT_CURSOR_PATH ||
    !env.AMEX_TRANSACTIONS_CURSOR_PARAM ||
    !env.AMEX_TRANSACTIONS_PAGE_SIZE_PARAM ||
    !env.AMEX_TRANSACTIONS_PAGE_SIZE ||
    accountConfigs.length === 0
  ) {
    throw new Error("Amex bounded transaction pagination is not fully configured");
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json"
  };
  const decodedCheckpoint = options.checkpoint
    ? decodeBankSyncCheckpoint(options.checkpoint, "amex")
    : null;
  const range = options.dateRange ?? defaultBankDateRange();
  const windowStart = decodedCheckpoint?.windowStart ?? `${range.fromDate}T00:00:00.000Z`;
  const windowEnd = decodedCheckpoint?.windowEnd ?? `${range.toDate}T23:59:59.999Z`;
  const accountIds = accountConfigs.map((config) => config.id);
  const accounts = await Promise.all(accountConfigs.map(async (config) => normalizeAmexAccount(
    await fetchBankJson<unknown>(
      amexEndpoint(env, env.AMEX_ACCOUNT_PATH_TEMPLATE!, config.id),
      { headers },
      "Amex"
    ),
    config
  )));
  if (options.onAccountsDiscovered) await options.onAccountsDiscovered(accounts);
  const initialCursor: AmexCheckpointCursor = decodedCheckpoint
    ? await amexCheckpointCursor(decodedCheckpoint.cursor, accountIds)
    : { accountIds, accountIndex: 0, providerCursor: null, seenCursorFingerprints: [] };
  let accountIndex = initialCursor.accountIndex;
  let providerCursor = initialCursor.providerCursor;
  let seenCursorFingerprints = initialCursor.seenCursorFingerprints;
  let pagesFetched = 0;
  let providerTransactionsRead = 0;
  const providerPageSize = amexTransactionPageSize(env.AMEX_TRANSACTIONS_PAGE_SIZE);

  while (pagesFetched < pageBudget && accountIndex < accountConfigs.length) {
    const config = accountConfigs[accountIndex];
    const params = new URLSearchParams({
      from: windowStart.slice(0, 10),
      to: windowEnd.slice(0, 10)
    });
    params.set(env.AMEX_TRANSACTIONS_PAGE_SIZE_PARAM, String(providerPageSize));
    if (providerCursor) params.set(env.AMEX_TRANSACTIONS_CURSOR_PARAM, providerCursor);
    const payload = await fetchBankJson<unknown>(
      amexEndpoint(env, env.AMEX_TRANSACTIONS_PATH_TEMPLATE, config.id, params),
      { headers },
      "Amex"
    );
    pagesFetched += 1;
    const items = amexTransactionItems(payload, env.AMEX_TRANSACTIONS_ITEMS_PATH);
    if (items.length > providerPageSize) {
      throw new Error("Amex returned more transactions than the requested page size");
    }
    const nextCursor = amexNextCursor(payload, env.AMEX_TRANSACTIONS_NEXT_CURSOR_PATH);
    const nextCursorFingerprints = nextCursor
      ? await appendAmexCursorFingerprint(seenCursorFingerprints, nextCursor)
      : [];
    const transactions = normalizeAmexTransactions(items, config);
    if (transactions.length > 0) await options.onTransactionPage(transactions);
    providerTransactionsRead += items.length;
    if (nextCursor) {
      seenCursorFingerprints = nextCursorFingerprints;
      providerCursor = nextCursor;
    } else {
      accountIndex += 1;
      providerCursor = null;
      seenCursorFingerprints = [];
    }
  }

  if (accountIndex >= accountConfigs.length) {
    return {
      accounts,
      nextCheckpoint: null,
      complete: true,
      pagesFetched,
      providerTransactionsRead
    };
  }
  return {
    accounts,
    nextCheckpoint: encodeAmexCheckpoint(windowStart, windowEnd, {
      accountIds,
      accountIndex,
      providerCursor,
      seenCursorFingerprints
    }),
    complete: false,
    pagesFetched,
    providerTransactionsRead
  };
}

function findPersistedTransaction(state: PersistedState, transactionId: string): Transaction | undefined {
  return state.pendingBankTransactions.find((transaction) => transaction.id === transactionId);
}

function upsertPersistedTransaction(state: PersistedState, updated: Transaction): void {
  const existing = state.pendingBankTransactions.find((transaction) => transaction.id === updated.id);
  state.pendingBankTransactions = existing
    ? state.pendingBankTransactions.map((transaction) =>
        transaction.id === updated.id ? { ...transaction, ...updated } : transaction
      )
    : [updated, ...state.pendingBankTransactions];
  if (isBankSource(updated.source)) {
    state.dirtyBankTransactionIds.add(updated.id);
  }
}

async function fetchTransactionForUpdate(env: Env, transactionId: string, state?: PersistedState): Promise<Transaction | undefined> {
  if (state) {
    const persisted = findPersistedTransaction(state, transactionId);
    if (persisted) return persisted;
  }
  const storedBankTransaction = await getConvexClient(env).query(api.banking.getTransaction, {
    serviceToken: getConvexServiceToken(env),
    id: transactionId
  });
  return storedBankTransaction ?? undefined;
}

async function fetchTransactionForMatch(env: Env, transactionId: string, state: PersistedState): Promise<Transaction | undefined> {
  return fetchTransactionForUpdate(env, transactionId, state);
}

function meritTimestamp(): string {
  return new Date().toISOString().replace(/\D/g, "").slice(0, 14);
}

function meritDate(value: string): string {
  return value.replace(/\D/g, "").slice(0, 8);
}

function meritIsoDate(value: unknown, fallback: string): string {
  const compact = typeof value === "string" || typeof value === "number" ? String(value).replace(/\D/g, "").slice(0, 8) : "";
  return compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}` : fallback;
}

function meritItemCode(env: Env, tax: MeritTax, itemCode?: string): string {
  const prefix = (itemCode || env.MERIT_DEFAULT_ITEM_CODE || "SERVICES").replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "SERVICES";
  const taxCode = tax.code.replace(/[^A-Za-z0-9]/g, "").slice(0, 11) || String(tax.taxPct).replace(/\D/g, "");
  return `${prefix}-${taxCode}`.slice(0, 20);
}

function meritCountryCode(providerCountry: string | undefined, configuredDefault: string | undefined): string {
  for (const candidate of [providerCountry, configuredDefault]) {
    const normalized = candidate?.trim().toUpperCase();
    if (normalized && /^[A-Z]{2}$/.test(normalized)) return normalized;
  }
  return "EE";
}

function base64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

async function meritUrl(env: Env, path: string, body: string): Promise<string> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) {
    throw new Error("Merit API credentials are not configured");
  }

  const timestamp = meritTimestamp();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.MERIT_API_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = base64(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${env.MERIT_API_ID}${timestamp}${body}`)));
  const params = new URLSearchParams({ apiId: env.MERIT_API_ID, timestamp, signature });
  return `${env.MERIT_API_BASE_URL || defaultMeritApiBaseUrl}${path}?${params.toString()}`;
}

async function fetchMeritJson<T>(env: Env, path: string, payload: unknown): Promise<T> {
  const body = JSON.stringify(payload);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(await meritUrl(env, path, body), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body
    });
    const text = await response.text();
    if (response.ok) return text ? (JSON.parse(text) as T) : ({} as T);
    if (response.status !== 429 || attempt === 3) {
      throw new Error(`Merit API failed: ${response.status} ${response.statusText}`);
    }
    const retryAfterSeconds = Math.max(1, Number(response.headers.get("Retry-After")) || 10);
    await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfterSeconds, 60) * 1000));
  }
  throw new Error("Merit API request retry limit reached");
}

export async function syncMeritHistory(env: Env, fromDate: string, toDate: string, refresh = false) {
  const key = meritHistoryKey(fromDate, toDate);
  const client = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const saved = await client.query(api.meritHistory.get, { serviceToken, fromDate, toDate });
  if (saved && !refresh) return saved;
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) throw new ApiError(503, "Merit is not configured");
  const leaseId = crypto.randomUUID();
  const lease = await client.mutation(api.integrationSync.begin, { serviceToken, key, leaseId });
  if (!lease.acquired) throw new ApiError(429, "This Merit history period is already syncing or cooling down");
  try {
    const records = await fetchMeritJson<unknown>(env, "/v2/getinvoices", { PeriodStart: meritDate(fromDate), PeriodEnd: meritDate(toDate), UnPaid: false, DateType: 0 });
    const recordsJson = validateMeritHistory(records, fromDate, toDate);
    const result = await client.mutation(api.meritHistory.save, { serviceToken, leaseId, fromDate, toDate, recordsJson });
    await client.mutation(api.integrationSync.finish, { serviceToken, key, leaseId });
    return result;
  } catch (error) {
    await client.mutation(api.integrationSync.finish, { serviceToken, key, leaseId, error: "Merit history could not be validated or saved" });
    throw error;
  }
}

interface MeritInvoiceRecord {
  SIHId?: string;
  InvoiceNo?: string;
  CustomerId?: string;
  CustomerName?: string;
  DueDate?: string;
  InvoiceDate?: string;
  DocumentDate?: string;
  DocDate?: string;
  CurrencyCode?: string;
  TotalSum?: number;
  TotalAmount?: number;
  Paid?: boolean;
}

export async function fetchMeritInvoices(env: Env, persistedInvoices: Invoice[] = []): Promise<Invoice[]> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) return [];

  const responses = await Promise.all(
    meritInvoicePeriods(persistedInvoices).map((period) =>
      fetchMeritJson<MeritInvoiceRecord[]>(env, env.MERIT_GET_INVOICES_PATH || "/v1/getinvoices", {
        PeriodStart: meritDate(period.periodStart),
        PeriodEnd: meritDate(period.periodEnd),
        UnPaid: false
      })
    )
  );

  return meritInvoicesFromRecords(responses.flat());
}

function meritInvoicesFromRecords(records: MeritInvoiceRecord[]): Invoice[] {
  const fetchedAt = new Date().toISOString();
  const byExternalId = new Map<string, Invoice>();
  for (const invoice of records) {
    const externalId = invoice.SIHId ?? invoice.InvoiceNo;
    if (!externalId) continue;
    const issueDate = meritIsoDate(invoice.DocumentDate ?? invoice.InvoiceDate ?? invoice.DocDate, fetchedAt.slice(0, 10));
    byExternalId.set(externalId, {
      id: `merit-${externalId}`,
      ...(invoice.CustomerId ? { providerId: meritProviderId("customer", invoice.CustomerId) } : {}),
      documentType: "sales_invoice",
      origin: "merit",
      customerName: invoice.CustomerName ?? "Merit invoice",
      amount: invoice.TotalSum ?? invoice.TotalAmount ?? 0,
      currency: (invoice.CurrencyCode ?? "USD").toUpperCase(),
      status: "open",
      meritStatus: invoice.Paid ? "paid" : "open",
      meritDeliveryStatus: "saved",
      invoiceNumber: invoice.InvoiceNo ?? externalId,
      issueDate,
      dueDate: meritIsoDate(invoice.DueDate, fetchedAt.slice(0, 10)),
      source: "merit",
      externalId,
      description: `Merit invoice ${invoice.InvoiceNo ?? invoice.SIHId ?? ""}`.trim(),
      revenueRunIds: [],
      createdAt: `${issueDate}T00:00:00.000Z`,
      updatedAt: `${issueDate}T00:00:00.000Z`
    });
  }
  return [...byExternalId.values()];
}

async function fetchMeritInvoicesForCustomer(env: Env, customerId: string): Promise<Invoice[]> {
  const response = await fetchMeritJson<MeritInvoiceRecord[]>(env, "/v2/getinvoices2", { CustId: customerId });
  return meritInvoicesFromRecords(response);
}

export async function fetchMeritCustomers(env: Env): Promise<Provider[]> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) return [];
  const response = await fetchMeritJson<unknown>(env, "/v1/getcustomers", { WithComments: true });
  return meritProvidersFromResponse(response, "customer");
}

export async function fetchMeritVendors(env: Env): Promise<Provider[]> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) return [];
  const response = await fetchMeritJson<unknown>(env, "/v1/getvendors", { WithComments: true });
  return meritProvidersFromResponse(response, "vendor");
}

async function fetchMeritTaxes(env: Env): Promise<MeritTax[]> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) return [];

  const response = await fetchMeritJson<
    Array<{
      Id?: string;
      Code?: string;
      Name?: string;
      NameEN?: string;
      TaxPct?: number;
    }>
  >(env, "/v1/gettaxes", {});

  return response
    .filter((tax) => tax.Id && Number.isFinite(Number(tax.TaxPct)))
    .map((tax) => ({
      id: tax.Id!,
      code: tax.Code?.trim() || "VAT",
      name: tax.NameEN?.trim() || tax.Name?.trim() || tax.Code?.trim() || "Merit tax",
      taxPct: Number(tax.TaxPct)
    }))
    .sort((left, right) => left.taxPct - right.taxPct || left.name.localeCompare(right.name));
}

interface MeritInvoiceDetails {
  Lines?: Array<{
    AmountExclVat?: number;
    Description?: string;
    TaxId?: string;
  }>;
}

interface MeritTaxDefaultCompanyReport {
  providerId: string;
  company: string;
  status: "inferred" | "ambiguous" | "no-tax-history" | "no-invoices" | "manual-preserved";
  defaultMeritTaxId?: string;
  defaultMeritTaxName?: string;
  sampledInvoiceCount: number;
  usableInvoiceCount: number;
  supportingInvoiceCount: number;
  votes: Record<string, number>;
}

export async function fetchMeritInvoiceTaxSample(env: Env, invoice: Invoice): Promise<MeritInvoiceTaxSample> {
  if (!invoice.externalId) throw new Error("Merit invoice ID is required to read its tax");
  const detail = await fetchMeritJson<MeritInvoiceDetails>(env, "/v2/getinvoice", {
    Id: invoice.externalId,
    AddAttachment: false
  });
  return {
    invoiceId: invoice.externalId,
    invoiceNumber: invoice.invoiceNumber ?? invoice.externalId,
    issueDate: invoice.issueDate,
    taxIds: (detail.Lines ?? []).map((line) => line.TaxId?.trim()).filter((taxId): taxId is string => Boolean(taxId))
  };
}

export async function fetchMeritInvoiceCopyDetails(
  env: Env,
  invoice: Invoice
): Promise<Pick<Invoice, "amount" | "description" | "periodStart" | "periodEnd" | "taxId" | "meritCopy">> {
  if (!invoice.externalId) throw new ApiError(409, "Merit invoice ID is required to duplicate this invoice");
  const detail = await fetchMeritJson<MeritInvoiceDetails>(env, "/v2/getinvoice", {
    Id: invoice.externalId,
    AddAttachment: false
  });
  try {
    return meritInvoiceCopyDetails(detail);
  } catch (error) {
    throw new ApiError(
      409,
      error instanceof Error ? error.message : "Merit invoice details cannot be duplicated exactly",
      { cause: error }
    );
  }
}

export async function fetchMeritInvoicePdf(
  env: Env,
  externalId: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (!externalId.trim()) throw new ApiError(409, "A Merit invoice ID is required to download its PDF");
  const response = await fetchMeritJson<{ FileContent?: unknown }>(
    env,
    "/v2/getsalesinvpdf",
    { Id: externalId, DelivNote: false }
  );
  return decodeMeritInvoicePdf(response.FileContent);
}

async function syncMeritTaxDefaults(env: Env): Promise<{
  updatedCompanies: number;
  updatedDrafts: number;
  companies: MeritTaxDefaultCompanyReport[];
}> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) {
    throw new ApiError(503, "Merit is not configured");
  }

  const state = await loadPersisted(env);
  const [meritInvoices, meritTaxes, meritCustomers] = await Promise.all([
    fetchMeritInvoices(env, state.invoices),
    fetchMeritTaxes(env),
    fetchMeritCustomers(env)
  ]);
  state.providers = mergeProviderDirectory(reconcileMeritProviders(state.providers, meritCustomers, "customer"));
  const linkedInvoices = linkMeritInvoiceProviders(meritInvoices, state.providers);
  const invoicesByProviderId = new Map<string, Invoice[]>();
  for (const invoice of linkedInvoices) {
    if (!invoice.providerId || !invoice.externalId) continue;
    const providerInvoices = invoicesByProviderId.get(invoice.providerId) ?? [];
    providerInvoices.push(invoice);
    invoicesByProviderId.set(invoice.providerId, providerInvoices);
  }

  const taxById = new Map(meritTaxes.map((tax) => [tax.id, tax]));
  const reports: MeritTaxDefaultCompanyReport[] = [];
  const inferredByProviderId = new Map<string, ReturnType<typeof inferMeritTaxDefault>>();

  for (const provider of state.providers.filter((item) => item.type === "client" && item.meritCustomerId)) {
    if (provider.defaultMeritTaxSource === "manual") {
      reports.push({
        providerId: provider.id,
        company: provider.name,
        status: "manual-preserved",
        defaultMeritTaxId: provider.defaultMeritTaxId,
        defaultMeritTaxName: provider.defaultMeritTaxId ? taxById.get(provider.defaultMeritTaxId)?.name : undefined,
        sampledInvoiceCount: 0,
        usableInvoiceCount: 0,
        supportingInvoiceCount: 0,
        votes: {}
      });
      continue;
    }
    let providerInvoices = [...(invoicesByProviderId.get(provider.id) ?? [])];
    if (providerInvoices.length < 5) {
      providerInvoices = (await fetchMeritInvoicesForCustomer(env, provider.meritCustomerId!))
        .map((invoice) => ({ ...invoice, providerId: provider.id }));
    }
    const recentInvoices = providerInvoices
      .sort((left, right) => right.issueDate.localeCompare(left.issueDate) || (right.invoiceNumber ?? "").localeCompare(left.invoiceNumber ?? ""))
      .slice(0, 5);
    if (recentInvoices.length === 0) {
      reports.push({
        providerId: provider.id,
        company: provider.name,
        status: "no-invoices",
        sampledInvoiceCount: 0,
        usableInvoiceCount: 0,
        supportingInvoiceCount: 0,
        votes: {}
      });
      continue;
    }

    const samples: MeritInvoiceTaxSample[] = [];
    for (const invoice of recentInvoices) {
      const sample = await fetchMeritInvoiceTaxSample(env, invoice);
      samples.push({ ...sample, taxIds: sample.taxIds.filter((taxId) => taxById.has(taxId)) });
    }
    const inference = inferMeritTaxDefault(samples);
    inferredByProviderId.set(provider.id, inference);
    reports.push({
      providerId: provider.id,
      company: provider.name,
      status: inference.status,
      defaultMeritTaxId: inference.defaultMeritTaxId,
      defaultMeritTaxName: inference.defaultMeritTaxId ? taxById.get(inference.defaultMeritTaxId)?.name : undefined,
      sampledInvoiceCount: inference.sampledInvoiceCount,
      usableInvoiceCount: inference.usableInvoiceCount,
      supportingInvoiceCount: inference.supportingInvoiceCount,
      votes: inference.votes
    });
  }

  const updatedAt = new Date().toISOString();
  let updatedCompanies = 0;
  state.providers = state.providers.map((provider) => {
    const inference = inferredByProviderId.get(provider.id);
    if (!inference || provider.defaultMeritTaxSource === "manual") return provider;
    const nextDefaultMeritTaxId = inference.status === "inferred" ? inference.defaultMeritTaxId : undefined;
    if (
      provider.defaultMeritTaxId !== nextDefaultMeritTaxId ||
      provider.defaultMeritTaxSource !== (nextDefaultMeritTaxId ? "merit-history" : undefined) ||
      provider.defaultMeritTaxSampleSize !== inference.sampledInvoiceCount
    ) {
      updatedCompanies += 1;
    }
    return {
      ...provider,
      defaultMeritTaxId: nextDefaultMeritTaxId,
      defaultMeritTaxSource: nextDefaultMeritTaxId ? "merit-history" as const : undefined,
      defaultMeritTaxSampleSize: inference.sampledInvoiceCount,
      defaultMeritTaxUpdatedAt: updatedAt
    };
  });

  const providersById = new Map(state.providers.map((provider) => [provider.id, provider]));
  const revenuePartnersById = new Map(state.revenuePartners.map((partner) => [partner.id, partner]));
  let updatedDrafts = 0;
  state.invoices = state.invoices.map((invoice) => {
    if (invoice.status !== "draft" || invoice.externalId || invoice.taxId || !invoice.providerId) return invoice;
    const provider = providersById.get(invoice.providerId);
    const ruleTaxId = invoice.billingRuleId ? revenuePartnersById.get(invoice.billingRuleId)?.defaultMeritTaxId : undefined;
    const defaultMeritTaxId = ruleTaxId ?? provider?.defaultMeritTaxId;
    if (!defaultMeritTaxId) return invoice;
    updatedDrafts += 1;
    return { ...invoice, taxId: defaultMeritTaxId, updatedAt };
  });

  await savePersisted(env, state);
  return { updatedCompanies, updatedDrafts, companies: reports };
}

export async function createMeritInvoice(
  env: Env,
  payload: CreateInvoicePayload,
  tax: MeritTax,
  requestedInvoiceNumber: string,
  itemCode?: string,
  provider?: Provider,
  revenueLines?: Invoice["revenueLines"]
): Promise<Invoice> {
  assertMeritWriteConfiguration(env);
  const taxAmount = Number(((payload.amount * tax.taxPct) / 100).toFixed(2));

  const issueDate = payload.issueDate ?? new Date().toISOString().slice(0, 10);
  const invoiceNo = requestedInvoiceNumber.trim();
  if (!new RegExp(`^${issueDate.slice(0, 4)}/\\d+$`).test(invoiceNo)) {
    throw new ApiError(400, `Invoice number must follow the active Merit ${issueDate.slice(0, 4)}/sequence format`);
  }
  const providerEmail = provider?.email?.trim();
  const response = await fetchMeritJson<{ Id?: string; InvoiceId?: string; SIHId?: string; InvoiceNo?: string }>(
    env,
    env.MERIT_CREATE_INVOICE_PATH || "/v2/sendinvoice",
    {
      Customer: provider?.meritCustomerId
        ? { Id: provider.meritCustomerId }
        : {
            Name: provider?.legalName?.trim() || payload.customerName,
            NotTDCustomer: true,
            CountryCode: meritCountryCode(provider?.country, env.MERIT_DEFAULT_COUNTRY_CODE),
            ...(providerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(providerEmail) ? { Email: providerEmail } : {}),
            ...(provider?.address?.trim() ? { Address: provider.address.trim() } : {})
          },
      AccountingDoc: 1,
      DocDate: meritDate(issueDate),
      DueDate: meritDate(payload.dueDate),
      InvoiceNo: invoiceNo,
      CurrencyCode: payload.currency,
      InvoiceRow: [
        {
          Item: {
            Code: meritItemCode(env, tax, itemCode),
            Description: meritInvoiceLineDescription(payload.description, payload.periodStart, payload.periodEnd),
            Type: 2
          },
          Quantity: 1,
          Price: payload.amount,
          TaxId: tax.id
        }
      ],
      TaxAmount: [
        {
          TaxId: tax.id,
          Amount: taxAmount
        }
      ],
      TotalAmount: payload.amount,
      ...(payload.manualLines?{InvoiceRow:checkedLines(payload.manualLines,payload.amount).map(l=>({Item:{Code:meritItemCode(env,tax,itemCode),Description:meritInvoiceLineDescription(l.description,payload.periodStart,payload.periodEnd),Type:2},Quantity:1,Price:l.amount,TaxId:tax.id}))}:{}),
      ...(revenueLines ? meritRevenueLinesRequest({ ...payload, revenueLines }, tax, code => meritItemCode(env, tax, code)) : {}),
      ...(payload.meritCopy ? meritCopyRequest(payload.meritCopy) : {})
    }
  );

  const createdAt = new Date().toISOString();
  const externalId = response.SIHId ?? response.InvoiceId ?? response.Id;
  if (!externalId) {
    throw new ApiError(502, "Merit accepted the invoice request without returning a stable invoice ID; review Merit before retrying");
  }
  return {
    id: `merit-${externalId}`,
    providerId: payload.providerId,
    documentType: payload.documentType,
    origin: "manual",
    customerName: payload.customerName,
    amount: payload.amount,
    currency: payload.currency,
    status: "open",
    meritStatus: "open",
    meritDeliveryStatus: "saved",
    invoiceNumber: response.InvoiceNo ?? invoiceNo,
    issueDate,
    dueDate: payload.dueDate,
    source: "merit",
    externalId,
    description: payload.description,
    transactionId: payload.transactionId,
    revenueRunIds: [],
    periodStart: payload.periodStart,
    periodEnd: payload.periodEnd,
    taxId: tax.id,
    createdAt,
    updatedAt: createdAt
  };
}

export async function deliverMeritInvoice(env: Env, externalId: string): Promise<void> {
  assertMeritWriteConfiguration(env);
  await fetchMeritJson<Record<string, unknown>>(
    env,
    env.MERIT_DELIVER_INVOICE_PATH || defaultMeritDeliverInvoicePath,
    { Id: externalId, DelivNote: false }
  );
}

async function fetchTuneRevenue(
  env: Env,
  partner: Extract<RevenuePartner, { source: "tune" }>,
  period: RevenuePeriod
): Promise<RevenueRun> {
  const networkId = envString(env, partner.networkIdEnv);
  const apiKey = envString(env, partner.apiKeyEnv);
  const now = new Date().toISOString();

  if (!networkId || !apiKey) {
    throw new Error(`Missing ${[partner.networkIdEnv, partner.apiKeyEnv].filter((name) => !envString(env, name)).join(", ")}`);
  }

  const apiBaseUrl = envString(env, partner.apiBaseUrlEnv) || `https://${networkId}.api.hasoffers.com/Apiv3/json`;
  const hourOffset = calculateTuneHourOffset(period.timezone, partner.networkTimezone, period.periodStart);
  const params = new URLSearchParams({
    Target: "Affiliate_Report",
    Method: "getStats",
    api_key: apiKey,
    totals: "1",
    currency: partner.currency,
    data_start: period.periodStart,
    data_end: period.periodEnd,
    hour_offset: String(hourOffset)
  });
  params.append("fields[0]", "Stat.date");
  params.append("fields[1]", "Stat.payout");
  params.append("fields[2]", "Stat.conversions");
  params.append("fields[3]", "Stat.clicks");
  if (partner.affiliateId.trim()) {
    params.append("filters[Affiliate.id][conditional]", "EQUAL_TO");
    params.append("filters[Affiliate.id][values][0]", partner.affiliateId);
  }
  params.append("filters[Stat.date][conditional]", "BETWEEN");
  params.append("filters[Stat.date][values][0]", period.periodStart);
  params.append("filters[Stat.date][values][1]", period.periodEnd);

  const totals = await fetchTuneTotals(`${apiBaseUrl}?${params.toString()}`, period);

  return {
    id: `revenue-${partner.id}-${period.periodStart}-${period.periodEnd}`,
    partnerId: partner.id,
    partnerName: partner.name,
    providerId: partner.providerId,
    ...(partner.teamId ? { teamId: partner.teamId } : {}),
    revenueCategory: partner.revenueCategory,
    source: "tune",
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    timezone: period.timezone,
    revenue: Number(totals.revenue.toFixed(2)),
    currency: partner.currency,
    clicks: totals.clicks,
    conversions: totals.conversions,
    status: "pulled",
    createdAt: now
  };
}

function fetchRevenuePartnerRevenue(env: Env, partner: RevenuePartner, period: RevenuePeriod, partners: RevenuePartner[]): Promise<RevenueRun> {
  return partner.source === "tune"
    ? fetchTuneRevenue(env, partner, period)
    : fetchQuinStreetRevenue(getConvexClient(env), getConvexServiceToken(env), name => envString(env, name), partner, period, partners);
}

function envString(env: Env, name?: string): string | undefined {
  if (!name) return undefined;
  const value = env[name as keyof Env];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

const bankActivityWindowDays = 45;
const bankSyncOverlapDays = 3;
const bankMutationBatchSize = 200;
const bankClassificationBatchSize = 240;
const bankAiClassificationBatchSize = 40;

function isoDateShift(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function defaultBankDateRange(now = Date.now()): SlashTransactionDateRange {
  const toDate = financeOperatingDate(now);
  return {
    fromDate: isoDateShift(toDate, 1 - bankActivityWindowDays),
    toDate
  };
}

import {isCardMovement} from "../shared/transactionPresentation";
interface TransactionPageOptions {
  hideCards?: boolean;
  sourceChoices?: Set<string>;
  sources?: BankTransactionSource[];
  slashVirtualAccountId?: string;
  fromDate: string;
  toDate: string;
  source?: BankTransactionSource;
  direction?: Transaction["direction"];
  revolutEntity?: RevolutEntityView;
  wiseEntity?: "dn" | "lmd";
  mercuryEntity?: import("../shared/types").MercuryEntity;
  slashEntity?: SlashEntity;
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
}

interface ActivityDirectory {
  providers: BankMerchantProvider[];
  teams: Array<{ id: string; name: string }>;
  transactionCategories: TransactionCategory[];
  documentedTransactionIds: string[];
}

async function readRawTransactionPage(
  env: Env,
  options: Pick<TransactionPageOptions, "fromDate" | "toDate" | "source" | "direction" | "order" | "cursor" | "limit">
): Promise<TransactionPage> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const result = await convex.query(api.banking.getActivityPage, {
    serviceToken,
    source: options.source,
    direction: options.direction,
    fromDate: options.fromDate,
    toDate: options.toDate,
    order: options.order,
    paginationOpts: {
      cursor: options.cursor,
      numItems: Math.max(1, Math.min(bankMutationBatchSize, Math.trunc(options.limit)))
    }
  });
  return {
    fromDate: options.fromDate,
    toDate: options.toDate,
    ...(options.source ? { source: options.source } : {}),
    ...(options.direction ? { direction: options.direction } : {}),
    transactions: result.page,
    continueCursor: result.isDone ? null : result.continueCursor,
    isDone: result.isDone
  };
}

async function readTransactionPage(
  env: Env,
  options: {
    fromDate: string;
    toDate: string;
    source?: BankTransactionSource;
    direction?: Transaction["direction"];
    order?: "asc" | "desc";
    cursor?: string | null;
    limit?: number;
  }
): Promise<TransactionPage> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const connections = await bankConnectionDirectory(env);
  const normalized = {
    ...options,
    order: options.order ?? "desc",
    cursor: options.cursor ?? null,
    limit: options.limit ?? bankMutationBatchSize
  };
  const [result, coverage] = await Promise.all([
    readRawTransactionPage(env, normalized),
    convex.query(api.banking.getActivityCoverage, {
      serviceToken,
      connections,
      source: options.source,
      fromDate: options.fromDate,
      toDate: options.toDate
    })
  ]);
  return {
    ...result,
    coverage
  };
}

function normalizedActivityText(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function transactionPageNeedsScopeScan(options: TransactionPageOptions): boolean {
  return Boolean(
    options.hideCards || options.sourceChoices
    || options.sources?.length
    || options.search
    || options.revolutEntity
    || options.wiseEntity
    || options.mercuryEntity
    || options.slashEntity
    || options.accountId
    || options.slashVirtualAccountId
    || options.category
    || options.team
    || options.groupType
    || options.match !== "all"
    || options.sortKey !== "date"
  );
}

function activityOffsetCursor(cursor: string | null): number {
  if (!cursor) return 0;
  const match = /^activity-offset:(\d+)$/.exec(cursor);
  if (!match) throw new ApiError(400, "Transaction cursor does not match this filtered view");
  const offset = Number(match[1]);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new ApiError(400, "Transaction cursor is invalid");
  }
  return offset;
}

function compareActivityValues(left: boolean | number | string | undefined, right: boolean | number | string | undefined): number {
  if (left === right) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  return String(left).localeCompare(String(right), "en", { numeric: true, sensitivity: "base" });
}

function activitySortValue(
  transaction: Transaction,
  options: TransactionPageOptions,
  providersById: ReadonlyMap<string, BankMerchantProvider>,
  teamsById: ReadonlyMap<string, { id: string; name: string }>,
  documentedTransactionIds: ReadonlySet<string>
): boolean | number | string | undefined {
  if (options.sortKey === "account") return transaction.slashVirtualAccountName ?? transaction.accountName;
  if (options.sortKey === "amount") return transaction.amount;
  if (options.sortKey === "category") return transactionBusinessCategory(transaction.category);
  if (options.sortKey === "company") {
    return transaction.matchedProviderId
      ? providersById.get(transaction.matchedProviderId)?.name
      : transaction.merchantName ?? transaction.counterparty;
  }
  if (options.sortKey === "counterparty") return transaction.merchantName ?? transaction.counterparty;
  if (options.sortKey === "reference") return transaction.reference;
  if (options.sortKey === "date") return transaction.date;
  if (options.sortKey === "direction") return transaction.direction;
  if (options.sortKey === "document") {
    return Boolean(transaction.matchedInvoiceId || documentedTransactionIds.has(transaction.id));
  }
  if (options.sortKey === "match") return transaction.categoryConfidence ?? 0;
  if (options.sortKey === "period") return transaction.date.slice(0, 7);
  if (options.sortKey === "source") return transactionSourceLabel(transaction);
  return transaction.teamId ? teamsById.get(transaction.teamId)?.name : undefined;
}

function filterAndSortActivity(
  transactions: readonly Transaction[],
  options: TransactionPageOptions,
  directory: ActivityDirectory
): Transaction[] {
  const providersById = new Map(directory.providers.map((provider) => [provider.id, provider]));
  const teamsById = new Map(directory.teams.map((team) => [team.id, team]));
  const documentedTransactionIds = new Set(directory.documentedTransactionIds);
  const search = normalizedActivityText(options.search);
  const rows = transactions.filter((transaction) => {
    if (options.hideCards && isCardMovement(transaction)) return false;
    if (transaction.date < options.fromDate || transaction.date > options.toDate) return false;
    if (options.source && transaction.source !== options.source) return false;
    if (options.sources && !options.sources.includes(transaction.source as BankTransactionSource)) return false;
    if (options.direction && transaction.direction !== options.direction) return false;
    if (options.wiseEntity && transaction.wiseEntity !== options.wiseEntity) return false;
    if (options.mercuryEntity && transaction.mercuryEntity !== options.mercuryEntity) return false;
    if (options.slashEntity && transaction.slashEntity !== options.slashEntity) return false;
    if (options.accountId && transaction.accountId !== options.accountId) return false;
    if (options.slashVirtualAccountId && (transaction.source !== "slash" || transaction.slashVirtualAccountId !== options.slashVirtualAccountId)) return false;
    if (options.category && transactionBusinessCategory(transaction.category) !== options.category) return false;
    if (options.team === "unassigned" && transaction.teamId) return false;
    if (options.team && options.team !== "unassigned" && transaction.teamId !== options.team) return false;
    if (
      options.groupType
      && transactionBankActivityGroupKey(transaction, options.groupType, directory.providers) !== options.groupKey
    ) return false;
    if (options.match !== "all") {
      const categorized = !transactionNeedsCategoryReview(
        transaction,
        directory.transactionCategories
      );
      if (options.match === "matched" ? !categorized : categorized) return false;
    }
    if (!search) return true;
    const provider = transaction.matchedProviderId
      ? providersById.get(transaction.matchedProviderId)
      : undefined;
    const team = transaction.teamId ? teamsById.get(transaction.teamId) : undefined;
    return normalizedActivityText([
      transaction.id,
      transactionSourceLabel(transaction),
      transaction.merchantName,
      transaction.counterparty,
      transaction.description,
      transaction.reference,
      transaction.rawName,
      transaction.accountName,
      transaction.slashVirtualAccountName,
      transaction.cardHolderName,
      transaction.cardLastFour,
      transaction.category,
      transaction.currency,
      provider?.name,
      provider?.legalName,
      ...(provider?.aliases ?? []),
      team?.name
    ].filter(Boolean).join(" ")).includes(search);
  });
  const multiplier = options.order === "asc" ? 1 : -1;
  return rows.sort((left, right) => {
    const primary = compareActivityValues(
      activitySortValue(left, options, providersById, teamsById, documentedTransactionIds),
      activitySortValue(right, options, providersById, teamsById, documentedTransactionIds)
    );
    if (primary !== 0) return primary * multiplier;
    const date = left.date.localeCompare(right.date);
    return date !== 0 ? date * multiplier : left.id.localeCompare(right.id) * multiplier;
  });
}

async function readLmdStatementActivity(env: Env, options: TransactionPageOptions, maximum: number,
  directory: { coverageFrom?: string; coverageThrough?: string }) {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const statements: Transaction[] = [];
  if (!directory.coverageFrom || !directory.coverageThrough || directory.coverageFrom > options.fromDate
    || directory.coverageThrough.slice(0, 10) < options.toDate) {
    throw new ApiError(409, "Revolut LMD history is incomplete for these dates.");
  }
  let cursor: string | null = null;
  const seenCursors = new Set<string>();
  do {
    const result: import("convex/server").PaginationResult<Transaction> = await convex.query(api.banking.getRevolutLmdActivityPage, {
      serviceToken, fromDate: options.fromDate, toDate: options.toDate, paginationOpts: { cursor, numItems: bankMutationBatchSize }
    });
    statements.push(...result.page);
    if (statements.length > maximum) throw new ApiError(422, "Select a shorter Revolut date range.");
    cursor = result.isDone ? null : result.continueCursor;
    if (!result.isDone && (!cursor || seenCursors.has(cursor))) throw new ApiError(503, "LMD history pagination did not advance.");
    if (cursor) seenCursors.add(cursor);
  } while (cursor);
  return statements;
}

async function readRevolutEntityActivity(env: Env, options: TransactionPageOptions, primary: Transaction[], maximum: number) {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const directory = await convex.query(api.banking.getRevolutActivityDirectory, { serviceToken });
  const statements = options.revolutEntity === "dn" ? [] : await readLmdStatementActivity(env, options, maximum, directory);
  return revolutEntityActivity(options.revolutEntity!, primary, statements, new Map(directory.lmdAccounts.map(row => [row.id, row.name])));
}

async function identifyRevolutWallets(env: Env, rows: Transaction[], statementScope?: { options: TransactionPageOptions; maximum: number }): Promise<Transaction[]> {
  if (!statementScope && !rows.some(row => row.source === "revolut" && row.accountId)) return rows;
  const directory = await getConvexClient(env).query(api.banking.getRevolutActivityDirectory, {
    serviceToken: getConvexServiceToken(env)
  });
  const owners = new Map<string, RevolutEntity>(directory.dnAccountIds.map(id => [id, "dn"]));
  for (const account of directory.lmdAccounts) owners.set(account.id, "lmd");
  const statements = statementScope ? await readLmdStatementActivity(env, statementScope.options, statementScope.maximum, directory) : [];
  const outstanding = new Map(statements.map(row => [row.id, row]));
  if (outstanding.size !== statements.length) throw new ApiError(503, "Duplicate LMD transactions in the selected period.");
  const identified = rows.map(row => {
    const owner = row.source === "revolut" && (outstanding.delete(row.id) ? "lmd" : row.accountId && owners.get(row.accountId));
    return owner ? { ...row, revolutEntity: owner } : row;
  });
  for (const row of outstanding.values()) identified.push({ ...row, revolutEntity: "lmd", statementOnly: true });
  return identified;
}

function needsLmdStatements(choices?: ReadonlySet<string>): boolean {
  return Boolean(choices?.has("revolut:lmd") || choices?.has("revolut"));
}

async function collectActivityTransactions(env: Env, options: TransactionPageOptions, maximumTransactions = Infinity): Promise<{
  revolutPeriod?: TransactionPage["revolutPeriod"];
  sourcePeriod?: TransactionPage["sourcePeriod"];
  directory: ActivityDirectory;
  transactions: Transaction[];
}> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const directory = await convex.query(api.dashboard.getAnalyticsDirectory, { serviceToken }) as ActivityDirectory;
  const transactions: Transaction[] = [];
  const seenIds = new Set<string>();
  // Each selected bank uses its existing source/date index in saved storage.
  const sources = options.sources ?? [options.source ?? (options.slashVirtualAccountId ? "slash" : undefined)];
  for (const source of sources) {
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    do {
      const page = await readRawTransactionPage(env, {
        fromDate: options.fromDate,
        toDate: options.toDate,
        source,
        direction: options.revolutEntity || options.sourceChoices ? undefined : options.direction,
        order: "asc",
        cursor,
        limit: bankMutationBatchSize
      });
      for (const transaction of page.transactions) {
        if (seenIds.has(transaction.id)) throw new ApiError(503, "Bank transactions changed during the export. Please retry.");
        seenIds.add(transaction.id);
        transactions.push(transaction);
      }
      if (transactions.length > maximumTransactions) throw new ApiError(422, "Too many transactions to export. Select a shorter date range.");
      cursor = page.continueCursor;
      if (!page.isDone && !cursor) throw new ApiError(503, "Transaction pagination is incomplete. Please retry.");
      if (cursor) {
        if (seenCursors.has(cursor)) throw new ApiError(503, "Transaction pagination did not advance");
        seenCursors.add(cursor);
      }
    } while (cursor);
  }
  const rows = options.revolutEntity
    ? await readRevolutEntityActivity(env, options, transactions, maximumTransactions)
    : await identifyRevolutWallets(env, transactions, needsLmdStatements(options.sourceChoices) ? { options, maximum: maximumTransactions } : undefined);
  if (rows.length > maximumTransactions) throw new ApiError(422, "Too many transactions to export. Select a shorter date range.");
  const choices = options.sourceChoices;
  const scoped = choices ? rows.filter(row => matchesBankChoices(choices, row)) : rows;
  return {
    directory,
    ...(choices ? { sourcePeriod: bankPeriodForTransactions(scoped) } : {}),
    ...(options.revolutEntity ? { revolutPeriod: bankPeriodForTransactions(rows) } : {}),
    transactions: filterAndSortActivity(scoped, options, directory)
  };
}

function selectedActivityCoverage(options: TransactionPageOptions, coverage: NonNullable<TransactionPage["coverage"]>) {
  const choices = options.sourceChoices;
  const lmdOnly = options.revolutEntity === "lmd" || (choices?.has("revolut:lmd")
    && !choices.has("revolut") && !choices.has("revolut:dn") && !choices.has("revolut:unverified"));
  return coverage.filter(item => (!options.sources || options.sources.includes(item.source)) && !(lmdOnly && item.source === "revolut"));
}

async function readScopedTransactionPage(env: Env, options: TransactionPageOptions): Promise<TransactionPage> {
  if (!transactionPageNeedsScopeScan(options)) {
    const page = await readTransactionPage(env, options);
    return { ...page, transactions: await identifyRevolutWallets(env, page.transactions) };
  }
  const connections = await bankConnectionDirectory(env);
  const [collected, coverage] = await Promise.all([
    collectActivityTransactions(env, options),
    getConvexClient(env).query(api.banking.getActivityCoverage, {
      serviceToken: getConvexServiceToken(env),
      connections,
      source: options.source,
      fromDate: options.fromDate,
      toDate: options.toDate
    })
  ]);
  const offset = activityOffsetCursor(options.cursor);
  const transactions = collected.transactions.slice(offset, offset + options.limit);
  const nextOffset = offset + transactions.length;
  const isDone = nextOffset >= collected.transactions.length;
  return {
    fromDate: options.fromDate,
    toDate: options.toDate,
    ...(options.source ? { source: options.source } : {}),
    ...(options.direction ? { direction: options.direction } : {}),
    transactions,
    continueCursor: isDone ? null : `activity-offset:${nextOffset}`,
    isDone,
    totalCount: collected.transactions.length,
    revolutPeriod: collected.revolutPeriod,
    sourcePeriod: collected.sourcePeriod,
    coverage: selectedActivityCoverage(options, coverage)
  };
}

async function readBankActivitySummary(env: Env, options: TransactionPageOptions): Promise<BankActivitySummary> {
  const collected = await collectActivityTransactions(env, { ...options, cursor: null });
  return summarizeBankActivity(collected.transactions, collected.directory.providers);
}

interface BankAnalyticsDateRange {
  fromDate: string;
  toDate: string;
}

function bankAnalyticsDateRange(url: URL): BankAnalyticsDateRange {
  const fromDate = url.searchParams.get("fromDate");
  const toDate = url.searchParams.get("toDate");
  if (!fromDate || !toDate) throw new ApiError(400, "Analytics fromDate and toDate are required");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)
    || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)
    || fromDate > toDate
    || toDate > financeOperatingDate()
  ) {
    throw new ApiError(400, "Analytics date range is invalid");
  }
  return { fromDate, toDate };
}

function analyticsBuildingResponse(): Response {
  return json(
    { status: "building", reason: "snapshot" },
    { status: 202, headers: { "Retry-After": "1" } }
  );
}

function isAnalyticsJobConflict(error: unknown): boolean {
  return error instanceof ConvexError
    && isRecord(error.data)
    && error.data.code === "ANALYTICS_JOB_CONFLICT";
}

function requireBankAnalyticsSnapshot(
  value: unknown,
  range: BankAnalyticsDateRange
): BankAnalyticsSnapshot {
  if (
    !isRecord(value)
    || value.version !== 3
    || value.fromDate !== range.fromDate
    || value.toDate !== range.toDate
    || !isRecord(value.summary)
    || !Array.isArray(value.categories)
    || !Array.isArray(value.teams)
    || !Array.isArray(value.sources)
    || !Array.isArray(value.providers)
    || !Array.isArray(value.relationships)
    || !Array.isArray(value.reviewSamples)
    || !isRecord(value.unmatchedMerchants)
    || !isRecord(value.bankPeriod)
    || !Array.isArray(value.bankPeriod.sources)
    || !Array.isArray(value.bankPeriod.slashEntities)
    || !Array.isArray(value.bankPeriod.wiseEntities)
    || !isRecord(value.bankPeriod.slashCashback)
  ) {
    throw new Error("Stored Analytics snapshot is invalid");
  }
  return value as unknown as BankAnalyticsSnapshot;
}

async function bankAnalyticsBuildContext(
  env: Env,
  range: BankAnalyticsDateRange
) {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const [directory, monthRevisions] = await Promise.all([
    convex.query(api.dashboard.getAnalyticsDirectory, { serviceToken }),
    convex.query(api.banking.getAnalyticsPeriodRevision, {
      serviceToken,
      fromDate: range.fromDate,
      toDate: range.toDate
    })
  ]);
  const options = {
    ...range,
    providers: directory.providers,
    teams: directory.teams
  };
  return {
    options,
    identity: createBankAnalyticsJobIdentity(monthRevisions, options)
  };
}

async function getBankAnalyticsSnapshot(
  env: Env,
  range: BankAnalyticsDateRange
): Promise<Response> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const key = `${range.fromDate}:${range.toDate}`;
  const [context, storedJob] = await Promise.all([
    bankAnalyticsBuildContext(env, range),
    convex.query(api.analytics.getJob, { serviceToken, key })
  ]);

  let job = storedJob;
  if (!job || job.version !== context.identity.version) {
    try {
      job = await convex.mutation(api.analytics.startJob, {
        serviceToken,
        key,
        version: context.identity.version,
        expectedVersion: job?.version ?? null,
        fromDate: range.fromDate,
        toDate: range.toDate,
        accumulator: context.identity.initialState
      });
    } catch (error) {
      if (isAnalyticsJobConflict(error)) return analyticsBuildingResponse();
      throw error;
    }
  }

  if (job.version !== context.identity.version) return analyticsBuildingResponse();
  if (job.status === "complete") {
    return json(requireBankAnalyticsSnapshot(job.snapshot, range));
  }
  if (!job.accumulator) throw new Error("Stored Analytics build progress is missing its accumulator");

  const expectedCursor = job.cursor;
  const build = await buildBankAnalyticsPageBudget({
    ...context.options,
    state: job.accumulator as BankAnalyticsAccumulatorState,
    cursor: expectedCursor,
    readPage: (cursor) => readTransactionPage(env, {
      ...range,
      order: "asc",
      cursor,
      limit: bankAnalyticsJobPageSize
    })
  });

  const latestContext = await bankAnalyticsBuildContext(env, range);
  if (latestContext.identity.version !== context.identity.version) {
    return analyticsBuildingResponse();
  }

  try {
    if (build.status === "complete") {
      assertBankAnalyticsSnapshotSize(build.snapshot);
      await convex.mutation(api.analytics.completeJob, {
        serviceToken,
        key,
        version: context.identity.version,
        expectedCursor,
        snapshot: build.snapshot
      });
      return json(build.snapshot);
    }
    await convex.mutation(api.analytics.saveProgress, {
      serviceToken,
      key,
      version: context.identity.version,
      expectedCursor,
      cursor: build.cursor,
      accumulator: build.accumulator
    });
    return analyticsBuildingResponse();
  } catch (error) {
    if (isAnalyticsJobConflict(error)) return analyticsBuildingResponse();
    throw error;
  }
}

async function invoicePaymentCandidates(
  env: Env,
  currency: string,
  limit: number,
  cursor: string | null
): Promise<TransactionPage> {
  const result = await getConvexClient(env).query(api.banking.getInvoicePaymentCandidates, {
    serviceToken: getConvexServiceToken(env),
    currency,
    limit,
    cursor
  });
  return {
    fromDate: "1900-01-01",
    toDate: "9999-12-31",
    direction: "in",
    transactions: result.transactions,
    continueCursor: result.continueCursor,
    isDone: !result.hasMore
  };
}

async function profitDistributionFromFacts(
  env: Env,
  adjustments: ProfitDistributionAdjustment[]
): Promise<{ snapshot: ProfitDistributionSnapshot; transactionCount: number }> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const status = await convex.query(api.banking.getProfitFactsBackfillStatus, { serviceToken });
  if (!status.isComplete) {
    throw new ApiError(503, "Profit distribution aggregates are still being prepared");
  }
  const accumulator = createProfitDistributionAccumulator();
  const seenCursors = new Set<string>();
  let transactionCount = 0;
  let cursor: string | null = null;
  do {
    const page: {
      page: ProfitDistributionFact[];
      isDone: boolean;
      continueCursor: string;
    } = await convex.query(api.banking.getProfitFactsPage, {
      serviceToken,
      paginationOpts: {
        cursor,
        numItems: bankMutationBatchSize
      }
    });
    addProfitDistributionFactPage(accumulator, page.page);
    transactionCount += page.page.reduce((total, fact) => total + fact.transactionCount, 0);
    cursor = page.isDone ? null : page.continueCursor;
    if (cursor) {
      if (seenCursors.has(cursor)) throw new ApiError(503, "Profit fact pagination did not advance");
      seenCursors.add(cursor);
    }
  } while (cursor);
  return {
    snapshot: finalizeProfitDistribution(accumulator, adjustments),
    transactionCount
  };
}

async function rebuildProfitDistributionCache(env: Env): Promise<ProfitDistributionSnapshot> {
  const state = await loadPersisted(env);
  const { snapshot, transactionCount } = await profitDistributionFromFacts(
    env,
    state.profitDistributionAdjustments
  );
  console.log(JSON.stringify({
    event: "profit_distribution_cache_rebuilt",
    transactions: transactionCount,
    months: snapshot.months.length
  }));
  return snapshot;
}

async function upsertLedgerTransactions(
  env: Env,
  source: BankTransactionSource,
  transactions: Transaction[]
): Promise<{ inserted: number; updated: number }> {
  if (transactions.length === 0) return { inserted: 0, updated: 0 };
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const connectionKey = await requireBankConnectionKey(env, source);
  const syncedAt = new Date().toISOString();
  let inserted = 0;
  let updated = 0;
  for (let index = 0; index < transactions.length; index += bankMutationBatchSize) {
    const result = await convex.mutation(api.banking.upsertActivityBatch, {
      serviceToken,
      source,
      connectionKey,
      replaceAccounts: false,
      accounts: [],
      transactions: transactions.slice(index, index + bankMutationBatchSize).map((transaction) => ({
        ...transaction,
        source
      })),
      syncedAt
    });
    inserted += result.insertedTransactions;
    updated += result.updatedTransactions;
  }
  return { inserted, updated };
}

interface BankSyncLease {
  token: string;
  fence: number;
  connectionKey: string;
  renew: () => Promise<void>;
}

async function upsertSyncedLedgerTransactions(
  env: Env,
  source: BankTransactionSource,
  transactions: Transaction[],
  lease: BankSyncLease
): Promise<{ inserted: number; updated: number }> {
  if (transactions.length === 0) return { inserted: 0, updated: 0 };
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const syncedAt = new Date().toISOString();
  let inserted = 0;
  let updated = 0;
  for (let index = 0; index < transactions.length; index += bankMutationBatchSize) {
    await lease.renew();
    const result = await convex.mutation(api.banking.upsertSyncedActivityBatch, {
      serviceToken,
      source,
      replaceAccounts: false,
      accounts: [],
      transactions: transactions.slice(index, index + bankMutationBatchSize).map((transaction) => ({
        ...transaction,
        source
      })),
      syncedAt,
      connectionKey: lease.connectionKey,
      leaseToken: lease.token,
      leaseFence: lease.fence
    });
    inserted += result.insertedTransactions;
    updated += result.updatedTransactions;
  }
  return { inserted, updated };
}

async function loadPersisted(env: Env): Promise<PersistedState> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const connections = await bankStorageConnectionDirectory(env);
  const [loadedState, activityMetadata] = await Promise.all([
    convex.query(api.dashboard.getState, { serviceToken }),
    convex.query(api.banking.getActivityMetadata, { serviceToken, connections })
  ]).catch((error: unknown) => {
    throw new ApiError(503, "Dashboard storage is temporarily unavailable", { cause: error });
  });
  let stored = loadedState;

  let storedTransactionCategories = stored?.transactionCategories ?? [];
  const changedSystemCategories = initialTransactionCategories.filter((category) => {
    const storedCategory = storedTransactionCategories.find((storedItem) => storedItem.id === category.id);
    return !storedCategory
      || storedCategory.name !== category.name
      || storedCategory.direction !== category.direction
      || storedCategory.system !== category.system;
  });
  if (changedSystemCategories.length > 0) {
    for (const category of changedSystemCategories) {
      const storedCategory = storedTransactionCategories.find((storedItem) => storedItem.id === category.id);
      if (!storedCategory || storedCategory.name === category.name) continue;
      const duplicate = storedTransactionCategories.find(
        (storedItem) => storedItem.id !== category.id && normalizeName(storedItem.name) === normalizeName(category.name)
      );
      if (duplicate) {
        throw new ApiError(409, `The built-in category ${category.name} conflicts with an existing category`);
      }
      let hasMore = false;
      do {
        const result = await convex.mutation(api.banking.renameCategoryBatch, {
          serviceToken,
          fromCategory: storedCategory.name,
          toCategory: category.name,
          limit: bankMutationBatchSize
        });
        hasMore = result.hasMore;
      } while (hasMore);
    }
    await convex
      .mutation(api.dashboard.seedTransactionCategories, { serviceToken })
      .catch((error: unknown) => {
        throw new ApiError(503, "Transaction categories could not be initialized", { cause: error });
      });
    stored = await convex.query(api.dashboard.getState, { serviceToken }).catch((error: unknown) => {
      throw new ApiError(503, "Migrated dashboard storage could not be reloaded", { cause: error });
    });
    storedTransactionCategories = stored?.transactionCategories ?? [];
  }

  const storedCategoryRules = stored?.transactionCategoryRules ?? [];
  const storedWiseStatementImports = stored?.wiseStatementImports ?? [];
  const migratedWiseStatementImports = migrateLegacyWiseStatementImports(storedWiseStatementImports);
  const bankSyncStates = new Map(activityMetadata.syncStates.map((syncState) => [syncState.source, syncState]));
  const bankSyncHealth = new Map(activityMetadata.syncHealth.map((health) => [health.source, health]));
  const state: PersistedState = {
    revision: stored?.updatedAt ?? null,
    providers: mergeProviderDirectory(stored?.providers ?? []),
    invoices: stored?.invoices ?? [],
    expenses: stored ? stored.expenses : [],
    manualReceivables: stored?.manualReceivables ?? [],
    cashFlowSnapshots: stored?.cashFlowSnapshots ?? [],
    teams: mergeTeamDirectory(stored?.teams ?? []),
    transactionCategories: storedTransactionCategories,
    transactionCategoryRules: sanitizeStoredTransactionCategoryRules(storedCategoryRules),
    revenuePartners: mergeRevenuePartnerDirectory(stored?.revenuePartners ?? []),
    wiseCardHolderTeamAssignments: mergeWiseCardHolderTeamAssignments(stored?.wiseCardHolderTeamAssignments ?? []),
    pendingBankTransactions: [],
    wiseStatementImports: migratedWiseStatementImports,
    revenueRuns: stored?.revenueRuns ?? [],
    revenueAccruals: stored?.revenueAccruals ?? [],
    paymentAllocations: stored?.paymentAllocations ?? [],
    holdings: stored?.holdings ?? [],
    fxRates: stored?.fxRates ?? [],
    fxTrackedAssets: stored?.fxTrackedAssets ?? [],
    automationRuns: stored?.automationRuns ?? [],
    profitDistributionAdjustments: stored?.profitDistributionAdjustments ?? [],
    profitDistributionCache: undefined,
    meritTaxes: stored?.meritTaxes ?? [],
    aiSettings: stored?.aiSettings ?? { ...defaultAiSettings },
    bankAccounts: activityMetadata.accounts,
    bankSyncStates: Object.fromEntries(bankSyncStates) as Partial<Record<BankTransactionSource, BankSyncState>>,
    bankSyncHealth: Object.fromEntries(bankSyncHealth) as Partial<Record<BankTransactionSource, BankSyncHealth>>,
    bankTransactionBaseline: new Map(),
    dirtyBankTransactionIds: new Set()
  };
  if (
    JSON.stringify(state.transactionCategoryRules) !== JSON.stringify(storedCategoryRules)
    || JSON.stringify(migratedWiseStatementImports) !== JSON.stringify(storedWiseStatementImports)
    || stored?.profitDistributionCache !== undefined
  ) {
    await savePersisted(env, state);
  }
  return state;
}

async function saveBankTransactionUpdates(
  env: Env,
  state: PersistedState,
  classificationBases?: ReadonlyMap<string, string>
): Promise<void> {
  const changed = state.pendingBankTransactions.filter(
    (transaction): transaction is Transaction & { source: BankTransactionSource } =>
      isBankSource(transaction.source)
      && state.dirtyBankTransactionIds.has(transaction.id)
      && state.bankTransactionBaseline.get(transaction.id) !== JSON.stringify(transaction)
  );
  for (let index = 0; index < changed.length; index += bankMutationBatchSize) {
    const transactions = changed.slice(index, index + bankMutationBatchSize);
    await getConvexClient(env).mutation(api.banking.saveTransactionUpdates, {
      serviceToken: getConvexServiceToken(env),
      transactions: transactions.map((transaction) => ({
        id: transaction.id,
        expectedClassification: classificationBases?.get(transaction.id),
        category: transaction.category,
        merchantName: transaction.merchantName,
        merchantKey: transaction.merchantKey,
        classificationComplete: transaction.classificationComplete,
        categorySource: transaction.categorySource,
        categoryConfidence: transaction.categoryConfidence,
        categoryReason: transaction.categoryReason,
        matchedProviderId: transaction.matchedProviderId,
        companyMatchSource: transaction.companyMatchSource,
        companyConfidence: transaction.companyConfidence,
        companyMatchReason: transaction.companyMatchReason,
        invoiceMatchSource: transaction.invoiceMatchSource,
        invoiceMatchConfidence: transaction.invoiceMatchConfidence,
        invoiceMatchReason: transaction.invoiceMatchReason,
        confidence: transaction.confidence,
        matchReason: transaction.matchReason
      }))
    });
    if (!classificationBases) {
      await getConvexClient(env).mutation(api.banking.applyTeamAssignmentsBatch, {
        serviceToken: getConvexServiceToken(env),
        assignments: transactions.map((transaction) => ({
          transactionId: transaction.id,
          teamId: transaction.teamId ?? null
        }))
      });
      await getConvexClient(env).mutation(api.banking.applyMatchedInvoiceAssignmentsBatch, {
        serviceToken: getConvexServiceToken(env),
        assignments: transactions.map((transaction) => ({
          transactionId: transaction.id,
          matchedInvoiceId: transaction.matchedInvoiceId ?? null,
          invoiceMatchSource: transaction.invoiceMatchSource,
          invoiceMatchConfidence: transaction.invoiceMatchConfidence,
          invoiceMatchReason: transaction.invoiceMatchReason
        }))
      });
    }
    for (const transaction of transactions) {
      state.bankTransactionBaseline.set(transaction.id, JSON.stringify(transaction));
      state.dirtyBankTransactionIds.delete(transaction.id);
    }
  }
}

async function savePersisted(env: Env, state: PersistedState, syncLease?: { key: string; leaseId: string }): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const {
    revision,
    transactionCategories: _transactionCategories,
    pendingBankTransactions: _pendingBankTransactions,
    bankAccounts: _bankAccounts,
    bankSyncStates: _bankSyncStates,
    bankSyncHealth: _bankSyncHealth,
    bankTransactionBaseline: _bankTransactionBaseline,
    dirtyBankTransactionIds: _dirtyBankTransactionIds,
    profitDistributionCache: _profitDistributionCache,
    ...dashboardState
  } = state;
  try {
    const result = await convex.mutation(api.dashboard.saveState, {
      ...dashboardState,
      serviceToken,
      ...(syncLease ? { syncLease } : {}),
      expectedUpdatedAt: revision
    });
    state.revision = result.updatedAt;
    await saveBankTransactionUpdates(env, state);
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({
      event: "dashboard_storage_save_failed",
      payloadBytes: new TextEncoder().encode(JSON.stringify(dashboardState)).length,
      cause
    }));
    if (error instanceof ConvexError && isRecord(error.data) && error.data.code === "STATE_CONFLICT") {
      throw new ApiError(409, "Dashboard data changed while this update was saving. Retry the action.", { cause: error });
    }
    throw new ApiError(503, "Dashboard storage is temporarily unavailable", { cause: error });
  }
}

async function getWiseResetPreview(env: Env): Promise<{ transactions: number; imports: number }> {
  return getConvexClient(env).query(api.dashboard.getWiseResetPreview, {
    serviceToken: getConvexServiceToken(env)
  });
}

async function resetWiseImports(
  env: Env,
  confirmation: string | undefined
): Promise<{ deletedTransactions: number; deletedImports: number; updatedAt: string }> {
  if (confirmation !== "CLEAR_WISE_IMPORT_HISTORY") {
    throw new ApiError(400, "Explicit CLEAR_WISE_IMPORT_HISTORY confirmation is required");
  }
  const dashboardResult = await getConvexClient(env).mutation(api.dashboard.resetWiseImports, {
    serviceToken: getConvexServiceToken(env)
  });
  return {
    deletedTransactions: 0,
    deletedImports: dashboardResult.deletedImports,
    updatedAt: dashboardResult.updatedAt
  };
}

async function reserveIncomeAutomation(env: Env, run: AutomationRun): Promise<boolean> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  try {
    const result = await convex.mutation(api.dashboard.reserveIncomeAutomation, {
      serviceToken,
      run,
      staleBefore: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    });
    return result.reserved;
  } catch (error) {
    throw new ApiError(503, "Dashboard storage is temporarily unavailable", { cause: error });
  }
}

async function reserveInvoiceCreation(env: Env, invoiceId: string, reservedAt: string): Promise<boolean> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  try {
    const result = await convex.mutation(api.dashboard.reserveInvoiceCreation, {
      serviceToken,
      invoiceId,
      reservedAt
    });
    return result.reserved;
  } catch (error) {
    throw new ApiError(503, "Dashboard storage is temporarily unavailable", { cause: error });
  }
}

async function finalizeInvoiceCreation(env: Env, invoice: Invoice): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await convex.mutation(api.dashboard.finalizeInvoiceCreation, { serviceToken, invoice });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw new ApiError(503, "Dashboard storage is temporarily unavailable", { cause: lastError });
}

function runtimeAiSettings(env: Env, settings?: PersistedAiSettings): StoredAiSettings {
  return {
    ...(settings ?? defaultAiSettings),
    openRouterApiKey: env.OPENROUTER_API_KEY?.trim() || undefined
  };
}

function requiredRevenueEnvNames(revenuePartners: RevenuePartner[], source: RevenuePartner["source"]): string[] {
  const names = new Set<string>();
  for (const partner of revenuePartners.filter((item) => item.enabled && item.source === source)) {
    if (partner.source === "tune") {
      names.add(partner.networkIdEnv);
      names.add(partner.apiKeyEnv);
    } else {
      names.add(partner.reportKeyEnv);
      names.add(partner.clientIdEnv);
      names.add(partner.clientSecretEnv);
    }
  }
  return [...names].filter(Boolean).sort();
}

function integrationStatus(
  env: Env,
  wiseActivity?: WiseActivityResult,
  revenuePartners: RevenuePartner[] = [],
  meritIssue?: string,
  bankIssues: Partial<Record<BankTransactionSource, string>> = {},
  fxRates: FxRate[] = [],
  missingFxAssets: string[] = [],
  staleFxAssets: string[] = []
): IntegrationStatus[] {
  const wiseNeeds = ["WISE_API_TOKEN", "WISE_PROFILE_IDS", "ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_REFRESH_TOKEN"].filter((name) => !env[name as keyof Env]);
  const wiseBalanceIssue = wiseNeeds.length === 0 ? bankIssues.wise ?? wiseActivity?.balanceIssue : undefined;

  const flexNeeds = ["FLEX_API_KEY", "FLEX_ORGANIZATION_ID"].filter(name => !env[name as keyof Env]);
  const mercuryNeeds = [...mercuryTokenNames, "MERCURY_CONNECTION_ID"].filter((name) => !env[name as keyof Env]);
  const revolutNeeds = [
    "REVOLUT_CLIENT_ID",
    "REVOLUT_ISSUER",
    "REVOLUT_PRIVATE_KEY_PEM",
    "REVOLUT_REFRESH_TOKEN"
  ].filter((name) => !env[name as keyof Env]);
  const slashNeeds = ["SLASH_API_KEY", "SLASH_LEGAL_ENTITY_ID", "SLASH_BASE_URL"].filter((name) => !env[name as keyof Env]);
  const amexNeeds = [
    "AMEX_TOKEN_URL",
    "AMEX_API_BASE_URL",
    "AMEX_CLIENT_ID",
    "AMEX_CLIENT_SECRET",
    "AMEX_REFRESH_TOKEN",
    "AMEX_ACCOUNT_IDS",
    "AMEX_ACCOUNT_PATH_TEMPLATE",
    "AMEX_TRANSACTIONS_PATH_TEMPLATE",
    "AMEX_TRANSACTIONS_ITEMS_PATH",
    "AMEX_TRANSACTIONS_NEXT_CURSOR_PATH",
    "AMEX_TRANSACTIONS_CURSOR_PARAM",
    "AMEX_TRANSACTIONS_PAGE_SIZE_PARAM",
    "AMEX_TRANSACTIONS_PAGE_SIZE"
  ].filter((name) => !env[name as keyof Env]);

  const meritNeeds = ["MERIT_API_ID", "MERIT_API_KEY"].filter((name) => !env[name as keyof Env]);
  const meritWriteEnabled = meritWritesEnabled(env) && meritNeeds.length === 0;
  const enabledTunePartners = revenuePartners.filter((partner) => partner.enabled && partner.source === "tune");
  const enabledQuinStreetPartners = revenuePartners.filter(
    (partner) => partner.enabled && partner.source === "quinstreet"
  );
  const tuneNeeds = requiredRevenueEnvNames(revenuePartners, "tune").filter((name) => !envString(env, name));
  const quinStreetNeeds = requiredRevenueEnvNames(revenuePartners, "quinstreet").filter(
    (name) => !envString(env, name)
  );

  return [
    {
      id: "wise" as DataSource,
      label: "Wise",
      configured: wiseNeeds.length === 0,
      mode: wiseNeeds.length === 0 && !wiseBalanceIssue ? "live" : "partial",
      message:
        wiseBalanceIssue ??
        (wiseNeeds.length === 0
          ? "Balances refresh every 5 minutes. Transactions sync daily through Zoho."
          : "Configure Wise balance access and Zoho API credentials to sync these accounts."),
      needs: wiseNeeds,
      issue: wiseBalanceIssue
    },
    {
      id: "flex", label: "Flex", configured: flexNeeds.length === 0,
      mode: flexNeeds.length === 0 && !bankIssues.flex ? "live" : "partial",
      message: bankIssues.flex ?? (flexNeeds.length === 0 ? "Saved balances and transactions refresh every five minutes; source corrections are reconciled incrementally." : "Connect Flex read-only API access to synchronize accounts and transactions."),
      needs: flexNeeds, issue: bankIssues.flex
    },
    {
      id: "mercury" as DataSource, label: "Mercury", configured: mercuryNeeds.length === 0,
      mode: mercuryNeeds.length === 0 && !bankIssues.mercury ? "live" : "partial",
      message: bankIssues.mercury ?? (mercuryNeeds.length === 0
        ? "Read-only balances and transactions refresh automatically every 15 minutes or on Sync."
        : "Connect a read-only Mercury API token to load balances and transactions."),
      needs: mercuryNeeds, issue: bankIssues.mercury
    },
    {
      id: "revolut" as DataSource,
      label: "Revolut",
      configured: revolutNeeds.length === 0,
      mode: revolutNeeds.length === 0 && !bankIssues.revolut ? "live" : "partial",
      message:
        bankIssues.revolut ?? (revolutNeeds.length === 0
          ? "Transactions resume from a saved provider checkpoint into indexed storage."
          : "Revolut rows stay empty until the client ID, issuer, certificate private key, and refresh token are configured."),
      needs: revolutNeeds,
      issue: bankIssues.revolut
    },
    {
      id: "slash" as DataSource,
      label: "Slash",
      configured: slashNeeds.length === 0,
      mode: slashNeeds.length === 0 && !bankIssues.slash ? "live" : "partial",
      message:
        bankIssues.slash ?? (slashNeeds.length === 0
          ? "Transactions resume from Slash's native cursor into indexed storage."
          : "Slash rows stay empty until the user-scoped API key, legal entity ID, and API base URL are configured."),
      needs: slashNeeds,
      issue: bankIssues.slash
    },
    {
      id: "amex" as DataSource,
      label: "Amex",
      configured: amexNeeds.length === 0,
      mode: amexNeeds.length === 0 && !bankIssues.amex ? "live" : "partial",
      message:
        bankIssues.amex ?? (amexNeeds.length === 0
          ? "Balances and transactions use the configured Amex cursor contract and resume in bounded pages."
          : "Import Amex PDF or CSV statements from Banks → Amex or send them to Telegram. Live connectivity is not configured."),
      needs: amexNeeds,
      issue: bankIssues.amex
    },
    {
      id: "merit" as DataSource,
      label: "Merit",
      configured: meritNeeds.length === 0,
      mode: meritNeeds.length === 0 && !meritIssue ? "live" : "partial",
      message:
        meritNeeds.length === 0
          ? meritIssue ??
            (meritWriteEnabled
              ? "Merit invoice reads are connected. Explicitly confirmed invoice sending is enabled."
              : "Merit invoice reads are connected. Invoice sending is disabled by the deployment safety switch.")
          : "Add the Merit API ID and API key to enable read-only invoice sync.",
      needs: meritNeeds,
      issue: meritNeeds.length === 0 ? meritIssue : undefined,
      writeEnabled: meritWriteEnabled
    },
    {
      id: "tune" as DataSource,
      label: "TUNE revenue",
      configured: enabledTunePartners.length > 0 && tuneNeeds.length === 0,
      mode: enabledTunePartners.length > 0 && tuneNeeds.length === 0 ? "live" : "partial",
      message:
        enabledTunePartners.length === 0
          ? "Enable at least one owner revenue stream before pulling TUNE/HasOffers revenue."
          : tuneNeeds.length === 0
            ? "Ready to pull owner-attributed partner revenue from TUNE/HasOffers. Invoice creation is a separate explicit action."
            : "Partner revenue stays empty until each enabled stream has its TUNE network ID and API key configured.",
      needs: tuneNeeds
    },
    {
      id: "quinstreet" as DataSource,
      label: "QuinStreet revenue",
      configured: enabledQuinStreetPartners.length > 0 && quinStreetNeeds.length === 0,
      mode: enabledQuinStreetPartners.length > 0 && quinStreetNeeds.length === 0 ? "live" : "partial",
      message:
        enabledQuinStreetPartners.length === 0
          ? "Add and enable a QuinStreet QMP revenue rule before pulling a saved report."
          : quinStreetNeeds.length === 0
            ? "Ready to pull saved QuinStreet QMP reports. Invoice creation remains a separate explicit action."
            : "QuinStreet revenue stays empty until the QMP client credentials and saved report key are configured.",
      needs: quinStreetNeeds
    },
    {
      id: "coinbase",
      label: "Coinbase rates",
      configured: true,
      mode: missingFxAssets.length === 0 && staleFxAssets.length === 0 ? "live" : "partial",
      message:
        missingFxAssets.length > 0
          ? `USD totals exclude assets without a Coinbase quote: ${missingFxAssets.join(", ")}.`
          : staleFxAssets.length > 0
          ? `Using last-known approximate rates for: ${staleFxAssets.join(", ")}.`
          : fxRates.length > 0
          ? `Approximate USD rates were refreshed at ${fxRates.reduce((oldest, rate) => rate.asOf < oldest ? rate.asOf : oldest, fxRates[0].asOf)}.`
          : "All liquid balances are already in USD, so no conversion quote is required.",
      needs: []
    }
  ];
}

function wiseImportId(payload: ImportWiseStatementPayload): string {
  return `wise-import-${payload.balanceId}-${payload.currency}-${payload.periodStart}-${payload.periodEnd}`;
}

async function importWiseStatement(env: Env, payload: ImportWiseStatementPayload): Promise<ImportWiseStatementResult> {
  const state = await loadPersisted(env);
  rejectZohoWiseCsvOverlap(payload);
  validateWiseStatementImportPayload(payload, state.wiseStatementImports);
  const importedTransactions = normalizeImportedWiseTransactions(payload);
  const stored = await upsertLedgerTransactions(env, "wise", importedTransactions);
  const publicImportedTransactions = importedTransactions.map((transaction) => {
    const { providerLegacyId: _providerLegacyId, ...publicTransaction } = transaction;
    return publicTransaction;
  });
  const summary: ImportWiseStatementSummary = {
    processedTransactions: importedTransactions.length,
    newTransactions: stored.inserted,
    duplicateTransactions: stored.updated
  };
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

  state.wiseStatementImports = migrateLegacyWiseStatementImports([
    importRecord,
    ...state.wiseStatementImports.filter((item) => item.id !== importRecord.id)
  ]);
  await savePersisted(env, state);
  await runInvoicePaymentMatching(env, false);
  await autoCategorizeBankTransactions(env, publicImportedTransactions);
  await rebuildProfitDistributionCache(env);
  return {
    dashboard: await getSnapshot(env),
    summary
  };
}

async function bankSyncState(
  env: Env,
  source: BankTransactionSource,
  connectionKey: string
): Promise<BankSyncState | null> {
  const state = await getConvexClient(env).query(api.banking.getSyncState, {
    serviceToken: getConvexServiceToken(env),
    source,
    connectionKey
  });
  if (!state) return null;
  return { ...state, source };
}

async function bankSyncCheckpoint(
  env: Env,
  source: BankTransactionSource,
  connectionKey: string,
  laneKey: string
): Promise<StoredBankSyncCheckpoint | null> {
  return getConvexClient(env).query(api.bankSync.getCheckpoint, {
    serviceToken: getConvexServiceToken(env),
    source,
    connectionKey,
    laneKey
  });
}

export function incrementalBankDateRange(
  state: BankSyncState | null,
  now = Date.now()
): SlashTransactionDateRange {
  const current = defaultBankDateRange(now);
  const latestCoveredDate = state?.coveredRanges.reduce<string | null>(
    (latest, range) => latest === null || range.toDate > latest ? range.toDate : latest,
    null
  );
  if (!latestCoveredDate) return current;
  const boundedLatestCoveredDate = latestCoveredDate > current.toDate ? current.toDate : latestCoveredDate;
  return {
    fromDate: isoDateShift(boundedLatestCoveredDate, 1 - bankSyncOverlapDays),
    toDate: current.toDate
  };
}

async function persistBankAccountSnapshot(
  env: Env,
  source: BankTransactionSource,
  accounts: AccountBalance[],
  lease: BankSyncLease
): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const syncedAt = new Date().toISOString();
  await lease.renew();
  await convex.mutation(api.banking.upsertSyncedActivityBatch, {
    serviceToken,
    source,
    replaceAccounts: true,
    accounts: accounts.map((account) => ({ ...account, source })),
    transactions: [],
    syncedAt,
    connectionKey: lease.connectionKey,
    leaseToken: lease.token,
    leaseFence: lease.fence
  });
}

async function registerDiscoveredBankAccountSet(
  env: Env,
  source: BankTransactionSource,
  laneKey: string,
  currentCheckpoint: StoredBankSyncCheckpoint | null,
  accounts: AccountBalance[],
  lease: BankSyncLease
): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const accountIds = [...new Set(accounts.map((account) => account.id))].sort();
  await lease.renew();
  await convex.mutation(api.bankSync.registerAccountSet, {
    serviceToken,
    source,
    connectionKey: lease.connectionKey,
    accountIds,
    leaseToken: lease.token,
    leaseFence: lease.fence
  });
  if (
    currentCheckpoint
    && JSON.stringify([...currentCheckpoint.accountIds].sort()) !== JSON.stringify(accountIds)
  ) {
    await lease.renew();
    await convex.mutation(api.bankSync.clearCheckpoint, {
      serviceToken,
      source,
      connectionKey: lease.connectionKey,
      laneKey,
      expectedCheckpoint: currentCheckpoint.checkpoint,
      leaseToken: lease.token,
      leaseFence: lease.fence
    });
    throw new Error(`${source} account set changed; the frozen sync lane will restart`);
  }
}

async function persistCheckpointedBankSync(
  env: Env,
  source: BankTransactionSource,
  range: SlashTransactionDateRange,
  laneKey: string,
  currentCheckpoint: string | null,
  checkpointAccountIds: readonly string[] | null,
  lease: BankSyncLease,
  result: {
    accounts: AccountBalance[];
    nextCheckpoint: string | null;
    complete: boolean;
    pagesFetched: number;
    providerTransactionsRead: number;
  }
): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const accountIds = [...new Set(result.accounts.map((account) => account.id))].sort();
  if (
    checkpointAccountIds
    && JSON.stringify([...checkpointAccountIds].sort()) !== JSON.stringify(accountIds)
  ) {
    await lease.renew();
    await convex.mutation(api.bankSync.clearCheckpoint, {
      serviceToken,
      source,
      connectionKey: lease.connectionKey,
      laneKey,
      expectedCheckpoint: currentCheckpoint,
      leaseToken: lease.token,
      leaseFence: lease.fence
    });
    throw new Error(`${source} account set changed during a paginated sync; the frozen range will restart`);
  }
  await persistBankAccountSnapshot(env, source, result.accounts, lease);
  if (!result.complete) {
    if (!result.nextCheckpoint) throw new Error(`${source} sync stopped without a resume checkpoint`);
    await lease.renew();
    await convex.mutation(api.bankSync.saveCheckpoint, {
      serviceToken,
      source,
      connectionKey: lease.connectionKey,
      laneKey,
      accountIds,
      fromDate: range.fromDate,
      toDate: range.toDate,
      checkpoint: result.nextCheckpoint,
      expectedCheckpoint: currentCheckpoint,
      leaseToken: lease.token,
      leaseFence: lease.fence
    });
    console.log(JSON.stringify({
      event: "bank_sync_checkpoint_saved",
      source,
      pagesFetched: result.pagesFetched,
      providerTransactionsRead: result.providerTransactionsRead
    }));
    return;
  }

  const syncedAt = new Date().toISOString();
  await lease.renew();
  await convex.mutation(api.banking.completeSync, {
    serviceToken,
    source,
    fromDate: range.fromDate,
    toDate: range.toDate,
    syncedAt,
    accountIds,
    connectionKey: lease.connectionKey,
    leaseToken: lease.token,
    leaseFence: lease.fence
  });
  await lease.renew();
  await convex.mutation(api.bankSync.clearCheckpoint, {
    serviceToken,
    source,
    connectionKey: lease.connectionKey,
    laneKey,
    expectedCheckpoint: currentCheckpoint,
    leaseToken: lease.token,
    leaseFence: lease.fence
  });
  console.log(JSON.stringify({
    event: "bank_sync_completed",
    source,
    fromDate: range.fromDate,
    toDate: range.toDate,
    pagesFetched: result.pagesFetched,
    providerTransactionsRead: result.providerTransactionsRead
  }));
}

async function withBankSyncLease(
  env: Env,
  source: BankTransactionSource,
  connectionKey: string,
  run: (lease: BankSyncLease) => Promise<void | boolean>
): Promise<boolean> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const token = crypto.randomUUID();
  const claim = await convex.mutation(api.bankSync.claimLease, {
    serviceToken,
    source,
    connectionKey,
    token,
    leaseMs: 10 * 60_000
  });
  if (!claim.claimed || claim.fence === null) {
    console.log(JSON.stringify({ event: "bank_sync_skipped", source, reason: "active_lease" }));
    return false;
  }
  const fence = claim.fence;
  const lease: BankSyncLease = {
    token,
    fence,
    connectionKey,
    renew: async () => {
      await convex.mutation(api.bankSync.renewLease, {
        serviceToken,
        source,
        connectionKey,
        token,
        fence,
        leaseMs: 10 * 60_000
      });
    }
  };
  try {
    await convex.mutation(api.bankSync.recordSyncStarted, {
      serviceToken,
      source,
      connectionKey,
      leaseToken: token,
      leaseFence: fence
    });
    try {
      const completedRequestedWork = await run(lease);
      await convex.mutation(api.bankSync.recordSyncFinished, {
        serviceToken,
        source,
        connectionKey,
        leaseToken: token,
        leaseFence: fence,
        success: true
      });
      return completedRequestedWork !== false;
    } catch (error) {
      try {
        await convex.mutation(api.bankSync.recordSyncFinished, {
          serviceToken,
          source,
          connectionKey,
          leaseToken: token,
          leaseFence: fence,
          success: false,
          error: (error instanceof Error ? error.message : String(error)).slice(0, 2_048)
        });
      } catch (healthError) {
        console.error(JSON.stringify({
          event: "bank_sync_health_write_failed",
          source,
          error: healthError instanceof Error ? healthError.message : String(healthError)
        }));
      }
      throw error;
    }
  } finally {
    try {
      await convex.mutation(api.bankSync.releaseLease, {
        serviceToken,
        source,
        connectionKey,
        token,
        fence
      });
    } catch (error) {
      console.error(JSON.stringify({
        event: "bank_sync_lease_release_failed",
        source,
        error: error instanceof Error ? error.message : String(error)
      }));
    }
  }
}

async function syncRevolutActivity(
  env: Env,
  requestedRange?: SlashTransactionDateRange,
  laneKey = "live",
  pageBudget = 10
): Promise<boolean> {
  const connectionKey = await requireBankConnectionKey(env, "revolut");
  return withBankSyncLease(env, "revolut", connectionKey, async (lease) => {
    const storedCheckpoint = await bankSyncCheckpoint(env, "revolut", connectionKey, laneKey);
    if (
      storedCheckpoint
      && requestedRange
      && (storedCheckpoint.fromDate !== requestedRange.fromDate || storedCheckpoint.toDate !== requestedRange.toDate)
    ) return false;
    const range = storedCheckpoint
      ?? requestedRange
      ?? incrementalBankDateRange(await bankSyncState(env, "revolut", connectionKey));
    const activity = await fetchRevolutActivityBatch({
      environment: env.REVOLUT_ENVIRONMENT,
      clientId: env.REVOLUT_CLIENT_ID,
      issuer: env.REVOLUT_ISSUER,
      privateKeyPem: env.REVOLUT_PRIVATE_KEY_PEM,
      refreshToken: env.REVOLUT_REFRESH_TOKEN,
      ...(storedCheckpoint ? { checkpoint: storedCheckpoint.checkpoint } : { dateRange: range }),
      pageBudget,
      collectTransactions: false,
      onAccountsDiscovered: async (accounts) => {
        await registerDiscoveredBankAccountSet(
          env,
          "revolut",
          laneKey,
          storedCheckpoint,
          accounts,
          lease
        );
      },
      onTransactionPage: async (transactions) => {
        await upsertSyncedLedgerTransactions(env, "revolut", transactions, lease);
      }
    });
    await persistCheckpointedBankSync(
      env,
      "revolut",
      range,
      laneKey,
      storedCheckpoint?.checkpoint ?? null,
      storedCheckpoint?.accountIds ?? null,
      lease,
      activity
    );
    return activity.complete;
  });
}

export function flexNotificationRecipient(env: Pick<Env, "FLEX_CARD_ALERT_RECIPIENTS" | "FLEX_BALANCE_ALERT_RECIPIENTS" | "TELEGRAM_AUTH_USERS_JSON">, recipient: string) {
  const configured = [...parseTelegramCommandUsers(env.FLEX_CARD_ALERT_RECIPIENTS, "FLEX_CARD_ALERT_RECIPIENTS"), ...parseTelegramCommandUsers(env.FLEX_BALANCE_ALERT_RECIPIENTS, "FLEX_BALANCE_ALERT_RECIPIENTS")];
  const normalized = normalizeFinanceUsername(recipient);
  const user = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON)?.find(candidate => candidate.normalizedUsername === normalized);
  if (!user || !configured.some(name => normalizeFinanceUsername(name) === normalized)) throw new Error("Flex notification recipient is not authorized");
  return user;
}

async function syncFlexActivity(env: Env, requestedRange?: SlashTransactionDateRange, laneKey = "live", pageBudget = 5): Promise<boolean> {
  const connectionKey = await requireBankConnectionKey(env, "flex");
  return withBankSyncLease(env, "flex", connectionKey, async lease => {
    const convex = getConvexClient(env);
    const serviceToken = getConvexServiceToken(env);
    const credential = { serviceToken, connectionKey, leaseToken: lease.token, leaseFence: lease.fence };
    const control = await convex.mutation(api.flexSync.update, credential);
    const notificationsEnabled = env.FLEX_NOTIFICATIONS_ENABLED === "true";
    // Delivery also holds the provider lease, so ordinary refreshes cannot send concurrently.
    const deliverNotifications = async () => {
      if (!notificationsEnabled) return;
      for (const job of await convex.query(api.flexSync.pending, { serviceToken, connectionKey })) {
        try {
          const user = flexNotificationRecipient(env, job.recipient);
          await sendTelegramMessage(env, user.chatId, job.message);
          await convex.mutation(api.flexSync.deliveryResult, { ...credential, id: job.id, success: true });
        } catch {
          console.error(JSON.stringify({ event: "flex_notification_delivery_failed" }));
          await convex.mutation(api.flexSync.deliveryResult, { ...credential, id: job.id, success: false });
        }
      }
    };
    await deliverNotifications();
    if (control.retryAt > Date.now()) throw new FlexRateLimitError(control.retryAt);
    const storedCheckpoint = await bankSyncCheckpoint(env, "flex", connectionKey, laneKey);
    const state = await bankSyncState(env, "flex", connectionKey);
    if (!requestedRange && !storedCheckpoint && state && Date.now() - Date.parse(state.lastSyncedAt) < flexRefreshMs) return true;
    if (requestedRange && storedCheckpoint && (requestedRange.fromDate !== storedCheckpoint.fromDate || requestedRange.toDate !== storedCheckpoint.toDate)) return false;
    const range = storedCheckpoint ?? requestedRange ?? (state ? incrementalBankDateRange(state) : undefined);
    try {
      const result = await fetchFlexActivityBatch({
        apiKey: env.FLEX_API_KEY!, organizationId: env.FLEX_ORGANIZATION_ID!, pageBudget,
        ...(storedCheckpoint ? { checkpoint: storedCheckpoint.checkpoint } : { dateRange: range,
          ...(!requestedRange && control.modifiedThrough ? { modifiedAfter: new Date(Date.parse(control.modifiedThrough) - 5 * 60_000).toISOString() } : {}) }),
        onAccountsDiscovered: accounts => registerDiscoveredBankAccountSet(env, "flex", laneKey, storedCheckpoint, accounts, lease),
        onTransactionPage: async transactions => {
          await upsertSyncedLedgerTransactions(env, "flex", transactions, lease);
          if (notificationsEnabled) await convex.mutation(api.flexSync.observe, { ...credential,
            observations: flexCardObservations(transactions, control.activatedAt, parseTelegramCommandUsers(env.FLEX_CARD_ALERT_RECIPIENTS, "FLEX_CARD_ALERT_RECIPIENTS")) });
        }
      });
      await persistCheckpointedBankSync(env, "flex", result.dateRange, laneKey, storedCheckpoint?.checkpoint ?? null, storedCheckpoint?.accountIds ?? null, lease, result);
      if (result.complete && !requestedRange) await convex.mutation(api.flexSync.update, { ...credential, modifiedThrough: result.modifiedThrough, retryAt: 0 });
      if (notificationsEnabled) await convex.mutation(api.flexSync.observe, { ...credential, observations: flexBalanceObservations(result.accounts,
        Number(env.FLEX_BALANCE_ALERT_THRESHOLD_USD), parseTelegramCommandUsers(env.FLEX_BALANCE_ALERT_RECIPIENTS, "FLEX_BALANCE_ALERT_RECIPIENTS")) });
      await deliverNotifications();
      return result.complete;
    } catch (error) {
      if (error instanceof FlexRateLimitError) await convex.mutation(api.flexSync.update, { ...credential, retryAt: error.retryAt });
      throw error;
    }
  });
}

async function syncMercuryActivity(
  env: Env,
  requestedRange?: SlashTransactionDateRange,
  laneKey = "live",
  pageBudget = 10
): Promise<boolean> {
  laneKey = `${laneKey}:mercury-entities-v1`;
  const connectionKey = await requireBankConnectionKey(env, "mercury");
  return withBankSyncLease(env, "mercury", connectionKey, async (lease) => {
    const storedCheckpoint = await bankSyncCheckpoint(env, "mercury", connectionKey, laneKey);
    if (
      storedCheckpoint
      && requestedRange
      && (storedCheckpoint.fromDate !== requestedRange.fromDate || storedCheckpoint.toDate !== requestedRange.toDate)
    ) return false;
    const range = storedCheckpoint
      ?? requestedRange
      ?? await bankSyncState(env, "mercury", connectionKey).then(state => state ? incrementalBankDateRange(state) : undefined);
    const activity = await fetchMercuryEntitiesActivityBatch({
      connections: mercuryConnections(env),
      ...(storedCheckpoint ? { checkpoint: storedCheckpoint.checkpoint } : { dateRange: range }),
      pageBudget,
      collectTransactions: false,
      onAccountsDiscovered: async (accounts) => {
        await registerDiscoveredBankAccountSet(
          env,
          "mercury",
          laneKey,
          storedCheckpoint,
          accounts,
          lease
        );
      },
      onTransactionPage: async (transactions) => {
        await upsertSyncedLedgerTransactions(env, "mercury", transactions, lease);
      }
    });
    await persistCheckpointedBankSync(
      env,
      "mercury",
      range ?? activity.dateRange,
      laneKey,
      storedCheckpoint?.checkpoint ?? null,
      storedCheckpoint?.accountIds ?? null,
      lease,
      activity
    );
    await getConvexClient(env).mutation(api.banking.assignMercuryEntities, {
      serviceToken: getConvexServiceToken(env), connectionKey,
      accounts: activity.accounts.map(account => ({ id: account.id, entity: account.mercuryEntity! }))
    });
    return activity.complete;
  });
}

async function syncSlashActivity(
  env: Env,
  requestedRange?: SlashTransactionDateRange,
  laneKey = "live",
  pageBudget = 10
): Promise<boolean> {
  laneKey = `${laneKey}:slash-entities-v1`;
  const connectionKey = await requireBankConnectionKey(env, "slash");
  return withBankSyncLease(env, "slash", connectionKey, async (lease) => {
    const storedCheckpoint = await bankSyncCheckpoint(env, "slash", connectionKey, laneKey);
    if (
      storedCheckpoint
      && requestedRange
      && (storedCheckpoint.fromDate !== requestedRange.fromDate || storedCheckpoint.toDate !== requestedRange.toDate)
    ) return false;
    const range = storedCheckpoint
      ?? requestedRange
      ?? incrementalBankDateRange(await bankSyncState(env, "slash", connectionKey));
    const activity = await fetchSlashEntitiesActivityBatch({
      accountOwnership: slashAccountOwnership,
      baseUrl: env.SLASH_BASE_URL,
      apiKey: env.SLASH_API_KEY,
      legalEntityId: env.SLASH_LEGAL_ENTITY_ID,
      ...(storedCheckpoint ? { checkpoint: storedCheckpoint.checkpoint } : { dateRange: range }),
      pageBudget,
      collectTransactions: false,
      onAccountsDiscovered: async (accounts) => {
        await registerDiscoveredBankAccountSet(
          env,
          "slash",
          laneKey,
          storedCheckpoint,
          accounts,
          lease
        );
      },
      onTransactionPage: async (transactions) => {
        await upsertSyncedLedgerTransactions(env, "slash", transactions, lease);
      }
    });
    await persistCheckpointedBankSync(
      env,
      "slash",
      range,
      laneKey,
      storedCheckpoint?.checkpoint ?? null,
      storedCheckpoint?.accountIds ?? null,
      lease,
      activity
    );
    await getConvexClient(env).mutation(api.banking.assignSlashEntities, {
      serviceToken: getConvexServiceToken(env), connectionKey,
      accounts: activity.accounts.map(account => ({ id: account.id, entity: account.slashEntity! }))
    });
    return activity.complete;
  });
}

export async function syncWiseActivity(
  env: Env,
  requestedRange?: SlashTransactionDateRange
): Promise<boolean> {
  if (requestedRange && requestedRange.fromDate < zohoWiseStartDate) {
    throw new Error(`Wise API coverage begins ${zohoWiseStartDate}; earlier CSV history is preserved`);
  }
  const connectionKey = await requireBankConnectionKey(env, "wise");
  return withBankSyncLease(env, "wise", connectionKey, async (lease) => {
    const balances = await fetchWiseBalancesForAccessibleBusinesses({
      baseUrl: wiseBaseUrl(env), token: env.WISE_API_TOKEN,
      profileIds: parseWiseProfileIds(env.WISE_PROFILE_IDS)
    });
    await persistBankAccountSnapshot(env, "wise", balances.accounts, lease);
    const state = await bankSyncState(env, "wise", connectionKey);
    if (!requestedRange && state && Date.now() - Date.parse(state.lastSyncedAt) < 24 * 3600_000) return true;
    // Fetch and validate every page before touching the ledger. Always revisit
    // the cutover window so late-posted rows are picked up without duplicates.
    const activity = await fetchZohoWiseActivity(env);
    for (const accountId of activity.accountIds) {
      if (!balances.accounts.some((account) => account.id === accountId)) {
        throw new Error(`Zoho account mapping ${accountId} is absent from Wise`);
      }
    }
    if (balances.accounts.some((account) => !activity.accountIds.includes(account.id))) {
      throw new Error("A Wise balance is not connected to Zoho; connect and map every balance before syncing transactions");
    }
    await registerDiscoveredBankAccountSet(env, "wise", "live", null, balances.accounts, lease);
    const counts = await upsertSyncedLedgerTransactions(env, "wise", activity.transactions, lease);
    if (activity.throughDate >= zohoWiseStartDate) {
      await lease.renew();
      await getConvexClient(env).mutation(api.banking.completeSync, {
        serviceToken: getConvexServiceToken(env), source: "wise", connectionKey,
        fromDate: zohoWiseStartDate, toDate: activity.throughDate,
        syncedAt: new Date().toISOString(), accountIds: activity.accountIds,
        leaseToken: lease.token, leaseFence: lease.fence
      });
    }
    console.log(JSON.stringify({ event: "zoho_wise_sync_completed", ...counts,
      statements: activity.transactions.length, pages: activity.pagesFetched,
      coveredThrough: activity.throughDate }));
    return !requestedRange || requestedRange.toDate <= activity.throughDate;
  });
}

async function syncAmexActivity(
  env: Env,
  requestedRange?: SlashTransactionDateRange,
  laneKey = "live",
  pageBudget = 10
): Promise<boolean> {
  const connectionKey = await requireBankConnectionKey(env, "amex");
  return withBankSyncLease(env, "amex", connectionKey, async (lease) => {
    const storedCheckpoint = await bankSyncCheckpoint(env, "amex", connectionKey, laneKey);
    if (
      storedCheckpoint
      && requestedRange
      && (storedCheckpoint.fromDate !== requestedRange.fromDate || storedCheckpoint.toDate !== requestedRange.toDate)
    ) return false;
    const range = storedCheckpoint
      ?? requestedRange
      ?? incrementalBankDateRange(await bankSyncState(env, "amex", connectionKey));
    let activity: Awaited<ReturnType<typeof fetchAmexActivityBatch>>;
    try {
      activity = await fetchAmexActivityBatch(env, {
        ...(storedCheckpoint ? { checkpoint: storedCheckpoint.checkpoint } : { dateRange: range }),
        pageBudget,
        onAccountsDiscovered: async (accounts) => {
          await registerDiscoveredBankAccountSet(
            env,
            "amex",
            laneKey,
            storedCheckpoint,
            accounts,
            lease
          );
        },
        onTransactionPage: async (transactions) => {
          await upsertSyncedLedgerTransactions(env, "amex", transactions, lease);
        }
      });
    } catch (error) {
      if (storedCheckpoint && /account configuration changed/i.test(
        error instanceof Error ? error.message : String(error)
      )) {
        await lease.renew();
        await getConvexClient(env).mutation(api.bankSync.clearCheckpoint, {
          serviceToken: getConvexServiceToken(env),
          source: "amex",
          connectionKey,
          laneKey,
          expectedCheckpoint: storedCheckpoint.checkpoint,
          leaseToken: lease.token,
          leaseFence: lease.fence
        });
      }
      throw error;
    }
    await persistCheckpointedBankSync(
      env,
      "amex",
      range,
      laneKey,
      storedCheckpoint?.checkpoint ?? null,
      storedCheckpoint?.accountIds ?? null,
      lease,
      activity
    );
    return activity.complete;
  });
}

async function syncLatestBankActivity(
  env: Env,
  options: {
    sources?: ReadonlySet<BankTransactionSource>;
    dateRange?: SlashTransactionDateRange;
  } = {}
): Promise<void> {
  const jobs: Array<{ source: BankTransactionSource; run: Promise<boolean> }> = [];
  const includes = (source: BankTransactionSource) => !options.sources || options.sources.has(source);
  const laneKey = options.dateRange
    ? `range:${options.dateRange.fromDate}:${options.dateRange.toDate}`
    : "live";
  if (includes("flex") && bankSourceConfigured(env, "flex")) jobs.push({ source: "flex", run: syncFlexActivity(env, options.dateRange, laneKey) });
  if (includes("mercury") && bankSourceConfigured(env, "mercury")) {
    jobs.push({ source: "mercury", run: syncMercuryActivity(env, options.dateRange, laneKey) });
  }
  if (includes("wise") && bankSourceConfigured(env, "wise")) {
    jobs.push({ source: "wise", run: syncWiseActivity(env, options.dateRange) });
  }
  if (
    includes("revolut")
    &&
    env.REVOLUT_CLIENT_ID?.trim()
    && env.REVOLUT_ISSUER?.trim()
    && env.REVOLUT_PRIVATE_KEY_PEM?.trim()
    && env.REVOLUT_REFRESH_TOKEN?.trim()
  ) {
    jobs.push({ source: "revolut", run: syncRevolutActivity(env, options.dateRange, laneKey) });
  }
  if (
    includes("slash")
    && env.SLASH_API_KEY?.trim()
    && env.SLASH_LEGAL_ENTITY_ID?.trim()
    && env.SLASH_BASE_URL?.trim()
  ) {
    jobs.push({ source: "slash", run: syncSlashActivity(env, options.dateRange, laneKey) });
  }
  if (
    includes("amex")
    &&
    env.AMEX_TOKEN_URL?.trim()
    && env.AMEX_API_BASE_URL?.trim()
    && env.AMEX_CLIENT_ID?.trim()
    && env.AMEX_CLIENT_SECRET?.trim()
    && env.AMEX_REFRESH_TOKEN?.trim()
    && env.AMEX_ACCOUNT_IDS?.trim()
    && env.AMEX_ACCOUNT_PATH_TEMPLATE?.trim()
    && env.AMEX_TRANSACTIONS_PATH_TEMPLATE?.trim()
    && env.AMEX_TRANSACTIONS_ITEMS_PATH?.trim()
    && env.AMEX_TRANSACTIONS_NEXT_CURSOR_PATH?.trim()
    && env.AMEX_TRANSACTIONS_CURSOR_PARAM?.trim()
    && env.AMEX_TRANSACTIONS_PAGE_SIZE_PARAM?.trim()
    && env.AMEX_TRANSACTIONS_PAGE_SIZE?.trim()
  ) {
    jobs.push({ source: "amex", run: syncAmexActivity(env, options.dateRange, laneKey) });
  }
  const results = await Promise.allSettled(jobs.map((job) => job.run));
  const failures = results.filter((result) => result.status === "rejected");
  for (const [index, result] of results.entries()) {
    if (result.status !== "rejected") continue;
    console.error(JSON.stringify({
      event: "bank_sync_failed",
      source: jobs[index].source,
      error: result.reason instanceof Error ? result.reason.message : String(result.reason)
    }));
  }
  if (failures.length > 0) throw failures[0].reason;
}

async function checkSlashVirtualAccountBalanceAlerts(env: Env): Promise<number> {
  if (env.SLASH_SPEND_NOTIFICATIONS_ENABLED !== "true") return 0;
  if (
    !env.SLASH_API_KEY?.trim()
    || !env.SLASH_LEGAL_ENTITY_ID?.trim()
    || !env.SLASH_BASE_URL?.trim()
  ) return 0;

  const defaults = telegramAlertDefaults(env);
  const state = await loadPersisted(env);
  if (state.bankSyncHealth.slash?.status !== "healthy") return 0;
  const virtualAccounts = await fetchSlashVirtualAccountBalancesForLegalEntity({
    baseUrl: env.SLASH_BASE_URL,
    apiKey: env.SLASH_API_KEY,
    legalEntityId: env.SLASH_LEGAL_ENTITY_ID
  });
  const observedAt = new Date().toISOString();
  const controlState = env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding");
  const settings = await controlState.getTelegramAlertSettings(
    defaults.accountNames,
    defaults.threshold,
    observedAt
  );
  const observations = settings.rules.filter((rule) => !rule.paused).flatMap((rule) =>
    slashVirtualAccountBalanceObservations(virtualAccounts, [rule.accountName], rule.threshold, observedAt)
  );
  const deliveries = await Promise.all(observations.flatMap((observation) => defaults.recipients.map(async (recipient) => {
    const recipientKey = normalizeFinanceUsername(recipient);
    const alertState = env.TELEGRAM_OTP_STATE.getByName(
      `telegram-slash-virtual-account-balance-alert:${observation.accountId}:${recipientKey}`
    );
    const notification = await alertState.prepareSlashVirtualAccountBalanceAlert(
      observation,
      crypto.randomUUID()
    );
    if (!notification) return false;
    await sendSlashVirtualAccountBalanceAlert(env, recipient, notification);
    await alertState.confirmSlashVirtualAccountBalanceAlert(notification.id);
    await controlState.recordTelegramAlertDelivery({
      id: `${notification.id}:${recipientKey}`,
      kind: notification.kind,
      accountName: notification.accountName,
      balance: notification.balance,
      threshold: notification.threshold,
      currency: notification.currency,
      recipient,
      deliveredAt: new Date().toISOString()
    });
    console.log(JSON.stringify({
      event: "slash_virtual_account_balance_alert_sent",
      kind: notification.kind,
      accountId: notification.accountId,
      accountName: notification.accountName,
      balance: notification.balance,
      threshold: notification.threshold,
      currency: notification.currency,
      recipient
    }));
    return true;
  })));
  return deliveries.filter(Boolean).length;
}

function telegramAlertDefaults(env: Env): {
  accountNames: string[];
  threshold: number;
  recipients: string[];
} {
  return {
    accountNames: slashVirtualAccountAlertNames(env.SLASH_VIRTUAL_ACCOUNT_ALERT_NAMES),
    threshold: slashVirtualAccountAlertThreshold(env.SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD),
    recipients: slashVirtualAccountAlertRecipients(env.SLASH_VIRTUAL_ACCOUNT_ALERT_RECIPIENTS)
  };
}

async function slashReportsForEntities(env: Env, build: (options: { baseUrl: string; apiKey: string; legalEntityId: string }) => Promise<string>): Promise<string> {
  const options = { baseUrl: env.SLASH_BASE_URL, apiKey: env.SLASH_API_KEY, legalEntityId: env.SLASH_LEGAL_ENTITY_ID };
  const entities = await fetchSelectedSlashEntities(options);
  const parts: string[] = [];
  for (const entity of entities) parts.push(`${slashEntityLabel(entity.entity)}\n${await build({ ...options, legalEntityId: entity.id })}`);
  return parts.join("\n\n");
}

export async function getTelegramSlashReport(env: Env): Promise<string> {
  const asOf = Date.now();
  return slashReportsForEntities(env, async options => {
    const [accounts, transactions] = await Promise.all([
      fetchSlashVirtualAccountBalancesForLegalEntity(options), fetchSlashDailyCardActivity({ ...options, now: asOf })
    ]);
    return buildTelegramSlashReport({ accounts, transactions, asOf, reserveUsd: Number(env.SLASH_VIRTUAL_ACCOUNT_ALERT_THRESHOLD_USD) });
  });
}

export async function getTelegramSlashCashbackReport(env: Env, asOf = Date.now()): Promise<string> {
  return slashReportsForEntities(env, async options => {
    const activity = await fetchSlashCashbackActivity({ ...options, ...slashPreviousDayReportPeriod(asOf) });
    return buildTelegramSlashCashbackReport({ ...activity, asOf });
  });
}

export async function getTelegramSlashRejectedCardsReport(env: Env, asOf = Date.now()): Promise<string> {
  return slashReportsForEntities(env, async options => {
    const activity = await fetchSlashRejectedCardActivity({ ...options, ...slashPreviousDayReportPeriod(asOf) });
    return buildTelegramSlashRejectedCardsReport({ ...activity, asOf });
  });
}

import {monday as closeMonday,advance as stepDate,beirutDay as localDay,type EventOf} from "../shared/financeClose";
import {cognitiveLines,wagnerLines} from "../shared/fundingClose";
import {coveredWagnerWeek} from "../shared/weeklyReview";
async function archiveSpend(env:Env,time:number,team:"Wagner"|"Cognitive"){
 const local=new Date(time);
 if(localDay(local)===closeMonday(localDay(local)) && Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Beirut",hour:"2-digit",hourCycle:"h23"}).format(local))<7)return;
 const fromDate=stepDate(closeMonday(localDay(local)),-7),toDate=stepDate(fromDate,6);
 const db=getConvexClient(env),serviceToken=getConvexServiceToken(env);
 if(await db.query(api.financeBook.archived,{serviceToken,key:"week:"+team+":"+fromDate}))return;
 let lines:EventOf<"week">["lines"]|null;
 if(team==="Cognitive"){
   const spend=await readMediaSpend(env,fromDate,toDate);
   if(spend.missingDates.length)return;
   const map=await db.query(api.mediaFunding.listSpendAssignments,{serviceToken});
   lines=cognitiveLines(spend,map);
 }else{
   const key=envString(env,"WAGNER_API_KEY");if(!key)return;
   const response=await handleWagnerSpendApi(new URL("https://internal/api/media-spend/wagner?"+new URLSearchParams({fromDate,toDate,groupBy:"agency"})),key,wagnerSpendStore(db,serviceToken));
   if(!response.ok)return;
   const data=await response.json() as import("../shared/wagnerSpend").WagnerSpendResponse;
   if(data.fromDate!==fromDate||data.toDate!==toDate)return;
   if(!wagnerLines(data))return;
   const byDay=await handleWagnerSpendApi(new URL("https://internal/api/media-spend/wagner?"+new URLSearchParams({fromDate,toDate,groupBy:"date"})),key,wagnerSpendStore(db,serviceToken));
   if(!byDay.ok||!coveredWagnerWeek(data,await byDay.json() as typeof data))return;
   lines=wagnerLines(data);
 }
 if(lines)await db.mutation(api.financeBook.snapshot,{serviceToken,item:{kind:"week",team,date:fromDate,lines,note:team+" · through "+toDate}});
}

export async function getTelegramCashReport(env: Env,capture=false): Promise<string> {
  const connections = (await bankStorageConnectionDirectory(env))
    .filter(connection => isActiveBalanceSource(connection.source) && ["revolut", "mercury", "slash", "flex"].includes(connection.source));
  const accounts = await getConvexClient(env).query(api.banking.getCashReportAccounts, {
    serviceToken: getConvexServiceToken(env), connections
  });
  const slashAccounts = savedSlashVirtualBalances(accounts);
  if (connections.some(connection => connection.source === "mercury")) assertSavedMercuryBalances(accounts);
  for (const { source } of connections) {
    if (source !== "revolut" && !accounts.some((account) => account.source === source && account.status === "live")) {
      throw new ApiError(503, `${source} bank balances are unavailable; cash report cannot be totaled`);
    }
  }
  const assets = [
    ...accounts.filter((account) => isCashReportAccount(account) || isCashReportCryptoAccount(account)),
    ...slashAccounts.filter((account) => !account.closedAt)
  ].filter((account) => account.balance !== 0).map((account) => account.currency);
  let rates: FxRate[];
  try {
    rates = await fetchCoinbaseUsdRates(env, assets);
  } catch {
    // Keep native balances visible and explicitly mark USD valuation as unavailable.
    rates = [];
  }
  let snapshot:EventOf<"treasury">|undefined;
  const report=buildTelegramCashReport({ accounts, slashAccounts, rates, includeRevolut: connections.some(connection => connection.source === "revolut"), asOf: new Date().toISOString(),capture:value=>{snapshot=value} });
  if(capture&&snapshot)try{
    await getConvexClient(env).mutation(api.financeBook.snapshot,{serviceToken:getConvexServiceToken(env),item:snapshot});
  }catch{console.error("Could not archive the Monday cash report")}
  return report;
}

async function sendTelegramDigestIfDue(env: Env, scheduledTime: number): Promise<number> {
  const defaults = telegramAlertDefaults(env);
  const scheduled = new Date(scheduledTime);
  const date = scheduled.toISOString().slice(0, 10);
  const time = scheduled.toISOString().slice(11, 16);
  const now = scheduled.toISOString();
  const controlState = env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding");
  const settings = await controlState.getTelegramAlertSettings(
    defaults.accountNames,
    defaults.threshold,
    now
  );
  if (!settings.digestTimeUtc || time < settings.digestTimeUtc) return 0;
  const snapshot = await getSnapshot(env);
  const message = [
    "📊 Finance Dash daily digest",
    telegramDateLabel(date),
    "",
    `Approx. liquid assets: ${telegramUsd(snapshot.approximateUsdTotals.totalUsd)}`,
    `Receivables: ${telegramTotals(snapshot.metrics.totalReceivables)}`,
    `Payables: ${telegramTotals(snapshot.metrics.totalPayables)}`,
    `Open invoices: ${snapshot.invoices.filter((invoice) => invoice.status !== "paid").length}`,
    `Unpaid bills: ${snapshot.expenses.filter((expense) => expense.paymentStatus === "unpaid").length}`,
    `Needs review: ${snapshot.transactionReviewPreview.length}`,
    "",
    `Updated: ${formatTelegramTimestamp(snapshot.asOf)}`
  ].join("\n");
  const users = parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON);
  if (!users) throw new Error("Telegram user mapping was invalid");
  const recipients = parseTelegramCommandUsers(env.TELEGRAM_CASH_REPORT_RECIPIENTS, "TELEGRAM_CASH_REPORT_RECIPIENTS");
  const deliveries = await Promise.all(recipients.map(async (recipientName) => {
    const recipient = users.find((user) =>
      user.normalizedUsername === normalizeFinanceUsername(recipientName)
    );
    if (!recipient) throw new Error(`Telegram digest recipient ${recipientName} is not authorized`);
    const digestState = env.TELEGRAM_OTP_STATE.getByName(
      `telegram-digest:${recipient.normalizedUsername}`
    );
    const notificationId = await digestState.prepareTelegramDigest(date, crypto.randomUUID());
    if (!notificationId) return false;
    await sendTelegramMessage(env, recipient.chatId, message);
    await digestState.confirmTelegramDigest(notificationId);
    return true;
  }));
  return deliveries.filter(Boolean).length;
}

async function syncBankSourceRange(
  env: Env,
  source: BankTransactionSource,
  range: SlashTransactionDateRange,
  laneKey: string
): Promise<boolean> {
  if (source === "wise") return syncWiseActivity(env, range);
  if (source === "flex") return syncFlexActivity(env, range, laneKey, 1);
  if (source === "mercury") return syncMercuryActivity(env, range, laneKey, 1);
  if (source === "revolut") return syncRevolutActivity(env, range, laneKey, 1);
  if (source === "slash") return syncSlashActivity(env, range, laneKey, 1);
  return syncAmexActivity(env, range, laneKey, 1);
}

async function enqueueBankBackfill(
  env: Env,
  source: BankTransactionSource,
  range: SlashTransactionDateRange
): Promise<BankBackfillJob> {
  if (!bankSourceConfigured(env, source)) {
    throw new ApiError(409, `${source} is not configured for transaction sync`);
  }
  if (source === "wise") {
    if (range.toDate < zohoWiseStartDate) throw new ApiError(409, `Wise API coverage starts ${zohoWiseStartDate}; existing CSV history is preserved`);
    range = { ...range, fromDate: range.fromDate < zohoWiseStartDate ? zohoWiseStartDate : range.fromDate };
  }
  const connectionKey = await requireBankConnectionKey(env, source);
  return getConvexClient(env).mutation(api.bankSync.enqueueBackfill, {
    serviceToken: getConvexServiceToken(env),
    source,
    connectionKey,
    fromDate: range.fromDate,
    toDate: range.toDate
  });
}

async function enqueueSlashMetadataRepair(env: Env): Promise<{
  range: SlashTransactionDateRange;
  job: BankBackfillJob;
} | null> {
  if (!bankSourceConfigured(env, "slash")) return null;
  const connectionKey = await requireBankConnectionKey(env, "slash");
  const range = await getConvexClient(env).query(api.banking.getSlashMetadataRepairRange, {
    serviceToken: getConvexServiceToken(env),
    connectionKey
  });
  if (!range) return null;
  return {
    range,
    job: await enqueueBankBackfill(env, "slash", range)
  };
}

async function runBankBackfillJob(env: Env, key: string): Promise<BankBackfillJob | null> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const stored = await convex.query(api.bankSync.getBackfill, { serviceToken, key });
  if (!stored || stored.status === "complete" || stored.status === "failed") return stored;
  const attemptToken = crypto.randomUUID();
  const attempt = await convex.mutation(api.bankSync.startBackfillAttempt, {
    serviceToken,
    key,
    connectionKey: stored.connectionKey,
    expectedUpdatedAt: stored.updatedAt,
    attemptToken
  });
  if (!attempt.started) return attempt.job;
  if (stored.source === "wise") {
    return convex.mutation(api.bankSync.finishBackfillAttempt, {
      serviceToken,
      key,
      connectionKey: stored.connectionKey,
      attemptToken,
      complete: true
    });
  }
  const currentConnectionKey = await bankConnectionKey(env, stored.source);
  if (!bankSourceConfigured(env, stored.source) || currentConnectionKey !== stored.connectionKey) {
    const message = `${stored.source} connection changed while its history job was queued`;
    return convex.mutation(api.bankSync.finishBackfillAttempt, {
      serviceToken,
      key,
      connectionKey: stored.connectionKey,
      attemptToken,
      complete: false,
      error: message,
      terminal: true
    });
  }
  try {
    const ran = await syncBankSourceRange(env, stored.source, {
      fromDate: stored.fromDate,
      toDate: stored.toDate
    }, stored.key);
    if (!ran) {
      return convex.mutation(api.bankSync.finishBackfillAttempt, {
        serviceToken,
        key,
        connectionKey: stored.connectionKey,
        attemptToken,
        complete: false
      });
    }
    const coverage = await convex.query(api.banking.getActivityCoverage, {
      serviceToken,
      connections: [{ source: stored.source, connectionKey: stored.connectionKey }],
      source: stored.source,
      fromDate: stored.fromDate,
      toDate: stored.toDate
    });
    const complete = coverage.length === 1 && coverage[0].missingRanges.length === 0;
    return convex.mutation(api.bankSync.finishBackfillAttempt, {
      serviceToken,
      key,
      connectionKey: stored.connectionKey,
      attemptToken,
      complete
    });
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 2_048);
    await convex.mutation(api.bankSync.finishBackfillAttempt, {
      serviceToken,
      key,
      connectionKey: stored.connectionKey,
      attemptToken,
      complete: false,
      error: message
    });
    throw error;
  }
}

async function processPendingBankBackfills(env: Env): Promise<void> {
  const jobs = await getConvexClient(env).query(api.bankSync.getPendingBackfills, {
    serviceToken: getConvexServiceToken(env),
    limit: 8
  });
  const sourceJobs = new Map<BankTransactionSource, BankBackfillJob>();
  for (const job of jobs) {
    if (!sourceJobs.has(job.source)) sourceJobs.set(job.source, job);
  }
  const results = await Promise.allSettled(
    [...sourceJobs.values()].map((job) => runBankBackfillJob(env, job.key))
  );
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
}

async function reconcilePendingBankTransactions(env: Env): Promise<void> {
  const connections = await bankConnectionDirectory(env);
  const pending = await getConvexClient(env).mutation(api.banking.getPendingReconciliationDates, {
    serviceToken: getConvexServiceToken(env),
    connections
  });
  await Promise.all(pending.flatMap((item) => item.dates.map((date) =>
    enqueueBankBackfill(env, item.source, { fromDate: date, toDate: date })
  )));
  await processPendingBankBackfills(env);
}

export async function syncMeritActivity(env: Env): Promise<void> {
  if (!env.MERIT_API_ID || !env.MERIT_API_KEY) return;
  const serviceToken = getConvexServiceToken(env);
  const leaseId = crypto.randomUUID();
  const lease = await getConvexClient(env).mutation(api.integrationSync.begin, { serviceToken, key: "merit", leaseId });
  if (!lease.acquired) return;
  try {
    const initial = await loadPersisted(env);
    const results = await Promise.allSettled([
      fetchMeritInvoices(env, initial.invoices),
      fetchMeritTaxes(env),
      fetchMeritCustomers(env),
      fetchMeritVendors(env)
    ]);
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw new Error(meritConnectionIssue(failure.reason));
    // Reload after network requests so edits made during the sync are preserved.
    const state = await loadPersisted(env);
    const [invoiceResult, taxResult, customerResult, vendorResult] = results;
    if (customerResult.status === "fulfilled") {
      state.providers = reconcileMeritProviders(state.providers, customerResult.value, "customer");
    }
    if (vendorResult.status === "fulfilled") {
      state.providers = reconcileMeritProviders(state.providers, vendorResult.value, "vendor");
    }
    state.providers = mergeProviderDirectory(state.providers);
    if (invoiceResult.status === "fulfilled") {
      const liveInvoices = linkMeritInvoiceProviders(invoiceResult.value, state.providers);
      state.invoices = assignMeritStyleDraftNumbers(
        mergeInvoices(liveInvoices, state.invoices, true),
        liveInvoices
      );
    }
    if (taxResult.status === "fulfilled") state.meritTaxes = taxResult.value;
    await savePersisted(env, state, { key: "merit", leaseId });

    await getConvexClient(env).mutation(api.integrationSync.finish, { serviceToken, key: "merit", leaseId });
  } catch (error) {
    await getConvexClient(env).mutation(api.integrationSync.finish, { serviceToken, key: "merit", leaseId, error: meritConnectionIssue(error) }).catch(() => undefined);
    throw error;
  }
}

export function missingBankActivityRanges(
  state: BankSyncState | null,
  requested: SlashTransactionDateRange
): SlashTransactionDateRange[] {
  if (!state) {
    return [{ ...requested }];
  }
  let missing = [{ ...requested }];
  for (const covered of state.coveredRanges) {
    missing = missing.flatMap((range) => {
      if (covered.toDate < range.fromDate || covered.fromDate > range.toDate) return [range];
      const parts: SlashTransactionDateRange[] = [];
      if (covered.fromDate > range.fromDate) {
        parts.push({
          fromDate: range.fromDate,
          toDate: isoDateShift(covered.fromDate, -1)
        });
      }
      if (covered.toDate < range.toDate) {
        parts.push({
          fromDate: isoDateShift(covered.toDate, 1),
          toDate: range.toDate
        });
      }
      return parts;
    });
  }
  return missing;
}

async function getSnapshot(
  env: Env,
  options: { refreshFxRates?: boolean } = {}
): Promise<DashboardSnapshot> {
  const bankIssues: Partial<Record<BankTransactionSource, string>> = {};
  const state = await loadPersisted(env);
  const now = Date.now();
  if (bankSourceConfigured(env, "flex") && !state.bankSyncStates.flex) bankIssues.flex = "Initial Flex synchronization is pending; totals are incomplete until coverage is saved.";
  if (state.bankAccounts.some(account => account.source === "flex" && now - Date.parse(account.updatedAt) > 30 * 60_000)) {
    bankIssues.flex ??= "Some Flex balance timestamps are older than 30 minutes. Showing the last values reported by Flex.";
  }
  for (const source of bankSources) {
    const health = state.bankSyncHealth[source];
    if (!health) continue;
    if (health.status === "failed" && health.lastError) {
      bankIssues[source] = `Latest sync failed: ${health.lastError}`;
      continue;
    }
    const lastSuccess = health.lastSuccessAt ? Date.parse(health.lastSuccessAt) : Number.NaN;
    if (health.status === "running" && now - Date.parse(health.lastAttemptAt) > 20 * 60_000) {
      bankIssues[source] = "Bank sync has been running longer than expected.";
    } else if (Number.isFinite(lastSuccess) && now - lastSuccess > 30 * 60_000) {
      bankIssues[source] = `Bank data has not synced successfully since ${health.lastSuccessAt}.`;
    }
  }
  if (env.REVOLUT_CONNECTION_ID) {
    const issues = revolutEntities.map(entity => revolutBalanceIssue(state.bankAccounts, entity, now)).filter(Boolean);
    if (issues.length) bankIssues.revolut = [bankIssues.revolut, ...issues].filter(Boolean).join(" ");
  }
  if (
    env.WISE_API_TOKEN
    && env.WISE_PROFILE_IDS
    && !hasSavedWiseBalanceAccounts(state.bankAccounts)
  ) {
    bankIssues.wise ??= "No saved Wise balances yet. The next automatic refresh will populate them.";
  }
  if (
    env.REVOLUT_CLIENT_ID
    && env.REVOLUT_ISSUER
    && env.REVOLUT_PRIVATE_KEY_PEM
    && env.REVOLUT_REFRESH_TOKEN
    && !state.bankSyncStates.revolut
  ) {
    bankIssues.revolut ??= "No saved Revolut activity yet. The next automatic refresh will create the initial 45-day cache.";
  }
  if (
    env.SLASH_API_KEY
    && env.SLASH_LEGAL_ENTITY_ID
    && env.SLASH_BASE_URL
    && !state.bankSyncStates.slash
  ) {
    bankIssues.slash ??= "No saved Slash activity yet. The next automatic refresh will create the initial 45-day cache.";
  }
  if (
    env.AMEX_CLIENT_ID
    && env.AMEX_CLIENT_SECRET
    && env.AMEX_REFRESH_TOKEN
    && env.AMEX_ACCOUNT_IDS
    && !state.bankSyncStates.amex
  ) {
    bankIssues.amex ??= "No saved Amex activity yet. The next automatic refresh will create the initial 45-day cache.";
  }
  if (bankSourceConfigured(env, "mercury")) {
    const missingEntities = mercuryEntities.filter(entity => !state.bankAccounts.some(account => account.source === "mercury" && account.mercuryEntity === entity.id));
    if (missingEntities.length > 0) {
      bankIssues.mercury ??= `Mercury balances are pending for ${missingEntities.map(entity => entity.label).join(", ")}.`;
    } else if (!state.bankSyncStates.mercury) {
      bankIssues.mercury ??= "No saved Mercury activity yet. Sync to load account balances and transactions.";
    }
  }
  const wise: WiseActivityResult = {
    ...emptyWiseActivity(),
    accounts: state.bankAccounts.filter((account) => account.source === "wise")
  };
  const paymentHistory = await getConvexClient(env).query(api.paymentForecasts.get, { serviceToken: getConvexServiceToken(env), includeCollectionDates: true });
  const reviewBacklog = await getConvexClient(env).query(api.banking.getClassificationBacklog, {
    serviceToken: getConvexServiceToken(env),
    limit: 5
  });
  const meritIssue = undefined;
  state.providers = mergeProviderDirectory(state.providers);
  const accounts = state.bankAccounts;
  const trackedAssetsBefore = state.fxTrackedAssets.join("|");
  state.fxTrackedAssets = trackedFxAssets(state, accounts, state.invoices);
  const fxAssetInventoryChanged = state.fxTrackedAssets.join("|") !== trackedAssetsBefore;
  let fxRatesRefreshed = false;
  if (options.refreshFxRates) {
    await updateCurrentFxRates(env, state, accounts, state.invoices);
    fxRatesRefreshed = true;
  }
  const invoicesBeforeReconciliation = assignMeritStyleDraftNumbers(state.invoices);
  const liveInvoiceIds = new Set(invoicesBeforeReconciliation.map((invoice) => invoice.id));
  const paymentAllocationsBeforeSync = state.paymentAllocations;
  state.paymentAllocations = state.paymentAllocations.filter((allocation) => liveInvoiceIds.has(allocation.invoiceId));
  const paymentAllocationsChanged = state.paymentAllocations.length !== paymentAllocationsBeforeSync.length;
  const invoiceStateChanged = JSON.stringify(invoicesBeforeReconciliation) !== JSON.stringify(state.invoices);
  if (
    invoiceStateChanged ||
    paymentAllocationsChanged ||
    fxRatesRefreshed ||
    fxAssetInventoryChanged
  ) {
    state.invoices = invoicesBeforeReconciliation;
    await savePersisted(env, state);
  }
  const invoices = invoicesBeforeReconciliation;
  const transactionReviewPreview = enrichTransactions(
    reviewBacklog.transactions,
    state.providers,
    state.transactionCategoryRules
  );
  const receivables = [...openInvoiceReceivables(invoices, state.paymentAllocations), ...state.manualReceivables];
  const payables = expensePayables(state.expenses);
  const approximateUsdTotals = calculateApproximateUsdTotals(accounts, state.holdings, state.fxRates);
  const profitDistribution = (await profitDistributionFromFacts(
    env,
    state.profitDistributionAdjustments
  )).snapshot;

  return {
    asOf: new Date().toISOString(),
    accounts,
    receivables,
    openBalances: [],
    payables,
    investments: [],
    providers: state.providers,
    teams: state.teams,
    revenuePartners: state.revenuePartners,
    revenueRuns: state.revenueRuns,
    revenueAccruals: state.revenueAccruals,
    revenueMetrics: calculateRevenueMetrics(state.revenuePartners, state.revenueRuns),
    aiSettings: publicAiSettings(runtimeAiSettings(env, state.aiSettings)),
    transactionReviewPreview,
    invoices,
    expenses: state.expenses,
    paymentAllocations: state.paymentAllocations,
    invoicePredictions: paymentHistory.predictions,
    paymentHistory,
    holdings: state.holdings,
    fxRates: state.fxRates,
    approximateUsdTotals,
    automationRuns: state.automationRuns,
    meritTaxes: state.meritTaxes,
    transactionCategories: state.transactionCategories,
    transactionCategoryRules: state.transactionCategoryRules,
    wiseStatementImports: state.wiseStatementImports,
    integrationStatus: integrationStatus(
      env,
      wise,
      state.revenuePartners,
      meritIssue,
      bankIssues,
      state.fxRates,
      approximateUsdTotals.excludedAssets,
      approximateUsdTotals.staleAssets
    ),
    metrics: calculateMetrics(accounts, receivables, [], payables, []),
    profitDistribution,
    cashFlowSnapshots: state.cashFlowSnapshots,
    lastSync: new Date().toISOString()
  };
}

async function createProvider(env: Env, payload: CreateProviderPayload): Promise<Provider> {
  if (!payload.name?.trim()) {
    throw new Error("Company name is required");
  }
  const state = await loadPersisted(env);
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
  state.providers = mergeProviderDirectory([...state.providers, provider]);
  await savePersisted(env, state);
  return provider;
}

async function updateProvider(env: Env, providerId: string, payload: UpdateProviderPayload): Promise<Provider> {
  if (!payload.name?.trim()) {
    throw new Error("Company name is required");
  }
  const state = await loadPersisted(env);
  let updated: Provider | undefined;
  state.providers = state.providers.map((provider) => {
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
  state.providers = mergeProviderDirectory(state.providers);
  await savePersisted(env, state);
  return updated;
}

async function deleteProvider(env: Env, providerId: string): Promise<Provider> {
  const state = await loadPersisted(env);
  const mediaFundingProvider = await getConvexClient(env).query(api.mediaFunding.providerForCompany, {
    serviceToken: getConvexServiceToken(env),
    companyProviderId: providerId
  });
  if (mediaFundingProvider) {
    throw new ApiError(409, "Remove this company's funding-provider setup before deleting the company");
  }
  const deletion = deleteProviderReferences(
    {
      providers: state.providers,
      invoices: state.invoices,
      revenuePartners: state.revenuePartners,
      revenueRuns: state.revenueRuns,
      transactions: state.pendingBankTransactions,
      wiseStatementTransactions: state.pendingBankTransactions
    },
    providerId
  );
  if (!deletion) throw new ApiError(404, "Company not found");

  let hasMore = false;
  do {
    const result = await getConvexClient(env).mutation(api.banking.clearProviderReferencesBatch, {
      serviceToken: getConvexServiceToken(env),
      providerId,
      limit: bankMutationBatchSize
    });
    hasMore = result.hasMore;
  } while (hasMore);

  state.providers = deletion.providers;
  state.invoices = deletion.invoices;
  state.revenuePartners = deletion.revenuePartners;
  state.revenueRuns = deletion.revenueRuns;
  state.expenses = state.expenses.map((expense) => {
    if (expense.providerId !== providerId) return expense;
    const { providerId: _providerId, ...withoutProvider } = expense;
    return withoutProvider;
  });
  state.pendingBankTransactions = deletion.wiseStatementTransactions;
  await savePersisted(env, state);
  return deletion.deletedProvider;
}

type RevenuePartnerFields = RevenuePartner extends infer Partner
  ? Partner extends RevenuePartner
    ? Omit<Partner, "id" | "createdAt">
    : never
  : never;

function revenuePartnerFields(
  payload: CreateRevenuePartnerPayload | UpdateRevenuePartnerPayload,
  providerId: string,
  revenueCategory: string
): RevenuePartnerFields {
  if (
    !payload.name?.trim() ||
    !payload.currency?.trim() ||
    !payload.timezone?.trim() ||
    (Boolean(payload.apiBaseUrlEnv?.trim()) && !isEnvironmentVariableName(payload.apiBaseUrlEnv)) ||
    !isValidTimezone(payload.timezone) ||
    !isValidTimezone(payload.billingTimezone) ||
    !Number.isInteger(payload.invoiceDueDays) ||
    payload.invoiceDueDays < 0 ||
    (payload.billingCadence !== "weekly" && payload.billingCadence !== "monthly") ||
    typeof payload.autoDraft !== "boolean" ||
    typeof payload.enabled !== "boolean"
  ) {
    throw new ApiError(400, "Revenue rule fields are invalid; environment names must be uppercase and timezones must be valid IANA names");
  }

  const common = {
    providerId,
    teamId: cleanOptional(payload.teamId),
    name: payload.name.trim(),
    revenueCategory,
    currency: payload.currency.trim().toUpperCase(),
    timezone: payload.timezone.trim(),
    apiBaseUrlEnv: cleanOptional(payload.apiBaseUrlEnv),
    meritCustomerName: cleanOptional(payload.meritCustomerName),
    invoiceDueDays: payload.invoiceDueDays,
    billingCadence: payload.billingCadence,
    billingTimezone: payload.billingTimezone.trim(),
    autoDraft: payload.autoDraft,
    defaultMeritTaxId: cleanOptional(payload.defaultMeritTaxId),
    defaultMeritItemCode: cleanOptional(payload.defaultMeritItemCode),
    enabled: payload.enabled
  };

  if (payload.source === "tune") {
    if (
      (Boolean(payload.teamId) && !payload.affiliateId?.trim()) ||
      !payload.networkTimezone?.trim() ||
      !isValidTimezone(payload.networkTimezone) ||
      !isEnvironmentVariableName(payload.networkIdEnv) ||
      !isEnvironmentVariableName(payload.apiKeyEnv)
    ) {
      throw new ApiError(400, "TUNE revenue rules require valid network environment names and an affiliate ID when an owner is selected");
    }
    return {
      ...common,
      source: "tune",
      affiliateId: payload.affiliateId.trim(),
      externalId: cleanOptional(payload.externalId),
      networkTimezone: payload.networkTimezone.trim(),
      networkIdEnv: payload.networkIdEnv.trim(),
      apiKeyEnv: payload.apiKeyEnv.trim()
    };
  }

  if (
    payload.source !== "quinstreet" ||
    !payload.publisherName?.trim() ||
    !payload.revenueField?.trim() ||
    !payload.categoryField?.trim() ||
    !payload.categoryValue?.trim() ||
    !isEnvironmentVariableName(payload.reportKeyEnv) ||
    !isEnvironmentVariableName(payload.clientIdEnv) ||
    !isEnvironmentVariableName(payload.clientSecretEnv)
  ) {
    throw new ApiError(400, "QuinStreet revenue rules require a publisher, revenue/category columns, category value, and valid QMP credential and report-key environment names");
  }
  return {
    ...common,
    source: "quinstreet",
    publisherName: payload.publisherName.trim(),
    reportKeyEnv: payload.reportKeyEnv.trim(),
    clientIdEnv: payload.clientIdEnv.trim(),
    clientSecretEnv: payload.clientSecretEnv.trim(),
    revenueField: payload.revenueField.trim(),
    categoryField: payload.categoryField.trim(),
    categoryValue: payload.categoryValue.trim()
  };
}

async function updateRevenuePartner(env: Env, partnerId: string, payload: UpdateRevenuePartnerPayload): Promise<RevenuePartner> {
  const state = await loadPersisted(env);
  const selectedProvider = state.providers.find((provider) => provider.id === payload.providerId);
  if (!selectedProvider || selectedProvider.type !== "client") throw new Error("Revenue rules require a client company");
  if (payload.autoDraft && !selectedProvider.meritCustomerId) {
    throw new Error("Automatic revenue drafts require a customer imported from Merit");
  }
  if (payload.teamId && !state.teams.some((team) => team.id === payload.teamId)) {
    throw new Error("Revenue partner owner not found");
  }
  const revenueCategory = transactionBusinessCategory(payload.revenueCategory);
  if (!isTransactionCategoryForDirection(revenueCategory, "in", state.transactionCategories)) {
    throw new Error(`Category "${revenueCategory}" is not valid for money in`);
  }
  const fields = revenuePartnerFields(payload, selectedProvider.id, revenueCategory);
  let updated: RevenuePartner | undefined;
  state.revenuePartners = state.revenuePartners.map((partner) => {
    if (partner.id !== partnerId) return partner;
    const nextPartner: RevenuePartner = {
      id: partner.id,
      createdAt: partner.createdAt,
      ...fields
    };
    updated = nextPartner;
    return updated;
  });
  if (!updated) throw new Error("Revenue partner not found");
  state.revenuePartners = mergeRevenuePartnerDirectory(state.revenuePartners);
  const rebound = bindRevenuePartnerCompany(updated, selectedProvider, state.revenueRuns, state.invoices);
  state.revenueRuns = rebound.runs;
  state.invoices = rebound.invoices;
  await savePersisted(env, state);
  return updated;
}

async function createRevenuePartner(env: Env, payload: CreateRevenuePartnerPayload): Promise<RevenuePartner> {
  const state = await loadPersisted(env);
  const provider = state.providers.find((item) => item.id === payload.providerId);
  if (!provider || provider.type !== "client") throw new ApiError(400, "Revenue rules require a client company");
  if (payload.autoDraft && !provider.meritCustomerId) {
    throw new ApiError(400, "Automatic revenue drafts require a customer imported from Merit");
  }
  if (payload.teamId && !state.teams.some((team) => team.id === payload.teamId)) {
    throw new ApiError(400, "Revenue rule owner not found");
  }
  const revenueCategory = transactionBusinessCategory(payload.revenueCategory);
  if (!isTransactionCategoryForDirection(revenueCategory, "in", state.transactionCategories)) {
    throw new ApiError(400, `Category "${revenueCategory}" is not valid for money in`);
  }
  const fields = revenuePartnerFields(payload, provider.id, revenueCategory);
  const partner: RevenuePartner = {
    id: revenueRuleId(fields.name, fields.teamId),
    ...fields,
    createdAt: new Date().toISOString()
  };
  if (state.revenuePartners.some((item) => item.id === partner.id)) {
    throw new ApiError(409, "A revenue rule already exists for this company and owner");
  }
  state.revenuePartners = mergeRevenuePartnerDirectory([...state.revenuePartners, partner]);
  const rebound = bindRevenuePartnerCompany(partner, provider, state.revenueRuns, state.invoices);
  state.revenueRuns = rebound.runs;
  state.invoices = rebound.invoices;
  await savePersisted(env, state);
  return partner;
}

async function deleteRevenuePartner(env: Env, partnerId: string): Promise<RevenuePartner> {
  const state = await loadPersisted(env);
  const deleted = state.revenuePartners.find((partner) => partner.id === partnerId);
  if (!deleted) throw new ApiError(404, "Revenue partner not found");
  state.revenuePartners = state.revenuePartners.filter((partner) => partner.id !== partnerId);
  await savePersisted(env, state);
  return deleted;
}

async function saveAiSettings(env: Env, payload: SaveAiSettingsPayload): Promise<DashboardSnapshot> {
  const model = await requireOpenRouterZdrModel(payload.model);

  const state = await loadPersisted(env);
  state.aiSettings = {
    provider: "openrouter",
    model,
    updatedAt: new Date().toISOString()
  };
  await savePersisted(env, state);
  return getSnapshot(env);
}

async function runAiPrompt(env: Env, payload: AiPromptPayload) {
  const state = await loadPersisted(env);
  return runOpenRouterPrompt(runtimeAiSettings(env, state.aiSettings), payload, env.PUBLIC_APP_URL);
}

function transactionCategoryNeedsReview(
  transaction: Transaction,
  categories: readonly Pick<TransactionCategory, "name" | "direction">[]
): boolean {
  return transactionNeedsCategoryReview(transaction, categories);
}

function transactionNeedsCategorization(
  transaction: Transaction,
  categories: readonly Pick<TransactionCategory, "name" | "direction">[]
): boolean {
  return transaction.status !== "voided"
    && (
      transaction.classificationComplete !== true
      || transactionCategoryNeedsReview(transaction, categories)
      || !transaction.merchantName?.trim()
    );
}

async function autoCategorizeState(
  env: Env,
  state: PersistedState,
  payload: AutoCategorizeTransactionsPayload = {}
): Promise<Omit<AutoCategorizeTransactionsResult, "dashboard">> {
  state.providers = mergeProviderDirectory(state.providers);
  const targetIds = payload.transactionIds?.length ? new Set(payload.transactionIds) : undefined;
  let semanticMatches = 0;
  let categorizedOnly = 0;
  let reviewed = 0;

  state.pendingBankTransactions = state.pendingBankTransactions.map((transaction) => {
    if (targetIds && !targetIds.has(transaction.id)) return transaction;
    if (!transactionNeedsCategorization(transaction, state.transactionCategories)) return transaction;
    reviewed += 1;
    const categorized = finalizeDeterministicCategorization(
      transaction,
      state.providers,
      state.transactionCategoryRules,
      state.transactionCategories
    );
    if (
      isBankSource(transaction.source)
      && JSON.stringify(categorized) !== JSON.stringify(transaction)
    ) {
      state.dirtyBankTransactionIds.add(transaction.id);
    }
    if (categorized.matchedProviderId && categorized.matchedProviderId !== transaction.matchedProviderId) {
      semanticMatches += 1;
    }
    if (!categorized.matchedProviderId && categorized.category !== transaction.category) {
      categorizedOnly += 1;
    }
    return categorized;
  });

  let aiMatches = 0;
  const activeAiSettings = runtimeAiSettings(env, state.aiSettings);
  const shouldUseAi = payload.useAi !== false && Boolean(activeAiSettings.openRouterApiKey);
  const remaining = state.pendingBankTransactions.filter((transaction) => {
    if (targetIds && !targetIds.has(transaction.id)) return false;
    return transactionNeedsCategorization(transaction, state.transactionCategories);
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
      aiProviderDirectoryForTransactions(remaining, state.providers),
      env.PUBLIC_APP_URL,
      state.transactionCategories
    );
    for (const aiResult of aiResults) {
      for (const target of aiTargetsByRepresentativeId.get(aiResult.transactionId) ?? []) {
        const transaction = findPersistedTransaction(state, target.id);
        if (!transaction) continue;
        const provider = aiResult.providerId ? state.providers.find((item) => item.id === aiResult.providerId) : undefined;
        const matchedProvider =
          aiResult.confidence >= 0.72
          && provider
          && providerMatchesTransactionDirection(transaction, provider)
            ? provider
            : undefined;
        const keepEstablishedCategory =
          (transaction.categorySource === "manual" || transaction.categorySource === "rule")
          && isRequiredTransactionCategory(transaction.category, transaction.direction, state.transactionCategories);
        const updated: Transaction = {
          ...transaction,
          matchedProviderId: matchedProvider?.id ?? transaction.matchedProviderId,
          category: keepEstablishedCategory ? transaction.category : aiResult.category,
          merchantName: aiResult.merchantName,
          merchantKey: transactionMerchantKey({ merchantName: aiResult.merchantName }),
          classificationComplete: true,
          ...(keepEstablishedCategory
            ? {}
            : {
                categorySource: "ai" as const,
                categoryConfidence: aiResult.confidence,
                categoryReason: aiResult.reason
              }),
          ...(matchedProvider
            ? {
                companyMatchSource: "ai" as const,
                companyConfidence: aiResult.confidence,
                companyMatchReason: aiResult.reason,
                confidence: aiResult.confidence,
                matchReason: `AI: ${aiResult.reason}`
              }
            : {})
        };
        upsertPersistedTransaction(state, updated);
        if (updated.matchedProviderId) {
          aiMatches += 1;
        } else {
          categorizedOnly += 1;
        }
      }
    }
  }

  return { semanticMatches, aiMatches, categorizedOnly, reviewed };
}

async function autoCategorizeBankTransactions(
  env: Env,
  transactions: Transaction[],
  limit = bankClassificationBatchSize,
  useAi = true
): Promise<Omit<AutoCategorizeTransactionsResult, "dashboard"> | undefined> {
  const state = await loadPersisted(env);
  const candidates = transactions
    .filter((transaction) => transactionNeedsCategorization(transaction, state.transactionCategories))
    .slice(0, limit);
  if (candidates.length === 0) return undefined;
  for (const transaction of candidates) {
    const existing = findPersistedTransaction(state, transaction.id);
    state.pendingBankTransactions = existing
      ? state.pendingBankTransactions.map((item) => item.id === transaction.id ? transaction : item)
      : [transaction, ...state.pendingBankTransactions];
    state.bankTransactionBaseline.set(transaction.id, JSON.stringify(transaction));
  }
  const summary = await autoCategorizeState(env, state, {
    transactionIds: candidates.map((transaction) => transaction.id),
    useAi
  });
  const bases = new Map(candidates.map(transaction => [transaction.id, transactionClassificationBasis(transaction)]));
  await saveBankTransactionUpdates(env, state, bases);
  return summary;
}

async function loadInvoicePaymentMatchTransactions(
  env: Env,
  invoices: Invoice[]
): Promise<Transaction[]> {
  const transactions = new Map<string, Transaction>();
  const invoicesByCurrency = new Map<string, Invoice[]>();
  for (const invoice of invoices) {
    if (invoice.documentType !== "sales_invoice" || invoice.status !== "open") continue;
    const currency = invoice.currency.toUpperCase();
    invoicesByCurrency.set(currency, [...(invoicesByCurrency.get(currency) ?? []), invoice]);
  }
  for (const [currency, currencyInvoices] of invoicesByCurrency) {
    const earliestIssueDate = currencyInvoices.reduce(
      (earliest, invoice) => invoice.issueDate < earliest ? invoice.issueDate : earliest,
      currencyInvoices[0].issueDate
    );
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    let searchComplete = false;
    for (let pageNumber = 0; pageNumber < 20; pageNumber += 1) {
      const page: {
        transactions: Transaction[];
        hasMore: boolean;
        continueCursor: string | null;
      } = await getConvexClient(env).query(api.banking.getInvoicePaymentCandidates, {
        serviceToken: getConvexServiceToken(env),
        currency,
        limit: bankMutationBatchSize,
        cursor
      });
      for (const transaction of page.transactions) transactions.set(transaction.id, transaction);
      const oldestDate = page.transactions.at(-1)?.date;
      if (!page.hasMore || (oldestDate && oldestDate < earliestIssueDate)) {
        searchComplete = true;
        break;
      }
      if (!page.continueCursor || seenCursors.has(page.continueCursor)) {
        throw new ApiError(503, "Invoice payment candidate pagination did not advance");
      }
      seenCursors.add(page.continueCursor);
      cursor = page.continueCursor;
    }
    if (!searchComplete) throw new ApiError(503, "Invoice payment matching could not cover all candidate history; no payments were recorded");
  }
  return [...transactions.values()];
}

async function autoMatchInvoicePayments(env: Env): Promise<AutoMatchInvoicePaymentsResult> {
  const summary = await runInvoicePaymentMatching(env);
  return { dashboard: await getSnapshot(env), ...summary };
}

export async function runInvoicePaymentMatching(env: Env, useAi = true): Promise<Omit<AutoMatchInvoicePaymentsResult, "dashboard">> {
  const state = await loadPersisted(env);
  const allCandidates = await loadInvoicePaymentMatchTransactions(env, state.invoices);
  const reserved = new Set(await getConvexClient(env).query(api.receivables.reserved, { serviceToken: getConvexServiceToken(env), transactionIds: allCandidates.map(t => t.id) }));
  const candidates = allCandidates.filter(t => !reserved.has(t.id));
  const originalTransactions = new Map(candidates.map((transaction) => [transaction.id, transaction]));
  for (const transaction of candidates) {
    upsertPersistedTransaction(state, transaction);
    state.bankTransactionBaseline.set(transaction.id, JSON.stringify(transaction));
    state.dirtyBankTransactionIds.delete(transaction.id);
  }

  const exact = reconcileExactInvoicePayments({
    invoices: state.invoices,
    transactions: candidates,
    allocations: state.paymentAllocations,
    fxRates: state.fxRates,
    providers: state.providers
  });
  state.invoices = exact.invoices;
  state.paymentAllocations = exact.allocations;

  for (const transaction of exact.transactions) {
    if (JSON.stringify(transaction) !== JSON.stringify(originalTransactions.get(transaction.id))) {
      upsertPersistedTransaction(state, transaction);
    }
  }
  // Persist deterministic links before any AI request can fail or outlive this state revision.
  if (exact.matched > 0 || exact.paid > 0) await savePersisted(env, state);

  const eligibleForAi = invoicePaymentAiCandidates({
    invoices: exact.invoices,
    transactions: exact.transactions,
    allocations: exact.allocations,
    fxRates: state.fxRates,
    providers: state.providers
  });
  const activeAiSettings = runtimeAiSettings(env, state.aiSettings);
  const aiMatches = useAi && activeAiSettings.openRouterApiKey && eligibleForAi.length > 0
    ? await runOpenRouterInvoicePaymentMatching(
        activeAiSettings,
        exact.transactions,
        exact.invoices,
        exact.allocations,
        state.providers,
        env.PUBLIC_APP_URL,
        state.fxRates
      )
    : [];
  if (aiMatches.length === 0) {
    return { exactMatches: exact.exactMatched, toleranceMatches: exact.toleranceMatched, aiMatches: 0, paidInvoices: exact.paid, reviewed: eligibleForAi.length };
  }
  // Revalidate against current records after the external AI call, including intervening manual decisions.
  const currentState = await loadPersisted(env);
  const currentCandidates = await loadInvoicePaymentMatchTransactions(env, currentState.invoices);
  const currentReserved = new Set(await getConvexClient(env).query(api.receivables.reserved, { serviceToken: getConvexServiceToken(env), transactionIds: currentCandidates.map(t => t.id) }));
  const currentTransactions = currentCandidates.filter(t => !currentReserved.has(t.id));
  const currentOriginals = new Map(currentTransactions.map(transaction => [transaction.id, transaction]));
  for (const transaction of currentTransactions) {
    upsertPersistedTransaction(currentState, transaction);
    currentState.bankTransactionBaseline.set(transaction.id, JSON.stringify(transaction));
    currentState.dirtyBankTransactionIds.delete(transaction.id);
  }
  const ai = reconcileAiInvoicePayments({
    invoices: currentState.invoices,
    transactions: currentTransactions,
    allocations: currentState.paymentAllocations,
    fxRates: currentState.fxRates,
    providers: currentState.providers,
    matches: aiMatches
  });
  currentState.invoices = ai.invoices;
  currentState.paymentAllocations = ai.allocations;

  for (const transaction of ai.transactions) {
    if (JSON.stringify(transaction) !== JSON.stringify(currentOriginals.get(transaction.id))) {
      upsertPersistedTransaction(currentState, transaction);
    }
  }
  if (ai.matched > 0 || ai.paid > 0) await savePersisted(env, currentState);
  return {
    exactMatches: exact.exactMatched,
    toleranceMatches: exact.toleranceMatched,
    aiMatches: ai.matched,
    paidInvoices: exact.paid + ai.paid,
    reviewed: eligibleForAi.length
  };
}

async function categorizeHistoricalBankBacklog(
  env: Env,
  limit = 240
): Promise<{ processed: number; hasMore: boolean }> {
  const backlog = await getConvexClient(env).query(api.banking.getClassificationBacklog, {
    serviceToken: getConvexServiceToken(env),
    limit
  });
  let processed = 0;
  let failedBatches = 0;
  const checkpointSize = bankAiClassificationBatchSize;
  for (let index = 0; index < backlog.transactions.length; index += checkpointSize) {
    const transactions = backlog.transactions.slice(index, index + checkpointSize);
    try {
      await autoCategorizeBankTransactions(env, transactions, transactions.length, false);
      processed += transactions.length;
    } catch (error) {
      failedBatches += 1;
      console.error(JSON.stringify({
        event: "transaction_classification_checkpoint_failed",
        transactionCount: transactions.length,
        firstTransactionId: transactions[0]?.id,
        error: error instanceof Error ? error.message : String(error)
      }));
    }
  }
  const aiBacklog = await getConvexClient(env).query(api.banking.getClassificationBacklog, {
    serviceToken: getConvexServiceToken(env),
    limit: bankAiClassificationBatchSize
  });
  if (aiBacklog.transactions.length > 0) {
    try {
      await autoCategorizeBankTransactions(
        env,
        aiBacklog.transactions,
        aiBacklog.transactions.length,
        true
      );
    } catch (error) {
      failedBatches += 1;
      console.error(JSON.stringify({
        event: "transaction_classification_ai_batch_failed",
        transactionCount: aiBacklog.transactions.length,
        firstTransactionId: aiBacklog.transactions[0]?.id,
        error: error instanceof Error ? error.message : String(error)
      }));
    }
  }
  console.log(JSON.stringify({
    event: "transaction_classification_backlog",
    attempted: backlog.transactions.length,
    processed,
    aiAttempted: aiBacklog.transactions.length,
    failedBatches,
    hasMore: backlog.hasMore || aiBacklog.hasMore
  }));
  return { processed, hasMore: backlog.hasMore || aiBacklog.hasMore };
}

async function runHistoricalClassificationBackfill(env: Env): Promise<void> {
  const convex = getConvexClient(env);
  const serviceToken = getConvexServiceToken(env);
  const token = crypto.randomUUID();
  const claimed = await convex.mutation(api.banking.claimClassificationBackfill, {
    serviceToken,
    token,
    leaseMs: 10 * 60_000
  });
  if (!claimed) {
    console.log(JSON.stringify({ event: "transaction_classification_backlog_skipped", reason: "active_lease" }));
    return;
  }
  try {
    await categorizeHistoricalBankBacklog(env);
  } finally {
    try {
      await convex.mutation(api.banking.releaseClassificationBackfill, {
        serviceToken,
        token
      });
    } catch (error) {
      console.error(JSON.stringify({
        event: "transaction_classification_backlog_release_failed",
        error: error instanceof Error ? error.message : String(error)
      }));
    }
  }
}

async function autoCategorizeTransactions(
  env: Env,
  payload: AutoCategorizeTransactionsPayload = {}
): Promise<AutoCategorizeTransactionsResult> {
  const summary = await autoCategorizeStoredTransactions(env, payload);
  await rebuildProfitDistributionCache(env);
  return {
    dashboard: await getSnapshot(env),
    ...summary
  };
}

async function autoCategorizeStoredTransactions(
  env: Env,
  payload: AutoCategorizeTransactionsPayload = {},
  limit?: number
): Promise<Omit<AutoCategorizeTransactionsResult, "dashboard">> {
  const maximum = Math.max(1, Math.min(240, Math.trunc(limit ?? 240)));
  const requestedIds = [...new Set(payload.transactionIds ?? [])].slice(0, maximum);
  const transactions: Transaction[] = requestedIds.length > 0
    ? (await Promise.all(requestedIds.map((id) => getConvexClient(env).query(api.banking.getTransaction, {
        serviceToken: getConvexServiceToken(env),
        id
      })))).filter((transaction) => transaction !== null).map((transaction) => transaction as Transaction)
    : (await getConvexClient(env).query(api.banking.getClassificationBacklog, {
        serviceToken: getConvexServiceToken(env),
        limit: maximum
      })).transactions;
  if (transactions.length === 0) {
    return { semanticMatches: 0, aiMatches: 0, categorizedOnly: 0, reviewed: 0 };
  }
  return (await autoCategorizeBankTransactions(env, transactions, maximum))
    ?? { semanticMatches: 0, aiMatches: 0, categorizedOnly: 0, reviewed: 0 };
}

async function matchTransaction(
  env: Env,
  payload: MatchTransactionPayload,
  preserveInvoiceMatch = false
) {
  const state = await loadPersisted(env);
  const transaction = await fetchTransactionForMatch(env, payload.transactionId, state);
  const provider = state.providers.find((item) => item.id === payload.providerId);
  if (!transaction || !provider) {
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
  if (payload.scope === "merchant") {
    if (!transaction.merchantName?.trim()) {
      throw new Error("This transaction needs an AI merchant name before a merchant-wide company rule can be saved");
    }
    state.providers = state.providers.map((item) =>
      item.id === provider.id ? learnAliases(item, bankAliasNames(transaction)) : item
    );
    state.pendingBankTransactions = state.pendingBankTransactions.map((item) =>
      transactionsShareMerchant(item, transaction)
        ? {
            ...item,
            matchedProviderId: provider.id,
            companyMatchSource: "manual",
            companyConfidence: 1,
            companyMatchReason: `Manual rule for ${transaction.merchantName}`,
            confidence: 1,
            matchReason: `Manual rule for ${transaction.merchantName}`
          }
        : item
    );
    let cursor: string | null = null;
    do {
      const result: { hasMore: boolean; continueCursor: string | null } = await getConvexClient(env).mutation(api.banking.applyMerchantCompany, {
        serviceToken: getConvexServiceToken(env),
        merchantKey: transactionMerchantKey(transaction),
        merchantName: transaction.merchantName,
        direction: transaction.direction,
        providerId: provider.id,
        cursor,
        limit: bankMutationBatchSize
      });
      cursor = result.hasMore ? result.continueCursor : null;
      if (result.hasMore && !cursor) throw new ApiError(503, "Merchant company update did not advance");
    } while (cursor);
  }
  upsertPersistedTransaction(state, matchedTransaction);
  await savePersisted(env, state);
  return enrichTransactions([matchedTransaction], state.providers, state.transactionCategoryRules)[0];
}

async function updateTransactionCategory(env: Env, payload: UpdateTransactionCategoryPayload): Promise<Transaction> {
  const state = await loadPersisted(env);
  const transaction = await fetchTransactionForUpdate(env, payload.transactionId, state);
  if (!transaction) {
    throw new Error("Transaction not found");
  }

  const category = transactionBusinessCategory(payload.category);
  if (!isRequiredTransactionCategory(category, transaction.direction, state.transactionCategories)) {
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
  upsertPersistedTransaction(state, updated);

  if (payload.scope === "merchant") {
    if (!transaction.merchantName?.trim()) {
      throw new Error("This transaction needs an AI merchant name before a merchant-wide category rule can be saved");
    }
    state.transactionCategoryRules = learnCategoryAliases(state.transactionCategoryRules, transaction, category);
    state.pendingBankTransactions = state.pendingBankTransactions.map((item) =>
      transactionsShareMerchant(item, transaction)
        ? {
            ...item,
            category,
            categorySource: "manual",
            categoryConfidence: 1,
            categoryReason: `Manual rule for ${transaction.merchantName}`,
            matchReason: `Manual rule for ${transaction.merchantName}`
          }
        : item
    );
    let cursor: string | null = null;
    do {
      const result: { hasMore: boolean; continueCursor: string | null } = await getConvexClient(env).mutation(api.banking.applyMerchantCategory, {
        serviceToken: getConvexServiceToken(env),
        merchantKey: transactionMerchantKey(transaction),
        merchantName: transaction.merchantName,
        direction: transaction.direction,
        category,
        cursor,
        limit: bankMutationBatchSize
      });
      cursor = result.hasMore ? result.continueCursor : null;
      if (result.hasMore && !cursor) throw new ApiError(503, "Merchant category update did not advance");
    } while (cursor);
  }

  await savePersisted(env, state);
  await rebuildProfitDistributionCache(env);
  return enrichTransactions([updated], state.providers, state.transactionCategoryRules)[0];
}

async function saveProfitDistributionAdjustment(
  env: Env,
  payload: SaveProfitDistributionAdjustmentPayload
): Promise<DashboardSnapshot> {
  const state = await loadPersisted(env);
  const adjustment = profitDistributionAdjustmentFromPayload(payload, new Date().toISOString());
  state.profitDistributionAdjustments = state.profitDistributionAdjustments.filter((item) => item.id !== adjustment.id);
  if (shouldKeepProfitDistributionAdjustment(adjustment)) {
    state.profitDistributionAdjustments = [adjustment, ...state.profitDistributionAdjustments];
  }
  await savePersisted(env, state);
  await rebuildProfitDistributionCache(env);
  return getSnapshot(env);
}

async function assignTransactionTeam(env: Env, payload: AssignTransactionTeamPayload): Promise<Transaction> {
  const state = await loadPersisted(env);
  const transaction = await fetchTransactionForUpdate(env, payload.transactionId, state);
  const teamId = payload.teamId ? canonicalTeamId(payload.teamId) : undefined;
  if (!transaction) {
    throw new Error("Transaction not found");
  }
  if (teamId && !state.teams.some((team) => team.id === teamId)) {
    throw new Error("Owner not found");
  }

  const updated = { ...transaction, teamId };
  upsertPersistedTransaction(state, updated);
  await savePersisted(env, state);
  return updated;
}

async function createTeam(env: Env, payload: CreateTeamPayload): Promise<Team> {
  const name = canonicalTeamName(payload.name.trim());
  if (!name) {
    throw new Error("Owner name is required");
  }

  const state = await loadPersisted(env);
  if (state.teams.some((team) => normalizeName(team.name) === normalizeName(name))) {
    throw new Error("Owner already exists");
  }

  const team: Team = {
    id: `team-${crypto.randomUUID()}`,
    name,
    createdAt: new Date().toISOString()
  };
  state.teams = mergeTeamDirectory([...state.teams, team]);
  await savePersisted(env, state);
  return team;
}

async function createTransactionCategory(
  env: Env,
  payload: CreateTransactionCategoryPayload
): Promise<TransactionCategory[]> {
  const convex = getConvexClient(env);
  try {
    return await convex.mutation(api.dashboard.createTransactionCategory, {
      serviceToken: getConvexServiceToken(env),
      id: `category-${crypto.randomUUID()}`,
      ...payload
    });
  } catch (error) {
    categoryMutationError(error);
  }
}

async function updateTransactionCategoryDefinition(
  env: Env,
  categoryId: string,
  payload: UpdateTransactionCategoryDefinitionPayload
): Promise<TransactionCategory[]> {
  const convex = getConvexClient(env);
  const categoriesBeforeUpdate = (await loadPersisted(env)).transactionCategories;
  const existing = categoriesBeforeUpdate.find((category) => category.id === categoryId);
  if (!existing) throw new ApiError(404, "Category not found");
  try {
    const targetName = payload.name.trim().replace(/\s+/g, " ");
    if (!targetName) throw new ApiError(400, "Category name is required");
    if (!/^#[0-9a-f]{6}$/i.test(payload.color)) {
      throw new ApiError(400, "Category color must be a six-digit hex value");
    }
    if (existing.system && (targetName !== existing.name || payload.direction !== existing.direction)) {
      throw new ApiError(409, "Built-in category names and types are locked because reporting rules depend on them");
    }
    if (categoriesBeforeUpdate.some(
      (category) => category.id !== categoryId && normalizeName(category.name) === normalizeName(targetName)
    )) {
      throw new ApiError(409, "A category with this name already exists");
    }

    // Move ledger rows first while the old definition remains the durable resume marker.
    // A retry after any failed batch still discovers the old name and continues safely.
    if (existing.name !== targetName) {
      let hasMore = false;
      do {
        const result = await convex.mutation(api.banking.renameCategoryBatch, {
          serviceToken: getConvexServiceToken(env),
          fromCategory: existing.name,
          toCategory: targetName,
          limit: bankMutationBatchSize
        });
        hasMore = result.hasMore;
      } while (hasMore);
    }
    return await convex.mutation(api.dashboard.updateTransactionCategory, {
      serviceToken: getConvexServiceToken(env),
      id: categoryId,
      ...payload,
      name: targetName
    });
  } catch (error) {
    categoryMutationError(error);
  }
}

async function deleteTransactionCategoryDefinition(env: Env, categoryId: string): Promise<TransactionCategory[]> {
  const convex = getConvexClient(env);
  const existing = (await loadPersisted(env)).transactionCategories.find((category) => category.id === categoryId);
  if (!existing) throw new ApiError(404, "Category not found");
  try {
    const hasBankReference = await convex.query(api.banking.hasCategoryReference, {
      serviceToken: getConvexServiceToken(env),
      category: existing.name
    });
    if (hasBankReference) {
      throw new ApiError(409, "Reassign bank transactions before deleting this category");
    }
    return await convex.mutation(api.dashboard.deleteTransactionCategory, {
      serviceToken: getConvexServiceToken(env),
      id: categoryId
    });
  } catch (error) {
    categoryMutationError(error);
  }
}

async function validateExpensePayload(
  env: Env,
  state: PersistedState,
  payload: CreateExpensePayload
): Promise<{ provider?: Provider; transaction?: Transaction; category: string }> {
  if (!payload.supplierName?.trim() || !payload.businessPurpose?.trim() || !payload.description?.trim()) {
    throw new ApiError(400, "Supplier, economic content, and business purpose are required");
  }
  if (!/^[A-Z]{3}$/.test(payload.currency?.trim().toUpperCase())) {
    throw new ApiError(400, "Expense currency must be a three-letter ISO code");
  }
  try {
    validateExpenseAmounts(payload);
  } catch (error) {
    throw new ApiError(400, error instanceof Error ? error.message : "Expense amounts are invalid");
  }
  const category = transactionBusinessCategory(payload.category);
  if (!isTransactionCategoryForDirection(category, "out", state.transactionCategories)) {
    throw new ApiError(400, `Category "${category}" is not valid for money out`);
  }
  const provider = payload.providerId ? state.providers.find((item) => item.id === payload.providerId) : undefined;
  if (payload.providerId && (!provider || provider.type !== "supplier")) {
    throw new ApiError(400, "Expense records require a supplier company");
  }
  if (payload.teamId && !state.teams.some((team) => team.id === payload.teamId)) {
    throw new ApiError(400, "Expense owner not found");
  }
  const transaction = payload.transactionId
    ? await fetchTransactionForUpdate(env, payload.transactionId, state)
    : undefined;
  if (payload.transactionId && (!transaction || transaction.direction !== "out")) {
    throw new ApiError(400, "Paid expenses require an outgoing bank transaction");
  }
  if (transaction) {
    if (payload.recordType !== "paid_expense" || payload.paymentStatus !== "paid") {
      throw new ApiError(400, "An outgoing bank transaction can only create a paid expense");
    }
    if (
      transaction.currency !== payload.currency.trim().toUpperCase()
      || Math.abs(transaction.amount - payload.grossAmount) > 0.01
    ) {
      throw new ApiError(400, "Expense currency and gross amount must match the outgoing bank transaction");
    }
    if (state.expenses.some((expense) => expense.transactionId === transaction.id)) {
      throw new ApiError(409, "This bank transaction already has an expense record");
    }
  } else if (payload.recordType !== "supplier_bill" || payload.paymentStatus !== "unpaid" || !payload.dueDate) {
    throw new ApiError(400, "Records without a bank transaction must be unpaid supplier bills with a due date");
  }
  if (payload.document.mode === "upload" && !payload.sourceDocumentNumber?.trim()) {
    throw new ApiError(400, "Supplier receipt or invoice number is required");
  }
  if (payload.sourceDocumentNumber?.trim()) {
    const normalizedDocumentNumber = payload.sourceDocumentNumber.trim().toLowerCase();
    const supplierName = payload.supplierName.trim().toLowerCase();
    const duplicate = state.expenses.some((expense) =>
      expense.sourceDocumentNumber?.toLowerCase() === normalizedDocumentNumber
      && (provider ? expense.providerId === provider.id : expense.supplierName.toLowerCase() === supplierName)
    );
    if (duplicate) throw new ApiError(409, "This supplier document number is already recorded");
  }
  if (payload.document.mode === "generate_missing_receipt") {
    if (
      !transaction
      || !payload.document.reason.trim()
      || payload.document.confirmation !== "MISSING_SOURCE_DOCUMENT_CONFIRMED"
    ) {
      throw new ApiError(400, "A linked bank transaction, reason, and missing source document confirmation are required");
    }
    if (payload.vatAmount !== 0 || payload.vatTreatment !== "not_applicable") {
      throw new ApiError(400, "Input VAT cannot be recorded from an internally generated missing-document declaration");
    }
  } else {
    validateExpenseDocumentUpload(payload.document.file.contentType, payload.document.file.size);
    if (!payload.document.file.storageId?.trim() || !payload.document.file.fileName?.trim()) {
      throw new ApiError(400, "Uploaded expense document details are required");
    }
  }
  return { provider, transaction, category };
}

async function createExpense(env: Env, payload: CreateExpensePayload): Promise<ExpenseRecord> {
  const state = await loadPersisted(env);
  const { provider, transaction, category } = await validateExpensePayload(env, state, payload);
  const createdAt = new Date().toISOString();
  const issueDate = expenseDate(payload.issueDate, "Issue date");
  const transactionDate = payload.transactionDate
    ? expenseDate(payload.transactionDate, "Transaction date")
    : transaction?.date;
  const dueDate = payload.dueDate ? expenseDate(payload.dueDate, "Due date") : undefined;
  if (dueDate && dueDate < issueDate) throw new ApiError(400, "Due date cannot be before issue date");
  const expense: ExpenseRecord = {
    id: `expense-${crypto.randomUUID()}`,
    recordNumber: nextExpenseRecordNumber(state.expenses, issueDate),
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
      storageId: await uploadExpenseDocumentToConvex(env, bytes, "application/pdf"),
      createdAt
    };
  }
  expense.documents = [document];
  state.expenses = [expense, ...state.expenses];

  if (transaction) {
    upsertPersistedTransaction(state, {
      ...transaction,
      matchedProviderId: provider?.id ?? transaction.matchedProviderId,
      category,
      teamId: expense.teamId ?? transaction.teamId,
      confidence: 1,
      matchReason: "Paid expense reviewed with source document"
    });
    if (provider) {
      state.providers = state.providers.map((item) =>
        item.id === provider.id ? learnAliases(item, bankAliasNames(transaction)) : item
      );
    }
  }
  await savePersisted(env, state);
  return expense;
}

async function matchExpensePayment(
  env: Env,
  expenseId: string,
  payload: MatchExpensePaymentPayload
): Promise<ExpenseRecord> {
  const state = await loadPersisted(env);
  const expense = state.expenses.find((item) => item.id === expenseId);
  if (!expense || expense.recordType !== "supplier_bill" || expense.paymentStatus !== "unpaid") {
    throw new ApiError(404, "Unpaid supplier bill not found");
  }
  const transaction = await fetchTransactionForUpdate(env, payload.transactionId, state);
  if (!transaction || transaction.direction !== "out") throw new ApiError(404, "Outgoing bank transaction not found");
  if (state.expenses.some((item) => item.id !== expense.id && item.transactionId === transaction.id)) {
    throw new ApiError(409, "This bank transaction already has an expense record");
  }
  if(!["posted","settled"].includes(transaction.status)||transaction.matchedInvoiceId||
    (expense.transactionId&&expense.transactionId!==transaction.id)||
    (expense.providerId&&transaction.matchedProviderId&&expense.providerId!==transaction.matchedProviderId))
    throw new ApiError(409,"Verify posted debit, supplier and existing links before matching.");
  if (expense.currency !== transaction.currency || Math.round(expense.grossAmount*100)!==Math.round(Math.abs(transaction.amount)*100)) {
    throw new ApiError(400, "Supplier bill currency and gross amount must match the bank transaction");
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
  state.expenses = state.expenses.map((item) => item.id === expense.id ? updated : item);
  upsertPersistedTransaction(state, {
    ...transaction,
    matchedProviderId: expense.providerId ?? transaction.matchedProviderId,
    category: expense.category,
    teamId: expense.teamId ?? transaction.teamId,
    confidence: 1,
    matchReason: `Matched to supplier bill ${expense.recordNumber}`
  });
  await savePersisted(env, state);
  return updated;
}

import {checkedLines,emailEligible} from "../shared/weeklyIncome";
async function createInvoice(env: Env, payload: CreateInvoicePayload): Promise<Invoice> {
  if (
    !payload.customerName?.trim() ||
    !Number.isFinite(payload.amount) ||
    payload.amount <= 0 ||
    !payload.currency?.trim() ||
    !payload.dueDate ||
    (payload.documentType !== "sales_invoice" && payload.documentType !== "supplier_bill")
  ) {
    throw new Error("customerName, amount, dueDate, and documentType are required");
  }
  const state = await loadPersisted(env);
  const selectedProvider = payload.providerId ? state.providers.find((provider) => provider.id === payload.providerId) : undefined;
  if (payload.providerId && !selectedProvider) {
    throw new Error("Company not found");
  }
  if (selectedProvider && selectedProvider.type !== providerTypeForInvoiceDocument(payload.documentType)) {
    throw new Error(
      `${payload.documentType === "sales_invoice" ? "Sales invoice" : "Supplier bill"} requires a ${providerTypeForInvoiceDocument(payload.documentType)}`
    );
  }
  const createdAt = new Date().toISOString();
  const issueDate = payload.issueDate || createdAt.slice(0, 10);
  const liveMeritInvoices = payload.documentType === "sales_invoice"
    ? await fetchMeritInvoices(env, state.invoices)
    : [];
  const invoiceNumber = payload.documentType === "sales_invoice"
    ? nextMeritInvoiceNumber([...state.invoices, ...liveMeritInvoices], issueDate)
    : `BILL-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const invoice: Invoice = {
    ...(payload.manualLines ? {manualLines:checkedLines(payload.manualLines,payload.amount)}:{}),
    id: `local-${payload.documentType}-${crypto.randomUUID()}`,
    providerId: payload.providerId,
    documentType: payload.documentType,
    origin: "manual",
    customerName: payload.customerName.trim(),
    amount: payload.amount,
    currency: payload.currency.trim().toUpperCase(),
    status: "draft",
    meritDeliveryStatus: "not-sent",
    invoiceNumber,
    issueDate,
    dueDate: payload.dueDate,
    source: "manual",
    description: payload.description.trim(),
    transactionId: payload.transactionId,
    revenueRunIds: [],
    periodStart: cleanOptional(payload.periodStart),
    periodEnd: cleanOptional(payload.periodEnd),
    taxId: cleanOptional(payload.taxId) ?? (payload.documentType === "sales_invoice" ? selectedProvider?.defaultMeritTaxId : undefined),
    ...(payload.meritCopy ? { meritCopy: validateMeritInvoiceCopy(payload.meritCopy, payload.amount, payload.currency) } : {}),
    createdAt,
    updatedAt: createdAt
  };
  if (payload.transactionId && selectedProvider) {
    const transaction = await fetchTransactionForUpdate(env, payload.transactionId, state);
    if (transaction) {
      state.providers = state.providers.map((provider) =>
        provider.id === selectedProvider.id ? learnAliases(provider, bankAliasNames(transaction)) : provider
      );
      const provider = state.providers.find((item) => item.id === selectedProvider.id);
      if (provider) {
        upsertPersistedTransaction(state, {
          ...transaction,
          matchedProviderId: selectedProvider.id,
          matchedInvoiceId: invoice.id,
          confidence: 1,
          matchReason: payload.documentType === "sales_invoice" ? "Sales invoice draft created" : "Supplier bill draft created"
        });
      }
    }
  }
  state.invoices = [invoice, ...state.invoices];
  await savePersisted(env, state);
  return invoice;
}

async function previewInvoiceDuplicate(env: Env, invoiceId: string): Promise<CreateInvoicePayload> {
  const state = await loadPersisted(env);
  const source = state.invoices.find((invoice) => invoice.id === invoiceId);
  if (!source) throw new ApiError(404, "Invoice not found");
  if (source.meritReplacementId) throw new Error("Invoice replacement pending; check its status on the Invoices page");
  const copySource = source.externalId && source.documentType === "sales_invoice"
    ? { ...source, ...(await fetchMeritInvoiceCopyDetails(env, source)) }
    : source;
  return invoiceCopyPayload(copySource);
}

async function deleteInvoiceDrafts(env: Env, invoiceIds: string[]): Promise<Invoice[]> {
  return getConvexClient(env).mutation(api.invoiceDrafts.remove, { serviceToken: getConvexServiceToken(env), invoiceIds });
}

async function createManualReceivable(env: Env, payload: CreateManualReceivablePayload): Promise<LedgerItem> {
  const state = await loadPersisted(env);
  const receivable = manualReceivableFromPayload(payload, `manual-receivable-${crypto.randomUUID()}`);
  state.manualReceivables = [receivable, ...state.manualReceivables];
  await savePersisted(env, state);
  return receivable;
}

async function updateManualReceivable(env: Env, id: string, payload: CreateManualReceivablePayload): Promise<LedgerItem> {
  const state = await loadPersisted(env);
  if (!state.manualReceivables.some(item => item.id === id)) throw new Error("Manual receivable not found");
  const receivable = manualReceivableFromPayload(payload, id);
  state.manualReceivables = state.manualReceivables.map(item => item.id === id ? receivable : item);
  await savePersisted(env, state);
  return receivable;
}

async function deleteOpenItems(env: Env, ids: string[]): Promise<void> {
  await getConvexClient(env).mutation(api.invoiceDrafts.removeOpenItems, { serviceToken: getConvexServiceToken(env), ids });
}

async function deleteManualReceivable(env: Env, receivableId: string): Promise<void> {
  const state = await loadPersisted(env);
  if (!state.manualReceivables.some((item) => item.id === receivableId)) {
    throw new ApiError(404, "Manual receivable not found");
  }
  state.manualReceivables = state.manualReceivables.filter((item) => item.id !== receivableId);
  await savePersisted(env, state);
}

function normalizedCashFlowLine(line: CashFlowLine, field: string): CashFlowLine {
  const name = line.name?.trim();
  const currency = line.currency?.trim().toUpperCase();
  if (!name || !Number.isFinite(line.amount) || !/^[A-Z0-9]{2,12}$/.test(currency)) {
    throw new ApiError(400, `${field} needs a name, numeric amount, and currency`);
  }
  if (name.length > maximumCashFlowLineNameLength) throw new ApiError(400, `${field} name is too long`);
  const id = line.id?.trim() || `cash-flow-line-${crypto.randomUUID()}`;
  if (id.length > maximumCashFlowLineIdLength) throw new ApiError(400, `${field} ID is too long`);
  const notes = cleanOptional(line.notes);
  if (notes && notes.length > maximumCashFlowLineNotesLength) throw new ApiError(400, `${field} note is too long`);
  if (line.dueDate && !isIsoCalendarDate(line.dueDate)) {
    throw new ApiError(400, `${field} due date is invalid`);
  }
  return {
    id,
    name,
    amount: line.formula !== undefined ? evaluateCashFlowAmount(line.formula) : Number(line.amount.toFixed(2)),
    formula: line.formula?.trim() || undefined,
    currency,
    notes,
    dueDate: line.dueDate,
    excludedFromTotals: line.excludedFromTotals || undefined
  };
}

function normalizedCashFlowGrowth(value: number | undefined, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value)) throw new ApiError(400, `${field} must be a number`);
  return Number(value.toFixed(4));
}

async function saveCashFlowSnapshot(
  env: Env,
  payload: SaveCashFlowSnapshotPayload
): Promise<CashFlowSnapshot> {
  if (!isIsoCalendarDate(payload.asOfDate) || payload.asOfDate > financeOperatingDate()) {
    throw new ApiError(400, "Cash flow date is invalid");
  }
  const state = await loadPersisted(env);
  const existing = state.cashFlowSnapshots.find((snapshot) =>
    snapshot.id === payload.id || snapshot.asOfDate === payload.asOfDate
  );
  if (payload.section) {
    if (!cashFlowSectionKeys.includes(payload.section)) throw new Error("Invalid cash flow section");
    if (existing) payload = { ...existing, [payload.section]: payload[payload.section], asOfDate: payload.asOfDate };
  }
  const sections = [
    ["Cash account", payload.cashAccounts],
    ["Receivable", payload.receivables],
    ["Open balance", payload.openBalances],
    ["Payable", payload.payables],
    ["Investment", payload.investments]
  ] as const;
  if (sections.some(([, lines]) => !Array.isArray(lines) || lines.length > maximumCashFlowLinesPerSection)) {
    throw new ApiError(400, `Each cash flow section is limited to ${maximumCashFlowLinesPerSection} rows`);
  }
  if (sections.reduce((total, [, lines]) => total + lines.length, 0) > maximumCashFlowLinesPerSnapshot) {
    throw new ApiError(400, `A cash flow snapshot is limited to ${maximumCashFlowLinesPerSnapshot} rows`);
  }
  const notes = cleanOptional(payload.notes);
  if (notes && notes.length > maximumCashFlowSnapshotNotesLength) {
    throw new ApiError(400, "Cash flow snapshot note is too long");
  }
  const updatedAt = new Date().toISOString();
  const normalized = (label: string, lines: CashFlowLine[]) =>
    lines.map((line, index) => normalizedCashFlowLine(line, `${label} ${index + 1}`));
  const snapshot: CashFlowSnapshot = {
    id: existing?.id ?? `cash-flow-${crypto.randomUUID()}`,
    asOfDate: payload.asOfDate,
    cashAccounts: normalized("Cash account", payload.cashAccounts),
    receivables: normalized("Receivable", payload.receivables),
    openBalances: normalized("Open balance", payload.openBalances),
    payables: normalized("Payable", payload.payables),
    investments: normalized("Investment", payload.investments),
    cashGrowthPercent: normalizedCashFlowGrowth(payload.cashGrowthPercent, "Cash growth"),
    spendGrowthPercent: normalizedCashFlowGrowth(payload.spendGrowthPercent, "Spend growth"),
    profitGrowthPercent: normalizedCashFlowGrowth(payload.profitGrowthPercent, "Profit growth"),
    notes,
    createdAt: existing?.createdAt ?? updatedAt,
    updatedAt
  };
  state.cashFlowSnapshots = [snapshot, ...state.cashFlowSnapshots.filter((item) => item.id !== snapshot.id)]
    .sort((left, right) => right.asOfDate.localeCompare(left.asOfDate))
    .slice(0, maximumCashFlowSnapshots);
  await savePersisted(env, state);
  return snapshot;
}

async function updateInvoice(env: Env, invoiceId: string, payload: UpdateInvoicePayload): Promise<Invoice> {
  if (
    !payload.customerName?.trim() ||
    !Number.isFinite(payload.amount) ||
    payload.amount <= 0 ||
    !payload.currency?.trim() ||
    !payload.issueDate ||
    !payload.dueDate
  ) {
    throw new ApiError(400, "customerName, positive amount, currency, issueDate, and dueDate are required");
  }
  const state = await loadPersisted(env);
  const invoice = state.invoices.find((item) => item.id === invoiceId);
  if (!invoice) throw new ApiError(404, "Invoice not found");
  if((payload.manualLines||invoice.manualLines)&&(invoice.externalId||invoice.revenueLines||invoice.meritCopy||payload.meritCopy))throw new ApiError(409,"Only a manual local draft can change its individual items.");
  validateRevenueInvoiceEdit(invoice, payload);
  const editableLocalDraft = invoice.status === "draft" && !invoice.externalId;
  const editableOpenSalesInvoice = invoice.documentType === "sales_invoice" && invoice.status === "open";
  if (!editableLocalDraft && !editableOpenSalesInvoice) {
    throw new ApiError(409, "Only local drafts and open sales invoices can be edited");
  }
  const provider = payload.providerId ? state.providers.find((item) => item.id === payload.providerId) : undefined;
  if (payload.providerId && !provider) throw new ApiError(400, "Company not found");
  if (provider && provider.type !== providerTypeForInvoiceDocument(invoice.documentType)) {
    throw new ApiError(400, `${invoice.documentType === "sales_invoice" ? "Sales invoice" : "Supplier bill"} requires a ${providerTypeForInvoiceDocument(invoice.documentType)}`);
  }
  const { meritCreationReservedAt: _reservation, sendError: _sendError, ...editableInvoice } = invoice;
  const updated: Invoice = {
    ...editableInvoice,
    ...((payload.manualLines||invoice.manualLines)?{manualLines:checkedLines((payload.manualLines??invoice.manualLines)!,payload.amount)}:{}),
    providerId: payload.providerId,
    customerName: payload.customerName.trim(),
    amount: payload.amount,
    currency: payload.currency.trim().toUpperCase(),
    issueDate: payload.issueDate,
    dueDate: payload.dueDate,
    description: payload.description.trim(),
    taxId: cleanOptional(payload.taxId),
    ...((payload.meritCopy ?? invoice.meritCopy) ? { meritCopy: validateMeritInvoiceCopy((payload.meritCopy ?? invoice.meritCopy)!, payload.amount, payload.currency) } : {}),
    periodStart: cleanOptional(payload.periodStart),
    periodEnd: cleanOptional(payload.periodEnd),
    updatedAt: new Date().toISOString()
  };
  if (invoice.externalId) {
    assertMeritWriteConfiguration(env);
    return replaceMeritInvoice(getConvexClient(env), getConvexServiceToken(env), (path, body) => replacementRequest((p, b) => meritUrl(env, p, b), path, body), invoice, updated, state.providers, await fetchMeritTaxes(env));
  }
  state.invoices = state.invoices.map((item) => item.id === invoiceId ? updated : item);
  await savePersisted(env, state);
  return updated;
}

async function downloadInvoicePdf(env: Env, invoiceId: string): Promise<Response> {
  const state = await loadPersisted(env);
  const invoice = state.invoices.find((item) => item.id === invoiceId);
  if (!invoice || invoice.documentType !== "sales_invoice") throw new ApiError(404, "Sales invoice not found");
  if (invoice.meritReplacementId) throw new ApiError(409, "Invoice replacement pending. Check its status; the original backup is available.");
  if (invoice.meritPdfStorageId) {
    const files = await getConvexClient(env).query(api.meritReplacements.files, { serviceToken: getConvexServiceToken(env), invoiceId });
    if (!files.current) throw new ApiError(503, "Saved replacement PDF is unavailable");
    const response = await fetch(files.current, { signal: AbortSignal.timeout(30_000) });
    return new Response(response.body, { status: response.status, headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(invoicePdfFileName(invoice))}`, "Cache-Control": "private, no-store" } });
  }
  const archived = await getConvexClient(env).query(api.documents.forInvoice, { serviceToken: getConvexServiceToken(env), invoiceId });
  if (archived?.url && archived.contentType === "application/pdf") {
    const original = await fetch(archived.url, { signal: AbortSignal.timeout(30_000) });
    return new Response(original.body, { status: original.status, headers: { "Content-Type": archived.contentType, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(archived.fileName)}`, "Cache-Control": "private, no-store" } });
  }
  if (!invoice.externalId) throw new ApiError(409, "This invoice does not have an original document yet");
  const bytes = await fetchMeritInvoicePdf(env, invoice.externalId);
  await ingestDocument(env, { bytes: new Uint8Array(bytes), fileName: invoicePdfFileName(invoice), contentType: "application/pdf", source: "archive", invoiceId, entity: invoice.entity });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoicePdfFileName(invoice)}"`
    }
  });
}

async function archiveInvoiceOriginals(env: Env, requested?: string[]): Promise<{ saved: number; remaining: number; failed: string[] }> {
  const missing = await getConvexClient(env).query(api.documents.missingInvoiceOriginals, { serviceToken: getConvexServiceToken(env) });
  const ids = requested ? requested.filter(id => missing.includes(id)).slice(0, 8) : missing.slice(0, 5);
  let saved = 0; const failed: string[] = [];
  for (let offset = 0; offset < ids.length; offset += 3) {
    await Promise.all(ids.slice(offset, offset + 3).map(async id => {
      try { const response = await downloadInvoicePdf(env, id); if (!response.ok) throw new Error("Original could not be archived"); await response.body?.cancel(); saved++; }
      catch (error) { failed.push(id); console.error(JSON.stringify({ event: "invoice_archive_failed", invoiceId: id, error: error instanceof Error ? error.message : String(error) })); }
    }));
  }
  return { saved, remaining: missing.length - saved, failed };
}

async function syncRevenue(env: Env, payload: SyncRevenuePayload = {}): Promise<RevenuePullResult> {
  const initialState = await loadPersisted(env);
  const selectedPartners = initialState.revenuePartners.filter(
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
        env.REVENUE_TIMEZONE ||
        "UTC"
    });

    try {
      const run: RevenueRun = {
        ...(await fetchRevenuePartnerRevenue(env, partner, period, initialState.revenuePartners)),
        ...(partner.teamId
          ? { teamName: initialState.teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId }
          : {})
      };
      nextRuns.push(run);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      nextRuns.push({
        id: `revenue-${partner.id}-${period.periodStart}-${period.periodEnd}-${Date.now()}`,
        partnerId: partner.id,
        partnerName: partner.name,
        providerId: partner.providerId,
        ...(partner.teamId
          ? {
              teamId: partner.teamId,
              teamName: initialState.teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId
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

async function draftRevenueRun(env: Env, payload: DraftRevenueRunPayload): Promise<Invoice> {
  const state = await loadPersisted(env);
  const partner = state.revenuePartners.find((item) => item.id === payload.partnerId);
  if (!partner) throw new ApiError(409, "Revenue rule no longer exists");
  if (!partner.enabled) throw new ApiError(409, "Revenue rule is disabled");
  if (payload.timezone !== partner.timezone && payload.timezone !== partner.billingTimezone) {
    throw new ApiError(400, "Revenue draft timezone does not match the revenue rule");
  }
  const period = resolveRevenuePeriod({
    periodPreset: "custom",
    periodStart: payload.periodStart,
    periodEnd: payload.periodEnd,
    timezone: payload.timezone
  });
  if (isKissterraPartner(partner)) {
    const draft = await automateKissterraWeek(env, state, kissterraBillingPartners(state.revenuePartners, true), period, new Date(), true);
    await savePersisted(env, state);
    if (!draft) throw new ApiError(409, "No positive unbilled Kissterra revenue is available for this week");
    return draft;
  }
  const run: RevenueRun = {
    ...(await fetchRevenuePartnerRevenue(env, partner, period, state.revenuePartners)),
    ...(partner.teamId
      ? { teamName: state.teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId }
      : {})
  };
  if (run.revenue <= 0) throw new ApiError(409, "Only a positive pulled revenue period can be drafted");
  if (!isClosedBillingPeriod(partner, run)) throw new ApiError(409, "Revenue period is not closed yet");
  const existing = state.invoices.find(
    (invoice) => invoice.billingRuleId === partner.id && invoice.periodStart === run.periodStart && invoice.periodEnd === run.periodEnd
  );
  if (existing) return existing;
  const provider = state.providers.find((item) => item.id === partner.providerId);
  if (!provider) throw new ApiError(409, "Revenue rule customer no longer exists");
  const draftedAt = new Date();
  const invoiceNumber = nextMeritInvoiceNumber(state.invoices, draftedAt.toISOString().slice(0, 10));
  const draft = buildRevenueDraft({ ...partner, autoDraft: true }, run, provider, invoiceNumber, draftedAt);
  state.invoices = [draft, ...state.invoices];
  upsertRevenueRun(state, { ...run, status: "drafted", invoiceId: draft.id });
  if (partner.billingCadence === "monthly") {
    upsertRevenueAccrual(state, {
      id: `revenue-accrual-${partner.id}-${run.periodStart}-${run.periodEnd}`,
      partnerId: partner.id,
      providerId: partner.providerId,
      partnerName: partner.name,
      billingCadence: "monthly",
      periodStart: run.periodStart,
      periodEnd: run.periodEnd,
      accruedThrough: run.periodEnd,
      amount: run.revenue,
      currency: run.currency,
      status: "drafted",
      revenueRunId: run.id,
      invoiceId: draft.id,
      updatedAt: draft.updatedAt
    });
  } else {
    removeClosedRevenueAccrual(state, partner, run);
  }
  await savePersisted(env, state);
  return draft;
}

function replaceInvoice(state: PersistedState, updated: Invoice): void {
  state.invoices = state.invoices.map((invoice) => invoice.id === updated.id ? updated : invoice);
}

async function sendInvoices(env: Env, payload: SendInvoicesPayload): Promise<SendInvoicesResult> {
  if (payload.confirmation !== "SEND_TO_MERIT") {
    throw new ApiError(400, "Explicit SEND_TO_MERIT confirmation is required");
  }
  if (payload.mode !== "save" && payload.mode !== "deliver") throw new ApiError(400, "mode must be save or deliver");
  const invoiceIds = [...new Set(payload.invoiceIds?.filter((id) => typeof id === "string" && id.trim()))];
  if (invoiceIds.length === 0) throw new ApiError(400, "Select at least one invoice");
  assertMeritWriteConfiguration(env);

  let state = await loadPersisted(env);
  const liveMeritInvoices = await fetchMeritInvoices(env, state.invoices);
  const numberedInvoices = assignMeritStyleDraftNumbers(state.invoices, liveMeritInvoices);
  if (JSON.stringify(numberedInvoices) !== JSON.stringify(state.invoices)) {
    state.invoices = numberedInvoices;
    await savePersisted(env, state);
  }
  const outcomes: SendInvoicesResult["outcomes"] = [];
  let meritTaxes: MeritTax[] | undefined;

  for (const invoiceId of invoiceIds) {
    let current = state.invoices.find((invoice) => invoice.id === invoiceId);
    if (!current) {
      outcomes.push({ invoiceId, status: "failed", message: "Invoice not found" });
      continue;
    }
    if(payload.mode==="deliver"&&(!current.providerId||!emailEligible(state.providers.find(p=>p.id===current!.providerId)?.name??""))){
      outcomes.push({invoiceId,status:"failed",message:"Only confirmed Kissterra invoices can be emailed. Use Save in Merit."});continue;
    }
    if (current.meritReplacementId) {
      outcomes.push({ invoiceId, status: "failed", message: "Invoice replacement pending; check its status first" });
      continue;
    }
    if (current.documentType !== "sales_invoice") {
      outcomes.push({ invoiceId, status: "failed", message: "Only sales invoices can be sent to Merit" });
      continue;
    }
    if (current.status === "paid") {
      outcomes.push({ invoiceId, status: "failed", message: "Paid invoices cannot be sent" });
      continue;
    }

    if (!current.externalId) {
      const reservedAt = new Date().toISOString();
      if (!(await reserveInvoiceCreation(env, current.id, reservedAt))) {
        state = await loadPersisted(env);
        current = state.invoices.find((invoice) => invoice.id === invoiceId);
        if (!current?.externalId) {
          outcomes.push({
            invoiceId,
            status: "failed",
            message: current?.meritCreationReservedAt
              ? `Merit creation reserved at ${current.meritCreationReservedAt}. Check Merit, then edit the draft before retrying.`
              : current?.sendError
                ? `${current.sendError} Edit the draft after reviewing Merit before retrying.`
              : "Merit invoice creation is already in progress"
          });
          continue;
        }
      }
    }

    if (!current.externalId) {
      state = await loadPersisted(env);
      current = state.invoices.find((invoice) => invoice.id === invoiceId);
      if (!current) {
        outcomes.push({ invoiceId, status: "failed", message: "Invoice not found after reservation" });
        continue;
      }
      let createdInMerit: Invoice | undefined;
      try {
        if (!current.taxId) throw new ApiError(400, "Choose a Merit tax rate before sending this invoice");
        meritTaxes ??= await fetchMeritTaxes(env);
        const tax = meritTaxes.find((item) => item.id === current?.taxId);
        if (!tax) throw new ApiError(400, "The saved Merit tax rate is no longer available");
        if (current.meritCopy) verifyMeritCopyTaxes(current.meritCopy, meritTaxes);
        const billingRule = current.billingRuleId
          ? state.revenuePartners.find((partner) => partner.id === current?.billingRuleId)
          : undefined;
        const provider = current.providerId ? state.providers.find((item) => item.id === current?.providerId) : undefined;
        if (current.origin === "revenue" && !provider?.meritCustomerId) {
          throw new ApiError(409, "Revenue invoices require a customer imported from Merit");
        }
        const created = await createMeritInvoice(
          env,
          {
            manualLines: current.manualLines,
            transactionId: current.transactionId,
            providerId: current.providerId,
            documentType: current.documentType,
            customerName: current.customerName,
            amount: current.amount,
            currency: current.currency,
            issueDate: current.issueDate,
            dueDate: current.dueDate,
            description: current.description,
            taxId: current.taxId,
            periodStart: current.periodStart,
            periodEnd: current.periodEnd,
            meritCopy: current.meritCopy
          },
          tax,
          current.invoiceNumber,
          billingRule?.defaultMeritItemCode,
          provider,
          current.revenueLines
        );
        createdInMerit = created;
        const {
          sendError: _sendError,
          meritDeliveryError: _deliveryError,
          meritCreationReservedAt: _reservation,
          ...cleanCurrent
        } = current;
        current = {
          ...cleanCurrent,
          source: "merit",
          status: "open",
          meritStatus: "open",
          meritDeliveryStatus: "saved",
          externalId: created.externalId,
          ...(current.meritCopy ? { amount: current.meritCopy.totalAmount } : {}),
          invoiceNumber: created.invoiceNumber,
          updatedAt: created.updatedAt
        };
        await finalizeInvoiceCreation(env, current);
        state = await loadPersisted(env);
        current = state.invoices.find((invoice) => invoice.id === invoiceId) ?? current;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Merit invoice creation failed";
        if (createdInMerit?.externalId) {
          outcomes.push({
            invoiceId,
            status: "failed",
            message: `Merit created invoice ${createdInMerit.externalId}, but local persistence failed. Retry persistence before sending again.`
          });
          continue;
        }
        const { meritCreationReservedAt: _reservation, ...cleanCurrent } = current;
        const failed = { ...cleanCurrent, sendError: message, updatedAt: new Date().toISOString() };
        await finalizeInvoiceCreation(env, failed);
        state = await loadPersisted(env);
        outcomes.push({ invoiceId, status: "failed", message });
        continue;
      }
    }

    if (payload.mode === "save") {
      outcomes.push({ invoiceId, status: "saved" });
      continue;
    }
    if (current.meritDeliveryStatus === "delivered") {
      outcomes.push({ invoiceId, status: "delivered" });
      continue;
    }

    const externalId = current.externalId;
    if (!externalId) {
      outcomes.push({ invoiceId, status: "failed", message: "Merit invoice ID is missing after creation" });
      continue;
    }
    try {
      await deliverMeritInvoice(env, externalId);
      const { meritDeliveryError: _deliveryError, ...cleanCurrent } = current;
      const deliveredAt = new Date().toISOString();
      current = {
        ...cleanCurrent,
        meritDeliveryStatus: "delivered",
        sentAt: cleanCurrent.sentAt ?? deliveredAt,
        updatedAt: deliveredAt
      };
      replaceInvoice(state, current);
      await savePersisted(env, state);
      outcomes.push({ invoiceId, status: "delivered" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Merit invoice delivery failed";
      current = {
        ...current,
        meritDeliveryStatus: "delivery-failed",
        meritDeliveryError: message,
        updatedAt: new Date().toISOString()
      };
      replaceInvoice(state, current);
      await savePersisted(env, state);
      outcomes.push({ invoiceId, status: "failed", message });
    }
  }

  return { dashboard: await getSnapshot(env), outcomes };
}

const paymentSources = new Set<PaymentAllocation["source"]>(["wise", "revolut", "slash", "amex", "mercury", "flex", "cash", "kraken", "trust", "other"]);

function isInvoicePaymentSource(value: DataSource): value is Extract<DataSource, PaymentAllocation["source"]> {
  return paymentSources.has(value as PaymentAllocation["source"]);
}

function isIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function bulkPaymentAllocationId(operationId: string, invoiceId: string): string {
  const safeOperationId = operationId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100);
  const safeInvoiceId = invoiceId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100);
  return `payment-bulk-${safeOperationId}-${safeInvoiceId}`;
}

async function recordBulkInvoicePayments(
  env: Env,
  payload: BulkRecordInvoicePaymentsPayload
): Promise<DashboardSnapshot> {
  const invoiceIds = [...new Set(payload.invoiceIds)];
  if (
    payload.confirmation !== "RECORD_DASHBOARD_PAYMENTS"
    || invoiceIds.length === 0
    || invoiceIds.length !== payload.invoiceIds.length
    || invoiceIds.length > 200
    || !/^[a-zA-Z0-9_-]{8,100}$/.test(payload.operationId)
    || !isIsoCalendarDate(payload.paidAt)
    || !paymentSources.has(payload.source)
  ) {
    throw new ApiError(400, "Unique invoice IDs, operation ID, paidAt, payment source, and explicit confirmation are required");
  }
  const state = await loadPersisted(env);
  const selected = invoiceIds.map((invoiceId) => {
    const invoice = state.invoices.find((item) => item.id === invoiceId);
    if (!invoice) throw new ApiError(404, `Invoice ${invoiceId} was not found`);
    const allocationId = bulkPaymentAllocationId(payload.operationId, invoiceId);
    const existingAllocation = state.paymentAllocations.find((allocation) => allocation.id === allocationId);
    if (existingAllocation) return { invoice, allocationId, outstanding: 0, alreadyRecorded: true };
    if (invoice.documentType !== "sales_invoice" || (invoice.status !== "open" && invoice.status !== "draft")) {
      throw new ApiError(409, `Invoice ${invoice.invoiceNumber} is not an unpaid sales invoice`);
    }
    const outstanding = invoiceOutstanding(invoice, state.paymentAllocations);
    if (outstanding <= 0) throw new ApiError(409, `Invoice ${invoice.invoiceNumber} has no outstanding balance`);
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
          paidAt: payload.paidAt,
          createdAt
        }]
  );
  if (additions.length > 0) {
    state.paymentAllocations = [...additions, ...state.paymentAllocations];
    const selectedIds = new Set(invoiceIds);
    state.invoices = applyPaymentState(state.invoices, state.paymentAllocations).map((invoice) =>
      selectedIds.has(invoice.id) ? { ...invoice, updatedAt: createdAt } : invoice
    );
    await savePersisted(env, state);
  }
  return getSnapshot(env);
}

async function matchInvoicePayment(
  env: Env,
  transactionId: string,
  payload: MatchInvoicePaymentPayload
): Promise<DashboardSnapshot> {
  if (payload.confirmation !== "REVIEWED_INVOICE_MATCH") {
    throw new ApiError(400, "Explicit invoice match confirmation is required");
  }
  const state = await loadPersisted(env);
  const transaction = await fetchTransactionForUpdate(env, transactionId, state);
  if (!transaction) throw new ApiError(404, "Bank transaction not found");
  if (
    transaction.direction !== "in"
    || (transaction.status !== "posted" && transaction.status !== "settled")
    || !isInvoicePaymentSource(transaction.source)
  ) {
    throw new ApiError(409, "Only posted or settled incoming bank transactions can be matched to invoices");
  }

  const removedInvoiceIds = new Set(
    state.paymentAllocations
      .filter((allocation) => allocation.transactionId === transaction.id)
      .map((allocation) => allocation.invoiceId)
  );
  state.paymentAllocations = state.paymentAllocations.filter(
    (allocation) => allocation.transactionId !== transaction.id
  );
  const invoice = payload.invoiceId
    ? state.invoices.find((item) => item.id === payload.invoiceId)
    : undefined;
  if (payload.invoiceId && !invoice) throw new ApiError(404, "Invoice not found");
  if (invoice) {
    if (invoice.documentType !== "sales_invoice" || invoice.status === "draft") {
      throw new ApiError(409, "Only saved sales invoices can receive bank payments");
    }
    if (invoice.currency.toUpperCase() !== transaction.currency.toUpperCase()) {
      throw new ApiError(409, "The invoice and bank transaction currencies must match");
    }
    const outstanding = invoiceOutstanding(invoice, state.paymentAllocations);
    if (outstanding <= 0) throw new ApiError(409, "The selected invoice has no outstanding balance");
    const amount = Math.min(outstanding, Math.abs(transaction.amount));
    const createdAt = new Date().toISOString();
    state.paymentAllocations = [{
      id: `payment-manual-${crypto.randomUUID()}`,
      invoiceId: invoice.id,
      transactionId: transaction.id,
      amount: Number(amount.toFixed(2)),
      currency: invoice.currency,
      source: transaction.source,
      accountName: transaction.accountName,
      reference: transaction.description,
      mode: "manual",
      confidence: 1,
      matchReason: "Manually matched bank transaction",
      paidAt: transaction.date,
      createdAt
    }, ...state.paymentAllocations];
    removedInvoiceIds.add(invoice.id);
    if (invoice.providerId) {
      state.providers = state.providers.map((provider) =>
        provider.id === invoice.providerId ? learnAliases(provider, bankAliasNames(transaction)) : provider
      );
    }
  }
  const updatedAt = new Date().toISOString();
  state.invoices = applyPaymentState(state.invoices, state.paymentAllocations).map((item) =>
    removedInvoiceIds.has(item.id) ? { ...item, updatedAt } : item
  );
  const {
    matchedInvoiceId: _matchedInvoiceId,
    invoiceMatchConfidence: _invoiceMatchConfidence,
    invoiceMatchReason: _invoiceMatchReason,
    ...withoutInvoiceMatch
  } = transaction;
  upsertPersistedTransaction(state, {
    ...withoutInvoiceMatch,
    matchedInvoiceId: invoice?.id,
    ...(invoice?.providerId ? { matchedProviderId: invoice.providerId } : {}),
    invoiceMatchSource: "manual",
    invoiceMatchConfidence: 1,
    invoiceMatchReason: invoice ? "Manually matched bank transaction" : "Manually left unmatched"
  });
  await savePersisted(env, state);
  await saveBankTransactionUpdates(env, state);
  return getSnapshot(env);
}

async function recordInvoicePayment(
  env: Env,
  invoiceId: string,
  payload: RecordInvoicePaymentPayload
): Promise<DashboardSnapshot> {
  if (!Number.isFinite(payload.amount) || payload.amount <= 0 || !isIsoCalendarDate(payload.paidAt) || !paymentSources.has(payload.source)) {
    throw new ApiError(400, "positive amount, paidAt, and a valid payment source are required");
  }
  const state = await loadPersisted(env);
  const invoice = state.invoices.find((item) => item.id === invoiceId);
  if (!invoice) throw new ApiError(404, "Invoice not found");
  const outstanding = invoiceOutstanding(invoice, state.paymentAllocations);
  if (payload.amount - outstanding > 0.01) throw new ApiError(409, `Payment exceeds the ${outstanding.toFixed(2)} ${invoice.currency} outstanding balance`);
  const transaction = payload.transactionId
    ? await fetchTransactionForUpdate(env, payload.transactionId, state)
    : undefined;
  if (payload.transactionId && !transaction) throw new ApiError(400, "Bank transaction not found");
  if (
    transaction &&
    (transaction.currency.toUpperCase() !== invoice.currency.toUpperCase() ||
      transaction.direction !== "in" ||
      (transaction.status !== "posted" && transaction.status !== "settled"))
  ) {
    throw new ApiError(400, "The selected transaction must be posted or settled, incoming, and use the invoice currency");
  }
  if (transaction && transaction.source !== payload.source) {
    throw new ApiError(400, "Payment source must match the selected bank transaction");
  }
  if (transaction) {
    const allocated = state.paymentAllocations
      .filter((allocation) => allocation.transactionId === transaction.id)
      .reduce((total, allocation) => total + allocation.amount, 0);
    if (allocated + payload.amount - transaction.amount > 0.01) {
      throw new ApiError(409, `Allocations exceed the transaction's ${transaction.amount.toFixed(2)} ${transaction.currency} amount`);
    }
  }

  const createdAt = new Date().toISOString();
  const allocation: PaymentAllocation = {
    id: `payment-${crypto.randomUUID()}`,
    invoiceId,
    transactionId: payload.transactionId,
    amount: Number(payload.amount.toFixed(2)),
    currency: invoice.currency,
    source: payload.source,
    accountName: cleanOptional(payload.accountName) ?? transaction?.accountName,
    reference: cleanOptional(payload.reference) ?? transaction?.description,
    note: cleanOptional(payload.note),
    mode: "manual",
    paidAt: transaction?.date ?? payload.paidAt,
    createdAt
  };
  state.paymentAllocations = [allocation, ...state.paymentAllocations];
  state.invoices = applyPaymentState(state.invoices, state.paymentAllocations).map((item) =>
    item.id === invoiceId ? { ...item, updatedAt: createdAt } : item
  );
  if (transaction) {
    if (invoice.providerId) {
      state.providers = state.providers.map((provider) =>
        provider.id === invoice.providerId ? learnAliases(provider, bankAliasNames(transaction)) : provider
      );
    }
    const linkedInvoiceIds = new Set(
      state.paymentAllocations
        .filter((item) => item.transactionId === transaction.id)
        .map((item) => item.invoiceId)
    );
    const { matchedInvoiceId: _matchedInvoiceId, ...transactionWithoutInvoice } = transaction;
    const updatedTransaction: Transaction = {
      ...transactionWithoutInvoice,
      ...(linkedInvoiceIds.size === 1 ? { matchedInvoiceId: invoiceId } : {}),
      matchedProviderId: invoice.providerId ?? transaction.matchedProviderId,
      invoiceMatchSource: "manual",
      invoiceMatchConfidence: 1,
      invoiceMatchReason: linkedInvoiceIds.size === 1 ? "Manually allocated to invoice" : "Manually split across invoices",
      confidence: 1,
      matchReason: linkedInvoiceIds.size === 1 ? "Manually allocated to invoice" : "Manually split across invoices"
    };
    upsertPersistedTransaction(state, updatedTransaction);
  }
  await savePersisted(env, state);
  return getSnapshot(env);
}

function normalizedHoldingPayload(payload: CreateHoldingPayload | UpdateHoldingPayload): Omit<Holding, "id" | "updatedAt"> {
  if (
    !payload.name?.trim() ||
    !payload.asset?.trim() ||
    !Number.isFinite(payload.balance) ||
    payload.balance < 0 ||
    (payload.kind !== "cash" && payload.kind !== "exchange" && payload.kind !== "wallet") ||
    (payload.assetType !== "fiat" && payload.assetType !== "crypto")
  ) {
    throw new ApiError(400, "name, kind, assetType, asset, and a non-negative finite balance are required");
  }
  return {
    name: payload.name.trim(),
    kind: payload.kind,
    assetType: payload.assetType,
    asset: payload.asset.trim().toUpperCase(),
    balance: payload.balance,
    notes: cleanOptional(payload.notes)
  };
}

async function createHolding(env: Env, payload: CreateHoldingPayload): Promise<DashboardSnapshot> {
  const state = await loadPersisted(env);
  const holding: Holding = {
    id: `holding-${crypto.randomUUID()}`,
    ...normalizedHoldingPayload(payload),
    updatedAt: new Date().toISOString()
  };
  state.holdings = [holding, ...state.holdings];
  await savePersisted(env, state);
  return getSnapshot(env, { refreshFxRates: true });
}

async function updateHolding(env: Env, holdingId: string, payload: UpdateHoldingPayload): Promise<DashboardSnapshot> {
  const state = await loadPersisted(env);
  if (!state.holdings.some((holding) => holding.id === holdingId)) throw new ApiError(404, "Holding not found");
  const updated: Holding = { id: holdingId, ...normalizedHoldingPayload(payload), updatedAt: new Date().toISOString() };
  state.holdings = state.holdings.map((holding) => holding.id === holdingId ? updated : holding);
  await savePersisted(env, state);
  return getSnapshot(env, { refreshFxRates: true });
}

async function deleteHolding(env: Env, holdingId: string): Promise<DashboardSnapshot> {
  const state = await loadPersisted(env);
  if (!state.holdings.some((holding) => holding.id === holdingId)) throw new ApiError(404, "Holding not found");
  state.holdings = state.holdings.filter((holding) => holding.id !== holdingId);
  await savePersisted(env, state);
  return getSnapshot(env);
}

export async function fetchCoinbaseUsdRates(env: Env, assets: Iterable<string>): Promise<FxRate[]> {
  const uniqueAssets = [...new Set(
    [...assets].map((asset) => asset.trim().toUpperCase()).filter((asset) => asset && asset !== "USD")
  )];
  if (uniqueAssets.length === 0) return [];

  const fetchedAt = new Date().toISOString();
  const baseUrl = (env.COINBASE_SPOT_PRICES_URL || defaultCoinbaseSpotPricesUrl).replace(/\/+$/, "");
  const results = await Promise.allSettled(uniqueAssets.map(async (asset): Promise<FxRate> => {
    const url = new URL(`${baseUrl}/${encodeURIComponent(asset)}-USD/spot`);
    const payload = await fetchJson<{ data?: { amount?: string; base?: string; currency?: string } }>(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000)
    });
    const rateUsd = Number(payload.data?.amount);
    if (payload.data?.currency !== "USD" || !Number.isFinite(rateUsd) || rateUsd <= 0) {
      throw new ApiError(502, `Coinbase did not return a USD spot price for ${asset}`);
    }
    return {
      asset,
      rateUsd,
      provider: "coinbase",
      asOf: fetchedAt,
      checkedAt: fetchedAt,
      stale: false
    };
  }));
  const rates = results.flatMap((result): FxRate[] => result.status === "fulfilled" ? [result.value] : []);
  if (rates.length === 0) {
    const firstFailure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (firstFailure?.reason instanceof Error) throw firstFailure.reason;
    throw new ApiError(502, "Coinbase did not return any requested USD rates");
  }
  return rates;
}

async function updateCurrentFxRates(
  env: Env,
  state: PersistedState,
  accounts: AccountBalance[] = [],
  liveInvoices: Invoice[] = []
): Promise<void> {
  const trackedAssets = trackedFxAssets(state, accounts, liveInvoices);
  const checkedAt = new Date().toISOString();
  state.fxTrackedAssets = trackedAssets;
  let refreshedRates: FxRate[] = [];
  try {
    refreshedRates = await fetchCoinbaseUsdRates(env, trackedAssets);
  } catch {
    // Conversion availability is independent from bank/invoice sync; last-known values stay visible as stale.
  }
  state.fxRates = mergeFxRates(state.fxRates, refreshedRates, trackedAssets, checkedAt);
}

function trackedFxAssets(
  state: PersistedState,
  accounts: AccountBalance[] = [],
  liveInvoices: Invoice[] = []
): string[] {
  return [...new Set([
    ...state.fxTrackedAssets,
    ...state.fxRates.map((rate) => rate.asset),
    ...accounts.map((account) => account.currency),
    ...state.holdings.map((holding) => holding.asset),
    ...state.invoices.map((invoice) => invoice.currency),
    ...state.expenses.map((expense) => expense.currency),
    ...liveInvoices.map((invoice) => invoice.currency),
    ...state.manualReceivables.map((receivable) => receivable.currency),
    ...state.revenuePartners.map((partner) => partner.currency),
    ...state.revenueRuns.map((run) => run.currency),
    ...state.revenueAccruals.map((accrual) => accrual.currency)
  ].map((asset) => asset.trim().toUpperCase()).filter(Boolean))].sort();
}

async function refreshFxRates(env: Env): Promise<DashboardSnapshot> {
  return getSnapshot(env, { refreshFxRates: true });
}

async function refreshStoredFxRates(env: Env): Promise<void> {
  const state = await loadPersisted(env);
  await updateCurrentFxRates(env, state);
  await savePersisted(env, state);
}

function upsertRevenueRun(state: PersistedState, run: RevenueRun): void {
  const existing = state.revenueRuns.find((item) => item.id === run.id);
  if (existing && (existing.status === "drafted" || existing.status === "invoicing" || existing.status === "invoiced")) {
    return;
  }
  state.revenueRuns = [run, ...state.revenueRuns.filter((item) => item.id !== run.id)].slice(0, 250);
}

function upsertFailedRevenueRun(state: PersistedState, run: RevenueRun, failedAt: Date): void {
  const existing = state.revenueRuns.find((item) => item.id === run.id);
  upsertRevenueRun(
    state,
    existing && existing.status !== "failed" ? { ...run, id: `${run.id}-failed-${failedAt.getTime()}` } : run
  );
}

function upsertRevenueAccrual(state: PersistedState, accrual: RevenueAccrual): boolean {
  const previousAccrual = state.revenueAccruals.find((item) => item.id === accrual.id);
  if (
    previousAccrual &&
    !accrual.invoiceId &&
    (previousAccrual.invoiceId || previousAccrual.accruedThrough > accrual.accruedThrough)
  ) {
    return false;
  }
  state.revenueRuns = pruneSupersededAccrualRun(state.revenueRuns, previousAccrual, accrual.revenueRunId);
  state.revenueAccruals = [accrual, ...state.revenueAccruals.filter((item) => item.id !== accrual.id)].slice(0, 250);
  return true;
}

function removeClosedRevenueAccrual(state: PersistedState, partner: RevenuePartner, run: RevenueRun): void {
  const id = `revenue-accrual-${partner.id}-${run.periodStart}-${run.periodEnd}`;
  const previousAccrual = state.revenueAccruals.find((item) => item.id === id);
  state.revenueRuns = pruneSupersededAccrualRun(state.revenueRuns, previousAccrual, run.id);
  state.revenueAccruals = state.revenueAccruals.filter((item) => item.id !== id);
}

async function pullAutomatedRevenue(
  env: Env,
  state: PersistedState,
  partner: RevenuePartner,
  periodStart: string,
  periodEnd: string,
  scheduledAt: Date
): Promise<RevenueRun> {
  const period: RevenuePeriod = { preset: "custom", periodStart, periodEnd, timezone: partner.timezone };
  try {
    const run = await fetchRevenuePartnerRevenue(env, partner, period, state.revenuePartners);
    return partner.teamId
      ? { ...run, teamName: state.teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId }
      : run;
  } catch (error) {
    return {
      id: `revenue-${partner.id}-${periodStart}-${periodEnd}`,
      partnerId: partner.id,
      providerId: partner.providerId,
      partnerName: partner.name,
      revenueCategory: partner.revenueCategory,
      teamId: partner.teamId,
      teamName: partner.teamId ? state.teams.find((team) => team.id === partner.teamId)?.name ?? partner.teamId : undefined,
      source: partner.source,
      periodStart,
      periodEnd,
      timezone: partner.timezone,
      revenue: 0,
      currency: partner.currency,
      status: "failed",
      error: error instanceof Error ? error.message : "Revenue pull failed",
      createdAt: scheduledAt.toISOString()
    };
  }
}

async function automateClosedRevenuePeriod(
  env: Env,
  state: PersistedState,
  partner: RevenuePartner,
  periodStart: string,
  periodEnd: string,
  scheduledAt: Date
): Promise<boolean> {
  if (state.revenueRuns.some(run => run.partnerId === partner.id && run.periodStart === periodStart && run.periodEnd === periodEnd && run.draftDeletedAt)) return true;
  let run = await pullAutomatedRevenue(env, state, partner, periodStart, periodEnd, scheduledAt);
  if (run.status === "failed") {
    upsertFailedRevenueRun(state, run, scheduledAt);
    return false;
  }
  removeClosedRevenueAccrual(state, partner, run);
  if (partner.billingCadence === "monthly") {
    state.revenueRuns = state.revenueRuns.filter(
      (item) => !(item.partnerId === partner.id && item.periodStart === periodStart && item.periodEnd !== periodEnd)
    );
  }
  const existingInvoice = state.invoices.find(
    (invoice) => invoice.billingRuleId === partner.id && invoice.periodStart === periodStart && invoice.periodEnd === periodEnd
  );
  if (existingInvoice) {
    run = { ...run, status: existingInvoice.externalId ? "invoiced" : "drafted", invoiceId: existingInvoice.id, externalInvoiceId: existingInvoice.externalId };
  } else if (partner.autoDraft && run.revenue > 0) {
    const provider = state.providers.find((item) => item.id === partner.providerId);
    if (!provider) throw new Error("Revenue rule customer no longer exists");
    const invoiceNumber = nextMeritInvoiceNumber(state.invoices, scheduledAt.toISOString().slice(0, 10));
    const draft = buildRevenueDraft(partner, run, provider, invoiceNumber, scheduledAt);
    state.invoices = [draft, ...state.invoices.filter((invoice) => invoice.id !== draft.id)];
    run = { ...run, status: "drafted", invoiceId: draft.id };
  }
  upsertRevenueRun(state, run);
  if (partner.billingCadence === "monthly" && (run.status === "drafted" || run.status === "invoiced")) {
    upsertRevenueAccrual(state, {
      id: `revenue-accrual-${partner.id}-${periodStart}-${periodEnd}`,
      partnerId: partner.id,
      providerId: partner.providerId,
      partnerName: partner.name,
      billingCadence: "monthly",
      periodStart,
      periodEnd,
      accruedThrough: periodEnd,
      amount: run.revenue,
      currency: run.currency,
      status: "drafted",
      revenueRunId: run.id,
      invoiceId: run.invoiceId,
      updatedAt: scheduledAt.toISOString()
    });
  }
  return true;
}

async function automateCurrentRevenueAccrual(
  env: Env,
  state: PersistedState,
  partner: RevenuePartner,
  period: { periodStart: string; periodEnd: string; accruedThrough: string },
  scheduledAt: Date
): Promise<boolean> {
  const run = await pullAutomatedRevenue(
    env,
    state,
    partner,
    period.periodStart,
    period.accruedThrough,
    scheduledAt
  );
  if (run.status === "failed") {
    upsertFailedRevenueRun(state, run, scheduledAt);
    return false;
  }
  upsertRevenueRun(state, run);
  upsertRevenueAccrual(state, {
    id: `revenue-accrual-${partner.id}-${period.periodStart}-${period.periodEnd}`,
    partnerId: partner.id,
    providerId: partner.providerId,
    partnerName: partner.name,
    billingCadence: partner.billingCadence,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    accruedThrough: period.accruedThrough,
    amount: run.revenue,
    currency: run.currency,
    status: "accruing",
    revenueRunId: run.id,
    updatedAt: scheduledAt.toISOString()
  });
  return true;
}

export async function automateKissterraWeek(env: Env, state: PersistedState, partners: RevenuePartner[], period: { periodStart: string; periodEnd: string }, now: Date, manual = false): Promise<Invoice | undefined> {
  const existing = existingKissterraInvoices(state, partners, period);
  if (existing.length > 1) throw new Error("This Kissterra week already has multiple invoices; review existing invoices");
  if (existing[0]) return existing[0];
  if (!manual && state.revenueRuns.some(r => partners.some(p => p.id === r.partnerId) && r.periodStart === period.periodStart && r.periodEnd === period.periodEnd && r.draftDeletedAt)) return undefined;
  const runs: RevenueRun[] = [];
  for (const partner of partners) {
    const run = await pullAutomatedRevenue(env, state, partner, period.periodStart, period.periodEnd, now);
    runs.push(run);
    if (run.status === "failed") upsertFailedRevenueRun(state, run, now);
    else upsertRevenueRun(state, run);
  }
  const invoice = draftKissterraWeek(state, partners, runs, period, now);
  for (const run of runs) removeClosedRevenueAccrual(state, partners.find(p => p.id === run.partnerId)!, run);
  return invoice;
}

function periodKey(periodStart: string, periodEnd: string): string {
  return `${periodStart}:${periodEnd}`;
}

export async function runIncomeAutomation(env: Env, scheduledAt: Date): Promise<"already-ran" | "completed"> {
  const completedWeek = previousCompletedWeek(scheduledAt);
  const automation: AutomationRun = {
    id: `weekly-income-${completedWeek.periodStart}-${completedWeek.periodEnd}`,
    type: "weekly-income",
    periodStart: completedWeek.periodStart,
    periodEnd: completedWeek.periodEnd,
    timezone: incomeAutomationTimezone,
    status: "running",
    startedAt: new Date().toISOString()
  };
  if (!(await reserveIncomeAutomation(env, automation))) return "already-ran";

  try {
    const state = await loadPersisted(env);
    const failures: string[] = [];
    const kissterra = kissterraBillingPartners(state.revenuePartners);
    if (kissterra.length) {
      const periods = new Map<string, { periodStart: string; periodEnd: string }>();
      const current = previousCompletedWeek(scheduledAt, kissterra[0].billingTimezone);
      periods.set(periodKey(current.periodStart, current.periodEnd), current);
      for (const failed of state.revenueRuns.filter(r => r.status === "failed" && kissterra.some(p => p.id === r.partnerId && isClosedBillingPeriod(p, r, scheduledAt)))) {
        periods.set(periodKey(failed.periodStart, failed.periodEnd), failed);
      }
      for (const period of periods.values()) {
        try { await automateKissterraWeek(env, state, kissterra, period, scheduledAt); }
        catch (error) { failures.push(error instanceof Error ? error.message : "Kissterra weekly invoice failed"); }
      }
    }
    for (const partner of state.revenuePartners.filter((item) => item.enabled)) {
      const closedPeriods = new Map<string, { periodStart: string; periodEnd: string }>();
      if (partner.billingCadence === "weekly") {
        const partnerWeek = previousCompletedWeek(scheduledAt, partner.billingTimezone);
        closedPeriods.set(periodKey(partnerWeek.periodStart, partnerWeek.periodEnd), partnerWeek);
      } else {
        const previousMonth = previousCalendarMonth(scheduledAt, partner.billingTimezone);
        const previousMonthHandled = state.revenueRuns.some(
          (run) =>
            run.partnerId === partner.id &&
            run.periodStart === previousMonth.periodStart &&
            run.periodEnd === previousMonth.periodEnd &&
            run.status !== "failed" &&
            (!partner.autoDraft || run.status === "drafted" || run.status === "invoiced")
        );
        if (!previousMonthHandled) closedPeriods.set(periodKey(previousMonth.periodStart, previousMonth.periodEnd), previousMonth);
      }
      for (const failed of state.revenueRuns.filter(
        (run) => run.partnerId === partner.id && run.status === "failed" && isClosedBillingPeriod(partner, run, scheduledAt)
      )) {
        closedPeriods.set(periodKey(failed.periodStart, failed.periodEnd), {
          periodStart: failed.periodStart,
          periodEnd: failed.periodEnd
        });
      }
      for (const period of closedPeriods.values()) {
        if (isKissterraPartner(partner) && partner.autoDraft) continue;
        if (!(await automateClosedRevenuePeriod(env, state, partner, period.periodStart, period.periodEnd, scheduledAt))) {
          failures.push(`${partner.name} ${period.periodStart}–${period.periodEnd}`);
        }
      }

      if (partner.billingCadence === "weekly") {
        const accrualPeriod = currentWeekAccrualPeriod(scheduledAt, partner.billingTimezone);
        if (!(await automateCurrentRevenueAccrual(env, state, partner, accrualPeriod, scheduledAt))) {
          failures.push(`${partner.name} accrual through ${accrualPeriod.accruedThrough}`);
        }
      }

      if (partner.billingCadence === "monthly") {
        const accrualPeriod = currentMonthAccrualPeriod(scheduledAt, partner.billingTimezone);
        if (accrualPeriod) {
          if (!(await automateCurrentRevenueAccrual(env, state, partner, accrualPeriod, scheduledAt))) {
            failures.push(`${partner.name} accrual through ${accrualPeriod.accruedThrough}`);
          }
        }
      }
    }
    if (failures.length > 0) {
      const error = `Income automation failed for ${failures.join(", ")}`;
      state.automationRuns = state.automationRuns.map((run) =>
        run.id === automation.id
          ? { ...run, status: "failed", completedAt: new Date().toISOString(), error }
          : run
      );
      await savePersisted(env, state);
      throw new ApiError(502, error);
    }
    state.automationRuns = state.automationRuns.map((run) =>
      run.id === automation.id ? { ...run, status: "completed", completedAt: new Date().toISOString() } : run
    );
    await savePersisted(env, state);
    return "completed";
  } catch (error) {
    try {
      const state = await loadPersisted(env);
      state.automationRuns = state.automationRuns.map((run) =>
        run.id === automation.id
          ? {
              ...run,
              status: "failed",
              completedAt: new Date().toISOString(),
              error: error instanceof Error ? error.message : "Income automation failed"
            }
          : run
      );
      await savePersisted(env, state);
    } catch (finalizeError) {
      console.error(JSON.stringify({ event: "income_automation_finalize_failed", error: finalizeError instanceof Error ? finalizeError.message : String(finalizeError) }));
    }
    throw error;
  }
}

function boundedPageLimit(value: string | null): number {
  if (value === null) return bankMutationBatchSize;
  if (!/^\d+$/.test(value)) throw new ApiError(400, "Transaction limit must be a whole number");
  const limit = Number(value);
  if (limit < 1 || limit > bankMutationBatchSize) {
    throw new ApiError(400, `Transaction limit must be between 1 and ${bankMutationBatchSize}`);
  }
  return limit;
}

function opaqueCursor(value: string | null): string | null {
  if (!value) return null;
  if (value.length > 4096) throw new ApiError(400, "Transaction cursor is invalid");
  return value;
}

function transactionPageOptions(url: URL): TransactionPageOptions {
  const fromDate = url.searchParams.get("fromDate");
  const toDate = url.searchParams.get("toDate");
  if (!fromDate || !toDate) {
    throw new ApiError(400, "Transaction fromDate and toDate are required");
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)
    || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)
    || fromDate > toDate
    || toDate > financeOperatingDate()
  ) {
    throw new ApiError(400, "Transaction date range is invalid");
  }
  const rawSource = url.searchParams.get("source") ?? "all";
  if (!isBankSourceFilter(rawSource)) throw new ApiError(400, "Transaction source is invalid");
  const selectedSources = selectedBankSources(rawSource);
  const source = selectedSources.length === 1 ? selectedSources[0] : undefined;
  const sources = selectedSources.length > 1 ? selectedSources : undefined;
  const direction = url.searchParams.get("direction");
  if (direction !== null && direction !== "in" && direction !== "out") {
    throw new ApiError(400, "Transaction direction is invalid");
  }
  const order = url.searchParams.get("order") ?? "desc";
  if (order !== "asc" && order !== "desc") throw new ApiError(400, "Transaction order is invalid");
  const revolutEntity = url.searchParams.get("revolutEntity");
  if (revolutEntity !== null && (rawSource.includes(":") || source !== "revolut" || !isRevolutEntityView(revolutEntity))) {
    throw new ApiError(400, "Revolut entity filter is invalid");
  }
  const mercuryEntity = url.searchParams.get("mercuryEntity");
  if (mercuryEntity !== null && !mercuryEntities.some(entity => entity.id === mercuryEntity)) throw new ApiError(400, "Mercury entity filter is invalid");
  const slashEntity = url.searchParams.get("slashEntity");
  if (slashEntity !== null && !slashEntities.some(entity => entity.id === slashEntity)) throw new ApiError(400, "Slash entity filter is invalid");
  const wiseEntity = url.searchParams.get("wiseEntity");
  if (wiseEntity !== null && wiseEntity !== "dn" && wiseEntity !== "lmd") {
    throw new ApiError(400, "Transaction Wise entity is invalid");
  }
  const match = url.searchParams.get("match") ?? "all";
  if (match !== "all" && match !== "matched" && match !== "needs-review") {
    throw new ApiError(400, "Transaction category status is invalid");
  }
  const sortKey = url.searchParams.get("sort") ?? "date";
  const transactionSortKeys: readonly TransactionSortKey[] = [
    "account",
    "amount",
    "category",
    "company",
    "counterparty",
    "date",
    "direction",
    "document",
    "match",
    "period",
    "reference",
    "source",
    "team"
  ];
  if (!transactionSortKeys.includes(sortKey as TransactionSortKey)) {
    throw new ApiError(400, "Transaction sort is invalid");
  }
  const search = url.searchParams.get("search")?.trim();
  const accountId = url.searchParams.get("accountId")?.trim();
  const slashVirtualAccountId = url.searchParams.get("slashVirtualAccountId")?.trim();
  const category = url.searchParams.get("category")?.trim();
  const team = url.searchParams.get("team")?.trim();
  const groupType = url.searchParams.get("groupType")?.trim();
  const groupKey = url.searchParams.get("groupKey")?.trim();
  if (search && search.length > 200) throw new ApiError(400, "Transaction search is too long");
  if (accountId && accountId.length > 256) throw new ApiError(400, "Transaction account is invalid");
  if (slashVirtualAccountId && slashVirtualAccountId.length > 256) throw new ApiError(400, "Slash virtual account is invalid");
  if (category && category.length > 160) throw new ApiError(400, "Transaction category is invalid");
  if (team && team.length > 256) throw new ApiError(400, "Transaction owner is invalid");
  if (groupType && groupType !== "merchant" && groupType !== "card" && groupType !== "account") {
    throw new ApiError(400, "Transaction group type is invalid");
  }
  if (Boolean(groupType) !== Boolean(groupKey) || (groupKey?.length ?? 0) > 512) {
    throw new ApiError(400, "Transaction group filter is invalid");
  }
  return {
    fromDate,
    toDate,
    hideCards:url.searchParams.get("hideCards")==="1",
    ...(rawSource.includes(":") ? { sourceChoices: new Set(selectedBankChoices(rawSource)) } : {}),
    ...(source ? { source } : {}),
    ...(sources ? { sources } : {}),
    ...(direction ? { direction } : {}),
    ...(revolutEntity ? { revolutEntity } : {}),
    ...(wiseEntity ? { wiseEntity } : {}),
    ...(mercuryEntity ? { mercuryEntity: mercuryEntity as import("../shared/types").MercuryEntity } : {}),
    ...(slashEntity ? { slashEntity: slashEntity as SlashEntity } : {}),
    ...(accountId ? { accountId } : {}),
    ...(slashVirtualAccountId ? { slashVirtualAccountId } : {}),
    ...(category ? { category } : {}),
    ...(team ? { team } : {}),
    ...(groupType ? { groupType: groupType as BankActivityGroupType, groupKey } : {}),
    ...(search ? { search } : {}),
    match,
    sortKey: sortKey as TransactionSortKey,
    order,
    cursor: opaqueCursor(url.searchParams.get("cursor")),
    limit: boundedPageLimit(url.searchParams.get("limit"))
  };
}

function analyticsCategoryCompaniesOptions(url: URL): {
  fromDate: string;
  toDate: string;
  direction: "in" | "out";
  currency: string;
  category: string;
  cursor: string | null;
  limit: number;
} {
  const range = bankAnalyticsDateRange(url);
  const direction = url.searchParams.get("direction");
  if (direction !== "in" && direction !== "out") {
    throw new ApiError(400, "Analytics category direction is invalid");
  }
  const currency = url.searchParams.get("currency")?.trim().toUpperCase() ?? "";
  if (!/^[A-Z0-9]{2,12}$/.test(currency)) {
    throw new ApiError(400, "Analytics category currency is invalid");
  }
  const rawCategory = url.searchParams.get("category")?.trim() ?? "";
  const category = transactionBusinessCategory(rawCategory);
  if (!rawCategory || category.length > 160) {
    throw new ApiError(400, "Analytics category is invalid");
  }
  return {
    ...range,
    direction,
    currency,
    category,
    cursor: opaqueCursor(url.searchParams.get("cursor")),
    limit: boundedPageLimit(url.searchParams.get("limit"))
  };
}

async function getPartnerReportData(env: Env, kind: PartnerReportKind) {
  const state = await loadPersisted(env);
  return buildPartnerReportData({
    asOf: new Date().toISOString(), cashFlowSnapshots: state.cashFlowSnapshots, fxRates: state.fxRates,
    invoices: assignMeritStyleDraftNumbers(state.invoices), paymentAllocations: state.paymentAllocations,
    providers: state.providers, receivables: state.manualReceivables
  }, kind);
}

async function handleApi(
  request: Request,
  env: Env,
  session: DashboardSession,
  executionContext?: { waitUntil(promise: Promise<unknown>): void }
): Promise<Response> {
  const url = new URL(request.url);

  try {
    if (url.pathname.startsWith("/api/manual-bank-transactions")) {
      return (await handleManualBankApi(request, env, session))!;
    }
    if (url.pathname.startsWith("/api/partner-updates")) {
      if (session.role !== "administrator" || !canSharePartnerUpdates(session.username)) throw new ApiError(403, "Partner sharing requires administrator access for Ali, Ali M or Alaa.");
      partnerSender(env, session.username);
      if (url.pathname === "/api/partner-updates" && request.method === "GET") return json({ recipients: partnerRecipients(env).map(user => user.username) });
      const match = url.pathname.match(/^\/api\/partner-updates\/([a-f0-9-]{36})(\/retry)?$/);
      if (!match) throw new ApiError(404, "Partner update was not found.");
      const job = env.PARTNER_UPDATES.getByName(match[1]);
      if (request.method === "GET" && !match[2]) {
        const status = await job.status();
        if (!status) throw new ApiError(404, "Partner update was not found.");
        return json(status);
      }
      if (request.method !== "POST") throw new ApiError(405, "Method not allowed.");
      if (request.headers.get("Origin") !== url.origin) throw new ApiError(403, "Open partner sharing from this website.");

      let input: unknown;
      try { input = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 1024))); }
      catch { throw new ApiError(400, "Choose and confirm the recipients before sending."); }
      if (!isRecord(input) || input.confirmed !== true) throw new ApiError(400, "Confirm the recipients before sending.");
      if (match[2]) return json(await job.retry(session.username), { status: 202 });
      const existing = await job.status();
      if (existing) return json(existing);
      if (!validPartnerRecipients(input.recipients) || (input.reportKind !== "cash-flow" && input.reportKind !== "open-invoices")) {
        throw new ApiError(400, "Choose and confirm the recipients before sending.");
      }
      partnerRecipients(env, input.recipients);
      return json(await job.start(match[1], session.username, await getPartnerReportData(env, input.reportKind), input.recipients, input.reportKind), { status: 202 });
    }
    const redTrackResponse = await handleRedTrackApi(request, env);
    if (redTrackResponse) return redTrackResponse;
    const statementResponse = await handleAmexStatementApi(request, env);
    if (statementResponse) return statementResponse;
    const contractResponse = await handleCompanyDocumentApi(request, env);
    if (contractResponse) return contractResponse;
    const trackerResponse = await handleTrackerApi(request, env);
    if (trackerResponse) return trackerResponse;
    const documentResponse = await handleDocumentApi(request, env);
    if (documentResponse) return documentResponse;

    if (url.pathname === "/api/telegram/status" && request.method === "GET") return json(await getTelegramWebhookInfo(env));
    if (url.pathname === "/api/telegram/configure" && request.method === "POST") { await env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding").pollOnboarding(); return json(await getTelegramWebhookInfo(env)); }
    if (url.pathname === "/api/project-reports" || url.pathname === "/api/project-reports/leadpier") {
      if (session.role !== "administrator" || request.headers.get("origin") !== url.origin)
        throw new ApiError(403,"Administrator and same origin required");
      if (request.method !== "POST" || !request.headers.get("content-type")?.startsWith("application/json"))
        throw new ApiError(400,"Use a JSON report request");
      if(url.pathname === "/api/project-reports/leadpier") {
        let input:unknown;
        try { input=JSON.parse(new TextDecoder().decode(await boundedBytes(request.body,128*1024))); }
        catch {throw new ApiError(400,"Use a single Users report under 128 KB.");}
        try { return json(readLeadPierUsers(input),{headers:{"Cache-Control":"private, no-store"}}); }
        catch (e) {throw new ApiError(400,e instanceof Error?e.message:"Invalid Users report.");}
      }
      const {source, through} = await request.json() as {source:string; through:string};
      try { if(typeof through!=="string") throw Error(); checkPeriod(through); }
      catch { throw new ApiError(400,"Choose a completed day."); }
      const client=getConvexClient(env), serviceToken=getConvexServiceToken(env);
      const settings={headers:{"Cache-Control":"private, no-store"}};
      if(source==="QuinStreet"){
        const {revenuePartners}=await loadPersisted(env);
        try {
          const data=await pullConfiguredQuin(through,revenuePartners,(rule,periodStart,periodEnd)=>
            fetchQuinStreetRevenue(client,serviceToken,key=>envString(env,key),rule,
              {preset:"custom",periodStart,periodEnd,timezone:rule.billingTimezone},revenuePartners,true));
          return json(data,settings);
        } catch {
          throw new ApiError(409,"Check both QuinStreet reporting rules, daily coverage and lead/click totals.");
        }
      }
      if(source!=="Lead Prosper") throw new ApiError(400,"Unknown reporting connection.");
      const token=envString(env,"LEAD_PROSPER_REPORT_TOKEN");
      if(!token) throw new ApiError(409,"A read-only Lead Prosper token is required on the server.");
      const lease={through,leaseId:crypto.randomUUID(),serviceToken};
      const claim=await client.mutation(api.integrationSync.claimProsper,lease);
      if(claim.cached) return json(JSON.parse(claim.cached),settings);
      if(!claim.acquired) throw new ApiError(429,"Lead Prosper is busy. Retry after the current report finishes.");
      try {
        const report=await pullProsper(through,token);
        await client.mutation(api.integrationSync.finishProsper,{...lease,totals:JSON.stringify(report),retryAt:0});
        return json(report,settings);
      } catch(e) {
        const retryAt=e instanceof ReportFailure?e.retryAt:0;
        await client.mutation(api.integrationSync.finishProsper,{...lease,retryAt}).catch(()=>undefined);
        throw new ApiError(409,e instanceof ReportFailure?e.message:"Unable to verify the report.");
      }
    }
    if(url.pathname==="/api/finance-book/draft" && request.method==="POST"){
      if(session.role!=="administrator" || request.headers.get("origin")!==url.origin)throw new ApiError(403,"Administrator required");
      const {providerId,lines}=await request.json() as {providerId:string,lines:Array<{key:string,version:number}>};
      try{
        const invoiceNumber=await getConvexClient(env).mutation(api.financeBook.weeklyDraft,{serviceToken:getConvexServiceToken(env),providerId,lines});
        return json({invoiceNumber});
      }catch(e){throw new ApiError(409,e&&typeof e==="object"&&"data" in e&&typeof e.data==="string"?e.data:"Could not reserve this draft. Check the Merit series and existing invoices.")}
    }
    if (url.pathname === "/api/finance-book") {
      if (session.role !== "administrator" && session.role !== "finance-operator") throw new ApiError(403,"Finance access required");
      const client = getConvexClient(env);
      const auth = { serviceToken: getConvexServiceToken(env), financeOnly: session.role === "finance-operator" };
      if(request.method === "GET") return json({...await client.query(api.financeBook.list, {...auth,cursor:url.searchParams.get("cursor")}),hour:automationHour((env as {INCOME_HOUR_BEIRUT?:string}).INCOME_HOUR_BEIRUT)},{headers:{"Cache-Control":"private, no-store"}});
      if(request.method !== "POST") throw new ApiError(405,"Use GET or POST");
      if(request.headers.get("origin")!==url.origin) throw new ApiError(403,"Same-origin request required.");
      if(!request.headers.get("content-type")?.startsWith("application/json")) throw new ApiError(400,"Expected JSON");
      const {item,version,id} = await request.json() as {item:import("../shared/financeClose").Entry,version:number,id:string};
      try {return json(await client.mutation(api.financeBook.write,{...auth,by:session.username,id,item,version}));}
      catch (err) {
        const reason = err && typeof err === "object" && "data" in err ? err.data : undefined;
        throw new ApiError(409,typeof reason === "string"?reason:"Could not post this entry. Refresh and check the fields.");
      }
    }
    if (url.pathname === "/api/transactions/lookup" && request.method === "GET") return json(await getConvexClient(env).query(api.banking.getTransaction, { serviceToken: getConvexServiceToken(env), id: url.searchParams.get("id") ?? "" }));
    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "finance-dash-worker", time: new Date().toISOString() });
    }

    if (url.pathname === "/api/dashboard" && request.method === "GET") {
      return json(await getSnapshot(env));
    }

    if (["/api/media-spend/wagner", "/api/media-spend/wagner/dimensions"].includes(url.pathname) && request.method === "GET") {
      return handleWagnerSpendApi(url, envString(env, "WAGNER_API_KEY"), wagnerSpendStore(getConvexClient(env), getConvexServiceToken(env)));
    }

    if (url.pathname === "/api/media-spend" && request.method === "GET") {
      const range = mediaSpendRange(
        url.searchParams.get("fromDate") ?? undefined,
        url.searchParams.get("toDate") ?? undefined
      );
      return json(await readMediaSpend(env, range.fromDate, range.toDate));
    }

    if (url.pathname === "/api/media-spend/assignments" && request.method === "GET") {
      try {
        return json(await getConvexClient(env).query(api.mediaFunding.listSpendAssignments, {
          serviceToken: getConvexServiceToken(env)
        }));
      } catch (error) {
        return mediaFundingStorageError(error);
      }
    }

    if (url.pathname === "/api/media-spend/sync" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as { fromDate?: string; toDate?: string } | null;
      const range = mediaSpendRange(body?.fromDate, body?.toDate);
      await syncMediaSpend(env, range.fromDate, range.toDate);
      return json({ ok: true });
    }

    if (url.pathname === "/api/media-funding/flex-cognitive") return await handleCognitiveFunds(request, env, session);
    if (url.pathname === "/api/media-funding/open-balances" && request.method === "GET") {
      if (session.role !== "administrator") throw new ApiError(403, "Finance access required");
      return json(await getConvexClient(env).query(api.mediaFunding.openBalances, { serviceToken: getConvexServiceToken(env) }));
    }
    if (url.pathname === "/api/media-funding/companies" && request.method === "GET") {
      return json(await getConvexClient(env).query(api.mediaFunding.listSupplierCompanies, { serviceToken: getConvexServiceToken(env) }));
    }
    if (url.pathname === "/api/media-funding" && request.method === "GET") {
      return json(await readMediaFunding(env, session.role === "administrator"));
    }

    if (url.pathname === "/api/media-funding/providers" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!isRecord(body)) throw new ApiError(400, "Funding provider details are required");
      return json(
        await createMediaFundingProvider(env, body as unknown as CreateMediaFundingProviderPayload),
        { status: 201 }
      );
    }

    const mediaFundingProviderMatch = url.pathname.match(/^\/api\/media-funding\/providers\/([^/]+)$/);
    if (mediaFundingProviderMatch && request.method === "PATCH") {
      const body = await request.json().catch(() => null);
      if (!isRecord(body)) throw new ApiError(400, "Funding provider details are required");
      await updateMediaFundingProvider(
        env,
        decodeURIComponent(mediaFundingProviderMatch[1]),
        body as unknown as UpdateMediaFundingProviderPayload
      );
      return json({ ok: true });
    }
    if (mediaFundingProviderMatch && request.method === "DELETE") {
      await deleteMediaFundingProvider(env, decodeURIComponent(mediaFundingProviderMatch[1]));
      return json({ ok: true });
    }

    if (url.pathname === "/api/media-funding/entries" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!isRecord(body)) throw new ApiError(400, "Funding entry details are required");
      return json(
        await createMediaFundingEntry(env, body as unknown as CreateMediaFundingEntryPayload),
        { status: 201 }
      );
    }

    const mediaFundingEntryMatch = url.pathname.match(/^\/api\/media-funding\/entries\/([^/]+)$/);
    if (mediaFundingEntryMatch && request.method === "DELETE") {
      await deleteMediaFundingEntry(env, decodeURIComponent(mediaFundingEntryMatch[1]));
      return json({ ok: true });
    }

    if (url.pathname === "/api/media-funding/payment-methods" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!isRecord(body)) throw new ApiError(400, "Payment method details are required");
      const payload = body as unknown as SetMediaPaymentMethodsPayload;
      try {
        const result = await getConvexClient(env).mutation(api.mediaFunding.setPaymentMethods, {
          serviceToken: getConvexServiceToken(env), targets: payload.targets, method: payload.method,
          reference: payload.reference, effectiveFrom: payload.effectiveFrom, updatedAt: new Date().toISOString()
        });
        await rebuildMediaFundingRange(env, result);
        return json(result);
      } catch (error) { return mediaFundingStorageError(error); }
    }

    if (url.pathname === "/api/media-funding/assignments" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!isRecord(body)) throw new ApiError(400, "Funding assignment details are required");
      return json(await assignMediaFundingTargets(env, body as unknown as AssignMediaFundingTargetsPayload));
    }

    const mediaFundingAssignmentMatch = url.pathname.match(/^\/api\/media-funding\/assignments\/([^/]+)$/);
    if (mediaFundingAssignmentMatch && request.method === "DELETE") {
      return json(await deleteMediaFundingAssignment(
        env,
        decodeURIComponent(mediaFundingAssignmentMatch[1])
      ));
    }

    if (url.pathname === "/api/analytics" && request.method === "GET") {
      const range = bankAnalyticsDateRange(url);
      const coverage = await getConvexClient(env).query(api.banking.getActivityCoverage, {
        serviceToken: getConvexServiceToken(env),
        connections: await bankStorageConnectionDirectory(env),
        fromDate: range.fromDate,
        toDate: range.toDate
      });
      // History completeness is independent of calculating the records already stored.
      // Bank history controls own backfill/retry; a denied source must not block all totals.
      const response = await getBankAnalyticsSnapshot(env, range);
      if (response.status !== 200) return response;
      return json({ ...await response.json() as BankAnalyticsSnapshot, coverage });
    }

    if (url.pathname === "/api/analytics/category-companies" && request.method === "GET") {
      const options = analyticsCategoryCompaniesOptions(url);
      const result = await getConvexClient(env).query(api.banking.getAnalyticsCategoryCompaniesPage, {
        serviceToken: getConvexServiceToken(env),
        fromDate: options.fromDate,
        toDate: options.toDate,
        direction: options.direction,
        currency: options.currency,
        category: options.category,
        paginationOpts: {
          cursor: options.cursor,
          numItems: options.limit
        }
      });
      const response: BankAnalyticsCategoryCompaniesPage = {
        version: 1,
        fromDate: options.fromDate,
        toDate: options.toDate,
        direction: options.direction,
        currency: options.currency,
        category: options.category,
        companies: result.companies,
        continueCursor: result.isDone ? null : result.continueCursor,
        isDone: result.isDone
      };
      return json(response);
    }

    if (url.pathname === "/api/transactions/export" && request.method === "GET") {
      const options = transactionPageOptions(url);
      const coverage = await getConvexClient(env).query(api.banking.getActivityCoverage, {
        serviceToken: getConvexServiceToken(env),
        connections: await bankConnectionDirectory(env),
        source: options.source,
        fromDate: options.fromDate,
        toDate: options.toDate
      });
      const selectedCoverage = selectedActivityCoverage(options, coverage);
      if (selectedCoverage.some(item => item.missingRanges.length > 0)) {
        throw new ApiError(409, "Bank history for the selected dates is incomplete. Wait for history sync to finish before downloading.");
      }
      const collected = await collectActivityTransactions(env, { ...options, cursor: null }, 50_000);
      return json({ fromDate: options.fromDate, toDate: options.toDate, transactions: collected.transactions,
        totalCount: collected.transactions.length, isDone: true, continueCursor: null });
    }

    if (url.pathname === "/api/transactions/summary" && request.method === "GET") {
      const options = transactionPageOptions(url);
      for (const source of options.sources ?? (options.source ? [options.source] : [])) {
        if (source !== "amex" && !bankSourceConfigured(env, source)) throw new ApiError(409, `${source} is not configured for transaction sync`);
      }
      return json(await readBankActivitySummary(env, options));
    }

    if (url.pathname === "/api/transactions" && request.method === "GET") {
      const startedAt = Date.now();
      const options = transactionPageOptions(url);
      for (const source of options.sources ?? (options.source ? [options.source] : [])) {
        if (source !== "amex" && !bankSourceConfigured(env, source)) throw new ApiError(409, `${source} is not configured for transaction sync`);
      }
      const page = await readScopedTransactionPage(env, options);
      const durationMs = Date.now() - startedAt;
      console.log(JSON.stringify({
        event: "transaction_page_loaded",
        durationMs,
        fromDate: page.fromDate,
        toDate: page.toDate,
        source: page.source ?? "all",
        direction: page.direction ?? "all",
        transactions: page.transactions.length,
        isDone: page.isDone
      }));
      return json(page, { headers: { "server-timing": `transactions;dur=${durationMs}` } });
    }

    if (url.pathname === "/api/transactions/sync" && request.method === "GET") {
      const key = url.searchParams.get("key")?.trim();
      if (!key || key.length > 512) throw new ApiError(400, "Historical transaction sync key is invalid");
      const job = await getConvexClient(env).query(api.bankSync.getBackfill, {
        serviceToken: getConvexServiceToken(env),
        key
      });
      if (!job) throw new ApiError(404, "Historical transaction sync job was not found");
      if (job.status === "failed") {
        return json(
          { ...job, message: job.lastError ?? "Historical transaction sync failed" },
          { status: 409 }
        );
      }
      if (job.status !== "complete") {
        const run = runBankBackfillJob(env, job.key).catch((error: unknown) => {
          console.error(JSON.stringify({
            event: "historical_bank_sync_failed",
            source: job.source,
            fromDate: job.fromDate,
            toDate: job.toDate,
            error: error instanceof Error ? error.message : String(error)
          }));
          throw error;
        });
        if (executionContext) executionContext.waitUntil(run);
        else void run.catch(() => undefined);
      }
      return json(job, job.status === "complete"
        ? undefined
        : { status: 202, headers: { "Retry-After": "5" } });
    }

    if (url.pathname === "/api/transactions/slash-metadata-repair" && request.method === "POST") {
      const repair = await enqueueSlashMetadataRepair(env);
      if (!repair) return json({ status: "complete" });
      const run = runBankBackfillJob(env, repair.job.key).catch((error: unknown) => {
        console.error(JSON.stringify({
          event: "slash_metadata_repair_failed",
          fromDate: repair.range.fromDate,
          toDate: repair.range.toDate,
          error: error instanceof Error ? error.message : String(error)
        }));
        throw error;
      });
      if (executionContext) executionContext.waitUntil(run);
      else void run.catch(() => undefined);
      return json(
        { status: "repairing", key: repair.job.key, ...repair.range },
        { status: 202, headers: { "Retry-After": "5" } }
      );
    }

    if (url.pathname === "/api/transactions/sync" && request.method === "POST") {
      const payload = (await request.json()) as Partial<{
        source: BankTransactionSource;
        fromDate: string;
        toDate: string;
      }>;
      if (
        payload.source !== "wise"
        && payload.source !== "revolut"
        && payload.source !== "slash"
        && payload.source !== "amex"
        && payload.source !== "mercury"
      ) {
        throw new ApiError(400, "Historical transaction sync source is invalid");
      }
      const dateRange = parseSlashTransactionDateRange(payload.fromDate, payload.toDate);
      if (!dateRange) throw new ApiError(400, "Historical transaction sync date range is required");
      let queued = await enqueueBankBackfill(env, payload.source, dateRange);
      if (queued.status === "failed") {
        queued = await getConvexClient(env).mutation(api.bankSync.retryBackfill, {
          serviceToken: getConvexServiceToken(env),
          key: queued.key,
          connectionKey: queued.connectionKey
        });
      }
      const run = runBankBackfillJob(env, queued.key).catch((error: unknown) => {
        console.error(JSON.stringify({
          event: "historical_bank_sync_failed",
          source: payload.source,
          fromDate: dateRange.fromDate,
          toDate: dateRange.toDate,
          error: error instanceof Error ? error.message : String(error)
        }));
        throw error;
      });
      if (executionContext) executionContext.waitUntil(run);
      else void run.catch(() => undefined);
      return json(
        { status: "queued", key: queued.key, source: payload.source, ...dateRange },
        { status: 202, headers: { "Retry-After": "5" } }
      );
    }

    if (url.pathname === "/api/invoice-payment-candidates" && request.method === "GET") {
      const currency = url.searchParams.get("currency")?.trim().toUpperCase();
      if (!currency) throw new ApiError(400, "Invoice payment candidate currency is required");
      return json(await invoicePaymentCandidates(
        env,
        currency,
        boundedPageLimit(url.searchParams.get("limit")),
        url.searchParams.get("cursor")
      ));
    }

    const paymentSuggestionsMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/payment-suggestions$/);
    if (paymentSuggestionsMatch && request.method === "GET") {
      const convex = getConvexClient(env);
      const serviceToken = getConvexServiceToken(env);
      const state = await convex.query(api.dashboard.getState, { serviceToken });
      const invoice = state?.invoices.find(item => item.id === decodeURIComponent(paymentSuggestionsMatch[1]));
      if (!state || !invoice) throw new ApiError(404, "Invoice not found");
      return json(await loadInvoicePaymentSuggestions({
        invoice, invoices: state.invoices, allocations: state.paymentAllocations, providers: state.providers,
        getTransaction: id => convex.query(api.banking.getTransaction, { serviceToken, id }),
        getPage: cursor => invoicePaymentCandidates(env, invoice.currency, 200, cursor)
      }));
    }

    if (url.pathname === "/api/management-report" && request.method === "GET") {
      return json(await getManagementReportDashboard(env));
    }
    if (url.pathname === "/api/management-report/upload" && request.method === "POST") {
      return handleManagementReportUpload(request, env, session.username);
    }

    if (url.pathname === "/api/expense-documents/upload" && request.method === "POST") {
      const contentType = request.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
      const declaredLength = Number(request.headers.get("content-length"));
      if (Number.isFinite(declaredLength) && declaredLength > maximumExpenseDocumentBytes) {
        throw new ApiError(413, "Expense documents cannot exceed 10 MB");
      }
      const bytes = new Uint8Array(await request.arrayBuffer());
      const storageId = await uploadExpenseDocumentToConvex(env, bytes, contentType);
      return json({ storageId, size: bytes.byteLength }, { status: 201 });
    }

    const expenseDocumentMatch = url.pathname.match(/^\/api\/expense-documents\/([^/]+)$/);
    if (expenseDocumentMatch && request.method === "GET") {
      const document = await storedExpenseDocument(env, decodeURIComponent(expenseDocumentMatch[1]));
      if (!document) throw new ApiError(404, "Expense document not found");
      const storageUrl = await expenseDocumentUrl(env, document.storageId);
      if (!storageUrl) throw new ApiError(404, "Expense document file not found");
      const original = await fetch(storageUrl);
      if (!original.ok) throw new ApiError(original.status === 404 ? 404 : 502, "Expense document file could not be loaded");
      return new Response(original.body, {
        headers: {
          "Content-Type": document.contentType,
          "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }

    if (url.pathname === "/api/admin/wise/reset-preview" && request.method === "GET") {
      return json(await getWiseResetPreview(env));
    }

    if (url.pathname === "/api/admin/wise/reset" && request.method === "POST") {
      const payload = (await request.json()) as { confirmation?: string };
      return json(await resetWiseImports(env, payload.confirmation));
    }

    if(url.pathname==="/api/merit/receipts" && request.method==="POST"){
      if(session.role!=="administrator"||request.headers.get("origin")!==url.origin)throw new ApiError(403,"Administrator required");
      try {
        return json(await postReceipt(getConvexClient(env),getConvexServiceToken(env),session.username,request,
          (env as Env & {MERIT_RECEIPT_BANKS?:string}).MERIT_RECEIPT_BANKS,
          id=>fetchMeritJson(env,"/v2/getinvoice",{Id:id,AddAttachment:false}),
          async payload=>{
            const body=JSON.stringify(payload);
            const result=await fetch(await meritUrl(env,"/v2/sendpayment",body),{method:"POST",headers:{"Content-Type":"application/json"},body,redirect:"error",signal:AbortSignal.timeout(15000)});
            if(!result.ok)throw Error("Verify the receipt in Merit before proceeding.");
          }));
      }catch{return json({message:"Review the invoice, earlier payments and bank mapping in Merit. Check status before taking further action."},{status:409})}
    }
    if (url.pathname === "/api/merit/sync" && (request.method === "GET" || request.method === "POST")) {
      if (request.method === "POST") {
        if (!env.MERIT_API_ID || !env.MERIT_API_KEY) throw new ApiError(503, "Merit is not configured");
        await syncMeritActivity(env);
        await runInvoicePaymentMatching(env, false);
      }
      return json(await getConvexClient(env).query(api.integrationSync.status, { serviceToken: getConvexServiceToken(env), key: "merit" }));
    }
    if (url.pathname === "/api/revenue/quinstreet-mtd" && (request.method === "GET" || request.method === "POST")) {
      const state = await loadPersisted(env);
      const rows = request.method === "POST"
        ? await syncQuinStreetMonthly(getConvexClient(env), getConvexServiceToken(env), state.revenuePartners,
            (partner, period) => fetchRevenuePartnerRevenue(env, partner, period, state.revenuePartners), new Date(), true)
        : await readQuinStreetMonthly(getConvexClient(env), getConvexServiceToken(env), state.revenuePartners);
      return json(rows);
    }

    if (url.pathname === "/api/sync" && request.method === "POST") {
      const syncResults = await Promise.allSettled([
        syncLatestBankActivity(env),
        syncMeritActivity(env)
      ]);
      await runInvoicePaymentMatching(env, false);
      const failure = syncResults.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") {
        const reason = failure.reason instanceof Error ? failure.reason.message : String(failure.reason);
        console.error(JSON.stringify({ event: "manual_sync_failed", error: reason }));
        throw new ApiError(502, `Financial data sync failed: ${reason}`, { cause: failure.reason });
      }
      await rebuildProfitDistributionCache(env);
      return json(await getSnapshot(env, { refreshFxRates: true }));
    }

    if (url.pathname === "/api/merit/default-taxes/sync" && request.method === "POST") {
      return json(await syncMeritTaxDefaults(env));
    }

    if (url.pathname === "/api/wise/import-statement" && request.method === "POST") {
      return json(await importWiseStatement(env, (await request.json()) as ImportWiseStatementPayload));
    }

    if (url.pathname === "/api/revenue/sync" && request.method === "POST") {
      return json(await syncRevenue(env, (await request.json()) as SyncRevenuePayload));
    }

    if (url.pathname === "/api/revenue/draft" && request.method === "POST") {
      return json(await draftRevenueRun(env, (await request.json()) as DraftRevenueRunPayload), { status: 201 });
    }

    if (url.pathname === "/api/providers" && request.method === "POST") {
      return json(await createProvider(env, (await request.json()) as CreateProviderPayload), { status: 201 });
    }

    const providerMatch = url.pathname.match(/^\/api\/providers\/([^/]+)$/);
    if (providerMatch && request.method === "PUT") {
      return json(await updateProvider(env, providerMatch[1], (await request.json()) as UpdateProviderPayload));
    }
    if (providerMatch && request.method === "DELETE") {
      return json(await deleteProvider(env, providerMatch[1]));
    }

    const revenuePartnerMatch = url.pathname.match(/^\/api\/revenue-partners\/([^/]+)$/);
    if (url.pathname === "/api/revenue-partners" && request.method === "POST") {
      return json(await createRevenuePartner(env, (await request.json()) as CreateRevenuePartnerPayload), { status: 201 });
    }
    if (revenuePartnerMatch && request.method === "PUT") {
      return json(await updateRevenuePartner(env, revenuePartnerMatch[1], (await request.json()) as UpdateRevenuePartnerPayload));
    }
    if (revenuePartnerMatch && request.method === "DELETE") {
      return json(await deleteRevenuePartner(env, revenuePartnerMatch[1]));
    }

    const transactionCategoryDefinitionMatch = url.pathname.match(/^\/api\/settings\/categories\/([^/]+)$/);
    if (url.pathname === "/api/settings/categories" && request.method === "POST") {
      return json(await createTransactionCategory(env, (await request.json()) as CreateTransactionCategoryPayload), { status: 201 });
    }
    if (transactionCategoryDefinitionMatch && request.method === "PUT") {
      return json(
        await updateTransactionCategoryDefinition(
          env,
          decodeURIComponent(transactionCategoryDefinitionMatch[1]),
          (await request.json()) as UpdateTransactionCategoryDefinitionPayload
        )
      );
    }
    if (transactionCategoryDefinitionMatch && request.method === "DELETE") {
      return json(await deleteTransactionCategoryDefinition(env, decodeURIComponent(transactionCategoryDefinitionMatch[1])));
    }

    if (url.pathname === "/api/settings/ai" && request.method === "POST") {
      return json(await saveAiSettings(env, (await request.json()) as SaveAiSettingsPayload));
    }

    if (url.pathname === "/api/ai/models" && request.method === "GET") {
      return json(await listOpenRouterZdrModels());
    }

    if (url.pathname === "/api/ai/prompt" && request.method === "POST") {
      return json(await runAiPrompt(env, (await request.json()) as AiPromptPayload));
    }

    if (url.pathname === "/api/matches" && request.method === "POST") {
      return json(await matchTransaction(env, (await request.json()) as MatchTransactionPayload));
    }

    const transactionCompanyMatch = url.pathname.match(/^\/api\/transactions\/([^/]+)\/company$/);
    if (transactionCompanyMatch && request.method === "POST") {
      const body: unknown = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new ApiError(400, "A company selection is required");
      }
      const providerId = "providerId" in body && typeof body.providerId === "string"
        ? body.providerId.trim()
        : "";
      const scope = "scope" in body ? body.scope : undefined;
      if (!providerId || providerId.length > 256) {
        throw new ApiError(400, "A valid company selection is required");
      }
      if (scope !== undefined && scope !== "transaction" && scope !== "merchant") {
        throw new ApiError(400, "Company update scope must be transaction or merchant");
      }
      return json(await matchTransaction(env, {
        transactionId: decodeURIComponent(transactionCompanyMatch[1]),
        providerId,
        scope: scope === "merchant" ? "merchant" : "transaction"
      }, true));
    }

    if (url.pathname === "/api/transactions/auto-categorize" && request.method === "POST") {
      return json(await autoCategorizeTransactions(env, ((await request.json()) ?? {}) as AutoCategorizeTransactionsPayload));
    }

    if (url.pathname === "/api/invoices/auto-match-payments" && request.method === "POST") {
      return json(await autoMatchInvoicePayments(env));
    }

    const transactionInvoiceMatch = url.pathname.match(/^\/api\/transactions\/([^/]+)\/invoice-match$/);
    if (transactionInvoiceMatch && request.method === "POST") {
      return json(
        await matchInvoicePayment(
          env,
          decodeURIComponent(transactionInvoiceMatch[1]),
          (await request.json()) as MatchInvoicePaymentPayload
        )
      );
    }

    const teamMatch = url.pathname.match(/^\/api\/transactions\/([^/]+)\/team$/);
    if (teamMatch && request.method === "POST") {
      const body = (await request.json()) as { teamId?: string | null };
      return json(await assignTransactionTeam(env, { transactionId: teamMatch[1], teamId: body.teamId || undefined }));
    }

    const categoryMatch = url.pathname.match(/^\/api\/transactions\/([^/]+)\/category$/);
    if (categoryMatch && request.method === "POST") {
      const body = (await request.json()) as { category?: string; scope?: "transaction" | "merchant" };
      return json(
        await updateTransactionCategory(env, {
          transactionId: categoryMatch[1],
          category: body.category ?? "",
          scope: body.scope === "merchant" ? "merchant" : "transaction"
        })
      );
    }

    if (url.pathname === "/api/distribution/adjustments" && request.method === "POST") {
      return json(await saveProfitDistributionAdjustment(env, (await request.json()) as SaveProfitDistributionAdjustmentPayload));
    }

    if (url.pathname === "/api/teams" && request.method === "POST") {
      return json(await createTeam(env, (await request.json()) as CreateTeamPayload), { status: 201 });
    }

    if (url.pathname === "/api/invoices" && request.method === "POST") {
      return json(await createInvoice(env, (await request.json()) as CreateInvoicePayload), { status: 201 });
    }

    if (url.pathname === "/api/expenses" && request.method === "POST") {
      return json(await createExpense(env, (await request.json()) as CreateExpensePayload), { status: 201 });
    }

    const expensePaymentMatch = url.pathname.match(/^\/api\/expenses\/([^/]+)\/match-payment$/);
    if (expensePaymentMatch && request.method === "POST") {
      return json(
        await matchExpensePayment(
          env,
          decodeURIComponent(expensePaymentMatch[1]),
          (await request.json()) as MatchExpensePaymentPayload
        )
      );
    }

    if (url.pathname === "/api/invoices" && request.method === "DELETE") {
      if (request.headers.get("Origin") !== url.origin) throw new ApiError(403, "Delete invoices from this dashboard.");
      const payload = (await request.json()) as Partial<DeleteInvoicesPayload> | null;
      return json(await deleteInvoiceDrafts(env, Array.isArray(payload?.invoiceIds) ? payload.invoiceIds : []));
    }

    const invoiceDuplicatePreviewMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/duplicate-preview$/);
    if (invoiceDuplicatePreviewMatch && request.method === "GET") {
      return json(await previewInvoiceDuplicate(env, decodeURIComponent(invoiceDuplicatePreviewMatch[1])));
    }

    const replacementMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/replacement$/);
    if (replacementMatch && request.method === "POST") {
      assertMeritWriteConfiguration(env);
      const state = await loadPersisted(env);
      const invoice = state.invoices.find(i => i.id === decodeURIComponent(replacementMatch[1]));
      if (!invoice?.meritReplacementId) throw new ApiError(409, "No pending replacement");
      return json(await replaceMeritInvoice(getConvexClient(env), getConvexServiceToken(env), (path, body) => replacementRequest((p, b) => meritUrl(env, p, b), path, body), invoice, undefined, state.providers, await fetchMeritTaxes(env)));
    }
    const invoiceBackupMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/backup$/);
    if (invoiceBackupMatch && request.method === "GET") {
      const files = await getConvexClient(env).query(api.meritReplacements.files, { serviceToken: getConvexServiceToken(env), invoiceId: decodeURIComponent(invoiceBackupMatch[1]) });
      const isJson = url.searchParams.get("format") === "json";
      const file = isJson ? files.original : files.pdf;
      if (!file) throw new ApiError(404, "Original backup is not available yet");
      const response = await fetch(file, { signal: AbortSignal.timeout(30_000) });
      return new Response(response.body, { status: response.status, headers: { "Content-Type": isJson ? "application/json" : "application/pdf", "Content-Disposition": `attachment; filename="original-invoice.${isJson ? "json" : "pdf"}"`, "Cache-Control": "private, no-store" } });
    }
    const invoicePdfMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/pdf$/);
    if (invoicePdfMatch && request.method === "GET") {
      return downloadInvoicePdf(env, decodeURIComponent(invoicePdfMatch[1]));
    }

    if (url.pathname === "/api/receivables" && request.method === "POST") {
      return json(await createManualReceivable(env, (await request.json()) as CreateManualReceivablePayload), { status: 201 });
    }

    if (url.pathname === "/api/receivables" && request.method === "DELETE") {
      if (request.headers.get("Origin") !== url.origin) throw new ApiError(403, "Delete open items from this dashboard.");
      const payload = await request.json() as { ids: string[] };
      await deleteOpenItems(env, payload.ids);
      return json({ success: true });
    }
    const receivableMatch = url.pathname.match(/^\/api\/receivables\/([^/]+)$/);
    if (receivableMatch && request.method === "PUT") {
      return json(await updateManualReceivable(env, decodeURIComponent(receivableMatch[1]), await request.json() as CreateManualReceivablePayload));
    }
    if (receivableMatch && request.method === "DELETE") {
      await deleteManualReceivable(env, decodeURIComponent(receivableMatch[1]));
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/api/cash-flow/snapshots" && request.method === "POST") {
      return json(await saveCashFlowSnapshot(env, (await request.json()) as SaveCashFlowSnapshotPayload), { status: 201 });
    }

    if (url.pathname === "/api/invoices/send" && request.method === "POST") {
      return json(await sendInvoices(env, (await request.json()) as SendInvoicesPayload));
    }

    if (url.pathname === "/api/invoices/payments/bulk" && request.method === "POST") {
      return json(await recordBulkInvoicePayments(env, (await request.json()) as BulkRecordInvoicePaymentsPayload));
    }

    const invoicePaymentMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)\/payments$/);
    if (invoicePaymentMatch && request.method === "POST") {
      return json(
        await recordInvoicePayment(
          env,
          decodeURIComponent(invoicePaymentMatch[1]),
          (await request.json()) as RecordInvoicePaymentPayload
        )
      );
    }

    const invoiceMatch = url.pathname.match(/^\/api\/invoices\/([^/]+)$/);
    if (invoiceMatch && request.method === "PUT") {
      return json(await updateInvoice(env, decodeURIComponent(invoiceMatch[1]), (await request.json()) as UpdateInvoicePayload));
    }
    if (url.pathname === "/api/holdings" && request.method === "POST") {
      return json(await createHolding(env, (await request.json()) as CreateHoldingPayload), { status: 201 });
    }

    const holdingMatch = url.pathname.match(/^\/api\/holdings\/([^/]+)$/);
    if (holdingMatch && request.method === "PUT") {
      return json(await updateHolding(env, decodeURIComponent(holdingMatch[1]), (await request.json()) as UpdateHoldingPayload));
    }
    if (holdingMatch && request.method === "DELETE") {
      return json(await deleteHolding(env, decodeURIComponent(holdingMatch[1])));
    }

    if (url.pathname === "/api/fx/refresh" && request.method === "POST") {
      return json(await refreshFxRates(env));
    }

    return json({ message: "Not found" }, { status: 404 });
  } catch (error) {
    if (request.method === "DELETE" && ["/api/invoices", "/api/receivables"].includes(url.pathname)
      && error instanceof ConvexError && typeof error.data === "string") {
      return json({ message: error.data }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : "Unknown server error";
    console.error(JSON.stringify({ event: "api_request_failed", method: request.method, path: url.pathname, message }));
    return json({ message }, { status: error instanceof ApiError ? error.status : 500 });
  }
}

const telegramMaximumLines = 10;
const telegramMaximumMessageCharacters = 4_096;
const telegramMaximumDocumentBytes = 10 * 1024 * 1024;

async function telegramBoundedDocumentBytes(response: Response): Promise<ArrayBuffer> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > telegramMaximumDocumentBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new ApiError(413, "Telegram documents cannot exceed 10 MB");
  }
  if (!response.body) throw new ApiError(404, "Document file was empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > telegramMaximumDocumentBytes) {
        throw new ApiError(413, "Telegram documents cannot exceed 10 MB");
      }
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (byteLength === 0) throw new ApiError(404, "Document file was empty");
  const bytes = new Uint8Array(new ArrayBuffer(byteLength));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

function telegramUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2
  }).format(value);
}

function telegramMoney(value: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: 2
  }).format(value);
}

function telegramTotals(totals: Record<string, number>): string {
  const entries = Object.entries(totals).sort(([left], [right]) => left.localeCompare(right));
  return entries.length === 0
    ? "—"
    : entries.map(([currency, value]) => telegramMoney(value, currency)).join(" · ");
}

function telegramList(heading: string, lines: readonly string[], empty: string): string {
  if (lines.length === 0) return `${heading}\n\n— ${empty}`;
  const visible = lines.slice(0, telegramMaximumLines);
  return [
    heading,
    "",
    ...visible.map((line) => `• ${line.replace(/\n/gu, "\n  ")}`),
    ...(lines.length > visible.length ? ["", `…plus ${lines.length - visible.length} more`] : [])
  ].join("\n");
}

function telegramBoundedText(text: string): string {
  if (text.length <= telegramMaximumMessageCharacters) return text;
  const visible = text.slice(0, telegramMaximumMessageCharacters - 32);
  const lastBreak = visible.lastIndexOf("\n");
  return `${visible.slice(0, lastBreak > 0 ? lastBreak : visible.length).trimEnd()}\n\n…response shortened`;
}

function telegramCompactText(value: string, maximumLength = 42): string {
  const compact = value.trim().replace(/\s+/gu, " ");
  return compact.length <= maximumLength ? compact : `${compact.slice(0, maximumLength - 1).trimEnd()}…`;
}

function telegramDateLabel(value: string): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function telegramCommandParts(text: string): { command: string; args: string } {
  const [rawCommand = "", ...rest] = text.trim().split(/\s+/u);
  const command = rawCommand.slice(1).split("@")[0]?.toLowerCase() ?? "";
  return { command, args: rest.join(" ").trim() };
}

function telegramDateRange(value: string | undefined): { fromDate: string; toDate: string; label: string } {
  const today = financeOperatingDate();
  const requested = value?.trim().toLowerCase() || "this-month";
  if (requested === "today") return { fromDate: today, toDate: today, label: "today" };
  if (requested === "yesterday") {
    const yesterday = isoDateShift(today, -1);
    return { fromDate: yesterday, toDate: yesterday, label: "yesterday" };
  }
  if (requested === "last-7-days") {
    return { fromDate: isoDateShift(today, -6), toDate: today, label: "last 7 days" };
  }
  if (requested === "this-month") {
    return { fromDate: `${today.slice(0, 7)}-01`, toDate: today, label: "this month" };
  }
  if (requested === "last-month") {
    const thisMonthStart = `${today.slice(0, 7)}-01`;
    const lastMonthEnd = isoDateShift(thisMonthStart, -1);
    return {
      fromDate: `${lastMonthEnd.slice(0, 7)}-01`,
      toDate: lastMonthEnd,
      label: "last month"
    };
  }
  const custom = /^(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/u.exec(requested);
  if (custom) {
    const range = parseSlashTransactionDateRange(custom[1], custom[2]);
    if (!range || range.toDate > today) throw new ApiError(400, "Telegram date range cannot end in the future");
    return { ...range, label: `${range.fromDate} to ${range.toDate}` };
  }
  throw new ApiError(
    400,
    "Period must be today, yesterday, last-7-days, this-month, last-month, or YYYY-MM-DD:YYYY-MM-DD"
  );
}

function telegramQuestionRange(question: string): { fromDate: string; toDate: string; label: string } {
  const normalized = question.toLowerCase();
  if (/\byesterday\b/u.test(normalized)) return telegramDateRange("yesterday");
  if (/\btoday\b/u.test(normalized)) return telegramDateRange("today");
  if (/\b(last|past)\s+7\s+days?\b/u.test(normalized)) return telegramDateRange("last-7-days");
  if (/\blast\s+month\b/u.test(normalized)) return telegramDateRange("last-month");
  return telegramDateRange("this-month");
}

function telegramTransactionOptions(
  args: string,
  overrides: Partial<TransactionPageOptions> = {}
): TransactionPageOptions & { periodLabel: string } {
  const tokens = args.split(/\s+/u).filter(Boolean);
  const periodTokens = new Set(["today", "yesterday", "last-7-days", "this-month", "last-month"]);
  const hasCustomPeriod = /^\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/u.test(tokens[0] ?? "");
  const period = periodTokens.has(tokens[0] ?? "") || hasCustomPeriod ? tokens.shift() : undefined;
  const sources = new Set<BankTransactionSource>(["wise", "revolut", "slash", "amex", "mercury", "flex"]);
  const sourceToken = tokens[0]?.toLowerCase() as BankTransactionSource | undefined;
  const source = sourceToken && sources.has(sourceToken) ? (tokens.shift() as BankTransactionSource) : undefined;
  const range = telegramDateRange(period);
  return {
    fromDate: range.fromDate,
    toDate: range.toDate,
    ...(source ? { source } : {}),
    match: "all",
    sortKey: "date",
    order: "desc",
    cursor: null,
    limit: 12,
    ...(tokens.length > 0 ? { search: tokens.join(" ") } : {}),
    ...overrides,
    periodLabel: range.label
  };
}

export function buildTelegramTransactionListItem(transaction: Transaction): string {
  const account = transaction.slashVirtualAccountName ?? transaction.accountName;
  const sign = transaction.direction === "in" ? "+" : "−";
  const direction = transaction.direction === "in" ? "🟢" : "🔴";
  return [
    `${direction} ${sign}${telegramMoney(transaction.amount, transaction.currency)} · ${telegramCompactText(transaction.merchantName ?? transaction.counterparty, 34)}`,
    `${telegramDateLabel(transaction.date)} · ${telegramCompactText(account, 32)}`
  ].join("\n");
}

function telegramInvoice(snapshot: DashboardSnapshot, reference: string): Invoice {
  const normalized = reference.trim().toLowerCase();
  const invoice = snapshot.invoices.find((item) =>
    item.id.toLowerCase() === normalized || item.invoiceNumber.toLowerCase() === normalized
  );
  if (!invoice) throw new ApiError(404, "Invoice not found");
  return invoice;
}

function telegramExpense(snapshot: DashboardSnapshot, reference: string): ExpenseRecord {
  const normalized = reference.trim().toLowerCase();
  const expense = snapshot.expenses.find((item) =>
    item.id.toLowerCase() === normalized || item.recordNumber.toLowerCase() === normalized
  );
  if (!expense) throw new ApiError(404, "Expense not found");
  return expense;
}

function telegramDashboardLink(env: Env, page = ""): string {
  const url = new URL(env.PUBLIC_APP_URL);
  if (page) url.searchParams.set("page", page);
  return url.toString();
}

function telegramMenu(role: TelegramCommandRole): string {
  const commands = financeTelegramCommands.filter((item) => role === "administrator" || item.access === "read");
  const tap = commands.filter((item) => item.input === "tap").map((item) => `/${item.command}`);
  const optional = commands.filter((item) => item.input === "optional").map((item) => `/${item.command}`);
  const details = commands.filter((item) => item.input === "required" && item.access === "read")
    .map((item) => item.command);
  const actions = commands.filter((item) => item.access === "action" && item.input === "required").map((item) => item.command);
  return [
    "📊 Finance Dash commands",
    `Access: ${role === "administrator" ? "Full administrator" : "CEO read-only"}`,
    "",
    "Receivables tracker",
    "/this_week · /expected_overdue · /pending_invoices · /to_invoice · /tariq · /acp_hcp · /received",
    ...(role === "administrator" ? ["/weekly_update"] : []),
    "",
    "▶ TAP TO RUN",
    tap.join(" · "),
    "",
    "⚙ TAP FOR DEFAULTS, OR TYPE OPTIONS",
    optional.join(" · "),
    ...(details.length > 0 ? [
      "",
      "✍ TYPE DETAILS FIRST",
      details.join(" · ")
    ] : []),
    ...(actions.length > 0 ? [
      "",
      "🔒 ADMIN ACTIONS — TYPE DETAILS",
      actions.join(" · ")
    ] : []),
    "",
    "Required-detail commands are written without / so they aren’t mistaken for one-tap commands.",
    "Syntax: /help <command>",
    ...(role === "administrator" ? ["Mutating actions show CONFIRM in their syntax."] : [])
  ].join("\n");
}

const telegramHelp: Readonly<Record<string, string>> = Object.fromEntries(
  financeTelegramCommands.map((command) => [command.command, telegramCommandUsage(command)])
);

function telegramCommandHelp(command: FinanceTelegramCommand): string {
  const inputGuidance = command.input === "tap"
    ? "▶ Tap to run — no additional text is needed."
    : command.input === "optional"
      ? "⚙ Tap to use the default, or type options after the command."
      : command.access === "action" && command.command !== "upload_receipt"
        ? "🔒 Type the required details and include the exact CONFIRM marker."
        : "✍ Type the required details after the command.";
  return [
    `ℹ️ /${command.command}`,
    command.description,
    "",
    inputGuidance,
    `Syntax: ${telegramCommandUsage(command)}`,
    ...(command.example ? [`Example: ${command.example}`] : [])
  ].join("\n");
}

function telegramMissingInput(command: FinanceTelegramCommand): string {
  return [
    `✍️ /${command.command} needs details`,
    "",
    `Syntax: ${telegramCommandUsage(command)}`,
    ...(command.example ? [`Example: ${command.example}`] : []),
    "",
    "Nothing was changed."
  ].join("\n");
}

async function telegramStoredAlertSettings(env: Env, now = new Date().toISOString()): Promise<{
  defaults: ReturnType<typeof telegramAlertDefaults>;
  settings: TelegramAlertSettings;
}> {
  const defaults = telegramAlertDefaults(env);
  const settings = await env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding").getTelegramAlertSettings(
    defaults.accountNames,
    defaults.threshold,
    now
  );
  return { defaults, settings };
}

function telegramPipeParts(args: string, count: number): string[] {
  const parts = args.split("|").map((part) => part.trim());
  if (parts.length !== count || parts.some((part) => !part)) throw new ApiError(400, "Command arguments are incomplete");
  return parts;
}

function telegramConfirmedJson<T>(args: string): T {
  if (!/\sCONFIRM$/u.test(args)) throw new ApiError(400, "Add CONFIRM after reviewing the action");
  const jsonText = args.replace(/\sCONFIRM$/u, "").trim();
  try {
    return JSON.parse(jsonText) as T;
  } catch {
    throw new ApiError(400, "The command JSON is invalid");
  }
}

async function telegramAnalytics(
  env: Env,
  range: { fromDate: string; toDate: string }
): Promise<BankAnalyticsSnapshot | null> {
  const response = await getBankAnalyticsSnapshot(env, range);
  if (response.status === 202) return null;
  if (!response.ok) throw new ApiError(response.status, "Analytics could not be loaded");
  return await response.json() as BankAnalyticsSnapshot;
}

async function telegramQuestion(env: Env, user: TelegramAuthUser, question: string, conversational = true): Promise<TelegramCommandReply> {
  const startedAt = Date.now();
  const inbox = env.TELEGRAM_INBOX.getByName(`chat:${user.chatId}`);
  const [state, history] = await Promise.all([loadPersisted(env), conversational ? inbox.history() : Promise.resolve([])]);
  const context = {
    today: financeOperatingDate(), dashboard: env.PUBLIC_APP_URL,
    balances: accountBalanceGroups(state.bankAccounts, state.fxRates).map(({ accounts, ...group }) => ({ ...group, updatedAt: accounts.map(a => a.syncedAt ?? a.updatedAt).sort()[0] })),
    invoiceCounts: { open: state.invoices.filter(i => i.status === "open").length, paid: state.invoices.filter(i => i.status === "paid").length, matched: state.invoices.filter(i => i.transactionId).length },
    companies: state.providers.map(p => ({ name: p.name, aliases: p.aliases })).slice(0, 150)
  };
  const page = <T,>(rows: T[], offset = 0) => ({ totalRecords: rows.length, offset, records: rows.slice(offset, offset + 60), nextOffset: offset + 60 < rows.length ? offset + 60 : null });
  const includes = (value: unknown, search?: string) => !search || JSON.stringify(value).toLowerCase().includes(search.toLowerCase());
  const lookup = async (options: FinanceLookup): Promise<unknown> => {
    const { section, search, offset = 0 } = options;
    if (section === "invoices") {
      const result = page(state.invoices.filter(i => includes(i, search) && (!options.fromDate || i.issueDate >= options.fromDate) && (!options.toDate || i.issueDate <= options.toDate) && (!options.status || (options.status === "matched" ? Boolean(i.transactionId) : i.status === options.status)) && (!options.entity || i.entity === options.entity)), offset);
      return { ...result, records: await Promise.all(result.records.map(async invoice => {
        const tx = invoice.transactionId ? await getConvexClient(env).query(api.banking.getTransaction, { serviceToken: getConvexServiceToken(env), id: invoice.transactionId }) : null;
        return { ...invoice, outstanding: invoiceOutstanding(invoice, state.paymentAllocations), matched: Boolean(invoice.transactionId), matchedTransaction: tx ? { id: tx.id, date: tx.date, amount: tx.amount, currency: tx.currency, counterparty: tx.counterparty, accountName: tx.accountName } : null };
      })) };
    }
    if (section === "expenses") return page(state.expenses.filter(e => includes(e, search) && (!options.fromDate || e.issueDate >= options.fromDate) && (!options.toDate || e.issueDate <= options.toDate) && (!options.status || (options.status === "matched" ? Boolean(e.transactionId) : e.paymentStatus === options.status)) && (!options.entity || e.entity === options.entity)).map(({ documents, ...e }) => ({ ...e, documents: documents.map(({ storageId: _, ...file }) => file) })), offset);
    if (section === "companies") return page(state.providers.filter(p => includes(p, search)), offset);
    if (section === "revenue") return { runs: page(state.revenueRuns.filter(r => includes(r, search) && (!options.fromDate || r.periodEnd >= options.fromDate) && (!options.toDate || r.periodStart <= options.toDate)), offset), accruals: state.revenueAccruals.filter(r => includes(r, search)), rules: state.revenuePartners.filter(r => includes(r, search)) };
    if (section === "holdings") return state.holdings;
    if (section === "cashflow") return { receivables: state.manualReceivables, snapshots: state.cashFlowSnapshots.slice(-6), holdings: state.holdings };
    if (section === "sync_status") return { health: state.bankSyncHealth, coverage: state.bankSyncStates };
    if (section === "documents") {
      const result = await getConvexClient(env).query(api.documents.list, { serviceToken: getConvexServiceToken(env), entity: options.entity, paginationOpts: { cursor: options.cursor ?? null, numItems: 100 } });
      return { records: result.page.filter(d => includes({ fileName: d.fileName, extraction: d.extraction }, search)).map(({ sourceContext: _, storageId: __, ...d }) => d), isDone: result.isDone, nextCursor: result.isDone ? null : result.continueCursor, scope: "Search applies to this page; continue pagination before concluding no matching document exists" };
    }
    if (section === "distribution") return (await getSnapshot(env)).profitDistribution;
    if (section === "media_funding") return readMediaFunding(env);
    if (section === "management") return getManagementReportDashboard(env);
    const range = parseSlashTransactionDateRange(options.fromDate, options.toDate);
    if (!range || range.toDate > financeOperatingDate()) throw new Error("Specify valid fromDate/toDate, no later than today");
    if (section === "media_spend") return readMediaSpend(env, range.fromDate, range.toDate);
    if (section === "analytics") return { scope: { ...range, banks: "all", search: "unfiltered; inspect relevant company/source rows in this complete snapshot" }, analytics: await telegramAnalytics(env, range) };
    if (section === "transactions") return readScopedTransactionPage(env, { ...range, source: options.source, direction: options.direction, wiseEntity: options.entity, search, cursor: options.cursor ?? null, limit: 50, match: "all", sortKey: "date", order: "desc" });
    throw new Error("Unknown finance section");
  };
  const output = await answerFinanceQuestion({ settings: runtimeAiSettings(env, state.aiSettings), question, history, context, referer: env.PUBLIC_APP_URL, lookup });
  if (conversational) await inbox.remember(question, output);
  console.log(JSON.stringify({ event: "telegram_answer_completed", durationMs: Date.now() - startedAt }));
  const messages = splitCashReport(output);
  return messages.length === 1 ? messages[0] : { messages };
}

async function telegramReadCommand(
  env: Env,
  user: TelegramAuthUser,
  role: TelegramCommandRole,
  command: string,
  args: string
): Promise<TelegramCommandReply> {
  if (command === "rejected_cards") {
    cashReportRecipient(env, user.username, "daily-slash-rejected-cards");
    const messages = splitCashReport(await getTelegramSlashRejectedCardsReport(env));
    return messages.length === 1 ? messages[0] : { messages };
  }
  if (command === "cashback_report") {
    cashReportRecipient(env, user.username, "daily-slash-cashback");
    const messages = splitCashReport(await getTelegramSlashCashbackReport(env));
    return messages.length === 1 ? messages[0] : { messages };
  }
  if (command === "slash_report") {
    cashReportRecipient(env, user.username, "daily-slash");
    const messages = splitCashReport(await getTelegramSlashReport(env));
    return messages.length === 1 ? messages[0] : { messages };
  }
  if (command === "cash") {
    const report = await getTelegramCashReport(env);
    return { messages: splitCashReport(report), copyButton: cashReportCopyButton(report) };
  }
  if (command === "menu") return telegramMenu(role);
  if (command === "help") {
    const requested = args.toLowerCase();
    if (!requested) return telegramMenu(role);
    const definition = financeTelegramCommands.find((item) => item.command === requested);
    if (!definition || (definition.access === "action" && role !== "administrator")) {
      throw new ApiError(404, `No available command named /${requested}`);
    }
    return telegramCommandHelp(definition);
  }
  if (command === "cancel") return "✅ Nothing to cancel\n\nThere is no unfinished Telegram action.";
  if (command === "open" || command === "screenshot") {
    const pageNames: Record<string, string> = {
      overview: "",
      bank: "banks",
      analytics: "analytics",
      revenue: "revenue",
      invoices: "invoices",
      expenses: "expenses",
      documents: "documents",
      funding: "media-funding",
      distribution: "distribution",
      management: "management"
    };
    const page = args.trim().toLowerCase() || "overview";
    if (!(page in pageNames)) throw new ApiError(400, telegramHelp.open);
    const link = telegramDashboardLink(env, pageNames[page]);
    if (command === "open") return `🔗 Finance Dash · ${page}\n\n${link}`;
    const targetUrl = new URL(link);
    const sessionToken = await createAuthSessionToken(
      env.AUTH_SESSION_SECRET,
      targetUrl.hostname,
      user.normalizedUsername
    );
    const response = await env.BROWSER.quickAction("screenshot", {
      url: targetUrl.toString(),
      cookies: [{
        name: "__Host-finance_session",
        value: sessionToken,
        domain: targetUrl.hostname,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Strict"
      }],
      viewport: { width: 1_440, height: 1_000 },
      gotoOptions: { waitUntil: "networkidle0", timeout: 45_000 },
      screenshotOptions: { type: "png", fullPage: false }
    });
    if (!response.ok) throw new ApiError(503, "Dashboard screenshot is temporarily unavailable");
    return {
      document: {
        bytes: await telegramBoundedDocumentBytes(response),
        contentType: "image/png",
        fileName: `finance-${page}-${financeOperatingDate()}.png`,
        caption: `📊 Finance Dash · ${page}\n${formatTelegramTimestamp(Date.now())}`
      }
    };
  }

  if (command === "transactions" || command === "search" || command === "needs_review") {
    const options = telegramTransactionOptions(
      command === "search" ? `this-month ${args}` : args,
      command === "needs_review" ? { match: "needs-review" } : {}
    );
    if (command === "search" && !args) throw new ApiError(400, "/search requires text");
    const page = await readScopedTransactionPage(env, options);
    return telegramList(
      `${command === "needs_review" ? "🧾 Needs review" : "🏦 Transactions"}\n${options.periodLabel}${page.totalCount === undefined ? "" : ` · ${page.totalCount} total`}`,
      page.transactions.map(buildTelegramTransactionListItem),
      "No matching transactions."
    );
  }
  if (command === "transaction") {
    if (!args) throw new ApiError(400, "/transaction requires a transaction ID");
    const transaction = await getConvexClient(env).query(api.banking.getTransaction, {
      serviceToken: getConvexServiceToken(env),
      id: args
    });
    if (!transaction) throw new ApiError(404, "Transaction not found");
    return [
      `${transaction.direction === "in" ? "🟢 Incoming" : "🔴 Outgoing"} transaction`,
      "",
      `Amount: ${telegramMoney(transaction.amount, transaction.currency)}`,
      `Merchant: ${transaction.merchantName ?? transaction.counterparty}`,
      `Date: ${telegramDateLabel(transaction.date)}`,
      `Account: ${transaction.slashVirtualAccountName ?? transaction.accountName}`,
      `Category: ${transaction.category}`,
      `Company: ${transaction.matchedProviderId ?? "Unassigned"}`,
      `Owner: ${transaction.teamId ?? "Unassigned"}`,
      `Status: ${transaction.status}`,
      "",
      `Transaction ID:\n${transaction.id}`
    ].join("\n");
  }
  if (command === "export_transactions") {
    const options = telegramTransactionOptions(args);
    const collected = await collectActivityTransactions(env, options);
    const providersById = new Map(collected.directory.providers.map((provider) => [provider.id, provider]));
    const teamsById = new Map(collected.directory.teams.map((team) => [team.id, team]));
    const csv = buildTransactionCsv(collected.transactions, { providersById, teamsById });
    const bytes = new TextEncoder().encode(csv);
    if (bytes.byteLength > telegramMaximumDocumentBytes) {
      throw new ApiError(413, "This CSV exceeds 10 MB; narrow the period or filters");
    }
    return {
      document: {
        bytes: bytes.buffer,
        contentType: "text/csv;charset=utf-8",
        fileName: transactionCsvFileName(options.source ?? "all"),
        caption: `📄 ${collected.transactions.length} transactions\n${options.periodLabel}`
      }
    };
  }

  if (["analytics", "spend", "income", "top_companies", "top_categories", "cashback"].includes(command)) {
    const range = telegramDateRange(args || undefined);
    const analytics = await telegramAnalytics(env, range);
    if (!analytics) return `⏳ Analytics · ${range.label}\n\nThe report is being prepared. Try this command again shortly.`;
    if (command === "spend") return `💸 Spend · ${range.label}\n\n${telegramTotals(analytics.summary.moneyOut)}`;
    if (command === "income") return `💰 Income · ${range.label}\n\n${telegramTotals(analytics.summary.moneyIn)}`;
    if (command === "cashback") {
      const cashback = analytics.bankPeriod.slashCashback;
      return [
        `🎁 Slash cashback · ${range.label}`,
        "",
        `Earned: ${telegramTotals(cashback.earned)}`,
        `Eligible spend: ${telegramTotals(cashback.eligibleSpend)}`,
        `Credited: ${telegramTotals(cashback.credited)}`,
        `Eligible purchases: ${cashback.eligiblePurchaseCount}`
      ].join("\n");
    }
    if (command === "top_companies") {
      const rows = [...analytics.providers].sort((left, right) =>
        Object.values(right.moneyOut).reduce((sum, value) => sum + value, 0)
        - Object.values(left.moneyOut).reduce((sum, value) => sum + value, 0)
      );
      return telegramList(`🏢 Top companies · ${range.label}`, rows.map((row) =>
        `${row.providerName}: ${telegramTotals(row.moneyOut)} · ${row.transactionCount} tx`
      ), "No company activity.");
    }
    if (command === "top_categories") {
      const rows = [...analytics.categories].sort((left, right) =>
        Object.values(right.moneyOut).reduce((sum, value) => sum + value, 0)
        - Object.values(left.moneyOut).reduce((sum, value) => sum + value, 0)
      );
      return telegramList(`🏷️ Top categories · ${range.label}`, rows.map((row) =>
        `${row.category}: ${telegramTotals(row.moneyOut)} · ${row.transactionCount} tx`
      ), "No category activity.");
    }
    return [
      `📈 Analytics · ${range.label}`,
      "",
      `Money in: ${telegramTotals(analytics.summary.moneyIn)}`,
      `Money out: ${telegramTotals(analytics.summary.moneyOut)}`,
      `Transactions: ${analytics.summary.transactionCount}`,
      `Needs review: ${analytics.summary.needsReviewCount}`,
      `Matched: ${analytics.summary.matchedTransactionCount}`
    ].join("\n");
  }

  if (command === "media_spend") {
    const range = telegramDateRange(args || undefined);
    const media = await readMediaSpend(env, range.fromDate, range.toDate);
    return [
      `📣 Media spend · ${range.label}`,
      "",
      `Spend: ${telegramMoney(media.summary.totalSpend, media.currency)}`,
      `Days reported: ${media.summary.days}`,
      `Rows: ${media.rows.length}`,
      `Sync: ${media.sync.status}`
    ].join("\n");
  }
  if (command === "provider_funds") {
    const funding = await readMediaFunding(env);
    return telegramList("💳 Provider funds", funding.providers.map((provider) =>
      `${provider.name}: ${provider.estimatedBalance === null ? "Awaiting reconciliation" : `${telegramMoney(provider.estimatedBalance, funding.currency)} estimated`} · ${provider.assignmentCount} assignments`
    ), "No funding providers configured.");
  }
  if (command === "management") {
    const report = await getManagementReportDashboard(env);
    if (!isRecord(report) || !isRecord(report.metadata)) throw new ApiError(503, "Management report is unavailable");
    return [
      "📋 Management report",
      "",
      `Status: ${String(report.status)}`,
      `Report: ${String(report.metadata.reportName ?? "—")}`,
      `As of: ${String(report.metadata.asOf ?? "—")}`,
      `Open: ${telegramDashboardLink(env, "management")}`
    ].join("\n");
  }

  if (command === "ask") {
    if (!args) throw new ApiError(400, "/ask requires a question");
    return await telegramQuestion(env, user, args);
  }
  const snapshot = await getSnapshot(env);
  if (command === "overview") {
    return [
      "📊 Finance overview",
      "",
      `Approx. liquid assets: ${telegramUsd(snapshot.approximateUsdTotals.totalUsd)}`,
      `Bank accounts: ${telegramUsd(snapshot.approximateUsdTotals.accountsUsd)}`,
      `Holdings: ${telegramUsd(snapshot.approximateUsdTotals.holdingsUsd)}`,
      `Receivables: ${telegramTotals(snapshot.metrics.totalReceivables)}`,
      `Payables: ${telegramTotals(snapshot.metrics.totalPayables)}`,
      `Open invoices: ${snapshot.invoices.filter((invoice) => invoice.status !== "paid").length}`,
      `Needs review: ${snapshot.transactionReviewPreview.length}`,
      `Updated: ${formatTelegramTimestamp(snapshot.asOf)}`
    ].join("\n");
  }
  if (command === "balances") {
    const filter = (args || "all").toLowerCase();
    if (!["all", "slash", "revolut", "amex", "mercury", "flex", "holdings"].includes(filter)) {
      throw new ApiError(400, telegramHelp.balances);
    }
    if (filter === "slash") {
      const stored = await getConvexClient(env).query(api.banking.getCashReportAccounts, {
        serviceToken: getConvexServiceToken(env), connections: [{ source: "slash", connectionKey: await requireBankConnectionKey(env, "slash") }]
      });
      const accounts = savedSlashVirtualBalances(stored);
      return telegramList("🏦 Slash virtual-account balances", accounts.filter((account) => !account.closedAt).map((account) =>
        `${slashEntityLabel(account.slashEntity!)} · ${account.name}: ${telegramMoney(account.balance, account.currency)}`
      ), "No open Slash virtual accounts.");
    }
    const lines = filter === "holdings"
      ? snapshot.holdings.map((holding) => `${holding.name}: ${holding.balance.toLocaleString("en-US")} ${holding.asset}`)
      : snapshot.accounts.filter((account) => isActiveBalanceSource(account.source) && (filter === "all" || account.source === filter)).map((account) =>
          `${account.name}: ${telegramMoney(account.balance, account.currency)} · ${account.source}`
        );
    if (filter === "revolut" || filter === "all") {
      const accounts = snapshot.accounts.filter(account => account.source === "revolut");
      const totals = accountBalanceGroups(accounts, snapshot.fxRates).map(group =>
        group.excludedCurrencies.length || group.staleCurrencies.length ? `${group.name} — USD total unavailable` : `${group.name} ≈ USD ${group.totalUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      );
      const issues = revolutEntities.map(entity => revolutBalanceIssue(accounts, entity, Date.now())).filter((issue): issue is string => !!issue);
      lines.unshift(...totals, ...issues);
    }
    return telegramList("💰 Balances", lines, "No balances match this filter.");
  }
  if (command === "cashflow") {
    return [
      "💵 Cash flow",
      "",
      `Cash: ${telegramTotals(snapshot.metrics.totalCash)}`,
      `Receivables: ${telegramTotals(snapshot.metrics.totalReceivables)}`,
      `Payables: ${telegramTotals(snapshot.metrics.totalPayables)}`,
      `Net operating assets: ${telegramTotals(snapshot.metrics.netOperatingAssets)}`,
      `Total assets: ${telegramTotals(snapshot.metrics.totalAssets)}`
    ].join("\n");
  }
  if (command === "receivables") return telegramList("📥 Receivables", snapshot.receivables.map((item) =>
    `${item.name}: ${telegramMoney(item.balance, item.currency)}${item.dueDate ? ` · due ${item.dueDate}` : ""}`
  ), "No receivables.");
  if (command === "payables") return telegramList("📤 Payables", snapshot.payables.map((item) =>
    `${item.supplier}: ${telegramMoney(item.balance, item.currency)}`
  ), "No payables.");
  if (command === "holdings") return telegramList("🪙 Holdings", snapshot.holdings.map((holding) =>
    `${holding.name}: ${holding.balance.toLocaleString("en-US")} ${holding.asset} · ${holding.kind}`
  ), "No holdings.");
  if (command === "fx") return telegramList("💱 FX rates to USD", snapshot.fxRates.map((rate) =>
    `${rate.asset}: ${rate.rateUsd.toLocaleString("en-US", { maximumFractionDigits: 8 })}${rate.stale ? " · stale" : ""}`
  ), "No FX rates.");
  if (command === "revenue") {
    return [
      "💹 Revenue",
      "",
      `Total: ${telegramTotals(snapshot.revenueMetrics.totalRevenue)}`,
      `Invoiced: ${telegramTotals(snapshot.revenueMetrics.invoicedRevenue)}`,
      `Pending: ${telegramTotals(snapshot.revenueMetrics.pendingRevenue)}`,
      `Rules: ${snapshot.revenueMetrics.partnerCount}`,
      `Failed runs: ${snapshot.revenueMetrics.failedRuns}`
    ].join("\n");
  }
  if (command === "revenue_runs") return telegramList("🧮 Revenue runs", snapshot.revenueRuns.map((run) =>
    `${run.periodStart}–${run.periodEnd} · ${run.partnerName}: ${telegramMoney(run.revenue, run.currency)} · ${run.status}`
  ), "No revenue runs.");
  if (command === "pending_invoices") {
    const rows = pendingInvoices(snapshot.invoices, snapshot.paymentAllocations);
    if (!rows.length) return "✅ No pending invoices";
    const totals = rows.reduce<Record<string, number>>((result, row) => { result[row.invoice.currency] = (result[row.invoice.currency] ?? 0) + row.outstanding; return result; }, {});
    const lines = [`🧾 Pending invoices · ${rows.length}`, `Outstanding: ${telegramTotals(totals)}`, "", ...rows.map(({ invoice, outstanding }) =>
      `${invoice.invoiceNumber} · ${telegramCompactText(invoice.customerName, 60)}\n${telegramMoney(outstanding, invoice.currency)} remaining · ${invoice.status} · Due ${telegramDateLabel(invoice.dueDate)}`), "", telegramDashboardLink(env, "cash-flow-invoices")];
    const messages = splitCashReport(lines.join("\n"));
    return messages.length === 1 ? messages[0] : { messages };
  }
  if (["invoices", "overdue", "due_soon"].includes(command)) {
    const today = financeOperatingDate();
    const dueSoon = isoDateShift(today, 7);
    const invoices = snapshot.invoices.filter((invoice) => {
      if (command === "overdue") return invoice.status !== "paid" && invoice.dueDate < today;
      if (command === "due_soon") return invoice.status !== "paid" && invoice.dueDate >= today && invoice.dueDate <= dueSoon;
      return true;
    });
    return telegramList(command === "overdue" ? "🚨 Overdue invoices" : command === "due_soon" ? "⏰ Invoices due soon" : "🧾 Invoices", invoices.map((invoice) =>
      `${invoice.invoiceNumber} · ${telegramCompactText(invoice.customerName, 30)}\n${telegramMoney(invoice.amount, invoice.currency)} · ${invoice.status} · Due ${telegramDateLabel(invoice.dueDate)}`
    ), "No matching invoices.");
  }
  if (command === "invoice" || command === "invoice_pdf") {
    if (!args) throw new ApiError(400, telegramHelp[command]);
    const invoice = telegramInvoice(snapshot, args);
    if (command === "invoice_pdf") {
      const response = await downloadInvoicePdf(env, invoice.id);
      return {
        document: {
          bytes: await telegramBoundedDocumentBytes(response),
          contentType: "application/pdf",
          fileName: invoicePdfFileName(invoice),
          caption: `🧾 Invoice ${invoice.invoiceNumber}\n${invoice.customerName}`
        }
      };
    }
    const outstanding = invoiceOutstanding(invoice, snapshot.paymentAllocations);
    return [
      `🧾 Invoice ${invoice.invoiceNumber}`,
      "",
      `Customer: ${invoice.customerName}`,
      `Amount: ${telegramMoney(invoice.amount, invoice.currency)}`,
      `Outstanding: ${telegramMoney(outstanding, invoice.currency)}`,
      `Status: ${invoice.status}`,
      `Issue date: ${telegramDateLabel(invoice.issueDate)}`,
      `Due date: ${telegramDateLabel(invoice.dueDate)}`,
      `Delivery: ${invoice.meritDeliveryStatus}`,
      `ID: ${invoice.id}`
    ].join("\n");
  }
  if (command === "payment_candidates") {
    const currency = (args || "USD").toUpperCase();
    const page = await invoicePaymentCandidates(env, currency, 12, null);
    return telegramList(`🔎 Payment candidates · ${currency}`, page.transactions.map(buildTelegramTransactionListItem), "No candidates.");
  }
  if (["expenses", "unpaid_bills", "missing_documents"].includes(command)) {
    const expenses = snapshot.expenses.filter((expense) => {
      if (command === "unpaid_bills") return expense.paymentStatus === "unpaid";
      if (command === "missing_documents") return expense.documents.length === 0;
      return true;
    });
    return telegramList(command === "unpaid_bills" ? "⏳ Unpaid bills" : command === "missing_documents" ? "📎 Missing documents" : "🧾 Expenses", expenses.map((expense) =>
      `${expense.recordNumber} · ${telegramCompactText(expense.supplierName, 30)}\n${telegramMoney(expense.grossAmount, expense.currency)} · ${expense.paymentStatus}`
    ), "No matching expenses.");
  }
  if (command === "expense" || command === "expense_document") {
    if (!args) throw new ApiError(400, telegramHelp[command]);
    const expense = telegramExpense(snapshot, args);
    if (command === "expense_document") {
      const document = expense.documents[0];
      if (!document) throw new ApiError(404, "This expense has no document");
      const storageUrl = await expenseDocumentUrl(env, document.storageId);
      if (!storageUrl) throw new ApiError(404, "Expense document file not found");
      const response = await fetch(storageUrl);
      if (!response.ok) throw new ApiError(503, "Expense document file is temporarily unavailable");
      return {
        document: {
          bytes: await telegramBoundedDocumentBytes(response),
          contentType: document.contentType,
          fileName: document.fileName,
          caption: `🧾 Expense ${expense.recordNumber}\n${expense.supplierName}`
        }
      };
    }
    return [
      `🧾 Expense ${expense.recordNumber}`,
      "",
      `Supplier: ${expense.supplierName}`,
      `Gross: ${telegramMoney(expense.grossAmount, expense.currency)}`,
      `VAT: ${telegramMoney(expense.vatAmount, expense.currency)}`,
      `Status: ${expense.paymentStatus}`,
      `Category: ${expense.category}`,
      `Documents: ${expense.documents.length}`,
      `ID: ${expense.id}`
    ].join("\n");
  }
  if (command === "distribution") return telegramList("📊 Profit distribution", snapshot.profitDistribution.currencies.map((currency) =>
    `${currency.currency}: ${telegramMoney(currency.remaining, currency.currency)} remaining · ${telegramMoney(currency.totalPaid, currency.currency)} paid`
  ), "No distribution data.");
  if (command === "companies") return telegramList("🏢 Companies", snapshot.providers.map((provider) =>
    `${provider.name} · ${provider.type}`
  ), "No companies.");
  if (command === "teams") return telegramList("👥 Teams", snapshot.teams.map((team) => team.name), "No teams.");
  if (command === "health") return telegramList("🩺 Integration health", snapshot.integrationStatus.map((integration) =>
    `${integration.configured && !integration.issue ? "✅" : "⚠️"} ${integration.label}: ${integration.issue ?? integration.message}`
  ), "No integrations.");
  if (command === "alert_history") {
    const history = await env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding").getTelegramAlertHistory();
    return telegramList("🔔 Recent alert deliveries", history.map((item) =>
      `${item.kind === "low-balance" ? "⚠️" : "✅"} ${item.accountName} · ${telegramMoney(item.balance, item.currency)}\n${formatTelegramTimestamp(item.deliveredAt)} · Sent to ${item.recipient}`
    ), "No alert deliveries have been recorded yet.");
  }
  if (command === "alerts") {
    const { defaults, settings } = await telegramStoredAlertSettings(env);
    const accounts = await fetchSlashVirtualAccountBalancesForLegalEntity({
      baseUrl: env.SLASH_BASE_URL,
      apiKey: env.SLASH_API_KEY,
      legalEntityId: env.SLASH_LEGAL_ENTITY_ID
    });
    const observedAt = new Date().toISOString();
    const observations = settings.rules.map((rule) => ({
      rule,
      observation: slashVirtualAccountBalanceObservations(
        accounts,
        [rule.accountName],
        rule.threshold,
        observedAt
      )[0]
    }));
    return telegramList(
      `🔔 Alert rules\nRecipients: ${defaults.recipients.join(", ")} · Digest: ${settings.digestTimeUtc ? `${settings.digestTimeUtc} UTC` : "off"}`,
      observations.map(({ rule, observation }) =>
        `${rule.paused ? "⏸" : observation.balance < observation.threshold ? "⚠️" : "✅"} ${observation.accountName}\nBalance ${telegramMoney(observation.balance, observation.currency)} · Threshold ${telegramMoney(observation.threshold, observation.currency)}${rule.paused ? " · Paused" : ""}`
      ),
      "No alert rules."
    );
  }
  throw new ApiError(400, `/${command} is not available as a read command`);
}

async function telegramActionCommand(env: Env, command: string, args: string): Promise<string> {
  if (command === "sync") {
    if (args.toUpperCase() !== "CONFIRM") throw new ApiError(400, telegramHelp.sync);
    const results = await Promise.allSettled([syncLatestBankActivity(env), syncMeritActivity(env)]);
    await runInvoicePaymentMatching(env, false);
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
    await rebuildProfitDistributionCache(env);
    return "✅ Bank and Merit synchronization completed.";
  }
  if (command === "categorize") {
    const [transactionId, category, scope, confirmation] = telegramPipeParts(args, 4);
    if (confirmation !== "CONFIRM" || (scope !== "transaction" && scope !== "merchant")) {
      throw new ApiError(400, telegramHelp.categorize);
    }
    const updated = await updateTransactionCategory(env, { transactionId, category, scope });
    return `✅ Transaction categorized\n\nCategory: ${updated.category}`;
  }
  if (command === "assign_company") {
    const [transactionId, providerId, scope, confirmation] = telegramPipeParts(args, 4);
    if (confirmation !== "CONFIRM" || (scope !== "transaction" && scope !== "merchant")) {
      throw new ApiError(400, telegramHelp.assign_company);
    }
    await matchTransaction(env, { transactionId, providerId, scope }, true);
    return "✅ Company assigned\n\nThe transaction classification was updated.";
  }
  if (command === "assign_team") {
    const [transactionId, teamId, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.assign_team);
    const updated = await assignTransactionTeam(env, { transactionId, teamId: teamId === "none" ? undefined : teamId });
    return `✅ Transaction owner ${updated.teamId ? "assigned" : "cleared"}.`;
  }
  if (command === "revenue_pull") {
    const result = await syncRevenue(env, telegramConfirmedJson<SyncRevenuePayload>(args));
    return telegramList("✅ Revenue pull completed", result.runs.map((run) =>
      `${run.partnerName}: ${telegramMoney(run.revenue, run.currency)} · ${run.status}`
    ), "No revenue runs returned.");
  }
  if (command === "draft_revenue") {
    const invoice = await draftRevenueRun(env, telegramConfirmedJson<DraftRevenueRunPayload>(args));
    return `✅ Draft ${invoice.invoiceNumber} created for ${telegramMoney(invoice.amount, invoice.currency)}.`;
  }
  if (command === "create_invoice") {
    const invoice = await createInvoice(env, telegramConfirmedJson<CreateInvoicePayload>(args));
    return `✅ Draft ${invoice.invoiceNumber} created.`;
  }

  const snapshot = await getSnapshot(env);
  if (command === "edit_invoice") {
    const [reference, jsonAndConfirmation, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.edit_invoice);
    const invoice = telegramInvoice(snapshot, reference);
    let payload: UpdateInvoicePayload;
    try { payload = JSON.parse(jsonAndConfirmation) as UpdateInvoicePayload; }
    catch { throw new ApiError(400, "The command JSON is invalid"); }
    const updated = await updateInvoice(env, invoice.id, payload);
    return `✅ Invoice ${updated.invoiceNumber} updated.`;
  }
  if (command === "duplicate_invoice") {
    const match = /^(.*?)\s+CONFIRM$/u.exec(args);
    if (!match) throw new ApiError(400, telegramHelp.duplicate_invoice);
    const source = telegramInvoice(snapshot, match[1]);
    const duplicate = await createInvoice(env, await previewInvoiceDuplicate(env, source.id));
    return `✅ Draft ${duplicate.invoiceNumber} duplicated from ${source.invoiceNumber}.`;
  }
  if (command === "delete_draft") {
    const match = /^(.*?)\s+CONFIRM$/u.exec(args);
    if (!match) throw new ApiError(400, telegramHelp.delete_draft);
    const invoice = telegramInvoice(snapshot, match[1]);
    await deleteInvoiceDrafts(env, [invoice.id]);
    return `✅ Draft ${invoice.invoiceNumber} deleted.`;
  }
  if (command === "match_invoice") {
    const [transactionId, reference, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.match_invoice);
    const invoice = telegramInvoice(snapshot, reference);
    await matchInvoicePayment(env, transactionId, { invoiceId: invoice.id, confirmation: "REVIEWED_INVOICE_MATCH" });
    return `✅ Transaction matched to ${invoice.invoiceNumber}.`;
  }
  if (command === "record_payment") {
    const [reference, jsonPayload, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.record_payment);
    const invoice = telegramInvoice(snapshot, reference);
    let payload: RecordInvoicePaymentPayload;
    try { payload = JSON.parse(jsonPayload) as RecordInvoicePaymentPayload; }
    catch { throw new ApiError(400, "The command JSON is invalid"); }
    await recordInvoicePayment(env, invoice.id, payload);
    return `✅ Payment recorded for ${invoice.invoiceNumber}.`;
  }
  if (command === "send_invoice") {
    const [reference, mode, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM" || (mode !== "save" && mode !== "deliver")) {
      throw new ApiError(400, telegramHelp.send_invoice);
    }
    const invoice = telegramInvoice(snapshot, reference);
    const result = await sendInvoices(env, {
      invoiceIds: [invoice.id],
      mode,
      confirmation: "SEND_TO_MERIT"
    });
    const outcome = result.outcomes[0];
    return `${outcome?.status === "failed" ? "⚠️" : "✅"} ${outcome?.message ?? `${invoice.invoiceNumber}: ${outcome?.status ?? "processed"}`}`;
  }
  if (command === "create_expense") {
    const expense = await createExpense(env, telegramConfirmedJson<CreateExpensePayload>(args));
    return `✅ Expense ${expense.recordNumber} created.`;
  }
  if (command === "upload_receipt") {
    if (!args) throw new ApiError(400, telegramHelp.upload_receipt);
    const expense = telegramExpense(snapshot, args);
    return `📎 Upload receipt · ${expense.recordNumber}\n\nOpen the secure expense editor:\n${telegramDashboardLink(env, "expenses")}`;
  }
  if (command === "match_expense") {
    const [reference, transactionId, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.match_expense);
    const expense = telegramExpense(snapshot, reference);
    await matchExpensePayment(env, expense.id, { transactionId });
    return `✅ Payment matched to expense ${expense.recordNumber}.`;
  }
  if (command === "add_receivable") {
    const receivable = await createManualReceivable(env, telegramConfirmedJson<CreateManualReceivablePayload>(args));
    return `✅ Receivable ${receivable.name} added.`;
  }
  if (command === "add_holding") {
    const payload = telegramConfirmedJson<CreateHoldingPayload>(args);
    await createHolding(env, payload);
    return `✅ Holding ${payload.name} added.`;
  }
  if (command === "update_holding") {
    const [holdingId, jsonPayload, confirmation] = telegramPipeParts(args, 3);
    if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.update_holding);
    let payload: UpdateHoldingPayload;
    try { payload = JSON.parse(jsonPayload) as UpdateHoldingPayload; }
    catch { throw new ApiError(400, "The command JSON is invalid"); }
    await updateHolding(env, holdingId, payload);
    return `✅ Holding ${holdingId} updated.`;
  }
  if (command === "save_cashflow") {
    const payload = telegramConfirmedJson<SaveCashFlowSnapshotPayload>(args);
    await saveCashFlowSnapshot(env, payload);
    return `✅ Cash-flow snapshot saved for ${payload.asOfDate}.`;
  }
  if (["alert_add", "alert_remove", "alert_pause", "alert_resume", "alert_test", "digest"].includes(command)) {
    const now = new Date().toISOString();
    const { defaults, settings } = await telegramStoredAlertSettings(env, now);
    const control = env.TELEGRAM_OTP_STATE.getByName("telegram-onboarding");
    if (command === "alert_add") {
      const [accountName, thresholdText, confirmation] = telegramPipeParts(args, 3);
      const threshold = Number(thresholdText.replace(/[$,]/gu, ""));
      if (confirmation !== "CONFIRM" || !Number.isFinite(threshold) || threshold <= 0) {
        throw new ApiError(400, telegramHelp.alert_add);
      }
      const accounts = await fetchSlashVirtualAccountBalancesForLegalEntity({
        baseUrl: env.SLASH_BASE_URL,
        apiKey: env.SLASH_API_KEY,
        legalEntityId: env.SLASH_LEGAL_ENTITY_ID
      });
      const observation = slashVirtualAccountBalanceObservations(accounts, [accountName], threshold, now)[0];
      await control.upsertTelegramAlertRule(
        defaults.accountNames,
        defaults.threshold,
        observation.accountName,
        threshold,
        now
      );
      return `✅ Alert saved for ${observation.accountName} below ${telegramMoney(threshold, "USD")}.`;
    }
    if (command === "alert_remove") {
      const [accountName, confirmation] = telegramPipeParts(args, 2);
      if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.alert_remove);
      await control.removeTelegramAlertRule(defaults.accountNames, defaults.threshold, accountName, now);
      return `✅ Alert removed for ${accountName}.`;
    }
    if (command === "alert_pause" || command === "alert_resume") {
      const [accountName, confirmation] = telegramPipeParts(args, 2);
      if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp[command]);
      const paused = command === "alert_pause";
      await control.pauseTelegramAlertRules(
        defaults.accountNames,
        defaults.threshold,
        accountName,
        paused,
        now
      );
      return `✅ ${accountName.toLowerCase() === "all" ? "All alerts" : `${accountName} alert`} ${paused ? "paused" : "resumed"}.`;
    }
    if (command === "alert_test") {
      const [accountName, confirmation] = telegramPipeParts(args, 2);
      if (confirmation !== "CONFIRM") throw new ApiError(400, telegramHelp.alert_test);
      const rule = settings.rules.find((item) =>
        item.accountName.toLowerCase() === accountName.toLowerCase()
      );
      if (!rule) throw new ApiError(404, `No alert rule exists for ${accountName}`);
      const accounts = await fetchSlashVirtualAccountBalancesForLegalEntity({
        baseUrl: env.SLASH_BASE_URL,
        apiKey: env.SLASH_API_KEY,
        legalEntityId: env.SLASH_LEGAL_ENTITY_ID
      });
      const observation = slashVirtualAccountBalanceObservations(
        accounts,
        [rule.accountName],
        rule.threshold,
        now
      )[0];
      return `🧪 TEST ONLY\n\n${buildSlashVirtualAccountBalanceAlertMessage({
        ...observation,
        id: crypto.randomUUID(),
        band: observation.balance < observation.threshold ? "below" : "healthy",
        kind: observation.balance < observation.threshold ? "low-balance" : "recovered"
      })}`;
    }
    const [time, confirmation] = telegramPipeParts(args, 2);
    if (confirmation !== "CONFIRM" || (time !== "off" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time))) {
      throw new ApiError(400, telegramHelp.digest);
    }
    await control.setTelegramDigestTime(
      defaults.accountNames,
      defaults.threshold,
      time === "off" ? null : time,
      now
    );
    return time === "off" ? "✅ Daily Telegram digest disabled." : `✅ Daily Telegram digest scheduled for ${time} UTC.`;
  }
  throw new ApiError(400, `/${command} is not available as an action command`);
}

export async function handleTelegramCommand(
  env: Env,
  user: TelegramAuthUser,
  role: TelegramCommandRole,
  text: string,
  context?: { updateId: number; sentAt?: number }
): Promise<TelegramCommandReply> {
  try {
    const configuredAdministrators = new Set(
      env.TELEGRAM_COMMAND_ADMIN_USERS.split(",").map(normalizeFinanceUsername)
    );
    const configuredReaders = new Set(
      env.TELEGRAM_COMMAND_READ_ONLY_USERS.split(",").map(normalizeFinanceUsername)
    );
    const expectedRole: TelegramCommandRole | null = configuredAdministrators.has(user.normalizedUsername)
      ? "administrator"
      : configuredReaders.has(user.normalizedUsername)
        ? "read-only"
        : null;
    if (!expectedRole || expectedRole !== role) throw new ApiError(403, "This Telegram account does not have that Finance Dash role.");

    const { command, args } = telegramCommandParts(text);
    if (command === "whoami") {
      return [
        "👤 Finance Dash access",
        "",
        `User: ${user.username}`,
        `Role: ${role === "administrator" ? "Full administrator" : "CEO read-only"}`
      ].join("\n");
    }
    if (command === "menu") return telegramMenu(role);
    const trackerReply = await trackerTelegramCommand(env, user, role, command);
    if (trackerReply !== null) return trackerReply;
    const definition = financeTelegramCommands.find((item) => item.command === command);
    if (!definition) throw new ApiError(400, "Unknown command. Use /menu.");
    if (definition.access === "action") {
      if (role !== "administrator") throw new ApiError(403, "This is an administrator action command");
      if (isManualBankSource(command)) {
        if (!["ali", "ali m"].includes(user.normalizedUsername)) throw new ApiError(403, "Access is limited to Ali and Ali M for these transactions.");
        if (!args) return telegramMissingInput(definition);
        if (!context || !Number.isSafeInteger(context.updateId) || context.updateId < 0) throw new ApiError(400, "Send this command as a new Telegram message.");
        const fields = parseManualBankCommand(args, context.sentAt!);
        if (command === "flex") fields.currency = "USD";
        const result = await getConvexClient(env).mutation(api.manualBankTransactions.createFromTelegram, {
          serviceToken: getConvexServiceToken(env), source: command, ...fields,
          intakeKey: `telegram:${user.chatId}:${context.updateId}`, sentAt: context.sentAt!, createdBy: user.normalizedUsername === "ali" ? "Ali" : "Ali M"
        });
        const label = command === "kraken" ? "Kraken" : command === "flex" ? "Flex" : "Trust";
        return result.duplicate
          ? `✅ This Telegram transaction is already recorded in ${label}.\n\n${new URL(`/?page=banks&bankView=${command}`, env.PUBLIC_APP_URL)}`
          : `✅ Recorded in ${label}\n\n${fields.companyName}\nOut: ${fields.amount} ${fields.currency}\nDate: ${fields.date}\n\nEdit in Banks → ${label}:\n${new URL(`/?page=banks&bankView=${command}`, env.PUBLIC_APP_URL)}`;
      }
      if (command === "amex") return "📥 Import Amex statements\n\nSend an Amex PDF or CSV here. Currency defaults to EUR; CSV dates are detected automatically, including Dutch Account Activity exports. For CSVs or unclear filenames, add a caption: /amex EUR 1234 (primary card’s last four digits). Use the same primary card on every upload. Add mdy or dmy to choose date order explicitly.\n\nClear statements import automatically; unclear PDF details are held for review in Banks → Amex. Originals are saved, existing classifications are kept, and duplicate rows are skipped.\n\n" + new URL("/?page=banks&bankView=amex&amexImport=open", env.PUBLIC_APP_URL);
      if (command === "share_updates") {
        if (args) throw new ApiError(400, "Use /share_updates to choose recipients.");
        partnerSender(env, user.username);
        return `Choose a report, then select recipients and confirm in Finance Dash.\n\nCash flow: ${new URL("/?page=cash-flow&partnerShare=select", env.PUBLIC_APP_URL)}\n\nOpen invoices: ${new URL("/?page=cash-flow-invoices&partnerShare=select", env.PUBLIC_APP_URL)}`;
      }
      if (definition.input === "required" && !args) return telegramMissingInput(definition);
      return telegramBoundedText(await telegramActionCommand(env, command, args));
    }
    if (definition.input === "required" && !args) return telegramMissingInput(definition);
    const reply = await telegramReadCommand(env, user, role, command, args);
    return typeof reply === "string" ? telegramBoundedText(reply) : reply;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Telegram command failed";
    const parsed = telegramCommandParts(text);
    console.error(JSON.stringify({
      event: "telegram_command_failed",
      command: parsed.command,
      username: user.username,
      error: message
    }));
    const heading = /access|administrator action|finance dash role/u.test(message.toLowerCase())
      ? "⛔ Access denied"
      : /unknown command/u.test(message.toLowerCase())
        ? "❓ Unknown command"
        : `⚠️ Couldn’t run /${parsed.command || "command"}`;
    return telegramBoundedText(`${heading}\n\n${message}`);
  }
}

async function handleDashboardRequest(request: Request, env: Env, session: DashboardSession, executionContext?: ExecutionContext) {
  const url = new URL(request.url);
  if (url.pathname === "/api/notifications") return handleNotifications(request, env, session);
  if (url.pathname.startsWith("/api/collections/gmail/")) return handleCollectionGmail(request, env, session);
  if (url.pathname === "/api/collections") return handleCollections(request, env, session);
  if (session.role === "owner" && !ownerReviewAccess(request)) return json({ message: "Owner dashboard access only" }, { status: 403 });
  if (url.pathname === "/api/monthly-review/cash-flow") return handleReceivedCashFlow(request, env, session);
  if (url.pathname.startsWith("/api/monthly-review/")) return handleOwnerReview(request, env, session);
  if (session.role === "top-up-reviewer" && !topUpReviewerCanAccess(request)) {
    return json({ message: "This account can access Top-up requests and Documents only" }, { status: 403 });
  }
  if (session.role === "transaction-reviewer" && !transactionReviewerCanAccess(request)) {
    return json({ message: "This account can access bank transaction review only" }, { status: 403 });
  }
  if (session.role === "finance-operator" && !financeOperatorCanAccess(request)) {
    return json({ message: "This account can access Banks, Documents, Analytics, and Management only" }, { status: 403 });
  }
  if (session.role === "media-spend-reviewer" && !mediaSpendReviewerCanAccess(request)) {
    return json({ message: "This account can access Media Spend and provider assignments only" }, { status: 403 });
  }
  if (url.pathname === "/api/session" && request.method === "GET") {
    return json(session);
  }
  if (url.pathname === "/api/transaction-review" && request.method === "GET") {
    return json(transactionReviewBootstrap(await getSnapshot(env)));
  }
  const topUpResponse = await handleTopUpApi(request, env);
  if (topUpResponse) return topUpResponse;
  return handleApi(request, env, session, executionContext);
}

async function handleDashboardPreview(request: Request, env: Env, url: URL, context?: ExecutionContext) {
  const page = /^\/preview\/([^/]+)\/?$/.exec(url.pathname);
  const apiRoute = /^\/api\/preview\/([^/]+)\/(.+)$/.exec(url.pathname);
  const target = previewTarget(page?.[1] ?? apiRoute?.[1] ?? "");
  if (!target) return json({ message: "Preview not found" }, { status: 404 });
  const session = await getDashboardSession(request, env, target);
  if (!session) return json({ message: "Preview access denied" }, { status: 403 });
  if (request.method !== "GET" && !(page && request.method === "HEAD")) {
    return json({ message: "This dashboard preview is read-only." }, { status: 403 });
  }

  let response: Response;
  if (apiRoute) {
    if (apiRoute[2] === "notifications") return json({ message: "Preview access denied" }, { status: 403 });
    url.pathname = "/api/" + apiRoute[2];
    // Only the effective role is forwarded to the normal dashboard handler.
    response = await handleDashboardRequest(new Request(url), env, session, context);
  } else {
    response = await env.ASSETS.fetch(new Request(new URL("/", url), request));
  }
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  if (page) {
    headers.append("Content-Security-Policy", `connect-src ${url.origin}/api/preview/${target.toLowerCase()}/ blob:; form-action 'none'`);
  }
  return new Response(response.body, { status: response.status, headers });
}

const handler = {
  async fetch(
    request: Request,
    env: Env,
    executionContext?: ExecutionContext
  ): Promise<Response> {
    const landing = collectionLanding(request);
    if (landing) return landing;
    const statementResponse = await routeStatementSurface(request, env);
    if (statementResponse) return statementResponse;
    if (new URL(request.url).pathname === "/api/slash/card-events") return handleSlashCardWebhook(request, env);
    if (new URL(request.url).pathname === "/api/internal/quinstreet/check") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const state = await getConvexClient(env).query(api.dashboard.getState, { serviceToken: getConvexServiceToken(env) });
        const rules = state?.revenuePartners.filter(rule => rule.enabled && rule.source === "quinstreet") ?? [];
        if (!rules.length) return json({ message: "No enabled QuinStreet rules" }, { status: 409 });
        const checks = [];
        for (const rule of rules) {
          const period = resolveRevenuePeriod({ periodPreset: "last-week", timezone: rule.billingTimezone });
          const run = await fetchRevenuePartnerRevenue(env, rule, period, rules);
          checks.push({ periodStart: run.periodStart, periodEnd: run.periodEnd, fetchedAt: run.createdAt });
        }
        return json({ checks });
      } catch (error) {
        const message = error instanceof Error && error.message.startsWith("QuinStreet ") ? error.message : "QuinStreet check failed";
        return json({ message }, { status: 502 });
      }
    }
    if (new URL(request.url).pathname === "/api/internal/merit/history") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const body = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 4096))) as { fromDate: string; toDate: string; refresh?: boolean };
        if (typeof body.fromDate !== "string" || typeof body.toDate !== "string" || (body.refresh !== undefined && typeof body.refresh !== "boolean")) return json({ message: "Invalid historical period" }, { status: 400 });
        return json(await syncMeritHistory(env, body.fromDate, body.toDate, body.refresh === true));
      } catch (error) { return json({ message: error instanceof Error ? error.message : "Merit history failed" }, { status: error instanceof ApiError ? error.status : 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/flex/sync") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "GET" && request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const url = new URL(request.url);
        const connectionKey = await requireBankConnectionKey(env, "flex");
        const range = url.searchParams.has("fromDate") || url.searchParams.has("toDate") ? parseSlashTransactionDateRange(url.searchParams.get("fromDate"), url.searchParams.get("toDate")) : undefined;
        const complete = request.method === "POST" ? await syncFlexActivity(env, range, range ? `reconcile:${range.fromDate}:${range.toDate}` : "live") : undefined;
        const convex = getConvexClient(env);
        const serviceToken = getConvexServiceToken(env);
        const [accounts, state, control] = await Promise.all([
          convex.query(api.banking.getCashReportAccounts, { serviceToken, connections: [{ source: "flex", connectionKey }] }),
          bankSyncState(env, "flex", connectionKey), convex.query(api.flexSync.get, { serviceToken, connectionKey })
        ]);
        return json({ complete, accounts, state, control });
      } catch (error) { return json({ message: error instanceof Error ? error.message : "Flex synchronization failed" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/mercury/entities") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "GET" && request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const url = new URL(request.url);
        const connectionKey = await requireBankConnectionKey(env, "mercury");
        const complete = request.method === "POST" && url.searchParams.get("action") !== "migrate"
          ? await syncMercuryActivity(env, url.searchParams.has("fromDate") || url.searchParams.has("toDate")
            ? parseSlashTransactionDateRange(url.searchParams.get("fromDate"), url.searchParams.get("toDate")) : defaultBankDateRange(), "entity-setup") : undefined;
        const accounts = await getConvexClient(env).query(api.banking.getCashReportAccounts, { serviceToken: getConvexServiceToken(env), connections: [{ source: "mercury", connectionKey }] });
        const migration = request.method === "POST" && accounts.length > 0 && accounts.every(account => account.mercuryEntity)
          ? await getConvexClient(env).mutation(api.banking.assignMercuryEntities, { serviceToken: getConvexServiceToken(env), connectionKey, accounts: accounts.map(account => ({ id: account.id, entity: account.mercuryEntity! })) }) : undefined;
        return json({ accounts, complete, migration, ...(url.searchParams.get("preview") === "cash" ? { cashReport: await getTelegramCashReport(env) } : {}) });
      } catch (error) { return json({ message: error instanceof Error ? error.message : "Mercury entity verification failed" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/slash/entities") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "GET" && request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const entities = await fetchSelectedSlashEntities({ baseUrl: env.SLASH_BASE_URL, apiKey: env.SLASH_API_KEY, legalEntityId: env.SLASH_LEGAL_ENTITY_ID });
        const connectionKey = await requireBankConnectionKey(env, "slash");
        const complete = request.method === "POST" ? await syncSlashActivity(env, defaultBankDateRange(), "entity-setup") : undefined;
        const accounts = await getConvexClient(env).query(api.banking.getCashReportAccounts, { serviceToken: getConvexServiceToken(env), connections: [{ source: "slash", connectionKey }] });
        const migration = request.method === "POST" && accounts.every(account => account.slashEntity)
          ? await getConvexClient(env).mutation(api.banking.assignSlashEntities, { serviceToken: getConvexServiceToken(env), connectionKey, accounts: accounts.map(account => ({ id: account.id, entity: account.slashEntity! })) }) : undefined;
        return json({ entities, accounts, complete, migration, ...(new URL(request.url).searchParams.get("preview") === "cash" ? { cashReport: await getTelegramCashReport(env) } : {}) });
      } catch (error) { return json({ message: error instanceof Error ? error.message : "Slash entity verification failed" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/slash/card-alerts") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      if (request.method !== "POST" && request.method !== "GET") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const state = env.SLASH_CARD_ALERTS.getByName("webhook-registration");
        return json(request.method === "POST" ? await state.configureWebhook() : await state.webhookStatus());
      }
      catch (error) {
        console.error(JSON.stringify({ event: "slash_card_webhook_configuration_failed", error: error instanceof Error ? error.message : "Configuration failed" }));
        return json({ message: error instanceof Error ? error.message : "Slash card webhook configuration failed" }, { status: 502 });
      }
    }
    if (new URL(request.url).pathname === "/api/telegram/webhook") {
      if (request.method !== "POST" || !await secureHeaderMatches(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), await telegramWebhookSecret(env))) return json({ message: "Unauthorized" }, { status: 401 });
      if (Number(request.headers.get("Content-Length")) > 1024 * 1024) return json({ message: "Update too large" }, { status: 413 });
      try { const value = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 1024 * 1024))); if (await handleTopUpTelegram(value, env)) return json({ ok: true }); const update = telegramUpdate(value); if (update.message) await env.TELEGRAM_INBOX.getByName(`chat:${update.message.chatId}`).receive(value); return json({ ok: true }); }
      catch { return json({ message: "Update could not be accepted" }, { status: 503 }); }
    }
    const testCorrection = new URL(request.url).pathname.match(/^\/api\/internal\/partner-updates\/([a-f0-9-]{36})\/test-correction$/);
    if (testCorrection) {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      const job = env.PARTNER_UPDATES.getByName(testCorrection[1]);
      if (request.method === "GET") return json(await job.status());
      if (request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
      try {
        const input: unknown = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 1024)));
        if (!isRecord(input) || !validPartnerRecipients(input.recipients)) return json({ message: "Confirm the original recipients." }, { status: 400 });
        return json({ receipts: await job.correctTestUpdate(input.recipients) });
      } catch { return json({ message: "Check the original delivery and correction receipts." }, { status: 409 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/telegram") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try {
        if (request.method === "GET") return json({ webhook: await getTelegramWebhookInfo(env), documentUsers: (parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON) ?? []).filter(user => ["ali", "ali m"].includes(user.normalizedUsername)).map(user => user.username) });
        if (request.method !== "POST") return json({ message: "Method not allowed" }, { status: 405 });
        const body = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 8192))) as { username: string; question: string };
        const user = (parseTelegramAuthUsers(env.TELEGRAM_AUTH_USERS_JSON) ?? []).find(user => user.normalizedUsername === body.username?.trim().toLowerCase());
        if (!user || typeof body.question !== "string" || !body.question.trim() || body.question.length > 4096) return json({ message: "Choose a configured user and a question" }, { status: 400 });
        const startedAt = Date.now(); const answer = await telegramQuestion(env, user, body.question, false);
        return json({ answer, durationMs: Date.now() - startedAt });
      } catch (error) { console.error(JSON.stringify({ event: "telegram_diagnostic_failed", error: error instanceof Error ? error.message : String(error) })); return json({ message: "The finance assistant could not complete this check" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/documents/archive-invoices") {
      if (!env.CONVEX_SERVICE_TOKEN || request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try { const body = await request.json() as { ids?: string[] }; if (body.ids && (!Array.isArray(body.ids) || body.ids.length > 8 || body.ids.some(id => typeof id !== "string"))) return json({ message: "Invalid invoice batch" }, { status: 400 }); return json(await archiveInvoiceOriginals(env, body.ids)); }
      catch { return json({ message: "Invoice archive could not run" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/amex/classify") {
      if (!env.CONVEX_SERVICE_TOKEN || request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try { return json(await categorizeHistoricalBankBacklog(env)); } catch { return json({ message: "Classification deferred to the scheduled backlog" }, { status: 503 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/contracts/process") {
      if (!env.CONVEX_SERVICE_TOKEN || request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try { const { id } = await request.json() as { id: string }; return json(await recognizeContract(env, id)); }
      catch (error) { return json({ message: "Company recognition failed" }, { status: error instanceof DocumentExtractionError && error.status === 429 ? 429 : 502, ...(error instanceof DocumentExtractionError && error.retryAfterSeconds ? { headers: { "Retry-After": String(error.retryAfterSeconds) } } : {}) }); }
    }
    if (new URL(request.url).pathname === "/api/internal/documents/process") {
      if (!env.CONVEX_SERVICE_TOKEN || request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try { const { id } = await request.json() as { id: string }; return json(await extractDocument(env, id)); }
      catch (error) { console.error(JSON.stringify({ event: "document_extraction_failed", error: error instanceof Error ? error.message : String(error) })); return json({ message: "Document extraction failed" }, { status: error instanceof DocumentExtractionError && error.status === 429 ? 429 : 502, ...(error instanceof DocumentExtractionError && error.retryAfterSeconds ? { headers: { "Retry-After": String(error.retryAfterSeconds) } } : {}) }); }
    }
    if (new URL(request.url).pathname === "/api/internal/revolut/statement-discovery") {
      if (request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({message:"Unauthorized"},{status:401});
      await discoverStatementRevolut(env); return json({checked:true});
    }
    if (new URL(request.url).pathname === "/api/internal/revolut/lmd-sync") {
      if (!env.CONVEX_SERVICE_TOKEN || request.method !== "POST" || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({message:"Unauthorized"},{status:401});
      await syncStatementRevolutLmd(env); return json({checked:true});
    }
    if (new URL(request.url).pathname === "/api/internal/revolut/authorize") return handleRevolutAuthorization(request, env);
    if (new URL(request.url).pathname === "/api/internal/owner-review/test") return sendOwnerReviewTest(request, env);
    if (new URL(request.url).pathname === "/api/internal/owner-review/email") return sendOwnerReviewEmail(request, env);
    if (new URL(request.url).pathname === "/api/internal/owner-review/admin-notice") return sendOwnerReviewAdminNotice(request, env);
    const publicTopUpResponse = await handlePublicTopUps(request, env);
    if (publicTopUpResponse) return publicTopUpResponse;
    if (new URL(request.url).pathname === "/api/internal/top-ups/setup") {
      if (!env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try { if (request.method === "POST") await configureTelegramWebhook(env); return json(await topUpSetup(env)); } catch { return json({ message: "Top-up configuration could not be checked" }, { status: 502 }); }
    }
    if (new URL(request.url).pathname === "/api/internal/top-ups/process") {
      if (request.method !== "POST" || !env.CONVEX_SERVICE_TOKEN || !await secureHeaderMatches(request.headers.get("Authorization"), `Bearer ${env.CONVEX_SERVICE_TOKEN}`)) return json({ message: "Unauthorized" }, { status: 401 });
      try {
        const body = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body, 4096))) as { id: import("../convex/_generated/dataModel").Id<"topUpRequests">; version: number; job: string; reextract?: boolean };
        if (body.job === "refresh-buttons") return json({ ok: true, updated: await refreshTopUpButtons(env, body.id, body.version) });
        if (body.job === "test-wagner-notice") return json(await testWagnerNotice(env));
        if (body.job === "notification") await sendTopUpNotification(env, body.id, body.version);
        else if (body.job === "draft") await prepareTopUpDraft(env, body.id, { reextract: body.reextract === true });
        else return json({ message: "Unknown job" }, { status: 400 });
        return json({ ok: true });
      } catch (error) { return json({ message: "Top-up processing failed" }, { status: error instanceof WagnerNoticeError ? 424 : 502 }); }
    }
    const url = new URL(request.url);
    if (url.pathname === testExchangePath) return redeemStatementsTest(request, env);
    const authenticationResponse = await enforceSiteAuthentication(request, env, {
      onSessionActivity: (username, kind) => recordServerActivity(env, executionContext, username, kind, "Finance dashboard")
    });
    if (authenticationResponse) return authenticationResponse;

    if (url.pathname === testAuthorizationPath) return authorizeStatementsTest(request, env);
    if (url.pathname.startsWith("/preview/") || url.pathname.startsWith("/api/preview/")) {
      return handleDashboardPreview(request, env, url, executionContext);
    }
    if (url.pathname.startsWith("/api/")) {
      const session = await getDashboardSession(request, env);
      if (!session) {
        return json({ message: "Authentication required" }, { status: 401 });
      }
      if (url.pathname === "/api/activity-log" || url.pathname === "/api/activity-log/visit") {
        return handleDashboardActivity(request, env, session);
      }
      const label = dashboardActionLabel(request);
      if (!label) return handleDashboardRequest(request, env, session, executionContext);
      let status = 500;
      try {
        const response = await handleDashboardRequest(request, env, session, executionContext);
        status = response.status;
        return response;
      } finally {
        await recordServerActivity(env, executionContext, session.username, "action", label, status);
      }
    }
    if (isPublicTopUpPath(url.pathname)) {
      return fetchAppShell(env.ASSETS, request, "top-up");
    }
    return env.ASSETS.fetch(request);
  },
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const to = message.to.toLowerCase();
    if (to === statementsInbox) return receiveStatementEmail(message, env);
    if (to === contractsInbox) return receiveContractEmail(message, env);
    return receiveDocumentEmail(message, env);
  },
  async scheduled(controller: ScheduledController, env: Env, context?: ExecutionContext): Promise<void> {
    const failures: unknown[] = [];
    if (controller.cron === "* * * * *") {
      context?.waitUntil(checkRelease(env, request => handler.fetch(request, env)));
      try {
        await sendTelegramCashReportIfDue(env, controller.scheduledTime, () => getTelegramCashReport(env,true));
      } catch (error) {
        console.error(JSON.stringify({
          event: "telegram_cash_report_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        if (env.SLASH_SPEND_NOTIFICATIONS_ENABLED === "true") await sendTelegramCashReportIfDue(env, controller.scheduledTime, () => getTelegramSlashReport(env), "daily-slash");
      } catch (error) {
        console.error(JSON.stringify({ event: "telegram_slash_report_failed", scheduledTime: controller.scheduledTime, error: error instanceof Error ? error.message : String(error) }));
        failures.push(error);
      }
      try {
        if (env.SLASH_SPEND_NOTIFICATIONS_ENABLED === "true") await sendTelegramCashReportIfDue(env, controller.scheduledTime,
          () => getTelegramSlashCashbackReport(env, controller.scheduledTime), "daily-slash-cashback");
      } catch (error) {
        console.error(JSON.stringify({ event: "telegram_slash_cashback_report_failed", scheduledTime: controller.scheduledTime, error: error instanceof Error ? error.message : String(error) }));
        failures.push(error);
      }
      try {
        if (env.SLASH_SPEND_NOTIFICATIONS_ENABLED === "true") await sendTelegramCashReportIfDue(env, controller.scheduledTime,
          () => getTelegramSlashRejectedCardsReport(env, controller.scheduledTime), "daily-slash-rejected-cards");
      } catch (error) {
        console.error(JSON.stringify({ event: "telegram_slash_rejected_cards_report_failed", scheduledTime: controller.scheduledTime, error: error instanceof Error ? error.message : String(error) }));
        failures.push(error);
      }
      try {
        if (env.FLEX_NOTIFICATIONS_ENABLED === "true") {
          await sendTelegramCashReportIfDue(env, controller.scheduledTime, () =>
            getTelegramFlexCashbackReport(getConvexClient(env), getConvexServiceToken(env), env, controller.scheduledTime), "daily-flex-cashback");
        }
      } catch (error) {
        console.error(JSON.stringify({ event: "telegram_flex_cashback_report_failed", error: error instanceof Error ? error.message : String(error) }));
        failures.push(error);
      }
      try {
        const processed = await pollTelegramOnboarding(env);
        if (processed > 0) {
          console.log(JSON.stringify({ event: "telegram_onboarding_updates_processed", processed }));
        }
      } catch (error) {
        console.error(JSON.stringify({
          event: "telegram_onboarding_poll_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        const delivered = await sendTelegramDigestIfDue(env, controller.scheduledTime);
        if (delivered > 0) {
          console.log(JSON.stringify({ event: "telegram_daily_digest_sent", delivered }));
        }
      } catch (error) {
        console.error(JSON.stringify({
          event: "telegram_daily_digest_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }
    if (controller.cron === "* * * * *") {
      try { await getConvexClient(env).mutation(api.receivables.reminders, { serviceToken: getConvexServiceToken(env) }); await deliverTrackerNotifications(env); }
      catch (error) { console.error(JSON.stringify({ event: "receivables_notifications_failed" })); failures.push(error); }
    }
    if (controller.cron === "*/5 * * * *") {
      if (bankSourceConfigured(env, "flex")) {
        try { await syncFlexActivity(env); } catch (error) { console.error(JSON.stringify({ event: "flex_sync_failed", error: error instanceof Error ? error.message : "Flex synchronization failed" })); failures.push(error); }
      }
      try {
        await enqueueSlashMetadataRepair(env);
        await processPendingBankBackfills(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "bank_backfill_queue_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        await syncLatestBankActivity(env, { sources: new Set(automaticTransactionBankSources.filter(isActiveBalanceSource)) });
        await getConvexClient(env).mutation(api.documents.rematch, { serviceToken: getConvexServiceToken(env) });
        await getConvexClient(env).mutation(api.documents.archiveExpenses, { serviceToken: getConvexServiceToken(env) });
      } catch (error) {
        console.error(JSON.stringify({
          event: "bank_activity_sync_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        await runTrackerMaintenance(env);
      } catch (error) {
        console.error(JSON.stringify({ event: "receivables_matching_failed", scheduledTime: controller.scheduledTime }));
        failures.push(error);
      }
      try {
        const result = await runInvoicePaymentMatching(env);
        console.log(JSON.stringify({
          event: "invoice_payment_auto_match_completed",
          exactMatches: result.exactMatches,
          toleranceMatches: result.toleranceMatches,
          aiMatches: result.aiMatches,
          paidInvoices: result.paidInvoices,
          reviewed: result.reviewed
        }));
      } catch (error) {
        console.error(JSON.stringify({
          event: "invoice_payment_auto_match_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        await syncStatementRevolutLmd(env);
      } catch(error) {
        console.error(JSON.stringify({event:"statement_revolut_lmd_sync_failed",error:error instanceof Error?error.message:String(error)}));
        failures.push(error);
      }
      try {
        await discoverStatementRevolut(env);
      } catch(error) {
        console.error(JSON.stringify({event:"statement_revolut_discovery_failed",error:error instanceof Error?error.message:String(error)}));
        failures.push(error);
      }
      try {
        await checkSlashVirtualAccountBalanceAlerts(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "slash_virtual_account_balance_alert_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        await runHistoricalClassificationBackfill(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "transaction_classification_backlog_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }
    if (controller.cron === "*/15 * * * *") {
      if(new Date(controller.scheduledTime).getUTCMinutes()%30===0){
        for(const team of ["Cognitive","Wagner"] as const){
          try{await archiveSpend(env,controller.scheduledTime,team)}
          catch{console.error("Spend still pending",team)}
        }
      }
      try { await archiveInvoiceOriginals(env); }
      catch (error) { console.error(JSON.stringify({ event: "invoice_archive_batch_failed", error: error instanceof Error ? error.message : String(error) })); failures.push(error); }

      try {
        await syncMeritActivity(env);
        await runInvoicePaymentMatching(env, false);
      } catch (error) {
        console.error(JSON.stringify({
          event: "merit_activity_sync_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
      try {
        await rebuildProfitDistributionCache(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "profit_distribution_cache_rebuild_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }
    if (controller.cron === "17 * * * *") {
      try {
        await refreshStoredFxRates(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "fx_rate_refresh_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }
    if (controller.cron === "23 3 * * *") {
      try {
        await reconcilePendingBankTransactions(env);
      } catch (error) {
        console.error(JSON.stringify({
          event: "pending_bank_reconciliation_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }
    if (controller.cron === "0 10 * * *") {
      const yesterday = mediaSpendYesterdayInIndia(controller.scheduledTime);
      try {
        const state = await getConvexClient(env).query(api.mediaSpend.getSyncState, {
          serviceToken: getConvexServiceToken(env)
        });
        const range = mediaSpendRefreshRange(lemonMaxSyncStartDate(env), yesterday, state?.coveredThrough);
        await syncMediaSpend(env, range.fromDate, range.toDate, { scheduled: true });
      } catch (error) {
        console.error(JSON.stringify({
          event: "media_spend_sync_failed",
          scheduledTime: controller.scheduledTime,
          date: yesterday,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }

    let hour=automationHour((env as {INCOME_HOUR_BEIRUT?:string}).INCOME_HOUR_BEIRUT);
    // Only the five-minute trigger owns the exact-hour release. Several other
    // jobs share minute zero and must not run this batch a second time.
    const revenueTick=controller.cron==="*/5 * * * *";
    let knownSchedule=true;
    const runDate=localDay(new Date(controller.scheduledTime));
    if(runDate===closeMonday(runDate)&&(controller.cron==="17 * * * *"||revenueTick)){
      try{hour=await getConvexClient(env).query(api.financeBook.incomeSchedule,{serviceToken:getConvexServiceToken(env)})??hour}
      catch(e){knownSchedule=false;failures.push(e);console.error("Revenue schedule unavailable. Retry next interval.")}
    }
    const shouldRunIncomeAutomation = knownSchedule&&(
      (revenueTick&&isLebanonIncomeAutomationTime(controller.scheduledTime,hour)) ||
      (controller.cron === "17 * * * *" && canCatchUpLebanonIncomeAutomation(controller.scheduledTime,hour)));
    if (shouldRunIncomeAutomation || knownSchedule&& (controller.cron === "*/5 * * * *" && canCatchUpLebanonIncomeAutomation(controller.scheduledTime,hour))) {
      try {
        const state = await loadPersisted(env);
        await syncQuinStreetMonthly(getConvexClient(env), getConvexServiceToken(env), state.revenuePartners,
          (partner, period) => fetchRevenuePartnerRevenue(env, partner, period, state.revenuePartners), new Date(controller.scheduledTime));
      } catch (error) {
        console.error(JSON.stringify({ event: "quinstreet_monthly_sync_failed", error: error instanceof Error ? error.message : String(error) }));
        failures.push(error);
      }
    }
    if (shouldRunIncomeAutomation) {
      try {
        await runIncomeAutomation(env, new Date(controller.scheduledTime));
      } catch (error) {
        console.error(JSON.stringify({
          event: "income_automation_failed",
          scheduledTime: controller.scheduledTime,
          error: error instanceof Error ? error.message : String(error)
        }));
        failures.push(error);
      }
    }

    if (failures.length > 0) throw failures[0];
  }
} satisfies ExportedHandler<Env>;

export default handler;
