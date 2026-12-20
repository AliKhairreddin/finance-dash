import { statementProcessingLeaseMs } from "../shared/statementProcessing";
import { statementActionPermissions } from "../shared/statements";
import { applyStatementRules } from "./statementAutomation";
import { enqueueMerchant } from "./statementIntelligence";
import { statementMember, requireScope, canReadScope, requirePermission, validateAccount } from "./statementAccess";
import { ConvexError, v } from "convex/values";
import { query, internalQuery, type QueryCtx, type MutationCtx } from "./_generated/server";
import { mutation, internalMutation } from "./workflowMutations";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { statementCompanies, statementAccounts, statementContext, statementPermissions, normalizeStatementActor, validateStatementInput, statementAmountDecimal, statementAmountMinor, statementCurrencyScale, statementIdentity, statementCandidateKey, matchStatementCompany, statementSortKeys, type StatementCompanyId, type StatementRow } from "../shared/statements";
import { statementActor, statementAddressFields, statementAddressPublic, statementAuditPublic, statementCardFields, statementCardPublic, statementCompany, statementDocumentFields, statementDocumentPublic, statementEvidence, statementFileOrigin, statementImportPublic, statementImportSummary, statementInputFields, statementRow, statementSenderPublic, statementTransactionPublic } from "./statementSchema";

import { savedInvoiceDetails } from "../shared/statementInvoices";
import { invoiceIssuerKey } from "../shared/statementInvoiceDesign";
const authArgs = { serviceToken: v.string(), actor: v.string() };
const now = () => new Date().toISOString();
function authorize(token: string) { if (!process.env.CONVEX_SERVICE_TOKEN || token !== process.env.CONVEX_SERVICE_TOKEN) throw new ConvexError("Unauthorized"); }
const member = statementMember;
type Member = Doc<"statementMembers">;
function checkCompany(access: Member, companyId?: StatementCompanyId) { if (companyId ? !access.companyIds.includes(companyId) : access.companyIds.length !== statementCompanies.length) throw new ConvexError("You do not have access to this company or mixed file"); }
function manage(access: Member) { requirePermission(access, "settings"); if (!access.manage) throw new ConvexError("Settings access required"); }
async function audit(ctx: MutationCtx, actor: string, entityType: string, entityId: string, action: string, details = "") { await ctx.db.insert("statementAudit", { actor, entityType, entityId, action, details: details.slice(0, 4000), createdAt: now() }); }
function publicTransaction(doc: Doc<"statementTransactions">) { const { _creationTime: _time, identity: _identity, candidateKey: _candidate, intakeKey: _intake, sourceSnapshot: _source, ...row } = doc; return row; }
function publicDocument(doc: Doc<"statementDocuments">) { const { _creationTime: _time, storageId: _storage, contentHash: _hash, emailRawStorageId: _raw, attemptToken: _token, leaseUntil: _lease, ...row } = doc; return row; }
function publicImport(doc: Doc<"statementImports">) { const { _creationTime: _time, contentHash: _hash, storageId: _storage, ...row } = doc; return row; }
function publicSimple<T extends { _creationTime: number }>(doc: T) { const { _creationTime: _time, ...row } = doc; return row; }
function validateRow(row: StatementRow): StatementRow {
  const validated = validateStatementInput({ ...row, amount: statementAmountDecimal(row.amountMinor, row.currency), ...(row.feeMinor ? { fee: statementAmountDecimal(row.feeMinor, row.currency) } : {}), ...(row.balanceMinor ? { balance: statementAmountDecimal(row.balanceMinor, row.currency) } : {}) });
  if (row.reviewReasons.length > 20 || row.reviewReasons.some(reason => reason.length > 500)) throw new ConvexError("Too many review notes");
  return { ...validated, reviewReasons: row.reviewReasons };
}
const recordId = v.id("statementTransactions");
const documentId = v.id("statementDocuments");

