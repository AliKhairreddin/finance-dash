import {Dialog,DialogContent,DialogTitle} from "@/components/ui/dialog";
import { DocumentCreateMenu } from "./DocumentsView";
import { PdfPreviewButton } from "@/components/PdfPreview";
import { useUrlState } from "@/lib/url-state";
import { SortableTableHead, compareTableValues, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { documentTransactionLink } from "../../../shared/financialDocuments";
import {
  Check,
  CircleAlert,
  Folder,
  Loader2,
  Paperclip,
  ReceiptText,
  ShieldAlert,
  Upload,
  X
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { ToolbarSearchField } from "@/components/ui/filter-toolbar";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type {
  CreateExpensePayload,
  DashboardSnapshot,
  ExpenseDocumentKind,
  ExpenseRecord,
  ExpenseVatTreatment,
  Provider,
  Transaction,
  UploadedExpenseDocumentPayload
} from "../../../shared/types";
import {summarizeBills} from "../../../shared/weeklyReview";
import { matchingUnpaidSupplierBills } from "../../../shared/expenses";
import { transactionBusinessCategory, transactionCategoryOptionsForDirection } from "../../../shared/categories";

const acceptedDocumentTypes = "application/pdf,image/jpeg,image/png,image/webp";
const maximumDocumentBytes = 10 * 1024 * 1024;

function money(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(amount);
}

function dateLabel(value?: string): string {
  if (!value) return "-";
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(parsed);
}

function dueDateFrom(issueDate: string, days = 30): string {
  const date = new Date(`${issueDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function vatTreatmentLabel(value: ExpenseVatTreatment): string {
  const labels: Record<ExpenseVatTreatment, string> = {
    standard: "Standard VAT",
    reduced: "Reduced VAT",
    zero: "0% VAT",
    exempt: "VAT exempt",
    reverse_charge: "Reverse charge",
    not_applicable: "No input VAT recorded"
  };
  return labels[value];
}

function documentKindLabel(kind: ExpenseDocumentKind): string {
  if (kind === "vendor_invoice") return "Supplier invoice";
  if (kind === "vendor_receipt") return "Supplier receipt";
  return "Missing-document declaration";
}

function calculatedAmounts(grossAmount: number, treatment: ExpenseVatTreatment, vatRate: number): {
  netAmount: number;
  vatAmount: number;
} {
  if (
    !Number.isFinite(grossAmount)
    || grossAmount < 0
    || treatment === "not_applicable"
    || treatment === "zero"
    || treatment === "exempt"
    || treatment === "reverse_charge"
  ) {
    return { netAmount: Number.isFinite(grossAmount) ? grossAmount : 0, vatAmount: 0 };
  }
  const netAmount = grossAmount / (1 + vatRate / 100);
  return {
    netAmount: Number(netAmount.toFixed(2)),
    vatAmount: Number((grossAmount - netAmount).toFixed(2))
  };
}

async function uploadExpenseDocument(
  apiBase: string,
  file: File,
  kind: Extract<ExpenseDocumentKind, "vendor_invoice" | "vendor_receipt">
): Promise<UploadedExpenseDocumentPayload> {
  if (!acceptedDocumentTypes.split(",").includes(file.type)) {
    throw new Error("Choose a PDF, JPEG, PNG, or WebP document");
  }
  if (file.size <= 0 || file.size > maximumDocumentBytes) {
    throw new Error("The document must be between 1 byte and 10 MB");
  }
  const response = await fetch(`${apiBase}/expense-documents/upload`, {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      "X-File-Name": encodeURIComponent(file.name)
    },
    body: file
  });
  const body = (await response.json().catch(() => null)) as { storageId?: string; size?: number; message?: string } | null;
  if (!response.ok || !body?.storageId) throw new Error(body?.message || "The source document could not be uploaded");
  return {
    kind,
    fileName: file.name,
    contentType: file.type,
    size: body.size ?? file.size,
    storageId: body.storageId
  };
}

export function ExpensesView({
  apiBase,
  dashboard,
  onCreateExpense,
  onMatchPayment
}: {
  apiBase: string;
  dashboard: DashboardSnapshot;
  onCreateExpense: (payload: CreateExpensePayload) => Promise<ExpenseRecord>;
  onMatchPayment: (expenseId: string, transactionId: string) => Promise<void>;
}) {
  const [settle,reviewBill]=useState<ExpenseRecord>(),[busySettlement,settling]=useState(false),[settleError,explain]=useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [filter, setFilter] = useUrlState<"all" | "unpaid" | "paid" | "missing" | "matched" | "reconcile">("expenseFilter", "all", { allowedValues: ["all", "unpaid", "paid", "missing", "matched","reconcile"] });
  type ExpenseSortKey = "supplier" | "document" | "description" | "vat" | "status" | "amount";
  const [sort, setSort] = useUrlState<ExpenseSortKey>("expenseSort", "supplier", { allowedValues: ["supplier", "document", "description", "vat", "status", "amount"] });
  const [order, setOrder] = useUrlState<TableSortDirection>("expenseOrder", "asc", { allowedValues: ["asc", "desc"] });
  const sortValue = (expense: ExpenseRecord) => sort === "supplier" ? expense.supplierName : sort === "document" ? expense.sourceDocumentNumber : sort === "description" ? expense.description : sort === "vat" ? expense.vatAmount : sort === "amount" ? expense.grossAmount : `${expense.paymentStatus}:${expense.transactionId ? "matched" : "unmatched"}`;
  const onSort = (key: ExpenseSortKey) => { if (key === sort) setOrder(order === "asc" ? "desc" : "asc"); else { setSort(key); setOrder("asc"); } };
  const head = (key: ExpenseSortKey, label: string) => <SortableTableHead activeSortKey={sort} direction={order} onSort={onSort} sortKey={key} className={key === "amount" ? "amount" : undefined}>{label}</SortableTableHead>;
  const [query, setQuery] = useUrlState("expenseQuery", "");
  const linked=summarizeBills(dashboard.expenses);
  const rows = dashboard.expenses
    .filter((expense) => {
      if (filter==="reconcile"&&(!expense.transactionId||expense.paymentStatus!=="unpaid"))return false;
      if (filter === "matched" && !expense.transactionId) return false;
      if (filter === "unpaid" && expense.paymentStatus !== "unpaid") return false;
      if (filter === "paid" && expense.paymentStatus !== "paid") return false;
      if (filter === "missing" && !expense.documents.some((document) => document.kind === "missing_receipt_declaration")) return false;
      const search = query.trim().toLowerCase();
      return !search || [
        expense.recordNumber,
        expense.supplierName,
        expense.sourceDocumentNumber,
        expense.description,
        expense.businessPurpose,
        expense.category,
        expense.supplierVatNumber
      ].filter(Boolean).join(" ").toLowerCase().includes(search);
    })
    .sort((left, right) => compareTableValues(sortValue(left), sortValue(right), order) || left.id.localeCompare(right.id));
  const unpaidCount = dashboard.expenses.filter((expense) => expense.paymentStatus === "unpaid").length;
  const paidCount = dashboard.expenses.filter((expense) => expense.paymentStatus === "paid").length;
  const missingCount = dashboard.expenses.filter((expense) =>
    expense.documents.some((document) => document.kind === "missing_receipt_declaration")
  ).length;

  return (
    <div className="expenses-stack">
      {settle&&<Dialog open onOpenChange={v=>{if(!v&&!busySettlement)reviewBill(undefined)}}><DialogContent><DialogTitle>Verify supplier payment</DialogTitle>
        <strong>{settle.supplierName} · {settle.grossAmount} {settle.currency}</strong>
        <p>{settle.recordNumber} · {settle.documents.length} files · {settle.transactionId}</p>
        <a target="_blank" rel="noreferrer" className="review-link" href={documentTransactionLink(settle.transactionId!)}>Inspect linked debit ↗</a>
        <p>Confirm the existing debit only. No money will be sent.</p>
        {settleError&&<span role="alert">{settleError}</span>}<Button disabled={busySettlement} onClick={async()=>{settling(true);try{await onMatchPayment(settle.id,settle.transactionId!);reviewBill(undefined)}catch(e){explain((e as Error).message)}finally{settling(false)}}}>Confirm exact debit</Button></DialogContent></Dialog>}
      {!!linked.length&&<div className="review-tools review-warning"><b>{linked.length} linked debits still marked unpaid</b><span>{linked.filter(x=>x.reason==="Shared debit").length} shared debit links</span><button onClick={()=>{setFilter(filter==="reconcile"?"all":"reconcile");setQuery("")}}>{filter==="reconcile"?"All expenses":"Review matches"}</button></div>}
      <section className="expense-summary-grid" aria-label="Expense totals">
        <article>
          <InfoPopover label="unpaid supplier bills">Included in supplier payables.</InfoPopover>
          <span>Unpaid supplier bills</span><strong>{unpaidCount}</strong>
        </article>
        <article>
          <InfoPopover label="paid expenses">Expenses recorded as paid. Matched transactions link to outgoing bank activity.</InfoPopover>
          <span>Paid expenses</span><strong>{paidCount}</strong>
        </article>
        <article className={missingCount > 0 ? "warning" : ""}>
          <InfoPopover label="missing source documents">Internal missing-document declarations, with no input VAT recorded.</InfoPopover>
          <span>Missing source documents</span><strong>{missingCount}</strong>
        </article>
      </section>

      <section className="panel wide-panel expense-panel">
        <div className="panel-header expense-toolbar">
          <div className="expense-heading">
            <h2>Expenses</h2>
            <InfoPopover label="expense documents">
              Electronic source documents are retained in their original format. Internal missing-document declarations are visibly separated and never treated as supplier VAT invoices.
            </InfoPopover>
            <span className="expense-result-count" role="status">{rows.length} {rows.length === 1 ? "record" : "records"}</span>
          </div>
          <ToolbarSearchField
            ariaLabel="Search expenses"
            placeholder="Search expenses"
            value={query}
            onChange={setQuery}
          />
          <NativeSelect className="expense-record-filter" aria-label="Filter expense records" value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
            <NativeSelectOption value="all">All records</NativeSelectOption>
            <NativeSelectOption value="unpaid">Unpaid bills</NativeSelectOption>
            <NativeSelectOption value="paid">Paid expenses</NativeSelectOption>
            <NativeSelectOption value="missing">Missing documents</NativeSelectOption>
            <NativeSelectOption value="reconcile">Linked & unpaid</NativeSelectOption><NativeSelectOption value="matched">Matched</NativeSelectOption>
          </NativeSelect>
          <div className="expense-header-actions">
            <Button className="icon-text-button" nativeButton={false} aria-label="View expense documents" render={<a href="?page=documents&documentKind=expense" />}><Folder size={15} /><span className="compact-action-label">View documents</span></Button>
            <DocumentCreateMenu apiBase={apiBase} label="Add expense" manualLabel="Create supplier bill manually" onCreate={() => setEditorOpen(true)} />
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table expense-table">
            <colgroup>
              <col className="expense-col-supplier" />
              <col className="expense-col-document" />
              <col className="expense-col-description" />
              <col className="expense-col-vat" />
              <col className="expense-col-status" />
              <col className="expense-col-amount" />
            </colgroup>
            <thead><tr>{head("supplier", "Supplier / record")}{head("document", "Source document")}{head("description", "Description")}{head("vat", "VAT")}{head("status", "Status / match")}{head("amount", "Gross amount")}</tr></thead>
            <tbody>
              {rows.length > 0 ? rows.map((expense) => (
                <tr key={expense.id}>
                  <td><div className="expense-cell-stack"><strong>{expense.supplierName}</strong><span className="expense-record-number">{expense.recordNumber}</span><small>{expense.supplierVatNumber || expense.supplierRegistrationNumber || "Supplier ID not recorded"}</small></div></td>
                  <td>
                    <span>{expense.sourceDocumentNumber || (expense.recordType === "supplier_bill" ? "Receipt / invoice" : "Internal declaration")}</span>
                    <div className="expense-document-links">
                      {expense.documents.map((document) => (
                        document.contentType === "application/pdf" ? <div key={document.id} className="expense-pdf-attachment">
                          <PdfPreviewButton fileName={document.fileName} sourceUrl={`${apiBase}/expense-documents/${encodeURIComponent(document.id)}`} />
                          <small>{documentKindLabel(document.kind)}</small>
                        </div> : <a key={document.id} href={`${apiBase}/expense-documents/${encodeURIComponent(document.id)}`} target="_blank" rel="noreferrer" title={document.fileName}>
                          <Paperclip size={13} /> {documentKindLabel(document.kind)}
                        </a>
                      ))}
                    </div>
                  </td>
                  <td><div className="expense-cell-stack"><span>{expense.description}</span>{expense.businessPurpose && <span>{expense.businessPurpose}</span>}<small>{expense.category} · {dateLabel(expense.transactionDate ?? expense.issueDate)}</small></div></td>
                  <td><span>{vatTreatmentLabel(expense.vatTreatment)}</span><small>{money(expense.vatAmount, expense.currency)}{expense.vatRate !== undefined ? ` · ${expense.vatRate}%` : ""}</small></td>
                  <td><div className="expense-cell-stack"><span className={`status-pill ${expense.paymentStatus === "paid" ? "good" : "warning"}`}>{expense.paymentStatus === "paid" ? "Paid" : "Unpaid"}</span><small>{expense.paymentStatus === "paid" ? `Paid ${dateLabel(expense.paidAt)}` : expense.dueDate ? `Due ${dateLabel(expense.dueDate)}` : "No due date"}</small>{(!expense.documents.length || expense.documents.some(d=>d.kind==="missing_receipt_declaration")) && <a href={"?page=documents&documentSearch="+encodeURIComponent(expense.supplierName)}>Find missing receipt ↗</a>}{expense.transactionId && <a href={documentTransactionLink(expense.transactionId)}>{linked.find(l=>l.id===expense.id)?.reason??"Matched transaction"}</a>}{linked.find(l=>l.id===expense.id)?.reason==="Verify debit"&&<Button onClick={()=>{explain("");reviewBill(expense)}}>Review match</Button>}</div></td>
                  <td className="amount"><strong>{money(expense.grossAmount, expense.currency)}</strong><small>Net {money(expense.netAmount, expense.currency)}</small></td>
                </tr>
              )) : <tr><td colSpan={6}>No expense records match this view</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {editorOpen && (
        <ExpenseEditorDialog
          apiBase={apiBase}
          dashboard={dashboard}
          onClose={() => setEditorOpen(false)}
          onCreateExpense={async (payload) => {
            const expense = await onCreateExpense(payload);
            setEditorOpen(false);
            return expense;
          }}
          onMatchPayment={onMatchPayment}
        />
      )}
    </div>
  );
}

export function ExpenseEditorDialog({
  apiBase,
  dashboard,
  transaction,
  onClose,
  onCreateExpense,
  onMatchPayment
}: {
  apiBase: string;
  dashboard: DashboardSnapshot;
  transaction?: Transaction;
  onClose: () => void;
  onCreateExpense: (payload: CreateExpensePayload) => Promise<ExpenseRecord>;
  onMatchPayment: (expenseId: string, transactionId: string) => Promise<void>;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);
  useEffect(() => {
    if (validationAttempt > 0) {
      errorRef.current?.focus();
      errorRef.current?.scrollIntoView({ block: "center" });
    }
  }, [validationAttempt]);
  const supplierOptions = dashboard.providers
    .filter((provider) => provider.type === "supplier")
    .sort((left, right) => left.name.localeCompare(right.name));
  const initialProvider = transaction?.matchedProviderId
    ? supplierOptions.find((provider) => provider.id === transaction.matchedProviderId)
    : undefined;
  const matchCandidates = transaction ? matchingUnpaidSupplierBills(dashboard.expenses, transaction) : [];
  const [mode, setMode] = useState<"record" | "match">(matchCandidates.length > 0 ? "match" : "record");
  const [matchingExpenseId, setMatchingExpenseId] = useState(matchCandidates[0]?.id ?? "");
  const [providerId, setProviderId] = useState(initialProvider?.id ?? "");
  const [supplierName, setSupplierName] = useState(initialProvider?.legalName || initialProvider?.name || transaction?.counterparty || "");
  const [supplierRegistrationNumber, setSupplierRegistrationNumber] = useState(initialProvider?.meritDetails?.registrationNumber ?? "");
  const [supplierVatNumber, setSupplierVatNumber] = useState(initialProvider?.taxId ?? "");
  const [currency, setCurrency] = useState(transaction?.currency ?? initialProvider?.defaultCurrency ?? "EUR");
  const [sourceDocumentNumber, setSourceDocumentNumber] = useState("");
  const initialDate = transaction?.date ?? new Date().toISOString().slice(0, 10);
  const [issueDate, setIssueDate] = useState(initialDate);
  const [transactionDate, setTransactionDate] = useState(initialDate);
  const [dueDate, setDueDate] = useState(dueDateFrom(initialDate, initialProvider?.paymentTermsDays ?? 30));
  const [category, setCategory] = useState(transaction ? transactionBusinessCategory(transaction.category) : "Uncategorized");
  const [teamId, setTeamId] = useState(transaction?.teamId ?? "");
  const [description, setDescription] = useState(transaction?.description ?? "");
  const [businessPurpose, setBusinessPurpose] = useState("");
  const [grossAmount, setGrossAmount] = useState(transaction ? String(transaction.amount) : "");
  const [vatTreatment, setVatTreatment] = useState<ExpenseVatTreatment>("not_applicable");
  const [vatRate, setVatRate] = useState("24");
  const initialAmounts = calculatedAmounts(Number(grossAmount), vatTreatment, Number(vatRate));
  const [netAmount, setNetAmount] = useState(String(initialAmounts.netAmount || ""));
  const [vatAmount, setVatAmount] = useState(String(initialAmounts.vatAmount || "0"));
  const [documentMode, setDocumentMode] = useState<"upload" | "missing">("upload");
  const [documentKind, setDocumentKind] = useState<"vendor_invoice" | "vendor_receipt">(transaction ? "vendor_receipt" : "vendor_invoice");
  const [file, setFile] = useState<File | null>(null);
  const [missingReason, setMissingReason] = useState("");
  const [declarationConfirmed, setDeclarationConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categories = transactionCategoryOptionsForDirection("out", dashboard.transactionCategories);

  function applyProvider(nextProvider?: Provider) {
    setProviderId(nextProvider?.id ?? "");
    if (!nextProvider) return;
    setSupplierName(nextProvider.legalName || nextProvider.name);
    setSupplierRegistrationNumber(nextProvider.meritDetails?.registrationNumber ?? "");
    setSupplierVatNumber(nextProvider.taxId ?? "");
    if (!transaction) setCurrency(nextProvider.defaultCurrency ?? "EUR");
    setDueDate(dueDateFrom(issueDate, nextProvider.paymentTermsDays ?? 30));
  }

  function recalculate(nextGross: string, nextTreatment = vatTreatment, nextRate = vatRate) {
    const amounts = calculatedAmounts(Number(nextGross), nextTreatment, Number(nextRate));
    setNetAmount(String(amounts.netAmount || ""));
    setVatAmount(String(amounts.vatAmount));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === "match") {
        if (!transaction || !matchingExpenseId) throw new Error("Choose an unpaid supplier bill to match");
        await onMatchPayment(matchingExpenseId, transaction.id);
        onClose();
        return;
      }
      const gross = Number(grossAmount);
      const net = Number(netAmount);
      const vat = Number(vatAmount);
      if (!supplierName.trim() || !description.trim() || !businessPurpose.trim()) {
        throw new Error("Supplier, economic content, and business purpose are required");
      }
      if (!Number.isFinite(gross) || gross <= 0 || !Number.isFinite(net) || !Number.isFinite(vat)) {
        throw new Error("Enter valid gross, net, and VAT amounts");
      }
      let document: CreateExpensePayload["document"];
      if (documentMode === "missing") {
        if (!transaction || !missingReason.trim() || !declarationConfirmed) {
          throw new Error("Explain the missing document and confirm the declaration");
        }
        document = {
          mode: "generate_missing_receipt",
          reason: missingReason.trim(),
          confirmation: "MISSING_SOURCE_DOCUMENT_CONFIRMED"
        };
      } else {
        if (!sourceDocumentNumber.trim()) throw new Error("Enter the supplier receipt or invoice number");
        if (!file) throw new Error("Upload the supplier receipt or invoice");
        document = { mode: "upload", file: await uploadExpenseDocument(apiBase, file, documentKind) };
      }
      await onCreateExpense({
        recordType: transaction ? "paid_expense" : "supplier_bill",
        paymentStatus: transaction ? "paid" : "unpaid",
        transactionId: transaction?.id,
        providerId: providerId || undefined,
        teamId: teamId || undefined,
        supplierName: supplierName.trim(),
        supplierRegistrationNumber: supplierRegistrationNumber.trim() || undefined,
        supplierVatNumber: supplierVatNumber.trim() || undefined,
        sourceDocumentNumber: sourceDocumentNumber.trim() || undefined,
        issueDate,
        transactionDate,
        dueDate: transaction ? undefined : dueDate,
        category,
        businessPurpose: businessPurpose.trim(),
        description: description.trim(),
        netAmount: documentMode === "missing" ? gross : net,
        vatAmount: documentMode === "missing" ? 0 : vat,
        grossAmount: gross,
        vatRate: documentMode === "missing"
          ? undefined
          : vatTreatment === "standard" || vatTreatment === "reduced"
            ? Number(vatRate)
            : vatTreatment === "zero"
              ? 0
              : undefined,
        vatTreatment: documentMode === "missing" ? "not_applicable" : vatTreatment,
        currency,
        document
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Expense record could not be saved");
      setValidationAttempt((attempt) => attempt + 1);
      setSubmitting(false);
    }
  }

  const title = transaction ? "Review outgoing expense" : "Record unpaid supplier bill";
  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <form className="modal expense-editor-modal" role="dialog" aria-modal="true" aria-labelledby="expense-editor-title" onSubmit={handleSubmit}>
        <div className="modal-header">
          <div><p className="eyebrow">Estonian accounting source document</p><h2 id="expense-editor-title">{title}</h2></div>
          <Button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={18} /></Button>
        </div>
        {transaction && (
          <div className="transaction-summary"><span>{transaction.counterparty}</span><strong>{money(transaction.amount, transaction.currency)}</strong><small>{transaction.date} · {transaction.accountName}</small></div>
        )}
        {matchCandidates.length > 0 && transaction && (
          <div className="segmented-control expense-mode-control" aria-label="Expense action">
            <button className={mode === "match" ? "active" : ""} type="button" onClick={() => setMode("match")}>Match existing bill</button>
            <button className={mode === "record" ? "active" : ""} type="button" onClick={() => setMode("record")}>Record paid expense</button>
          </div>
        )}
        {error && <div ref={errorRef} tabIndex={-1} role="alert" className="inline-error">{error}</div>}
        {mode === "match" ? (
          <>
            <div className="income-callout"><Check size={16} /><span>These unpaid bills have the same currency and gross amount as the outgoing transaction.</span></div>
            <label>Supplier bill<NativeSelect value={matchingExpenseId} onValueChange={setMatchingExpenseId}>{matchCandidates.map((expense) => <NativeSelectOption key={expense.id} value={expense.id}>{expense.recordNumber} · {expense.supplierName} · due {expense.dueDate}</NativeSelectOption>)}</NativeSelect></label>
          </>
        ) : (
          <>
            <section className="form-section">
              <div className="form-section-header"><div><h3>Supplier identity</h3><p>Party information for the accounting source document and VAT review.</p></div></div>
              <label>Supplier company<NativeSelect value={providerId} onValueChange={(value) => applyProvider(supplierOptions.find((provider) => provider.id === value))}><NativeSelectOption value="">No saved supplier</NativeSelectOption>{supplierOptions.map((provider) => <NativeSelectOption key={provider.id} value={provider.id}>{provider.name}</NativeSelectOption>)}</NativeSelect></label>
              <label>Supplier name<Input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} /></label>
              <div className="form-grid"><label>Registry number<Input value={supplierRegistrationNumber} onChange={(event) => setSupplierRegistrationNumber(event.target.value)} placeholder="Optional" /></label><label>VAT number<Input value={supplierVatNumber} onChange={(event) => setSupplierVatNumber(event.target.value.toUpperCase())} placeholder="EE123456789 or foreign VAT ID" /></label></div>
            </section>

            <section className="form-section">
              <div className="form-section-header"><div><h3>Source document</h3><p>Document number, dates, economic content, and business purpose.</p></div></div>
              <div className="form-grid"><label>Supplier document number<Input value={sourceDocumentNumber} onChange={(event) => setSourceDocumentNumber(event.target.value)} placeholder="Required receipt or invoice number" /></label><label>Issue date<Input type="date" value={issueDate} onChange={(event) => { setIssueDate(event.target.value); if (!transaction) setDueDate(dueDateFrom(event.target.value, supplierOptions.find((provider) => provider.id === providerId)?.paymentTermsDays ?? 30)); }} /></label></div>
              <div className="form-grid"><label>Transaction / supply date<Input type="date" value={transactionDate} onChange={(event) => setTransactionDate(event.target.value)} /></label>{!transaction && <label>Due date<Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>}</div>
              <label>Economic content<Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Goods or services purchased" /></label>
              <label>Business purpose<Textarea rows={2} value={businessPurpose} onChange={(event) => setBusinessPurpose(event.target.value)} placeholder="Why this cost was incurred for the business" /></label>
              <div className="form-grid"><label>Category<NativeSelect value={category} onValueChange={setCategory}>{categories.map((item) => <NativeSelectOption key={item} value={item}>{item}</NativeSelectOption>)}</NativeSelect></label><label>Owner<NativeSelect value={teamId} onValueChange={setTeamId}><NativeSelectOption value="">No owner</NativeSelectOption>{dashboard.teams.map((team) => <NativeSelectOption key={team.id} value={team.id}>{team.name}</NativeSelectOption>)}</NativeSelect></label></div>
            </section>

            <section className="form-section">
              <div className="form-section-header"><div><h3>Amount and VAT</h3><p>Estonian standard VAT is 24%; use the treatment shown on the supplier document.</p></div></div>
              <div className="form-grid"><label>Gross amount<Input type="number" min="0" step="0.01" value={grossAmount} readOnly={Boolean(transaction)} onChange={(event) => { setGrossAmount(event.target.value); recalculate(event.target.value); }} /></label><label>Currency<Input value={currency} readOnly={Boolean(transaction)} maxLength={3} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></label></div>
              <label>VAT treatment<NativeSelect value={documentMode === "missing" ? "not_applicable" : vatTreatment} disabled={documentMode === "missing"} onValueChange={(value) => { const treatment = value as ExpenseVatTreatment; const nextRate = treatment === "standard" ? "24" : treatment === "reduced" ? "13" : treatment === "zero" ? "0" : vatRate; setVatTreatment(treatment); setVatRate(nextRate); recalculate(grossAmount, treatment, nextRate); }}><NativeSelectOption value="not_applicable">No input VAT recorded</NativeSelectOption><NativeSelectOption value="standard">Standard VAT</NativeSelectOption><NativeSelectOption value="reduced">Reduced VAT</NativeSelectOption><NativeSelectOption value="zero">0% VAT</NativeSelectOption><NativeSelectOption value="exempt">VAT exempt</NativeSelectOption><NativeSelectOption value="reverse_charge">Reverse charge</NativeSelectOption></NativeSelect></label>
              {(vatTreatment === "standard" || vatTreatment === "reduced") && documentMode !== "missing" && <label>VAT rate (%)<Input type="number" min="0.01" max="100" step="0.01" value={vatRate} onChange={(event) => { setVatRate(event.target.value); recalculate(grossAmount, vatTreatment, event.target.value); }} /></label>}
              <div className="form-grid"><label>Net amount<Input type="number" min="0" step="0.01" value={documentMode === "missing" ? grossAmount : netAmount} readOnly={documentMode === "missing"} onChange={(event) => setNetAmount(event.target.value)} /></label><label>VAT amount<Input type="number" min="0" step="0.01" value={documentMode === "missing" ? "0" : vatAmount} readOnly={documentMode === "missing"} onChange={(event) => setVatAmount(event.target.value)} /></label></div>
            </section>

            <section className="form-section">
              <div className="form-section-header"><div><h3>Evidence</h3><p>Keep the supplier-issued file whenever it is available.</p></div></div>
              {transaction && <div className="segmented-control expense-document-mode"><button className={documentMode === "upload" ? "active" : ""} type="button" onClick={() => setDocumentMode("upload")}><Upload size={14} /> Upload source document</button><button className={documentMode === "missing" ? "active" : ""} type="button" onClick={() => { setDocumentMode("missing"); setVatTreatment("not_applicable"); setVatAmount("0"); setNetAmount(grossAmount); }}><ShieldAlert size={14} /> Document missing</button></div>}
              {documentMode === "upload" ? (
                <>
                  <label>Document type<NativeSelect value={documentKind} onValueChange={(value) => setDocumentKind(value as typeof documentKind)}><NativeSelectOption value="vendor_receipt">Supplier receipt</NativeSelectOption><NativeSelectOption value="vendor_invoice">Supplier invoice</NativeSelectOption></NativeSelect></label>
                  <label className="expense-file-picker"><Upload size={16} /><span>{file ? file.name : "Choose PDF or image up to 10 MB"}</span><input type="file" accept={acceptedDocumentTypes} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
                </>
              ) : (
                <>
                  <div className="income-callout warning"><CircleAlert size={17} /><span>The generated PDF is an internal declaration, not a supplier receipt or VAT invoice. Input VAT will be recorded as zero.</span></div>
                  <label>Why is the original unavailable?<Textarea rows={3} value={missingReason} onChange={(event) => setMissingReason(event.target.value)} placeholder="Describe attempts to obtain the supplier document and why it is unavailable" /></label>
                  <label className="merit-confirmation-check"><Checkbox checked={declarationConfirmed} onCheckedChange={(checked) => setDeclarationConfirmed(checked === true)} />I confirm that the linked bank payment and the details entered above truthfully describe this business transaction.</label>
                </>
              )}
            </section>
          </>
        )}
        <div className="modal-actions">
          <Button className="secondary-button" type="button" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button className="primary-button" type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="spin" size={16} /> : mode === "match" ? <Check size={16} /> : <ReceiptText size={16} />}
            {mode === "match" ? "Match payment" : transaction ? "Save paid expense" : "Save supplier bill"}
          </Button>
        </div>
      </form>
    </div>,
    document.body
  );
}
