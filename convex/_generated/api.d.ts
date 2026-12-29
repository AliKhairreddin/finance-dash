/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as actionSources from "../actionSources.js";
import type * as amexStatementProcessing from "../amexStatementProcessing.js";
import type * as amexStatementSchema from "../amexStatementSchema.js";
import type * as amexStatements from "../amexStatements.js";
import type * as analytics from "../analytics.js";
import type * as bankLease from "../bankLease.js";
import type * as bankSync from "../bankSync.js";
import type * as banking from "../banking.js";
import type * as cognitiveSync from "../cognitiveSync.js";
import type * as collectionDates from "../collectionDates.js";
import type * as collectionMailbox from "../collectionMailbox.js";
import type * as collections from "../collections.js";
import type * as collectionsSchema from "../collectionsSchema.js";
import type * as companyDocumentProcessing from "../companyDocumentProcessing.js";
import type * as companyDocumentSchema from "../companyDocumentSchema.js";
import type * as companyDocuments from "../companyDocuments.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as dashboardActivity from "../dashboardActivity.js";
import type * as dashboardActivitySchema from "../dashboardActivitySchema.js";
import type * as dashboardSchema from "../dashboardSchema.js";
import type * as documentProcessing from "../documentProcessing.js";
import type * as documentPurchases from "../documentPurchases.js";
import type * as documentRecheck from "../documentRecheck.js";
import type * as documentSchema from "../documentSchema.js";
import type * as documents from "../documents.js";
import type * as exact from "../exact.js";
import type * as exactSchema from "../exactSchema.js";
import type * as exactSync from "../exactSync.js";
import type * as financeBook from "../financeBook.js";
import type * as flexSchema from "../flexSchema.js";
import type * as flexSync from "../flexSync.js";
import type * as historicalPayments from "../historicalPayments.js";
import type * as integrationSync from "../integrationSync.js";
import type * as invoiceDrafts from "../invoiceDrafts.js";
import type * as managementReport from "../managementReport.js";
import type * as managementReportUpload from "../managementReportUpload.js";
import type * as manualBankSchema from "../manualBankSchema.js";
import type * as manualBankTransactions from "../manualBankTransactions.js";
import type * as mediaFunding from "../mediaFunding.js";
import type * as mediaFundingSourceSchema from "../mediaFundingSourceSchema.js";
import type * as mediaSpend from "../mediaSpend.js";
import type * as meritHistory from "../meritHistory.js";
import type * as meritInvoiceCopySchema from "../meritInvoiceCopySchema.js";
import type * as meritReplacementSchema from "../meritReplacementSchema.js";
import type * as meritReplacements from "../meritReplacements.js";
import type * as monthlyActions from "../monthlyActions.js";
import type * as notificationSchema from "../notificationSchema.js";
import type * as notificationStore from "../notificationStore.js";
import type * as notifications from "../notifications.js";
import type * as ownerReviewMail from "../ownerReviewMail.js";
import type * as ownerReviewSchema from "../ownerReviewSchema.js";
import type * as ownerReviews from "../ownerReviews.js";
import type * as partnerBalanceSync from "../partnerBalanceSync.js";
import type * as partnerBalances from "../partnerBalances.js";
import type * as paymentForecasts from "../paymentForecasts.js";
import type * as queueActions from "../queueActions.js";
import type * as quinstreetCache from "../quinstreetCache.js";
import type * as quinstreetSchema from "../quinstreetSchema.js";
import type * as quinstreetSync from "../quinstreetSync.js";
import type * as receivables from "../receivables.js";
import type * as receivablesCore from "../receivablesCore.js";
import type * as receivablesSchema from "../receivablesSchema.js";
import type * as redtrack from "../redtrack.js";
import type * as redtrackCache from "../redtrackCache.js";
import type * as redtrackSchema from "../redtrackSchema.js";
import type * as releaseChecks from "../releaseChecks.js";
import type * as revenueInvoiceSchema from "../revenueInvoiceSchema.js";
import type * as rompslomp from "../rompslomp.js";
import type * as rompslompSync from "../rompslompSync.js";
import type * as statementAccess from "../statementAccess.js";
import type * as statementActions from "../statementActions.js";
import type * as statementAutomation from "../statementAutomation.js";
import type * as statementCapture from "../statementCapture.js";
import type * as statementDesigns from "../statementDesigns.js";
import type * as statementIntelligence from "../statementIntelligence.js";
import type * as statementIntelligenceSchema from "../statementIntelligenceSchema.js";
import type * as statementInvoiceSchema from "../statementInvoiceSchema.js";
import type * as statementInvoices from "../statementInvoices.js";
import type * as statementLibrary from "../statementLibrary.js";
import type * as statementMailboxSchema from "../statementMailboxSchema.js";
import type * as statementMailboxSync from "../statementMailboxSync.js";
import type * as statementMailboxes from "../statementMailboxes.js";
import type * as statementProcessing from "../statementProcessing.js";
import type * as statementRevolut from "../statementRevolut.js";
import type * as statementRevolutFeed from "../statementRevolutFeed.js";
import type * as statementSchema from "../statementSchema.js";
import type * as statementWorkspace from "../statementWorkspace.js";
import type * as statements from "../statements.js";
import type * as topUpProcessing from "../topUpProcessing.js";
import type * as topUpSchema from "../topUpSchema.js";
import type * as topUps from "../topUps.js";
import type * as wagnerSpendCache from "../wagnerSpendCache.js";
import type * as workflowMutations from "../workflowMutations.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  actionSources: typeof actionSources;
  amexStatementProcessing: typeof amexStatementProcessing;
  amexStatementSchema: typeof amexStatementSchema;
  amexStatements: typeof amexStatements;
  analytics: typeof analytics;
  bankLease: typeof bankLease;
  bankSync: typeof bankSync;
  banking: typeof banking;
  cognitiveSync: typeof cognitiveSync;
  collectionDates: typeof collectionDates;
  collectionMailbox: typeof collectionMailbox;
  collections: typeof collections;
  collectionsSchema: typeof collectionsSchema;
  companyDocumentProcessing: typeof companyDocumentProcessing;
  companyDocumentSchema: typeof companyDocumentSchema;
  companyDocuments: typeof companyDocuments;
  crons: typeof crons;
  dashboard: typeof dashboard;
  dashboardActivity: typeof dashboardActivity;
  dashboardActivitySchema: typeof dashboardActivitySchema;
  dashboardSchema: typeof dashboardSchema;
  documentProcessing: typeof documentProcessing;
  documentPurchases: typeof documentPurchases;
  documentRecheck: typeof documentRecheck;
  documentSchema: typeof documentSchema;
  documents: typeof documents;
  exact: typeof exact;
  exactSchema: typeof exactSchema;
  exactSync: typeof exactSync;
  financeBook: typeof financeBook;
  flexSchema: typeof flexSchema;
  flexSync: typeof flexSync;
  historicalPayments: typeof historicalPayments;
  integrationSync: typeof integrationSync;
  invoiceDrafts: typeof invoiceDrafts;
  managementReport: typeof managementReport;
  managementReportUpload: typeof managementReportUpload;
  manualBankSchema: typeof manualBankSchema;
  manualBankTransactions: typeof manualBankTransactions;
  mediaFunding: typeof mediaFunding;
  mediaFundingSourceSchema: typeof mediaFundingSourceSchema;
  mediaSpend: typeof mediaSpend;
  meritHistory: typeof meritHistory;
  meritInvoiceCopySchema: typeof meritInvoiceCopySchema;
  meritReplacementSchema: typeof meritReplacementSchema;
  meritReplacements: typeof meritReplacements;
  monthlyActions: typeof monthlyActions;
  notificationSchema: typeof notificationSchema;
  notificationStore: typeof notificationStore;
  notifications: typeof notifications;
  ownerReviewMail: typeof ownerReviewMail;
  ownerReviewSchema: typeof ownerReviewSchema;
  ownerReviews: typeof ownerReviews;
  partnerBalanceSync: typeof partnerBalanceSync;
  partnerBalances: typeof partnerBalances;
  paymentForecasts: typeof paymentForecasts;
  queueActions: typeof queueActions;
  quinstreetCache: typeof quinstreetCache;
  quinstreetSchema: typeof quinstreetSchema;
  quinstreetSync: typeof quinstreetSync;
  receivables: typeof receivables;
  receivablesCore: typeof receivablesCore;
  receivablesSchema: typeof receivablesSchema;
  redtrack: typeof redtrack;
  redtrackCache: typeof redtrackCache;
  redtrackSchema: typeof redtrackSchema;
  releaseChecks: typeof releaseChecks;
  revenueInvoiceSchema: typeof revenueInvoiceSchema;
  rompslomp: typeof rompslomp;
  rompslompSync: typeof rompslompSync;
  statementAccess: typeof statementAccess;
  statementActions: typeof statementActions;
  statementAutomation: typeof statementAutomation;
  statementCapture: typeof statementCapture;
  statementDesigns: typeof statementDesigns;
  statementIntelligence: typeof statementIntelligence;
  statementIntelligenceSchema: typeof statementIntelligenceSchema;
  statementInvoiceSchema: typeof statementInvoiceSchema;
  statementInvoices: typeof statementInvoices;
  statementLibrary: typeof statementLibrary;
  statementMailboxSchema: typeof statementMailboxSchema;
  statementMailboxSync: typeof statementMailboxSync;
  statementMailboxes: typeof statementMailboxes;
  statementProcessing: typeof statementProcessing;
  statementRevolut: typeof statementRevolut;
  statementRevolutFeed: typeof statementRevolutFeed;
  statementSchema: typeof statementSchema;
  statementWorkspace: typeof statementWorkspace;
  statements: typeof statements;
  topUpProcessing: typeof topUpProcessing;
  topUpSchema: typeof topUpSchema;
  topUps: typeof topUps;
  wagnerSpendCache: typeof wagnerSpendCache;
  workflowMutations: typeof workflowMutations;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