export const initialize = mutation({ args: { serviceToken: v.string() }, returns: v.null(), handler: async (ctx, args) => {
  authorize(args.serviceToken);
  if (await ctx.db.query("statementConfiguration").withIndex("by_key", q => q.eq("key", "initialized")).unique()) return null;
  for (const actor of ["Ali", "Ali M", "Alaa"] as const) await ctx.db.insert("statementMembers", { actor, companyIds: statementCompanies.map(c => c.id), manage: true, permissions: [...statementPermissions], accountIds: statementAccounts.map(a => a.id) });
  for (const account of statementAccounts) await ctx.db.insert("statementAccounts", { key: account.id, companyId: account.companyId, name: account.name, provider: account.provider, historical: account.historical, verified: false, notes: "", settingsJson: "{}" });
  for (const [companyId, lastFour] of [["amg-holding", "5196"], ["artec", "4440"], ["inch-engineering", "6805"]] as const) await ctx.db.insert("statementCards", { companyId, lastFour, label: `Card •${lastFour}`, active: true });
  await ctx.db.insert("statementConfiguration", { key: "initialized", initializedAt: now() }); return null;
} });
export const bootstrap = query({ args: authArgs, returns: v.object({ accounts:v.array(v.object({id:v.string(),companyId:statementCompany,name:v.string(),provider:v.string(),historical:v.boolean(),verified:v.boolean()})), companies: v.array(v.object({ id: statementCompany, name: v.string() })), cards: v.array(statementCardPublic), actor: statementActor, canManage: v.boolean(), permissions:v.array(v.string()), accountIds:v.array(v.string()), inbox: v.string() }), handler: async (ctx, args) => {
  const access = await member(ctx, args); const cards = await ctx.db.query("statementCards").take(200);
  const accounts=(await ctx.db.query("statementAccounts").take(500)).filter(a=>canReadScope(access,{companyId:a.companyId,financialAccountId:a.key})).map(a=>({id:a.key,companyId:a.companyId,name:a.name,provider:a.provider,historical:a.historical,verified:a.verified}));
  return { accounts, companies: statementCompanies.filter(c => access.companyIds.includes(c.id)), cards: cards.filter(card => canReadScope(access,card)).map(publicSimple), actor: access.actor, canManage: access.manage && Boolean(access.permissions?.includes("settings")), permissions:access.permissions??[],accountIds:access.accountIds??[], inbox: "statements@finance.thatcanadian.dev" };
} });
export const listTransactions = query({ args: { ...authArgs, scanCursor:v.optional(v.string()), scan:v.optional(v.boolean()), exporting:v.optional(v.boolean()), companyId: v.optional(v.string()), search: v.optional(v.string()), status: v.optional(v.string()), direction: v.optional(v.string()), source: v.optional(v.string()), currency: v.optional(v.string()), from: v.optional(v.string()), to: v.optional(v.string()), sort: v.optional(v.string()), order: v.optional(v.string()), offset: v.optional(v.number()), limit: v.optional(v.number()), financialAccountId: v.optional(v.string()), card: v.optional(v.string()), pdf: v.optional(v.string()), address: v.optional(v.string()), visibility: v.optional(v.string()), amountFrom: v.optional(v.string()), amountTo: v.optional(v.string()), trashed: v.optional(v.boolean()) }, returns: v.object({ scanCursor:v.optional(v.string()),scanDone:v.optional(v.boolean()), transactions: v.array(statementTransactionPublic), total: v.number(), hasMore: v.boolean(), offset: v.number(), truncated: v.boolean(), totals: v.array(v.object({ currency: v.string(), inMinor: v.string(), outMinor: v.string() })) }), handler: async (ctx, args) => {
  const access = await member(ctx, args,args.exporting?"export":"view"); const context = statementContext(args.companyId ?? "all"), selected = context.companyId;
  if (selected) { checkCompany(access, selected); if (context.financialAccountId) requireScope(access, context); }
  if (context.financialAccountId && args.financialAccountId && args.financialAccountId !== context.financialAccountId) throw new ConvexError("The account filter must match the selected workspace");
  if (args.companyId && !selected && !["all", "unassigned"].includes(args.companyId)) throw new ConvexError("Invalid company");
  const sourceQuery = selected ? ctx.db.query("statementTransactions").withIndex("by_companyId_and_date", q => q.eq("companyId", selected).gte("date", args.from ?? "0000-00-00").lte("date", args.to ?? "9999-12-31")).order("desc") : ctx.db.query("statementTransactions").withIndex("by_date", q => q.gte("date", args.from ?? "0000-00-00").lte("date", args.to ?? "9999-12-31")).order("desc");
  const scanned = args.scan ? await sourceQuery.paginate({cursor:args.scanCursor??null,numItems:250}) : null;
  const sourceRows = scanned ? scanned.page : await sourceQuery.take(2001);
  const cards = args.card==="unassigned" ? await ctx.db.query("statementCards").take(200) : [];
  const search = (args.search ?? "").trim().toLowerCase();
  let rows = sourceRows.slice(0, 2000).filter(row => canReadScope(access, row) && (!(args.financialAccountId || context.financialAccountId) || (args.financialAccountId === "unassigned" ? !row.financialAccountId : row.financialAccountId === (args.financialAccountId || context.financialAccountId))) && (!args.card || (args.card === "unassigned" ? !row.cardLastFour || row.cardLastFour==="1003" || !cards.some(c=>c.active&&c.lastFour===row.cardLastFour&&c.companyId===row.companyId&&(!c.financialAccountId||c.financialAccountId===row.financialAccountId)&&(!c.source||c.source.toLowerCase()===row.source.toLowerCase())&&(!c.account||c.account.toLowerCase()===row.account?.toLowerCase())) : row.cardLastFour === args.card)) && (args.visibility === "all" || (args.visibility === "hidden" ? Boolean(row.hiddenAt) : !row.hiddenAt)) && (!args.pdf || args.pdf === "all" || (args.pdf === "yes" ? Boolean(row.documentIds.length || row.generatedInvoiceState === "ready") : !row.documentIds.length && row.generatedInvoiceState !== "ready")) && (!args.amountFrom || BigInt(row.amountMinor) >= BigInt(statementAmountMinor(args.amountFrom, row.currency))) && (!args.amountTo || BigInt(row.amountMinor) <= BigInt(statementAmountMinor(args.amountTo, row.currency))) && (args.companyId !== "unassigned" || !row.companyId) && Boolean(row.deletedAt) === Boolean(args.trashed) && (!args.status || args.status === "all" || (args.status === "ai_generated" ? Boolean(row.generatedInvoiceId) : (args.status === "done" ? Boolean(row.doneAt) : args.status === "forgotten" ? Boolean(row.forgottenAt) : args.status === "requested" ? row.documentState === "requested" : args.status === "unresolved" ? !row.companyId || row.companyId==="lovemedo"&&!row.financialAccountId || row.reviewReasons.length > 0 : row.status === args.status))) && (!args.direction || args.direction === "all" || row.direction === args.direction) && (!args.source || args.source === "all" || row.source === args.source) && (!args.currency || args.currency === "all" || row.currency === args.currency) && (!args.from || row.date >= args.from) && (!args.to || row.date <= args.to) && (!search || [row._id, row.description, row.counterparty, row.reference, row.account, row.cardLastFour, row.source].join(" ").toLowerCase().includes(search)));
  if (args.address && args.address !== "all") {
    const known = (await Promise.all([...access.companyIds, "all" as const].map(companyId => ctx.db.query("statementAddresses").withIndex("by_companyId", q => q.eq("companyId", companyId)).take(500)))).flat();
    const profiles = (await Promise.all(access.companyIds.map(companyId => ctx.db.query("statementInvoiceProfiles").withIndex("by_company_updated", q => q.eq("companyId", companyId)).take(500)))).flat();
    const merchants=(await Promise.all(access.companyIds.map(companyId=>ctx.db.query("statementMerchants").withIndex("by_company",q=>q.eq("companyId",companyId)).take(500)))).flat().filter(m=>canReadScope(access,m)&&m.approvedJson);
    rows = rows.filter(row => { const name = (row.counterparty ?? "").trim().toLowerCase(); const has = known.some(a => (a.companyId === "all" || a.companyId === row.companyId) && (!a.financialAccountId || a.financialAccountId===row.financialAccountId) && !a.reviewNote && a.addressLine1?.trim() && [a.name, ...(a.aliases ?? [])].some(n => n.trim().toLowerCase() === name)) || profiles.some(p => { const d = JSON.parse(p.detailsJson); return p.companyId === row.companyId && p.financialAccountId===row.financialAccountId && d.other?.name?.trim().toLowerCase() === name && d.other?.address?.trim(); }); const researched=merchants.some(m=>m.companyId===row.companyId&&m.financialAccountId===row.financialAccountId&&[m.name,...m.aliases].some(n=>n.trim().toLowerCase()===name)&&JSON.parse(m.approvedJson!).address?.trim()); return args.address === "yes" ? has||researched : !has&&!researched; });
  }
  const sort = statementSortKeys.find(key => key === args.sort) ?? "date", order = args.order === "asc" ? 1 : -1;
  rows.sort((a, b) => { const av = sort === "status" && a.generatedInvoiceId ? "ai_generated" : a[sort] ?? "", bv = sort === "status" && b.generatedInvoiceId ? "ai_generated" : b[sort] ?? ""; const amountA = sort === "amountMinor" ? BigInt(av) * 10n ** BigInt(8 - statementCurrencyScale(a.currency)) : 0n, amountB = sort === "amountMinor" ? BigInt(bv) * 10n ** BigInt(8 - statementCurrencyScale(b.currency)) : 0n; const result = sort === "amountMinor" ? (amountA < amountB ? -1 : amountA > amountB ? 1 : 0) : String(av).localeCompare(String(bv)); return order * result || a._id.localeCompare(b._id); });
  const sums = new Map<string, { inMinor: bigint; outMinor: bigint }>();
  for (const row of rows) { const sum = sums.get(row.currency) ?? { inMinor: 0n, outMinor: 0n }; if (row.direction === "in") sum.inMinor += BigInt(row.amountMinor); else sum.outMinor += BigInt(row.amountMinor); sums.set(row.currency, sum); }
  const offset = args.scan ? 0 : Math.max(0, Math.floor(args.offset ?? 0));
  const limit = args.scan ? 250 : [10, 25, 50, 100].includes(args.limit ?? 50) ? args.limit ?? 50 : 50;
  const page = rows.slice(offset, offset + limit), companies = [...new Set(page.map(r => r.companyId).filter((id): id is StatementCompanyId => Boolean(id)))];
  const addresses = (await Promise.all([...companies, "all" as const].map(companyId => ctx.db.query("statementAddresses").withIndex("by_companyId", q => q.eq("companyId", companyId)).take(500)))).flat();
  const profiles = new Map(await Promise.all(companies.map(async companyId => [companyId, await ctx.db.query("statementInvoiceProfiles").withIndex("by_company_updated", q => q.eq("companyId", companyId)).order("desc").take(500)] as const)));
  const researchedMerchants = (await Promise.all(companies.map(companyId=>ctx.db.query("statementMerchants").withIndex("by_company",q=>q.eq("companyId",companyId)).take(500)))).flat().filter(m=>canReadScope(access,m));
  const transactions = await Promise.all(page.map(async row => {
    if (!row.companyId) return { ...publicTransaction(row), counterpartyAddressMissing: undefined, counterpartyKind: undefined };
    const saved = { addresses: addresses.filter(a => (a.companyId === row.companyId || a.companyId === "all") && (!a.financialAccountId || a.financialAccountId===row.financialAccountId)).map(a => ({ ...a, address: a.addressLine1?.trim() ? [a.addressLine1, a.addressLine2, [a.postalCode, a.city].filter(Boolean).join(" "), a.country].filter(Boolean).join("\n") : "" })), profiles: (profiles.get(row.companyId) ?? []).filter(p=>p.financialAccountId===row.financialAccountId).map(p => ({ details: JSON.parse(p.detailsJson), revision: p.revision, updatedAt: p.updatedAt })) };
    const details = savedInvoiceDetails(saved, { ours: { name: statementCompanies.find(c => c.id === row.companyId)!.name, address: "", vat: "" }, other: { name: row.counterparty ?? "", address: "", vat: "" }, description: "" });
    const normalizedMerchant=(value:string)=>value.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
    const research = row.counterparty ? researchedMerchants.find(m=>m.companyId===row.companyId&&m.financialAccountId===row.financialAccountId&&[m.key,...m.aliases].some(alias=>normalizedMerchant(alias)===normalizedMerchant(row.counterparty!))) : undefined;
    const approved = research?.approvedJson ? JSON.parse(research.approvedJson) : null;
    const key = invoiceIssuerKey(row.counterparty ?? "", row.companyId, "out", saved.addresses);
    return { ...publicTransaction(row), counterpartyAddressMissing: !details.other?.address.trim() && !approved?.address, merchantResearch: research ? JSON.stringify({status:research.status,profile:approved??(research.suggestionJson?JSON.parse(research.suggestionJson):null),error:research.error}) : undefined, counterpartyKind: key.startsWith("our:") ? "ours" as const : row.direction === "out" ? "supplier" as const : "customer" as const };
  }));
  return { ...(scanned?{scanCursor:scanned.continueCursor,scanDone:scanned.isDone}:{}), transactions, total: rows.length, hasMore: rows.length > offset + limit, offset, truncated: sourceRows.length > 2000, totals: [...sums].map(([currency, sum]) => ({ currency, inMinor: sum.inMinor.toString(), outMinor: sum.outMinor.toString() })) };
} });

