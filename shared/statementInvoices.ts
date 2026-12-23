import { validateInvoiceCopy, validateInvoiceDesign, type InvoiceCopyLayout, type InvoiceDesign } from "./statementInvoiceDesign";
import { statementAmountDecimal, statementAmountMinor } from "./statements";

export type InvoicePresentation = { showBrandName: boolean; numberLabel: "Document number" | "Invoice number"; dateLabel: "Transaction date" | "Issue date" | "Invoice date" };
export type InvoiceTemplateLayout = { presentation?: InvoicePresentation; headerPercent: number; footerPercent: number; sellerDetails: string; paymentDetails: string; design?: InvoiceDesign; copy?: InvoiceCopyLayout };
export type InvoiceLine = { transactionId: string; description: string; amount: string; taxPercent: string };
export type InvoiceGenerationOptions = { taxTreatment: "vat" | "reverse_charge" | "no_vat"; taxRate: string; taxNote?: string; datePolicy: "transaction" | "generation" };
export function validateInvoiceGenerationOptions(value: unknown): InvoiceGenerationOptions {
  const options = value as InvoiceGenerationOptions;
  if (!options || !["vat", "reverse_charge", "no_vat"].includes(options.taxTreatment)) throw new Error("Choose the tax treatment before generation");
  if (!["transaction", "generation"].includes(options.datePolicy)) throw new Error("Choose the invoice date before generation");
  if (options.taxTreatment === "vat" && (!/^\d{1,3}(?:\.\d{1,2})?$/.test(options.taxRate) || Number(options.taxRate) > 100)) throw new Error("Enter a VAT percentage from 0 to 100");
  if (options.taxTreatment === "no_vat") return { taxTreatment: "no_vat", taxRate: "0", datePolicy: options.datePolicy };
  const taxNote = options.taxTreatment === "reverse_charge" ? "VAT reverse charged to the customer." : invoiceText(options.taxNote ?? "", "tax note", 500);
  return { taxTreatment: options.taxTreatment, taxRate: options.taxTreatment === "vat" ? options.taxRate : "0", taxNote, datePolicy: options.datePolicy };
}
export type InvoiceDraft = { generationOptions?: InvoiceGenerationOptions; documentType?: "internal_support" | "sales_invoice"; taxAssessment?: "unassessed" | "configured"; number: string; date: string; dueDate: string; customer: string; customerAddress: string; customerVat?: string; notes: string; currency: string; taxMode: "included" | "added"; lines: InvoiceLine[] };
export type InvoiceCompanyDetails = { name: string; address: string; vat: string };
export type InvoicePairDetails = { ours: InvoiceCompanyDetails; other: InvoiceCompanyDetails; description: string };
export type InvoicePairProfile = { details: InvoicePairDetails; revision: number; updatedAt: number };
export const invoiceCompanyKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export type InvoiceAddress = { name: string; address: string; invoiceName?: string; vat?: string; description?: string; aliases?: string[]; reviewNote?: string };
export function matchingInvoiceAddress(addresses: InvoiceAddress[], name: string) {
  const key = invoiceCompanyKey(name);
  if (!key) return undefined;
  return addresses.find(address => [address.name, address.invoiceName, ...(address.aliases ?? [])].some(value => value && invoiceCompanyKey(value) === key));
}
export type InvoiceSavedCompanies = { profiles: InvoicePairProfile[]; addresses: InvoiceAddress[] };
function sameInvoiceCompany(saved: InvoiceSavedCompanies, a: string, b: string) {
  if (invoiceCompanyKey(a) === invoiceCompanyKey(b)) return true;
  const contact = matchingInvoiceAddress(saved.addresses, a);
  return Boolean(contact && contact === matchingInvoiceAddress(saved.addresses, b));
}
export function invoiceProfileForName(saved: InvoiceSavedCompanies, name: string) {
  return saved.profiles.find(profile => sameInvoiceCompany(saved, profile.details.other.name, name));
}
export function savedInvoiceDetails(saved: InvoiceSavedCompanies, value: InvoicePairDetails): Partial<InvoicePairDetails> {
  const profile = invoiceProfileForName(saved, value.other.name);
  const ownProfile = [profile, ...saved.profiles].find(p => p && sameInvoiceCompany(saved, p.details.ours.name, value.ours.name));
  const result: Partial<InvoicePairDetails> = {};
  for (const side of ["ours", "other"] as const) {
    const contact = matchingInvoiceAddress(saved.addresses, value[side].name);
    if (contact?.reviewNote) continue;
    const remembered = side === "ours" ? ownProfile?.details.ours : profile?.details.other;
    if (remembered || contact) result[side] = { name: remembered?.name || contact?.invoiceName || contact!.name, address: remembered?.address || contact?.address || "", vat: remembered?.vat || contact?.vat || "" };
    if (side === "other") result.description = profile?.details.description || contact?.description || "";
  }
  return result;
}
export function applySavedInvoiceDetails(saved: InvoiceSavedCompanies | null, value: InvoicePairDetails, edited: ReadonlySet<string> = new Set()): InvoicePairDetails {
  if (!saved) return value;
  const details = savedInvoiceDetails(saved, value), next = { ...value, ours: { ...value.ours }, other: { ...value.other } };
  for (const side of ["ours", "other"] as const) for (const field of ["name", "address", "vat"] as const) {
    const stored = details[side]?.[field];
    if (stored && !edited.has(`${side}.${field}`)) next[side][field] = stored;
  }
  if (details.description && !edited.has("description")) next.description = details.description;
  return JSON.stringify(next) === JSON.stringify(value) ? value : next;
}
export function validateInvoicePair(value: unknown): InvoicePairDetails {
  const pair = value as InvoicePairDetails;
  const company = (c: InvoiceCompanyDetails): InvoiceCompanyDetails => ({ name: invoiceText(c?.name, "company name", 250, true), address: invoiceText(c?.address, "company address", 600, true), vat: invoiceText(c?.vat, "VAT number", 80) });
  return { ours: company(pair?.ours), other: company(pair?.other), description: invoiceText(pair?.description, "usual description", 500) };
}
export function plainInvoiceParties(pair: InvoicePairDetails, direction: "in" | "out") {
  const checked = validateInvoicePair(pair), seller = direction === "out" ? checked.other : checked.ours, buyer = direction === "out" ? checked.ours : checked.other;
  return { customer: buyer.name, customerAddress: buyer.address, customerVat: buyer.vat, layout: invoiceLayout({ headerPercent: 0, footerPercent: 0, sellerDetails: [seller.name, seller.address, seller.vat ? `VAT: ${seller.vat}` : ""].filter(Boolean).join("\n"), paymentDetails: "" }) };
}
export const invoiceSelectionLimit = 200;
export function invoiceText(value: unknown, label: string, maximum = 1000, required = false): string {
  if (typeof value !== "string" || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new Error(`Check ${label}`);
  if (required && !value.trim()) throw new Error(`Enter ${label}`);
  return value.trim();
}
export function invoiceLayout(value: unknown): InvoiceTemplateLayout {
  const v = value as InvoiceTemplateLayout;
  if (!v || !Number.isFinite(v.headerPercent) || v.headerPercent < 0 || v.headerPercent > 30 || !Number.isFinite(v.footerPercent) || v.footerPercent < 0 || v.footerPercent > 20) throw new Error("Keep the header between 0–30% and the footer between 0–20%");
  if (v.presentation !== undefined && (!v.presentation || typeof v.presentation.showBrandName !== "boolean" || !["Document number", "Invoice number"].includes(v.presentation.numberLabel) || !["Transaction date", "Issue date", "Invoice date"].includes(v.presentation.dateLabel))) throw new Error("Check the saved document labels");
  return { ...(v.presentation ? { presentation: v.presentation } : {}), headerPercent: v.headerPercent, footerPercent: v.footerPercent, sellerDetails: invoiceText(v.sellerDetails, "company details", 1000, true), paymentDetails: invoiceText(v.paymentDetails, "payment details", 1000), ...(v.design ? { design: validateInvoiceDesign(v.design) } : {}), ...(v.copy ? { copy: validateInvoiceCopy(v.copy) } : {}) };
}
export function validateInvoiceDraft(value: unknown): InvoiceDraft {
  const v = value as InvoiceDraft;
  if (!v || !Array.isArray(v.lines) || !v.lines.length || v.lines.length > invoiceSelectionLimit || !["included", "added"].includes(v.taxMode)) throw new Error(`An invoice needs 1–${invoiceSelectionLimit} lines and a tax setting`);
  const date = (s: unknown, optional = false) => { if (optional && s === "") return ""; if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new Error("Enter a valid date"); return s; };
  const result: InvoiceDraft = { ...(v.documentType ? { documentType: v.documentType } : {}), ...(v.taxAssessment ? { taxAssessment: v.taxAssessment } : {}), number: invoiceText(v.number, "invoice number", 80, true), date: date(v.date), dueDate: date(v.dueDate, true), customer: invoiceText(v.customer, "customer name", 250, true), customerAddress: invoiceText(v.customerAddress, "customer address", 1000, true), notes: invoiceText(v.notes, "notes", 1500), currency: invoiceText(v.currency, "currency", 4, true), taxMode: v.taxMode, lines: v.lines.map(line => {
    const amount = statementAmountDecimal(statementAmountMinor(invoiceText(line.amount, "line amount", 40), v.currency), v.currency);
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(line.taxPercent) || Number(line.taxPercent) > 100) throw new Error("Enter a tax rate from 0 to 100");
    return { transactionId: invoiceText(line.transactionId, "selected transaction", 100, true), description: invoiceText(line.description, "line description", 500, true), amount, taxPercent: line.taxPercent };
  }) };
  if (new Set(result.lines.map(l => l.transactionId)).size !== result.lines.length) throw new Error("A transaction can appear only once in this invoice");
  if (result.dueDate && result.dueDate < result.date) throw new Error("The due date must be on or after the invoice date");
  if (v.customerVat !== undefined) result.customerVat = invoiceText(v.customerVat, "customer VAT number", 80);
  if (v.generationOptions !== undefined) {
    result.generationOptions = validateInvoiceGenerationOptions(v.generationOptions);
    if (result.lines.some(line => Number(line.taxPercent) !== Number(result.generationOptions!.taxRate))) throw new Error("Line tax must match the selected tax treatment");
  }
  return result;
}
export function invoiceTotals(draft: InvoiceDraft) {
  let net = 0n, tax = 0n;
  const lines = draft.lines.map(line => {
    const amount = BigInt(statementAmountMinor(line.amount, draft.currency));
    const rate = BigInt(Math.round(Number(line.taxPercent) * 100));
    const denominator = draft.taxMode === "included" ? 10000n + rate : 10000n;
    const lineTax = (amount * rate + denominator / 2n) / denominator;
    const lineNet = draft.taxMode === "included" ? amount - lineTax : amount;
    net += lineNet; tax += lineTax;
    return { net: statementAmountDecimal(String(lineNet), draft.currency), tax: statementAmountDecimal(String(lineTax), draft.currency), total: statementAmountDecimal(String(lineNet + lineTax), draft.currency) };
  });
  return { net: statementAmountDecimal(String(net), draft.currency), tax: statementAmountDecimal(String(tax), draft.currency), total: statementAmountDecimal(String(net + tax), draft.currency), lines };
}
export function validateInvoiceAi(value: unknown, transactionIds: string[]): Array<{ transactionId: string; description: string }> {
  const rows = (value as { lines?: unknown[] })?.lines;
  if (!Array.isArray(rows) || rows.length !== transactionIds.length) throw new Error("AI did not return every selected line. Try again");
  const result = rows.map(raw => { const row = raw as InvoiceLine; return { transactionId: invoiceText(row.transactionId, "transaction", 100, true), description: invoiceText(row.description, "AI description", 500, true) }; });
  if (new Set(result.map(r => r.transactionId)).size !== transactionIds.length || result.some(r => !transactionIds.includes(r.transactionId))) throw new Error("AI returned a different selection. Try again");
  return result;
}