async function insertTransaction(ctx: MutationCtx, row: StatementRow, origin: "manual" | "file" | "email", actor: string, intakeKey: string, importId?: Id<"statementImports">, originalId?: Id<"statementDocuments">) {
  const retried = await ctx.db.query("statementTransactions").withIndex("by_intakeKey", q => q.eq("intakeKey", intakeKey)).unique(); if (retried) { const fields = ["date", "description", "source", "account", "providerId", "amountMinor", "currency", "direction", "companyId", "financialAccountId", "reference", "feeMinor", "balanceMinor", "cardLastFour", "notes"] as const; if (fields.some(field => retried[field] !== row[field])) throw new ConvexError("This request ID was already used with different transaction details"); return { id: retried._id, duplicate: true }; }
  const identity = statementIdentity(row);
  if (identity) { const known = await ctx.db.query("statementTransactions").withIndex("by_identity", q => q.eq("identity", identity)).unique(); if (known) {
    if (known.amountMinor !== row.amountMinor || known.currency !== row.currency || known.direction !== row.direction || known.date !== row.date || (row.companyId !== known.companyId)) throw new ConvexError("A provider identity already exists with conflicting financial details; review the original transaction");
    return { id: known._id, duplicate: true };
  } }
  const candidateKey = statementCandidateKey(row), candidates = await ctx.db.query("statementTransactions").withIndex("by_candidateKey", q => q.eq("candidateKey", candidateKey)).take(2);
  const reviewReasons = [...row.reviewReasons, ...(candidates.some(candidate=>!identity||!candidate.identity) ? ["Possible duplicate; distinct records retained until reviewed"] : [])];
  const id = await ctx.db.insert("statementTransactions", { ...row, reviewReasons, origin, status: "pending", reviewState: reviewReasons.length ? "unresolved" : "pending", documentState: "missing", financialRevision: 1, documentIds: originalId ? [originalId] : [], revision: 1, createdAt: now(), updatedAt: now(), createdBy: actor, intakeKey, candidateKey, ...(identity ? { identity } : {}), ...(importId ? { importId } : {}) });
  await enqueueMerchant(ctx, row); await applyStatementRules(ctx,id);
  await audit(ctx, actor, "transaction", id, "created", JSON.stringify({ origin, importId })); return { id, duplicate: false };
}
export const createTransactions = mutation({ args: { ...authArgs, requestId: v.string(), rows: v.array(v.object(statementInputFields)) }, returns: v.array(recordId), handler: async (ctx, args) => {
  const access = await member(ctx, args, "entry"); if (!/^[a-zA-Z0-9-]{16,80}$/.test(args.requestId) || !args.rows.length || args.rows.length > 50) throw new ConvexError("Use a valid request identity and 1–50 rows");
  const ids: Id<"statementTransactions">[] = []; const cards = (await ctx.db.query("statementCards").take(200)).map(publicSimple);
  for (const [index, input] of args.rows.entries()) { let row = validateStatementInput(input); row = matchStatementCompany(row, cards); requireScope(access, row); await validateAccount(ctx, row); ids.push((await insertTransaction(ctx, row, "manual", access.actor, `manual:${access.actor}:${args.requestId}:${index}`)).id); }
  return ids;
} });
export const updateTransaction = mutation({ args: { ...authArgs, id: recordId, expectedRevision: v.number(), fields: v.object(statementInputFields), reviewed: v.optional(v.boolean()) }, returns: v.null(), handler: async (ctx, args) => {
  const access = await member(ctx, args, "edit"), existing = await ctx.db.get(args.id); if (!existing || existing.deletedAt) throw new ConvexError("Transaction not found"); requireScope(access, existing);
  if (existing.status === "completed") throw new ConvexError("Reopen the completed transaction before editing it");
  if (existing.revision !== args.expectedRevision) throw new ConvexError("Transaction changed; reload before saving");
  const row = validateStatementInput(args.fields); requireScope(access, row); await validateAccount(ctx, row);
  const links = await ctx.db.query("statementLinks").withIndex("by_transactionId", q => q.eq("transactionId", args.id)).take(21);
  if (links.length && (row.currency !== existing.currency || row.amountMinor !== existing.amountMinor || row.direction !== existing.direction || row.companyId !== existing.companyId || row.financialAccountId !== existing.financialAccountId)) throw new ConvexError("Unlink document allocations before changing company, account, amount, currency or direction");
  const identity = statementIdentity(row); if (identity) { const duplicate = await ctx.db.query("statementTransactions").withIndex("by_identity", q => q.eq("identity", identity)).unique(); if (duplicate && duplicate._id !== existing._id) throw new ConvexError("Provider transaction ID already exists"); }
  const generatedLinks = await ctx.db.query("statementInvoiceTransactions").withIndex("by_transaction", q => q.eq("transactionId", args.id)).take(201);
  if (generatedLinks.length > 200) throw new ConvexError("Document history exceeds edit limit; archive review required");
  for (const link of generatedLinks) { const invoice = await ctx.db.get(link.invoiceId); if (invoice && !["discarded", "cancelled", "superseded"].includes(invoice.state)) { await ctx.db.patch(invoice._id, { state: "stale", updatedAt: Date.now() }); const documents = await ctx.db.query("statementDocuments").withIndex("by_generatedInvoiceId", q=>q.eq("generatedInvoiceId",invoice._id)).take(2); for (const document of documents) await ctx.db.patch(document._id,{status:"needs_review",error:"Transaction changed; regenerate this document. Original PDF retained."}); } }
  await ctx.db.patch(args.id, { ...row, sourceCorrectionJson: args.reviewed ? undefined : existing.sourceCorrectionJson, generatedInvoiceId: undefined, generatedInvoiceNumber: undefined, generatedInvoiceState: undefined, companyId: row.companyId, financialAccountId: row.financialAccountId, financialRevision: (existing.financialRevision ?? existing.revision) + 1, reviewState: args.reviewed && row.companyId ? "reviewed" : "unresolved", documentState: existing.generatedInvoiceId ? "stale" : existing.documentState, completedAt: undefined, completedBy: undefined, completionReason: undefined, doneAt: undefined, doneBy: undefined, counterparty: row.counterparty, reference: row.reference, account: row.account, providerId: row.providerId, cardLastFour: row.cardLastFour, feeMinor: row.feeMinor, balanceMinor: row.balanceMinor, notes: row.notes, identity, candidateKey: statementCandidateKey(row), status: "pending", reviewReasons: args.reviewed ? (row.companyId ? [] : ["Company is unassigned"]) : existing.reviewReasons, revision: existing.revision + 1, updatedAt: now() });
  await enqueueMerchant(ctx,row);
  await applyStatementRules(ctx,args.id);
  await audit(ctx, access.actor, "transaction", args.id, "edited", JSON.stringify({ before: publicTransaction(existing), after: row, reviewed: args.reviewed })); return null;
} });
export const transactionActions = mutation({ args: { ...authArgs, ids: v.array(recordId), action: v.string(), reason: v.optional(v.string()) }, returns: v.array(v.object({ id: recordId, outcome: v.union(v.literal("success"), v.literal("failed"), v.literal("skipped")), message: v.string() })), handler: async (ctx, args) => {
  const access = await member(ctx, args); if (!args.ids.length || args.ids.length > 50) throw new ConvexError("Select 1–50 transactions");
  const permissions = statementActionPermissions;
  const action = args.action as keyof typeof permissions;
  if (!Object.hasOwn(permissions, action)) throw new ConvexError("Unknown transaction action");
  requirePermission(access, permissions[action]);
  const results: Array<{ id: Id<"statementTransactions">; outcome: "success" | "failed" | "skipped"; message: string }> = [];
  for (const id of [...new Set(args.ids)]) {
    const row = await ctx.db.get(id);
    // Validate fully before any write. A failed item must not partially change.
    try {
      if (!row) throw new ConvexError("Transaction not found"); requireScope(access, row);
      const satisfied = action==="complete"&&Boolean(row.completedAt)||action==="done"&&Boolean(row.doneAt)||action==="undo_done"&&!row.doneAt||action==="forget"&&Boolean(row.forgottenAt)||action==="undo_forget"&&!row.forgottenAt||action==="hide"&&Boolean(row.hiddenAt)||action==="unhide"&&!row.hiddenAt||action==="trash"&&Boolean(row.deletedAt)||action==="restore"&&!row.deletedAt||action==="request"&&["requested","available"].includes(row.documentState??"");
      if(satisfied){results.push({id,outcome:"skipped",message:"Already in the requested state"});continue;}
      if (row.deletedAt && action !== "restore") throw new ConvexError("Restore this transaction first");
      const patch: Partial<Doc<"statementTransactions">> = { updatedAt: now(), revision: row.revision + 1 };
      if (action === "reconcile" || action === "complete") {
        if (!row.companyId || row.companyId==="lovemedo"&&!row.financialAccountId || row.reviewReasons.length) throw new ConvexError("Assign and review this transaction first");
        const links = await ctx.db.query("statementLinks").withIndex("by_transactionId", q => q.eq("transactionId", id)).take(201);
        const evidenceComplete = links.length > 0 && links.length <= 200 && links.every(l => l.currency === row.currency) && links.reduce((sum, l) => sum + BigInt(l.amountMinor), 0n) === BigInt(row.amountMinor);
        if (!evidenceComplete && !(action === "complete" && args.reason?.trim())) throw new ConvexError("Allocate documents for the full amount or enter a manual completion reason");
        let generated = false;
        for (const link of links) { const document = await ctx.db.get(link.documentId); if (!document || document.status !== "ready" || document.quarantined || document.cancelledAt) throw new ConvexError("Review each linked document"); requireScope(access, document); if (document.generatedInvoiceId) { const invoice = await ctx.db.get(document.generatedInvoiceId); if (invoice?.state !== "ready") throw new ConvexError("Regenerate stale or cancelled supporting documents first"); generated = true; } }
        patch.reviewState = "reviewed"; patch.status = action === "complete" ? "completed" : "reconciled";
        if (action === "complete") { patch.completedAt = now(); patch.completedBy = access.actor; patch.completionReason = evidenceComplete ? generated ? "generated_document" : "uploaded_pdf" : `manual_review: ${args.reason!.trim()}`; }
      } else if (action === "done") { if (row.status !== "completed") throw new ConvexError("Complete this transaction before marking Done"); patch.doneAt = now(); patch.doneBy = access.actor; }
      else if (action === "undo_done") { patch.doneAt = undefined; patch.doneBy = undefined; }
      else if (action === "reopen") { patch.status = "pending"; patch.completedAt = undefined; patch.completedBy = undefined; patch.completionReason = undefined; patch.doneAt = undefined; patch.doneBy = undefined; }
      else if (action === "trash") { if (row.status !== "pending") throw new ConvexError("Reopen before moving to Trash"); patch.deletedAt = now(); }
      else if (action === "restore") patch.deletedAt = undefined;
      else if (action === "forget") { if (!args.reason?.trim()) throw new ConvexError("Enter a reason for forgetting this transaction"); patch.forgottenAt = now(); patch.forgottenReason = args.reason.trim().slice(0, 1000); }
      else if (action === "undo_forget") { patch.forgottenAt = undefined; patch.forgottenReason = undefined; }
      else if (action === "hide") patch.hiddenAt = now();
      else if (action === "unhide") patch.hiddenAt = undefined;
      else if (action === "request") patch.documentState = "requested";
      await ctx.db.patch(id, patch); await audit(ctx, access.actor, "transaction", id, action, args.reason ?? "");
      results.push({ id, outcome: "success", message: action });
    } catch (error) { results.push({ id, outcome: "failed", message: error instanceof ConvexError ? String(error.data) : error instanceof Error ? error.message : "Action failed" }); }
  }
  return results;
} });

export const listCards = query({ args: authArgs, returns: v.array(statementCardPublic), handler: async (ctx, args) => { const access = await member(ctx, args); return (await ctx.db.query("statementCards").take(200)).filter(row => canReadScope(access,row)).map(publicSimple); } });
export const saveCard = mutation({ args: { ...authArgs, id: v.optional(v.id("statementCards")), ...statementCardFields }, returns: v.id("statementCards"), handler: async (ctx, args) => {
  const access = await member(ctx, args, "settings"); manage(access); requireScope(access,args); await validateAccount(ctx,args); if (!/^\d{4}$/.test(args.lastFour) || args.lastFour === "1003" || !args.label.trim() || args.label.length > 100 || (args.source?.length ?? 0) > 100 || (args.account?.length ?? 0) > 512) throw new ConvexError("Enter a valid card label and four text digits");
  const { serviceToken: _token, actor: _actor, id, ...fields } = args;
  if (id) { const existing = await ctx.db.get(id); if (!existing) throw new ConvexError("Card not found"); requireScope(access, existing); await ctx.db.patch(id, fields); await audit(ctx, access.actor, "card", id, "updated", JSON.stringify({ before: publicSimple(existing), after: fields })); return id; }
  if ((await ctx.db.query("statementCards").take(200)).length >= 200) throw new ConvexError("Card mapping limit reached"); const created = await ctx.db.insert("statementCards", fields); await audit(ctx, access.actor, "card", created, "created", JSON.stringify(fields)); return created;
} });
export const removeCard = mutation({ args: { ...authArgs, id: v.id("statementCards") }, returns: v.null(), handler: async (ctx, args) => { const access = await member(ctx, args, "settings"); manage(access); const row = await ctx.db.get(args.id); if (!row) return null; requireScope(access, row); await ctx.db.patch(args.id, { active: false }); await audit(ctx, access.actor, "card", args.id, "disabled"); return null; } });

export const listImports = query({ args: { ...authArgs, cursor: v.optional(v.string()), companyId: v.optional(v.string()) }, returns: v.object({ imports: v.array(statementImportSummary), continueCursor: v.string(), isDone: v.boolean() }), handler: async (ctx, args) => {
  const access = await member(ctx, args); const context = statementContext(args.companyId ?? "all"), selected = context.companyId; if (selected) { checkCompany(access, selected); if (context.financialAccountId) requireScope(access, context); }
  const page = await (selected ? ctx.db.query("statementImports").withIndex("by_companyId", q => q.eq("companyId", selected)) : ctx.db.query("statementImports")).order("desc").paginate({ cursor: args.cursor ?? null, numItems: 5, maximumRowsRead: 5 });
  return { imports: page.page.filter(row => canReadScope(access, row) && (!context.financialAccountId || row.rows.every(item => item.financialAccountId === context.financialAccountId)) && row.rows.every(item => canReadScope(access, item))).map(doc => { const { rows, csvText: _csv, mappingJson: _mapping, ...summary } = publicImport(doc); return { ...summary, transactionCount: rows.length, unresolved:rows.filter(r=>!r.companyId||r.companyId==="lovemedo"&&!r.financialAccountId||r.reviewReasons.length).length, rejected:doc.errors.length, skipped:doc.processed-doc.inserted }; }), continueCursor: page.continueCursor, isDone: page.isDone };
} });
export const getImport = query({ args: { ...authArgs, id: v.id("statementImports") }, returns: v.union(statementImportPublic, v.null()), handler: async (ctx, args) => { const access = await member(ctx, args), row = await ctx.db.get(args.id); if (!row) return null; requireScope(access, row); for (const transaction of row.rows) requireScope(access, transaction); return publicImport(row); } });
export const getImportFile = query({ args: { ...authArgs, id: v.id("statementImports") }, returns: v.union(v.object({ url: v.union(v.string(), v.null()), fileName: v.string() }), v.null()), handler: async (ctx, args) => { const access = await member(ctx, args, "download"), row = await ctx.db.get(args.id); if (!row) return null; requireScope(access, row); for (const transaction of row.rows) requireScope(access, transaction); const doc = row.documentId ? await ctx.db.get(row.documentId) : null; if (doc) requireScope(access, doc); const storageId = row.storageId ?? doc?.storageId; return { url: storageId ? await ctx.storage.getUrl(storageId) : null, fileName: row.fileName }; } });
async function stage(ctx: MutationCtx, input: { actor: string; fileName: string; contentHash: string; companyId?: StatementCompanyId; origin: "file" | "email"; rows: StatementRow[]; reviewReasons: string[]; documentId?: Id<"statementDocuments">; csvText?: string; mappingJson?: string; errors?: string[]; storageId?: Id<"_storage"> }) {
  if (!/^[a-f0-9]{64}$/.test(input.contentHash) || input.rows.length > 1000 || (!input.rows.length && !input.errors?.length) || new TextEncoder().encode(JSON.stringify(input)).length > 700_000) throw new ConvexError("Invalid or oversized statement preview; split the file");
  const existing = await ctx.db.query("statementImports").withIndex("by_contentHash", q => q.eq("contentHash", input.contentHash)).unique(); if (existing) return existing._id;
  const cards = (await ctx.db.query("statementCards").take(200)).map(publicSimple);
  const rows = input.rows.map(row => matchStatementCompany(validateRow(row), cards, input.companyId));
  const companies = [...new Set(rows.map(row => row.companyId))]; const companyId = companies.length === 1 ? companies[0] : undefined;
  const { actor, ...fields } = input;
  const id = await ctx.db.insert("statementImports", { ...fields, companyId, financialAccountId:rows.length&&rows.every(r=>r.financialAccountId===rows[0].financialAccountId)?rows[0].financialAccountId:undefined, errors: input.errors ?? [], rows, status: "ready", processed: 0, inserted: 0, duplicates: 0, createdAt: now(), createdBy: actor, reviewed: false });
  await audit(ctx, actor, "import", id, "staged", `${rows.length} rows`); return id;
}
export const stageImport = mutation({ args: { ...authArgs, fileName: v.string(), contentHash: v.string(), companyId: v.optional(statementCompany), origin: statementFileOrigin, rows: v.array(statementRow), reviewReasons: v.array(v.string()), documentId: v.optional(documentId), csvText: v.optional(v.string()), mappingJson: v.optional(v.string()), errors: v.optional(v.array(v.string())), storageId: v.optional(v.id("_storage")) }, returns: v.id("statementImports"), handler: async (ctx, args) => { const access = await member(ctx, args, "import"); checkCompany(access, args.companyId); for (const row of args.rows) requireScope(access, { ...row, companyId: row.companyId ?? args.companyId }); if (args.documentId) { const doc = await ctx.db.get(args.documentId); if (!doc) throw new ConvexError("Document not found"); requireScope(access, doc); } const existing = await ctx.db.query("statementImports").withIndex("by_contentHash", q => q.eq("contentHash", args.contentHash)).unique(); if (existing) { requireScope(access, existing); for (const item of existing.rows) requireScope(access, item); } const { serviceToken: _token, ...input } = args; return stage(ctx, input); } });
export const updateImport = mutation({ args: { ...authArgs, id: v.id("statementImports"), rows: v.array(statementRow), reviewReasons: v.array(v.string()), mappingJson: v.optional(v.string()), errors: v.optional(v.array(v.string())) }, returns: v.null(), handler: async (ctx, args) => { const access = await member(ctx, args, "import"), row = await ctx.db.get(args.id); if (!row || row.status !== "ready") throw new ConvexError("Only an unimported preview can be corrected"); requireScope(access, row); if ((!args.rows.length && !args.errors?.length) || args.rows.length > 1000 || new TextEncoder().encode(JSON.stringify(args.rows)).length > 600_000) throw new ConvexError("Invalid preview size"); const cards = (await ctx.db.query("statementCards").take(200)).map(publicSimple); const rows = args.rows.map(item => matchStatementCompany(validateRow(item), cards)); for (const item of rows) { requireScope(access, item); await validateAccount(ctx,item); } const companies = [...new Set(rows.map(item => item.companyId))]; const companyId = companies.length === 1 ? companies[0] : undefined; checkCompany(access, companyId); if (new TextEncoder().encode(JSON.stringify({ ...row, rows, mappingJson: args.mappingJson, reviewReasons: args.reviewReasons, errors: args.errors ?? [] })).length > 800_000) throw new ConvexError("Corrected preview exceeds supported size; split the source file"); const previousPreview = await ctx.db.insert("statementImportEdits", { importId: row._id, companyId: row.companyId, rows: row.rows, reviewReasons: row.reviewReasons, errors: row.errors, actor: access.actor, createdAt: now() }); await ctx.db.patch(args.id, { companyId, financialAccountId:rows.length&&rows.every(r=>r.financialAccountId===rows[0].financialAccountId)?rows[0].financialAccountId:undefined, rows, reviewReasons: args.reviewReasons, mappingJson: args.mappingJson, errors: args.errors ?? [], reviewed: false }); if (row.documentId) { const document = await ctx.db.get(row.documentId); const financialAccountId=rows.length&&rows.every(r=>r.financialAccountId===rows[0].financialAccountId)?rows[0].financialAccountId:undefined; if (document && (document.companyId !== companyId || document.financialAccountId !== financialAccountId)) { if (document.transactionIds.length) throw new ConvexError("Unlink the original document before changing its company/account scope"); await ctx.db.patch(document._id, { companyId, financialAccountId, updatedAt: now() }); } } await audit(ctx, access.actor, "import", args.id, "preview_corrected", JSON.stringify({ previousPreview, beforeCompany: row.companyId, afterCompany: companyId, rows: rows.length })); return null; } });
export const confirmImport = mutation({ args: { ...authArgs, id: v.id("statementImports"), reviewed: v.boolean() }, returns: v.null(), handler: async (ctx, args) => { const access = await member(ctx, args, "import"), row = await ctx.db.get(args.id); if (!row) throw new ConvexError("Import not found"); requireScope(access, row); for (const item of row.rows) requireScope(access, item); if (row.errors.length || !row.rows.length) throw new ConvexError("Correct every invalid row before importing"); if (!args.reviewed) throw new ConvexError("Review the original and preview before confirming"); if (row.status === "imported" || row.status === "importing") return null; await ctx.db.patch(args.id, { status: "importing", confirmedBy:access.actor, reviewed: true, error: undefined }); await audit(ctx, access.actor, "import", args.id, "confirmed"); await ctx.scheduler.runAfter(0, internal.statementProcessing.importBatch, { id: args.id }); return null; } });
export const processImportBatch = internalMutation({ args: { id: v.id("statementImports") }, returns: v.boolean(), handler: async (ctx, args) => { const doc = await ctx.db.get(args.id); if (!doc || doc.status !== "importing") return true; if(!doc.confirmedBy)throw new ConvexError("Reconfirm this historical import before resuming"); const access=await member(ctx,{serviceToken:process.env.CONVEX_SERVICE_TOKEN!,actor:doc.confirmedBy},"import"); requireScope(access,doc); for(const row of doc.rows) {requireScope(access,row);await validateAccount(ctx,row);} let inserted = doc.inserted, duplicates = doc.duplicates; const batch = doc.rows.slice(doc.processed, doc.processed + 50); for (const [index, row] of batch.entries()) { const result = await insertTransaction(ctx, row, doc.origin, doc.createdBy, `import:${doc._id}:${doc.processed + index}`, doc._id, doc.documentId); if (result.duplicate) duplicates++; else inserted++; } const processed = doc.processed + batch.length, done = processed === doc.rows.length; await ctx.db.patch(doc._id, { processed, inserted, duplicates, status: done ? "imported" : "importing" }); if (!done) await ctx.scheduler.runAfter(0, internal.statementProcessing.importBatch, { id: doc._id }); return done; } });
export const failImport = internalMutation({ args: { id: v.id("statementImports"), error: v.string() }, returns: v.null(), handler: async (ctx, args) => { const row = await ctx.db.get(args.id); if (row?.status === "importing") await ctx.db.patch(args.id, { status: "failed", error: args.error.slice(0, 500) }); return null; } });

export const generateUploadUrl = mutation({ args: { serviceToken: v.string() }, returns: v.string(), handler: async (ctx, args) => { authorize(args.serviceToken); return ctx.storage.generateUploadUrl(); } });
export const ingestDocument = mutation({ args: { serviceToken: v.string(), actor: v.optional(v.string()), storageId: v.id("_storage"), contentHash: v.string(), fileName: v.string(), contentType: v.string(), size: v.number(), origin: statementFileOrigin, companyId: v.optional(statementCompany), financialAccountId: v.optional(v.string()), sourceContext: v.optional(v.string()), senderKnown: v.optional(v.boolean()), sender: v.optional(v.string()), subject: v.optional(v.string()), messageId: v.optional(v.string()), receivedAt: v.optional(v.string()), emailRawStorageId: v.optional(v.id("_storage")), quarantined: v.boolean() }, returns: v.object({ id: documentId, duplicate: v.boolean() }), handler: async (ctx, args) => {
  authorize(args.serviceToken); if (args.actor) { const access = await member(ctx, { serviceToken: args.serviceToken, actor: args.actor }, "documents"); requireScope(access, args); await validateAccount(ctx, args); }
  if (!/^[a-f0-9]{64}$/.test(args.contentHash) || !args.fileName || args.fileName.length > 240 || args.size <= 0 || (args.sourceContext?.length ?? 0) > 12000 || args.size > 15 * 1024 * 1024 || !["application/pdf", "text/csv"].includes(args.contentType)) throw new ConvexError("Upload a PDF or CSV up to 15 MB");
  const existing = await ctx.db.query("statementDocuments").withIndex("by_contentHash", q => q.eq("contentHash", args.contentHash)).unique(); if (existing) { if (args.actor) requireScope(await member(ctx, { serviceToken: args.serviceToken, actor: args.actor }), existing); if (existing.storageId !== args.storageId) await ctx.storage.delete(args.storageId); await audit(ctx, args.actor ?? "Email intake", "document", existing._id, "duplicate_received", JSON.stringify({ sender: args.sender, messageId: args.messageId, emailRawStorageId: args.emailRawStorageId, receivedAt: args.receivedAt, subject: args.subject })); return { id: existing._id, duplicate: true }; }
  const { serviceToken: _token, actor: _actor, ...fields } = args;
  const quarantined = args.origin === "email" || args.quarantined;
  const id = await ctx.db.insert("statementDocuments", { ...fields, quarantined, status: quarantined ? "needs_review" : "queued", documentType: "unknown", evidence: [], reviewReasons: quarantined ? [args.senderKnown ? "Known sender; approve processing before AI analysis" : "Unknown or unverified email sender; approve processing before AI analysis"] : [], attempts: 0, transactionIds: [], createdAt: now(), updatedAt: now() });
  await audit(ctx, args.actor ?? "Email intake", "document", id, "received"); if (!quarantined && args.contentType === "application/pdf") await ctx.scheduler.runAfter(0, internal.statementProcessing.processDocument, { id }); return { id, duplicate: false };
} });
export const listDocuments = query({ args: { ...authArgs, companyId: v.optional(v.string()), cursor: v.optional(v.string()) }, returns: v.object({ documents: v.array(statementDocumentPublic), continueCursor: v.string(), isDone: v.boolean() }), handler: async (ctx, args) => {
  const access = await member(ctx, args,"documents"); const context = statementContext(args.companyId ?? "all"), selected = context.companyId; if (selected) { checkCompany(access, selected); if (context.financialAccountId) requireScope(access, context); }
  const page = await (selected ? ctx.db.query("statementDocuments").withIndex("by_companyId", q => q.eq("companyId", selected)) : ctx.db.query("statementDocuments")).order("desc").paginate({ cursor: args.cursor ?? null, numItems: 5, maximumRowsRead: 5 });
  return { documents: page.page.filter(row => canReadScope(access, row) && (!context.financialAccountId || row.financialAccountId === context.financialAccountId) && (args.companyId !== "unassigned" || !row.companyId)).map(publicDocument), continueCursor: page.continueCursor, isDone: page.isDone };
} });
export const getDocument = query({ args: { ...authArgs, id: documentId, metadataOnly:v.optional(v.boolean()) }, returns: v.union(v.object({ document: statementDocumentPublic, url: v.union(v.string(), v.null()), emailUrl: v.union(v.string(), v.null()) }), v.null()), handler: async (ctx, args) => { const access = await member(ctx, args, args.metadataOnly ? "documents" : "download"), row = await ctx.db.get(args.id); if (!row) return null; requireScope(access, row); return { document: publicDocument(row), url: args.metadataOnly ? null : await ctx.storage.getUrl(row.storageId), emailUrl: !args.metadataOnly && row.emailRawStorageId ? await ctx.storage.getUrl(row.emailRawStorageId) : null }; } });
const statementAttemptLimit = 5;
function processingDue(row: Doc<"statementDocuments">) {
  return !row.quarantined && (row.status === "queued" || row.status === "processing") && (row.leaseUntil ?? 0) <= Date.now();
}

export const claimDocument = mutation({
  args: { serviceToken: v.string(), id: documentId },
  returns: v.union(v.object({ document: statementDocumentPublic, url: v.union(v.string(), v.null()), attemptToken: v.string() }), v.null()),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const row = await ctx.db.get(args.id);
    if (!row || !processingDue(row)) return null;
    if (row.attempts >= statementAttemptLimit) {
      await ctx.db.patch(row._id, { status: "failed", error: "Processing attempt limit reached; review before retrying", updatedAt: now() });
      return null;
    }
    const attemptToken = crypto.randomUUID(), leaseUntil = Date.now() + statementProcessingLeaseMs;
    const attempts = row.attempts + 1;
    await ctx.db.patch(row._id, { status: "processing", attempts, attemptToken, leaseUntil, updatedAt: now(), error: undefined });
    await ctx.scheduler.runAt(leaseUntil + 1000, internal.statementProcessing.processDocument, { id: row._id, scheduledToken: attemptToken });
    return { document: publicDocument({ ...row, status: "processing", attempts }), url: await ctx.storage.getUrl(row.storageId), attemptToken };
  }
});
export const completeDocument = mutation({ args: { serviceToken: v.string(), id: documentId, attemptToken: v.string(), documentType: statementDocumentFields.documentType, companyId: v.optional(statementCompany), evidence: v.array(statementEvidence), reviewReasons: v.array(v.string()), extracted: v.string(), rows: v.optional(v.array(statementRow)), errors: v.optional(v.array(v.string())), generationId: v.optional(v.string()), costUsd: v.optional(v.number()) }, returns: v.null(), handler: async (ctx, args) => {
  authorize(args.serviceToken); const doc = await ctx.db.get(args.id); if (!doc || doc.status !== "processing" || doc.attemptToken !== args.attemptToken) return null;
  if (new TextEncoder().encode(JSON.stringify(args)).length > 650_000 || args.extracted.length > 300_000 || args.evidence.length > 2000 || args.reviewReasons.length > 30) throw new ConvexError("Extraction exceeds supported limits");
  const conflict = Boolean(doc.companyId && args.companyId && doc.companyId !== args.companyId); const rowCompanies = [...new Set((args.rows ?? []).map(row => row.companyId))]; const companyId = conflict || rowCompanies.length > 1 ? undefined : args.companyId;
  const reviewReasons = [...args.reviewReasons, ...(conflict ? ["Document company conflicts with upload context"] : []), "Review extracted fields against the original document"];
  let importId: Id<"statementImports"> | undefined;
  if (args.documentType === "bank_statement" && args.rows?.length) importId = await stage(ctx, { actor: "Document processing", fileName: doc.fileName, contentHash: doc.contentHash, companyId, origin: doc.origin, rows: args.rows.map(row => ({ ...row, ...(doc.financialAccountId && row.companyId === doc.companyId && !conflict ? { financialAccountId: doc.financialAccountId } : {}) })), errors: args.errors, reviewReasons, documentId: doc._id });
  await ctx.db.patch(doc._id, { documentType: args.documentType, companyId, financialAccountId: companyId === doc.companyId ? doc.financialAccountId : undefined, evidence: args.evidence, reviewReasons, extracted: args.extracted, importId, status: "needs_review", attemptToken: undefined, leaseUntil: undefined, generationId: args.generationId, costUsd: args.costUsd, updatedAt: now() }); await audit(ctx, "Document processing", "document", doc._id, "extracted"); return null;
} });
export const failDocument = mutation({
  args: { serviceToken: v.string(), id: documentId, attemptToken: v.string(), error: v.string(), retryAfterMs: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    authorize(args.serviceToken);
    const doc = await ctx.db.get(args.id);
    if (!doc || doc.status !== "processing" || doc.attemptToken !== args.attemptToken) return null;
    const delay = args.retryAfterMs === undefined ? undefined : Math.max(1000, args.retryAfterMs);
    if (delay !== undefined && !Number.isFinite(delay)) throw new ConvexError("Invalid retry delay");
    const leaseUntil = delay === undefined ? undefined : Date.now() + delay;
    const retry = delay !== undefined && delay <= 30 * 24 * 60 * 60_000 && doc.attempts < statementAttemptLimit;
    const scheduledToken = retry ? crypto.randomUUID() : undefined;
    await ctx.db.patch(doc._id, { status: retry ? "queued" : "failed", error: args.error.slice(0, 500), attemptToken: scheduledToken, leaseUntil, updatedAt: now() });
    if (leaseUntil !== undefined && scheduledToken) {
      await ctx.scheduler.runAt(leaseUntil, internal.statementProcessing.processDocument, { id: doc._id, scheduledToken });
    }
    return null;
  }
});
export const retryDocument = mutation({
  args: { ...authArgs, id: documentId, releaseQuarantine: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const access = await member(ctx, args, "documents"), doc = await ctx.db.get(args.id);
    if (!doc) throw new ConvexError("Document not found");
    requireScope(access, doc);
    if (doc.leaseUntil !== undefined && doc.leaseUntil > Date.now()) throw new ConvexError(`Processing is already active or rate limited until ${new Date(doc.leaseUntil).toISOString()}`);
    if (doc.quarantined && !args.releaseQuarantine) throw new ConvexError("Explicit approval is required to process an unknown sender's document");
    if (doc.importId) throw new ConvexError("Correct the existing import preview instead of reprocessing its original");
    const scheduledToken = crypto.randomUUID();
    await ctx.db.patch(doc._id, { status: "queued", quarantined: false, attempts: 0, error: undefined, attemptToken: scheduledToken, leaseUntil: undefined, updatedAt: now() });
    await audit(ctx, access.actor, "document", doc._id, doc.quarantined ? "processing_approved" : "retry_requested");
    await ctx.scheduler.runAfter(0, internal.statementProcessing.processDocument, { id: doc._id, scheduledToken });
    return null;
  }
});
function extractedDetails(value?: string): Record<string, unknown> {
  if (!value) return {}; const parsed: unknown = JSON.parse(value); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new ConvexError("Document details must be an object"); return parsed as Record<string, unknown>;
}
function documentMoney(document: Pick<Doc<"statementDocuments">, "extracted">) {
  const details = extractedDetails(document.extracted);
  if (typeof details.amount !== "string" || typeof details.currency !== "string") throw new ConvexError("Review the document amount and currency before allocating it");
  const currency = details.currency.toUpperCase(), amountMinor = statementAmountMinor(details.amount, currency);
  if (BigInt(amountMinor) <= 0n) throw new ConvexError("The document amount must be positive"); return { amountMinor, currency };
}
export const reviewDocument = mutation({ args: { ...authArgs, id: documentId, companyId: v.optional(statementCompany), financialAccountId: v.optional(v.string()), documentType: statementDocumentFields.documentType, extracted: v.optional(v.string()), amount: v.optional(v.string()), currency: v.optional(v.string()), reviewed: v.boolean() }, returns: v.null(), handler: async (ctx, args) => {
  const access = await member(ctx, args, "documents"), doc = await ctx.db.get(args.id); if (!doc) throw new ConvexError("Document not found"); requireScope(access, doc); requireScope(access, args); await validateAccount(ctx, args);
  if (doc.status === "processing") throw new ConvexError("Wait for document processing to finish"); if (doc.quarantined) throw new ConvexError("Approve document processing first");
  if (doc.generatedInvoiceId) throw new ConvexError("Regenerate a generated document to correct its details");
  if (doc.transactionIds.length && (args.companyId !== doc.companyId || args.financialAccountId !== doc.financialAccountId)) throw new ConvexError("Unlink transactions before moving this document"); if ((args.extracted?.length ?? 0) > 300_000) throw new ConvexError("Extracted details exceed the limit");
  const details = extractedDetails(args.extracted ?? doc.extracted); if (args.amount !== undefined) details.amount = args.amount; if (args.currency !== undefined) details.currency = args.currency.toUpperCase();
  const extracted = JSON.stringify(details);
  if (args.reviewed && ["invoice", "receipt"].includes(args.documentType)) {
    const money = documentMoney({ extracted }); const links = await ctx.db.query("statementLinks").withIndex("by_documentId", q => q.eq("documentId", doc._id)).take(101);
    if (links.some(link => link.currency !== money.currency) || links.reduce((sum, link) => sum + BigInt(link.amountMinor), 0n) > BigInt(money.amountMinor)) throw new ConvexError("Document corrections conflict with existing allocations; unlink them first");
  }
  await ctx.db.patch(doc._id, { companyId: args.companyId, financialAccountId: args.financialAccountId, documentType: args.documentType, extracted, reviewReasons: args.reviewed ? [] : doc.reviewReasons, status: args.reviewed ? "ready" : "needs_review", updatedAt: now() });
  for (const id of doc.transactionIds) { const transaction = await ctx.db.get(id); if (transaction) await ctx.db.patch(id, { status: "pending", completedAt: undefined, completedBy: undefined, completionReason: undefined, doneAt: undefined, doneBy: undefined, revision: transaction.revision + 1, updatedAt: now() }); }
  if(args.reviewed)for(const id of doc.transactionIds)await applyStatementRules(ctx,id);
  await audit(ctx, access.actor, "document", doc._id, "reviewed", JSON.stringify({ before: { companyId: doc.companyId, documentType: doc.documentType, amount: extractedDetails(doc.extracted).amount, currency: extractedDetails(doc.extracted).currency, counterparty: extractedDetails(doc.extracted).counterparty, reference: extractedDetails(doc.extracted).reference, issueDate: extractedDetails(doc.extracted).issueDate, dueDate: extractedDetails(doc.extracted).dueDate }, after: { companyId: args.companyId, financialAccountId: args.financialAccountId, documentType: args.documentType, amount: details.amount, currency: details.currency, counterparty: details.counterparty, reference: details.reference, issueDate: details.issueDate, dueDate: details.dueDate }, reviewed: args.reviewed })); return null;
} });
export const linkDocument = mutation({ args: { ...authArgs, id: documentId, transactionId: recordId, amount: v.optional(v.string()), note: v.optional(v.string()), unlink: v.optional(v.boolean()) }, returns: v.null(), handler: async (ctx, args) => {
  const access = await member(ctx, args, "documents"), doc = await ctx.db.get(args.id), transaction = await ctx.db.get(args.transactionId); if (!doc || !transaction || transaction.deletedAt) throw new ConvexError("Document or transaction not found"); requireScope(access, doc); requireScope(access, transaction);
  if (doc.financialAccountId !== transaction.financialAccountId) throw new ConvexError("Document and transaction financial accounts must match");
  if (transaction.status === "completed") throw new ConvexError("Reopen the completed transaction before changing document allocations");
  if (doc.companyId && transaction.companyId && doc.companyId !== transaction.companyId) throw new ConvexError("Document and transaction belong to different companies");
  const links = await ctx.db.query("statementLinks").withIndex("by_transactionId", q => q.eq("transactionId", transaction._id)).take(21), existing = links.find(link => link.documentId === doc._id);
  if (args.unlink) { if (existing) await ctx.db.delete(existing._id); await ctx.db.patch(transaction._id, { documentIds: transaction.documentIds.filter(id => id !== doc._id), status: "pending", completedAt: undefined, completedBy: undefined, completionReason: undefined, doneAt: undefined, doneBy: undefined, revision: transaction.revision + 1, updatedAt: now() }); await ctx.db.patch(doc._id, { transactionIds: doc.transactionIds.filter(id => id !== transaction._id), updatedAt: now() }); }
  else {
    if (doc.cancelledAt || doc.generatedInvoiceId && (await ctx.db.get(doc.generatedInvoiceId))?.state !== "ready") throw new ConvexError("This document is cancelled, stale or superseded");
    if (doc.quarantined || doc.status !== "ready") throw new ConvexError("Review the document before linking it"); if (links.length >= 20 && !existing || doc.transactionIds.length >= 100) throw new ConvexError("Document allocation limit reached");
    const allocated = links.filter(link => link._id !== existing?._id).reduce((sum, link) => sum + BigInt(link.amountMinor), 0n);
    const amountMinor = args.amount ? statementAmountMinor(args.amount, transaction.currency) : (BigInt(transaction.amountMinor) - allocated).toString();
    if (BigInt(amountMinor) <= 0n || allocated + BigInt(amountMinor) > BigInt(transaction.amountMinor)) throw new ConvexError("Allocation exceeds the transaction's remaining amount");
    if (["invoice", "receipt"].includes(doc.documentType)) {
      const money = documentMoney(doc); if (money.currency !== transaction.currency) throw new ConvexError("Document and transaction currencies must match");
      const documentLinks = await ctx.db.query("statementLinks").withIndex("by_documentId", q => q.eq("documentId", doc._id)).take(101);
      const documentAllocated = documentLinks.filter(link => link._id !== existing?._id).reduce((sum, link) => sum + BigInt(link.amountMinor), 0n);
      if (documentAllocated + BigInt(amountMinor) > BigInt(money.amountMinor)) throw new ConvexError("Allocation exceeds the document's remaining amount");
    }
    if (existing) await ctx.db.patch(existing._id, { amountMinor, note: (args.note ?? "").slice(0, 1000) }); else await ctx.db.insert("statementLinks", { transactionId: transaction._id, documentId: doc._id, amountMinor, currency: transaction.currency, note: (args.note ?? "").slice(0, 1000), createdBy: access.actor, createdAt: now() });
    await ctx.db.patch(transaction._id, { documentIds: [...new Set([...transaction.documentIds, doc._id])], status: "pending", completedAt: undefined, completedBy: undefined, completionReason: undefined, doneAt: undefined, doneBy: undefined, revision: transaction.revision + 1, updatedAt: now() }); await ctx.db.patch(doc._id, { transactionIds: [...new Set([...doc.transactionIds, transaction._id])], updatedAt: now() });
  }
  if(!args.unlink) await applyStatementRules(ctx,transaction._id);
  await audit(ctx, access.actor, "transaction", transaction._id, args.unlink ? "document_unlinked" : "document_allocated", JSON.stringify({ documentId: doc._id, amount: args.amount, note: args.note })); return null;
} });
export const listLinks = query({ args: { ...authArgs, transactionId: recordId }, returns: v.array(v.object({ _id: v.id("statementLinks"), transactionId: recordId, documentId, amountMinor: v.string(), currency: v.string(), note: v.string(), createdBy: v.string(), createdAt: v.string() })), handler: async (ctx, args) => {
  const access = await member(ctx, args), transaction = await ctx.db.get(args.transactionId);
  if (!transaction) throw new ConvexError("Transaction not found"); requireScope(access, transaction);
  const links = await ctx.db.query("statementLinks").withIndex("by_transactionId", q => q.eq("transactionId", args.transactionId)).take(20);
  for (const link of links) { const doc = await ctx.db.get(link.documentId); if (!doc) throw new ConvexError("Linked document is missing"); requireScope(access, doc); }
  return links.map(publicSimple);
} });

function checkAddressWrite(access: Member, companyId: StatementCompanyId | "all", financialAccountId?:string) {
  if(financialAccountId&&!access.accountIds?.includes(financialAccountId))throw new ConvexError("Financial account access required");
  if (companyId === "all") { manage(access); checkCompany(access); }
  else checkCompany(access, companyId);
}
export const listAddresses = query({ args: {...authArgs,exporting:v.optional(v.boolean())}, returns: v.array(statementAddressPublic), handler: async (ctx, args) => {
  const access = await member(ctx, args,"contacts");
  const groups = await Promise.all([...access.companyIds, "all" as const].map(companyId => ctx.db.query("statementAddresses").withIndex("by_companyId", q => q.eq("companyId", companyId)).take(500)));
  return groups.flat().filter(r=>!r.financialAccountId||access.accountIds?.includes(r.financialAccountId)).map(publicSimple);
} });
export const saveAddress = mutation({ args: { ...authArgs, id: v.optional(v.id("statementAddresses")), ...statementAddressFields }, returns: v.id("statementAddresses"), handler: async (ctx, args) => {
  const access = await member(ctx, args, "contacts"); checkAddressWrite(access, args.companyId,args.financialAccountId); if(args.companyId!=="all")await validateAccount(ctx,args as {companyId:StatementCompanyId;financialAccountId?:string}); else if(args.financialAccountId)throw new ConvexError("Global contacts cannot belong to a financial account");
  if (!args.name.trim() || args.name.length > 200 || (args.email !== undefined && args.email !== "" && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email) || args.email.length > 254)) || args.notes.length > 2000 || [args.addressLine1, args.addressLine2, args.city, args.postalCode, args.country, args.invoiceName].some(value => (value?.length ?? 0) > 250) || (args.vat?.length ?? 0) > 80 || [args.description, args.reviewNote].some(value => (value?.length ?? 0) > 500) || (args.aliases?.length ?? 0) > 20 || args.aliases?.some(value => !value.trim() || value.length > 200)) throw new ConvexError("Enter a valid business name and contact details");
  const { id, serviceToken: _token, actor: _actor, ...fields } = args;
  const existing = id ? await ctx.db.get(id) : null;
  if (id && !existing) throw new ConvexError("Address not found");
  if (existing) checkAddressWrite(access, existing.companyId,existing.financialAccountId);
  const peers = await ctx.db.query("statementAddresses").withIndex("by_companyId", q => q.eq("companyId", args.companyId)).take(500);
  const key = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  if (peers.some(row => row._id !== id && row.financialAccountId===args.financialAccountId && key(row.name) === key(fields.name))) throw new ConvexError("This contact is already saved for this company. Edit the saved contact instead");
  if (id) { await ctx.db.patch(id, fields); await audit(ctx, access.actor, "address", id, "updated"); return id; }
  if ((await ctx.db.query("statementAddresses").take(500)).length >= 500) throw new ConvexError("Address book limit reached");
  const created = await ctx.db.insert("statementAddresses", fields); await audit(ctx, access.actor, "address", created, "created"); return created;
} });
export const removeAddress = mutation({ args: { ...authArgs, id: v.id("statementAddresses") }, returns: v.null(), handler: async (ctx, args) => {
  const access = await member(ctx, args, "contacts"), row = await ctx.db.get(args.id);
  if (row) { checkAddressWrite(access, row.companyId,row.financialAccountId); await ctx.db.delete(args.id); await audit(ctx, access.actor, "address", args.id, "removed"); } return null;
} });
export const listAudit = query({ args: { ...authArgs, entityId: v.optional(v.string()) }, returns: v.array(statementAuditPublic), handler: async (ctx, args) => { const access = await member(ctx, args); if (args.entityId) { const id = ctx.db.normalizeId("statementTransactions", args.entityId); const row = id ? await ctx.db.get(id) : null; if (row) requireScope(access, row); else { manage(access); checkCompany(access); } } else { manage(access); checkCompany(access); } return (args.entityId ? await ctx.db.query("statementAudit").withIndex("by_entityId", q => q.eq("entityId", args.entityId!)).order("desc").take(200) : await ctx.db.query("statementAudit").order("desc").take(200)).map(publicSimple); } });
export const settings = query({ args: authArgs, returns: v.object({ allowedSenders: v.array(statementSenderPublic) }), handler: async (ctx, args) => { const access = await member(ctx, args); manage(access); return { allowedSenders: (await ctx.db.query("statementSenders").take(100)).map(publicSimple) }; } });
export const saveSender = mutation({ args: { ...authArgs, email: v.string(), senderActor: statementActor }, returns: v.id("statementSenders"), handler: async (ctx, args) => { const access = await member(ctx, args); manage(access); const email = args.email.trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new ConvexError("Enter a valid sender email"); const row = await ctx.db.query("statementSenders").withIndex("by_email", q => q.eq("email", email)).unique(); if (row) { await ctx.db.patch(row._id, { actor: args.senderActor }); await audit(ctx, access.actor, "sender", row._id, "updated", email); return row._id; } if ((await ctx.db.query("statementSenders").take(100)).length >= 100) throw new ConvexError("Sender limit reached"); const id = await ctx.db.insert("statementSenders", { email, actor: args.senderActor }); await audit(ctx, access.actor, "sender", id, "approved", email); return id; } });
export const removeSender = mutation({ args: { ...authArgs, id: v.id("statementSenders") }, returns: v.null(), handler: async (ctx, args) => { const access = await member(ctx, args); manage(access); await ctx.db.delete(args.id); await audit(ctx, access.actor, "sender", args.id, "removed"); return null; } });
export const processingSettings = query({ args: { serviceToken: v.string() }, returns: v.object({ allowedSenders: v.array(statementSenderPublic), cards: v.array(statementCardPublic), aiSettingsJson: v.string() }), handler: async (ctx, args) => { authorize(args.serviceToken); const state = await ctx.db.query("dashboardState").first(); return { allowedSenders: (await ctx.db.query("statementSenders").take(100)).map(publicSimple), cards: (await ctx.db.query("statementCards").take(200)).map(publicSimple), aiSettingsJson: JSON.stringify(state?.aiSettings ?? null) }; } });
export const processingTarget = internalQuery({ args: {}, returns: v.object({ url: v.string(), serviceToken: v.string() }), handler: async () => {
  const serviceToken = process.env.CONVEX_SERVICE_TOKEN, configured = process.env.STATEMENT_PROCESSOR_URL;
  if (!serviceToken || !configured) throw new ConvexError("Configure the document processor for this deployment");
  const url = new URL(configured), local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (local ? process.env.STATEMENT_ISOLATED !== "1" : url.protocol !== "https:") throw new ConvexError("Document processor must use HTTPS or an explicitly isolated local environment");
  if (url.hostname === "statements.thatcanadian.dev" && process.env.STATEMENT_PRODUCTION_PROCESSING !== "approved") throw new ConvexError("Production processing requires an explicit deployment configuration");
  return { url: url.href, serviceToken };
} });
export const callbackFailed = internalMutation({ args: { id: documentId, scheduledToken: v.optional(v.string()), error: v.string() }, returns: v.null(), handler: async (ctx, args) => {
  const document = await ctx.db.get(args.id);
  if (document && document.attemptToken === args.scheduledToken && processingDue(document)) await ctx.db.patch(document._id, { status: "failed", error: args.error.slice(0, 500), updatedAt: now() });
  return null;
} });

export const contactReferences = query({args:{...authArgs,contactId:v.id("statementAddresses")},returns:v.string(),handler:async(ctx,args)=>{
 const access=await member(ctx,args,"contacts"),contact=await ctx.db.get(args.contactId);if(!contact)throw new ConvexError("Contact missing");checkAddressWrite(access,contact.companyId,contact.financialAccountId);
 const rows=await ctx.db.query("statementContactReferences").withIndex("by_contact",q=>q.eq("contactId",args.contactId)).take(100);
 return JSON.stringify(rows.filter(r=>!r.detachedAt).map(({storageId:_storage,...r})=>r));
}});
export const addContactReference = mutation({args:{...authArgs,contactId:v.id("statementAddresses"),storageId:v.id("_storage"),fileName:v.string(),contentType:v.string()},returns:v.null(),handler:async(ctx,args)=>{
 const access=await member(ctx,args,"contacts"),contact=await ctx.db.get(args.contactId);if(!contact)throw new ConvexError("Contact missing");checkAddressWrite(access,contact.companyId,contact.financialAccountId);
 const file=await ctx.db.system.get(args.storageId);if(!file||file.size>10*1024*1024||!file.size||!["application/pdf","image/png","image/jpeg","image/webp"].includes(args.contentType)||args.fileName.length>250)throw new ConvexError("Choose a PDF or image under 10 MB");
 const rows=await ctx.db.query("statementContactReferences").withIndex("by_contact",q=>q.eq("contactId",args.contactId)).take(100);if(rows.length>=100)throw new ConvexError("Contact reference limit reached");
 await ctx.db.insert("statementContactReferences",{contactId:args.contactId,storageId:args.storageId,fileName:args.fileName,contentType:args.contentType,size:file.size,createdAt:now(),actor:access.actor});await audit(ctx,access.actor,"address",contact._id,"reference_attached",args.fileName);return null;
}});
export const contactReferenceFile = query({args:{...authArgs,id:v.id("statementContactReferences")},returns:v.string(),handler:async(ctx,args)=>{
 const access=await member(ctx,args,"download"),row=await ctx.db.get(args.id);if(!row)throw new ConvexError("Reference missing");const contact=await ctx.db.get(row.contactId);if(!contact)throw new ConvexError("Contact missing");checkAddressWrite(access,contact.companyId,contact.financialAccountId);return JSON.stringify({url:await ctx.storage.getUrl(row.storageId),fileName:row.fileName,contentType:row.contentType});
}});

export const exportSelected = query({args:{...authArgs,ids:v.array(recordId)},returns:v.array(statementTransactionPublic),handler:async(ctx,args)=>{
 const access=await member(ctx,args,"export");if(args.ids.length>100)throw new ConvexError("Export up to 100 IDs per page");const result=[];for(const id of [...new Set(args.ids)]){const row=await ctx.db.get(id);if(!row)throw new ConvexError("Transaction missing");requireScope(access,row);result.push(publicTransaction(row));}return result;
}});

export const documentSuggestions = query({args:{...authArgs,id:documentId},returns:v.string(),handler:async(ctx,args)=>{
 const access=await member(ctx,args,"documents"),document=await ctx.db.get(args.id);if(!document)throw new ConvexError("Document missing");requireScope(access,document);
 const details=extractedDetails(document.extracted),amount=typeof details.amount==="string"&&typeof details.currency==="string"?statementAmountMinor(details.amount,details.currency):undefined;
 const policies=(await Promise.all(access.companyIds.map(companyId=>ctx.db.query("statementPolicies").withIndex("by_company",q=>q.eq("companyId",companyId)).take(100)))).flat().filter(p=>canReadScope(access,p));
 const source=[document.sender,document.subject].filter(Boolean).join(" ").toLowerCase();
 const routing=policies.filter(p=>String(JSON.parse(p.settingsJson).inboxKeywords??"").split("\n").some(word=>word.trim().length>=3&&source.includes(word.trim().toLowerCase()))).map(p=>({companyId:p.companyId,financialAccountId:p.financialAccountId,reason:"Configured inbox keyword matched; manual verification required"}));
 const candidates=(await Promise.all((document.companyId?[document.companyId]:access.companyIds).map(companyId=>ctx.db.query("statementTransactions").withIndex("by_companyId_and_date",q=>q.eq("companyId",companyId)).order("desc").take(500)))).flat().filter(r=>canReadScope(access,r)&&!r.deletedAt&&r.status!=="completed"&&(!document.financialAccountId||r.financialAccountId===document.financialAccountId));
 const matches=candidates.map(r=>({id:r._id,date:r.date,description:r.description,companyId:r.companyId,financialAccountId:r.financialAccountId,amountMinor:r.amountMinor,currency:r.currency,score:(amount&&r.amountMinor===amount&&r.currency===details.currency?2:0)+(typeof details.reference==="string"&&details.reference&&r.reference===details.reference?4:0)+(typeof details.counterparty==="string"&&r.counterparty?.toLowerCase()===details.counterparty.toLowerCase()?1:0)})).filter(r=>r.score>=2).sort((a,b)=>b.score-a.score).slice(0,5);
 return JSON.stringify({routing,matches,automaticLink:false});
}});
