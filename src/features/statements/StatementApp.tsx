import { StatementRompslomp } from "./StatementRompslomp";
import { StatementRevolut } from "./StatementRevolut";
import { StatementAccountsProvider, useStatementAccounts } from "./StatementAccountContext";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import { TransactionReminder, MerchantIntelligence, WorkspaceSettings, DocumentDesigns, StatementNotifications } from "./StatementWorkspace";
import { StatementLibrary } from "./StatementLibrary";
import { TransactionList, TransactionMenu, TransactionSort, transactionSortKeys, actionNames, useCompactTransactions, type Action } from "./TransactionList";
import { CalendarPeriodPicker, calendarDateRangeLabel, type CalendarDateRange } from "@/components/ui/calendar-period-picker";
import { bankPeriodPresetLabel, bankPeriodPresetRange, bankPeriodPresets, type BankPeriodPreset } from "../../../shared/bankPeriods";
import { financeOperatingDate } from "../../../shared/operatingDate";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, BookOpen, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, FileClock, FileText, Inbox, LayoutList, Loader2, Mail, Plus, RefreshCw, RotateCcw, Search, Settings, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import { Menu } from "@base-ui/react/menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { isIsoDate, useUrlState } from "@/lib/url-state";
import { statementActionPermissions, statementCompanies, statementWorkspaces, statementContext, statementSortKeys, type StatementAddress, type StatementBootstrap, type StatementDocument, type StatementImportSummary, type StatementList } from "../../../shared/statements";
import { DocumentsTable, TransactionReview } from "./StatementDocuments";
import { ImportHistory, StatementUpload } from "./StatementImports";
import { AddressBook, CardSettings, SenderSettings } from "./StatementSettings";
import { ReceiptCameraSettings } from "./ReceiptCameraSettings";
import { StatementMailboxes } from "./StatementMailboxes";
import { ManualTransactions, companyName, decimalAmount, displayAmount, type StatementTransaction } from "./StatementTransactions";
import { ErrorMessage, StatementModal, csvCell, downloadText, jsonRequest, statementRequest, useStatementSort } from "./StatementUi";
import "./statements.css";
import { changeSelectedPage, collectSelectedRows } from "../../../shared/statementSelection";
import { CreateAiInvoice, CreatedInvoices, InvoiceExamples } from "./StatementInvoices";
import { StatementExact } from "./StatementExact";

const views = [
  { id: "transactions", label: "Transactions", icon: LayoutList }, { id: "documents", label: "Documents & invoices", icon: FileText },
  { id: "pending", label: "Needs checking", icon: Inbox }, { id: "completed", label: "Completed", icon: CheckCheck },
  { id: "contacts", label: "Address book", icon: BookOpen }, { id: "imports", label: "File history", icon: FileClock },
  { id: "invoices", label: "Created invoices", icon: FileText }, { id: "settings", label: "Settings", icon: Settings }
] as const;
type View = typeof views[number]["id"];
type TransactionCount = { company: string; completed: boolean; revision: number } & (
  { status: "loading" | "error" } | { status: "ready"; total: number; truncated: boolean }
);
const emptyList: StatementList = { transactions: [], total: 0, hasMore: false, offset: 0, truncated: false, totals: [] };


export default function StatementApp() {
  const [company, setCompany] = useUrlState<string>("company", "all", { allowedValues: ["all", ...statementWorkspaces.map(row => row.id)] });
  const [view, setView] = useUrlState<View>("view", "transactions", { allowedValues: views.map(row => row.id), history: "push" });
  const [accounting, setAccounting] = useUrlState("accounting", "transactions", { allowedValues: ["transactions", "exact", "rompslomp"] });
  useEffect(() => { if (company !== "mzs-bouw" && accounting === "rompslomp") setAccounting("transactions"); }, [company, accounting, setAccounting]);
  const [bootstrap, setBootstrap] = useState<StatementBootstrap | null>(null);
  const [transactionCount, setTransactionCount] = useState<TransactionCount | null>(null);
  const [documents, setDocuments] = useState<StatementDocument[]>([]), [imports, setImports] = useState<StatementImportSummary[]>([]), [contacts, setContacts] = useState<StatementAddress[]>([]);
  const [documentPage, setDocumentPage] = useState({ continueCursor: "", isDone: true }), [importPage, setImportPage] = useState({ continueCursor: "", isDone: true });
  const [moreBusy, setMoreBusy] = useState(false);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0), [upload, setUpload] = useState(false), [manual, setManual] = useState(false);
  const [copy, setCopy] = useState<StatementTransaction | null>(null), [review, setReview] = useState<{row: StatementTransaction; files?: boolean} | null>(null);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true); setError("");
    void (async()=>{
      const next=await statementRequest<StatementBootstrap>("/bootstrap",{signal:abort.signal});setBootstrap(next);
      const [docs,batches,addresses]=await Promise.all([
        next.permissions.includes("documents")?statementRequest<{documents:StatementDocument[];continueCursor:string;isDone:boolean}>(`/documents?companyId=${company}`,{signal:abort.signal}):Promise.resolve({documents:[],continueCursor:"",isDone:true}),
        statementRequest<{imports:StatementImportSummary[];continueCursor:string;isDone:boolean}>(`/imports?companyId=${company}`,{signal:abort.signal}),
        next.permissions.includes("contacts")?statementRequest<StatementAddress[]>("/address-book",{signal:abort.signal}):Promise.resolve([])
      ]);setDocuments(docs.documents);setDocumentPage(docs);setImports(batches.imports);setImportPage(batches);setContacts(addresses);
    })()
      .catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Workspace could not be loaded"); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [revision, company]);
  useEffect(() => {
    if (!documents.some(row => ["queued", "processing"].includes(row.status)) && !imports.some(row => row.status === "importing")) return;
    const timeout = window.setTimeout(refresh, 6000); return () => window.clearTimeout(timeout);
  }, [documents, imports, refresh]);
  const pending = documents.filter(row => row.status !== "ready").length;
  const save = () => { refresh(); setMessage(""); };
  const showTransactionCount = (view === "transactions" && (accounting === "transactions" || company === "all")) || view === "completed";
  const currentCount = transactionCount?.company === company && transactionCount.completed === (view === "completed") && transactionCount.revision === revision ? transactionCount : null;
  const countText = currentCount?.status === "ready" ? `${currentCount.total.toLocaleString()}${currentCount.truncated ? "+" : ""}` : currentCount?.status === "error" ? "—" : "…";
  const countLabel = currentCount?.status === "ready" ? `${currentCount.truncated ? "At least " : ""}${currentCount.total.toLocaleString()} matching transactions` : currentCount?.status === "error" ? "Transaction count unavailable" : "Loading transaction count";
  const loadMore = async (kind: "documents" | "imports") => {
    setMoreBusy(true); setError("");
    try { const params = new URLSearchParams({ companyId: company, cursor: kind === "documents" ? documentPage.continueCursor : importPage.continueCursor });
      if (kind === "documents") { const page = await statementRequest<{ documents: StatementDocument[]; continueCursor: string; isDone: boolean }>(`/documents?${params}`); setDocuments(current => [...new Map([...current, ...page.documents].map(row => [row._id, row])).values()]); setDocumentPage(page); }
      else { const page = await statementRequest<{ imports: StatementImportSummary[]; continueCursor: string; isDone: boolean }>(`/imports?${params}`); setImports(current => [...new Map([...current, ...page.imports].map(row => [row._id, row])).values()]); setImportPage(page); }
    } catch (err) { setError(err instanceof Error ? err.message : "More records could not be loaded"); } finally { setMoreBusy(false); }
  };
  return <StatementAccountsProvider accounts={bootstrap?.accounts??[]}><main className="statement-shell">
    <header className="statement-topbar"><div className="statement-topbar-brand-group"><div className="statement-brand"><span className="statement-brand-icon"><LayoutList size={20} /></span><div><strong>Statements</strong><span>Company finances</span></div></div><div className="statement-navigation-selects">{<NativeSelect className="statement-company-select" aria-label="Company workspace" value={company} onValueChange={setCompany}>{statementWorkspaces.map(row => <NativeSelectOption key={row.id} value={row.id}>{row.name}</NativeSelectOption>)}<NativeSelectOption value="all">Mix Transactions</NativeSelectOption></NativeSelect>}<NativeSelect className="statement-page-select" aria-label="Page" searchable={false} value={view} onValueChange={value => setView(value as View)}>{views.map(item => <NativeSelectOption key={item.id} value={item.id}>{item.label}{item.id === view && showTransactionCount ? ` (${countText})` : ""}{item.id === "pending" && pending > 0 ? ` (${pending}${!documentPage.isDone ? "+" : ""})` : ""}</NativeSelectOption>)}</NativeSelect></div></div><div className="statement-topbar-actions"><button className="statement-inbox" aria-label="Copy statements email address" title="Copy statements email address" onClick={async () => { try { await navigator.clipboard.writeText(bootstrap?.inbox || "statements@finance.thatcanadian.dev"); setMessage("Receiving address copied."); } catch { setMessage("statements@finance.thatcanadian.dev"); } }}><Mail size={15} /><span>{bootstrap?.inbox || "statements@finance.thatcanadian.dev"}</span><Copy size={13} /></button><a href="https://finance.thatcanadian.dev" className="statement-finance-link">Finance dashboard<ArrowUpRight size={14} /></a>{bootstrap && <span className="statement-user">{bootstrap.actor}</span>}<a href="/logout" className="statement-logout">Sign out</a></div></header>

    <div className="statement-workspace"><aside className="statement-sidebar"><div className="statement-sidebar-groups"><div className="statement-nav-label">Companies & accounts</div><nav className="statement-company-tabs" aria-label="Company and account workspaces">{[...statementWorkspaces, { id: "all", name: "Mix Transactions" }].map(c => <button key={c.id} disabled={Boolean(bootstrap&&c.id!=="all"&&(!bootstrap.companies.some(co=>co.id===statementContext(c.id).companyId)||statementContext(c.id).financialAccountId&&!bootstrap.accountIds.includes(statementContext(c.id).financialAccountId!)))} title="Open authorized company and account records" aria-current={company === c.id ? "page" : undefined} onClick={() => setCompany(c.id)}>{c.name}</button>)}</nav><div className="statement-nav-label">Workspace</div><nav aria-label="Statement pages">{views.map(item => <button key={item.id} className={view === item.id ? "active" : ""} aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)}><item.icon size={16} /><span>{item.label}</span>{item.id === "pending" && pending > 0 && <span className="statement-nav-count">{pending}{!documentPage.isDone && "+"}</span>}</button>)}</nav></div><div className="statement-sidebar-foot"><span className="statement-live-dot" />Saved in Finance</div></aside>
      <div className="statement-content"><div className="statement-page-heading"><div><h1>{views.find(item => item.id === view)?.label}{showTransactionCount && <span className="statement-title-count" aria-label={countLabel}>{countText}</span>}</h1></div><div className="row-actions"><Button variant="ghost" size="icon" aria-label="Refresh saved records" disabled={loading} onClick={refresh}><RefreshCw size={17} className={loading ? "spin" : ""} /></Button>{(view !== "transactions" || accounting === "transactions" || company === "all") && <><Button variant="outline" onClick={() => setUpload(true)} disabled={!bootstrap?.permissions.includes("import")} title={!bootstrap?.permissions.includes("import")?"Import permission required":undefined}><Upload size={15} />Upload</Button><Button className="primary-button" onClick={() => setManual(true)} disabled={!bootstrap?.permissions.includes("entry")} title={!bootstrap?.permissions.includes("entry")?"Manual entry permission required":undefined}><Plus size={15} />Add transaction</Button></>}</div></div>
        <ErrorMessage error={error} />{error && <Button variant="outline" onClick={refresh}>Retry</Button>}{message && <div className="statement-notice" role="status">{message}<button aria-label="Dismiss notification" onClick={() => setMessage("")}>×</button></div>}
        {!bootstrap && loading ? <div className="statement-loading" role="status"><Loader2 size={22} className="spin" />Loading Statements…</div> : bootstrap && <>
          {view === "transactions" && ["revolut-lmd","digital-nudge"].includes(company) && <StatementRevolut key={company} companyId={statementContext(company).companyId!} revision={revision} />}
          {view === "transactions" && company !== "all" && <div className="row-actions statement-source-tabs" role="group" aria-label="Company transaction sources"><Button variant={accounting === "transactions" ? "default" : "outline"} onClick={() => setAccounting("transactions")}>Transactions</Button><Button variant={accounting === "exact" ? "default" : "outline"} onClick={() => setAccounting("exact")}>Exact</Button>{company === "mzs-bouw" && <Button variant={accounting === "rompslomp" ? "default" : "outline"} onClick={() => setAccounting("rompslomp")}>Rompslomp</Button>}</div>}
          {view === "transactions" && company === "mzs-bouw" && accounting === "rompslomp" && <StatementRompslomp canManage={bootstrap.canManage} revision={revision} />}
          {view === "transactions" && company !== "all" && accounting === "exact" && <StatementExact key={company} companyId={statementContext(company).companyId!} revision={revision} />}
          {((view === "transactions" && (accounting === "transactions" || company === "all")) || view === "completed") && <Transactions permissions={bootstrap.permissions} company={company} completed={view === "completed"} revision={revision} onCountChange={setTransactionCount} onSaved={save} onReview={(row, files) => setReview({ row, files })} onCopy={setCopy} />}
          {view === "documents" && <StatementLibrary company={company} revision={revision} />}
          {view === "pending" && <><DocumentsTable documents={documents} companyId={company} pending={view === "pending"} onSaved={save} /><div className="statement-list-coverage"><span>{documents.length} documents loaded{!documentPage.isDone && " · more records available"}</span>{!documentPage.isDone && <Button variant="outline" disabled={moreBusy} onClick={() => void loadMore("documents")}>{moreBusy && <Loader2 className="spin" size={14} />}Load more documents</Button>}</div></>}
          {view === "contacts" && <><AddressBook entries={contacts} companyId={company} onSaved={save} /><MerchantIntelligence company={company} revision={revision} onSaved={save} /></>}
          {view === "imports" && <><ImportHistory imports={imports} onSaved={save} /><div className="statement-list-coverage"><span>{imports.length} imports loaded{!importPage.isDone && " · more records available"}</span>{!importPage.isDone && <Button variant="outline" disabled={moreBusy} onClick={() => void loadMore("imports")}>{moreBusy && <Loader2 className="spin" size={14} />}Load more imports</Button>}</div></>}
          {view === "settings" && <div className="statement-settings-stack"><WorkspaceSettings company={company} revision={revision} onSaved={save} /><DocumentDesigns revision={revision} onSaved={save} /><StatementNotifications revision={revision} />{bootstrap.canManage && <><StatementMailboxes revision={revision} /><ReceiptCameraSettings /></>}<CardSettings cards={bootstrap.cards} onSaved={save} /><SenderSettings revision={revision} /><InvoiceExamples addresses={contacts} companyId={company} revision={revision} onSaved={save} /></div>}
          {view === "invoices" && <CreatedInvoices companyId={company} revision={revision} onSaved={save} />}

        </>}
      </div>
    </div>
    {(manual || copy) && <ManualTransactions companyId={company === "all" ? undefined : company} copy={copy || undefined} onClose={() => { setManual(false); setCopy(null); }} onSaved={save} />}
    {upload && bootstrap && <StatementUpload companyId={company === "all" ? undefined : company} cards={bootstrap.cards} onClose={() => setUpload(false)} onSaved={save} />}
    {review && <TransactionReview key={`${review.row._id}-${review.row.revision}`} transaction={review.row} focusFiles={review.files} documents={documents} onClose={() => setReview(null)} onSaved={save} />}
  </main></StatementAccountsProvider>;
}

function Transactions({ permissions, company, completed, revision, onCountChange, onSaved, onReview, onCopy }: { permissions:string[]; company: string; completed: boolean; revision: number; onCountChange: (count: TransactionCount | null) => void; onSaved: () => void; onReview: (row: StatementTransaction, files?: boolean) => void; onCopy: (row: StatementTransaction) => void }) {
  const accounts = useStatementAccounts();
  const compact = useCompactTransactions();
  const [showFilters, setShowFilters] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const [reminder,setReminder]=useState<string|null>(null);
  const [search, setSearch] = useUrlState("search", ""), [status, setStatus] = useUrlState<string>("status", "all", { allowedValues: ["all", "pending", "requested", "forgotten", "completed", "done", "unresolved", "reconciled", "ai_generated"] });
  const [direction, setDirection] = useUrlState<string>("direction", "all", { allowedValues: ["all", "in", "out"] });
  const [currency, setCurrency] = useUrlState("currency", ""), [source, setSource] = useUrlState("source", "");
  const [companyFilter, setCompanyFilter] = useUrlState<string>("companyFilter", "all", { allowedValues: ["all", "unassigned", ...statementCompanies.map(row => row.id)] });
  const [from, setFrom] = useUrlState("from", "", { isValid: isIsoDate }), [to, setTo] = useUrlState("to", "", { isValid: isIsoDate });
  const today = financeOperatingDate();
  const dateRange = { fromDate: from || to || today, toDate: to || from || today };
  const applyRange = (range: CalendarDateRange) => { setFrom(range.fromDate); setTo(range.toDate); };
  const [trash, setTrash] = useUrlState("trash", "no", { allowedValues: ["no", "yes"] });
  const sort = useStatementSort("transactions", completed ? statementSortKeys : transactionSortKeys, "date");
  const [size, setSize] = useUrlState<string>("rows", "50", { allowedValues: ["10", "25", "50", "100"] }), pageSize = Number(size);
  const [financialAccountId, setAccount] = useUrlState("financialAccountId", ""), [card, setCard] = useUrlState("card", "");
  const [pdf, setPdf] = useUrlState("pdf", "all"), [address, setAddress] = useUrlState("address", "all"), [visibility, setVisibility] = useUrlState("visibility", "visible");
  const [amountFrom, setAmountFrom] = useUrlState("amountFrom", ""), [amountTo, setAmountTo] = useUrlState("amountTo", "");
  useEffect(()=>{if(statementContext(company).financialAccountId)setAccount("");},[company,setAccount]);
  const [columns, setColumns] = useUrlState("columns", "primary");
  const [page, setPage] = useState(0), [list, setList] = useState<StatementList>(emptyList);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [selectedRows, setSelectedRows] = useState<StatementTransaction[]>([]);
  const [invoiceRows, setInvoiceRows] = useState<StatementTransaction[] | null>(null);
  const [action, setAction] = useState<{ action: Action; ids: string[] } | null>(null);
  const [exportBusy, setExportBusy] = useState(false), [selectionBusy, setSelectionBusy] = useState(false);
  const selectionAbort = useRef<AbortController | null>(null);
  const selected = selectedRows.map(row => row._id);
  const scope = JSON.stringify([company, companyFilter, completed, search, status, direction, currency, source, from, to, trash, sort.sort, sort.order, size, financialAccountId, card, pdf, address, visibility, amountFrom, amountTo]);
  const params = useMemo(() => new URLSearchParams({ companyId: company === "all" ? companyFilter : company, status: completed ? "completed" : status, search, direction, currency, source, from, to, sort: sort.sort, order: sort.order, trash: trash === "yes" ? "1" : "0", offset: String(page * pageSize), limit: String(pageSize), financialAccountId, card, pdf, address, visibility, amountFrom, amountTo }), [company, companyFilter, completed, status, search, direction, currency, source, from, to, sort.sort, sort.order, trash, page, pageSize, financialAccountId, card, pdf, address, visibility, amountFrom, amountTo]);
  useEffect(() => { setPage(0); setSelectedRows([]); setSelectionBusy(false); selectionAbort.current?.abort(); return () => selectionAbort.current?.abort(); }, [scope]);
  useEffect(() => {
    const abort = new AbortController(); setLoading(true); setError("");
    const countScope = { company, completed, revision };
    onCountChange({ ...countScope, status: "loading" });
    void statementRequest<StatementList>(`/transactions?${params}`, { signal: abort.signal }).then(result => {
      if (abort.signal.aborted) return;
      setList(result); setSelectedRows(current => current.map(row => result.transactions.find(next => next._id === row._id) ?? row));
      onCountChange({ ...countScope, status: "ready", total: result.total, truncated: result.truncated });
    }).catch(err => {
      if (!abort.signal.aborted) { setError(err instanceof Error ? err.message : "Transactions unavailable"); onCountChange({ ...countScope, status: "error" }); }
    }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => { abort.abort(); onCountChange(null); };
  }, [params, revision, company, completed, onCountChange]);
  const tools = <>
      {compact && <Menu.Item className="searchable-select-option" disabled={exportBusy || loading || !permissions.includes("export")} onClick={() => void download()}>
        <Download size={15} />{selected.length ? "Export selected" : "Download CSV"}
      </Menu.Item>}
      <Menu.Item className="searchable-select-option" onClick={() => setColumns(columns === "all" ? "primary" : "all")}>
        <LayoutList size={15} />{columns === "all" ? "Show fewer" : "Show all"} {compact ? "details" : "columns"}
      </Menu.Item>
      <Menu.Item className="searchable-select-option" onClick={() => setTrash(trash === "yes" ? "no" : "yes")}>
        <Trash2 size={15} />{trash === "yes" ? "Show active transactions" : "Show Trash"}
      </Menu.Item>
  </>;
  const inlineFilters = !compact && !selected.length;
  const quickFilters = <>
      {company === "all" && <NativeSelect aria-label="Filter company" value={companyFilter} onValueChange={setCompanyFilter}><NativeSelectOption value="all">All companies</NativeSelectOption><NativeSelectOption value="unassigned">No company</NativeSelectOption>{statementCompanies.map(row => <NativeSelectOption key={row.id} value={row.id}>{row.name}</NativeSelectOption>)}</NativeSelect>}
      {!completed && <NativeSelect aria-label="Filter status" value={status} onValueChange={setStatus}><NativeSelectOption value="all">Any status</NativeSelectOption><NativeSelectOption value="pending">Needs checking</NativeSelectOption><NativeSelectOption value="ai_generated">AI generated</NativeSelectOption><NativeSelectOption value="reconciled">Checked</NativeSelectOption><NativeSelectOption value="completed">Completed</NativeSelectOption>{["requested", "forgotten", "done", "unresolved"].map(s => <NativeSelectOption key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</NativeSelectOption>)}</NativeSelect>}
      <NativeSelect aria-label="Filter direction" value={direction} onValueChange={setDirection}><NativeSelectOption value="all">In & out</NativeSelectOption><NativeSelectOption value="in">Money in</NativeSelectOption><NativeSelectOption value="out">Money out</NativeSelectOption></NativeSelect>
  </>;
  const activeFilters = [company === "all" && companyFilter !== "all", !completed && status !== "all", direction !== "all",
    financialAccountId, pdf !== "all", address !== "all", visibility !== "visible", card, amountFrom, amountTo, from || to, currency, source].filter(Boolean).length;
  const bulkAction: Action = trash === "yes" ? "restore" : completed ? "done" : "complete";
  const moreActions: Action[] = completed ? ["reopen", "undo_done", "forget", "hide", "request"] : ["reconcile", "reopen", "done", "forget", "hide", "request", "trash"];
  const changePage = (by: number) => {
    setPage(value => value + by);
    if (compact) panel.current?.scrollIntoView({ block: "start" });
    else panel.current?.querySelector(".statement-transactions-table")?.scrollTo({ top: 0 });
  };
  const allSelected = list.transactions.length > 0 && list.transactions.every(row => selected.includes(row._id));
  const selectAll = async () => {
    selectionAbort.current?.abort(); const abort = new AbortController(); selectionAbort.current = abort;
    setSelectionBusy(true); setError("");
    try { const rows = await collectSelectedRows(async offset => { const query = new URLSearchParams(params); query.set("offset", String(offset)); return statementRequest<StatementList>(`/transactions?${query}`, { signal: abort.signal }); }, list.total, abort.signal); setSelectedRows(rows); }
    catch (err) { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Transactions could not be selected"); }
    finally { if (!abort.signal.aborted) setSelectionBusy(false); }
  };
  const download = async () => {
    setExportBusy(true); setError("");
    try {
      const exported: StatementTransaction[] = []; let offset = 0;
      for(let i=0;i<selectedRows.length;i+=100)exported.push(...await statementRequest<StatementTransaction[]>("/transactions/export",jsonRequest("POST",{ids:selectedRows.slice(i,i+100).map(r=>r._id)})));
      if(!selectedRows.length){const query=new URLSearchParams(params);query.set("offset","0");const result=await statementRequest<StatementList>(`/transactions/export?${query}`);if(result.truncated||result.hasMore||result.transactions.length!==result.total)throw new Error("The export is incomplete. Narrow the date range and retry.");exported.push(...result.transactions);}
      if(new Set(exported.map(r=>r._id)).size!==exported.length)throw new Error("The selection changed during export. Select again and retry.");
      const headers = ["Date", "Legal company", "Financial account", "Paid to / received from", "Description", "Reference", "Bank / service", "Account", "Bank transaction ID", "Last 4 card digits", "Amount", "Currency", "Direction", "Added from", "Status", "Invoice number", "Fee", "Balance", "Notes"];
      const rows = exported.map(row => [row.date, companyName(row.companyId), row.financialAccountId?companyName(row.financialAccountId,accounts):"Unresolved", row.counterparty, row.description, row.reference, row.source, row.account, row.providerId, row.cardLastFour, decimalAmount(row.amountMinor, row.currency), row.currency, row.direction, row.origin, row.generatedInvoiceId ? "AI generated" : row.status, row.generatedInvoiceNumber, row.feeMinor ? decimalAmount(row.feeMinor, row.currency) : "", row.balanceMinor ? decimalAmount(row.balanceMinor, row.currency) : "", row.notes]);
      downloadText(`statements-${new Date().toLocaleDateString("en-CA")}.csv`, [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n"));
    } catch (err) { setError(err instanceof Error ? err.message : "Download failed"); } finally { setExportBusy(false); }
  };
  return <>
    {list.totals.length > 0 && <div className="statement-totals" aria-label={list.truncated ? "Incomplete totals" : "Transaction totals"} aria-busy={loading}>{list.totals.map(total => <div key={total.currency}><strong>{total.currency}</strong><span><ArrowDownLeft size={14} aria-hidden="true" /><span className="sr-only">Money in: </span>{displayAmount(total.inMinor, total.currency)}</span><span><ArrowUpRight size={14} aria-hidden="true" /><span className="sr-only">Money out: </span>{displayAmount(total.outMinor, total.currency)}</span></div>)}</div>}
    {list.truncated && <p className="statement-warning">Only 2,000 saved records can be checked at once. Choose a smaller date range to see complete totals.</p>}
    <section ref={panel} className="statement-panel transaction-panel">
    <div className="statement-filterbar transaction-filterbar" data-selecting={selected.length > 0 || undefined}>
    <div className="statement-search-selection"><div className="statement-search"><Search size={16} /><Input aria-label="Search transactions" placeholder={compact && selected.length ? "Search" : "Search transactions"} value={search} onChange={event => setSearch(event.target.value)} /></div>
      <Menu.Root>
        <Menu.Trigger render={<Button variant="outline" />} className="statement-selection-trigger" aria-label={selectionBusy ? "Selecting transactions" : "Select transactions"} disabled={loading || selectionBusy || (!list.total && !selected.length)}>{selected.length ? <span role="status">{selected.length} selected</span> : "Select"}{selectionBusy ? <Loader2 size={14} className="spin" /> : <ChevronDown size={14} />}</Menu.Trigger>
        <Menu.Portal><Menu.Positioner className="searchable-select-positioner" align="end" sideOffset={6} collisionPadding={12}><Menu.Popup className="searchable-select-popup statement-selection-menu" aria-label="Select transactions">
          <Menu.Item className="searchable-select-option statement-selection-item" disabled={loading || selectionBusy || !list.transactions.length} onClick={() => setSelectedRows(current => changeSelectedPage(current, list.transactions, !allSelected))}><Check size={14} aria-hidden="true" /><span>{allSelected ? "Clear this page" : "Select this page"} ({list.transactions.length})</span></Menu.Item>
          <Menu.Item className="searchable-select-option statement-selection-item" disabled={loading || selectionBusy || list.truncated || !list.total} onClick={() => void selectAll()}><CheckCheck size={14} aria-hidden="true" /><span>Select all {list.total.toLocaleString()} matching transactions</span></Menu.Item>
          <Menu.Item className="searchable-select-option statement-selection-item" disabled={loading || selectionBusy || !selected.length} onClick={() => setSelectedRows([])}><RotateCcw size={14} aria-hidden="true" /><span>Clear selection</span></Menu.Item>
        </Menu.Popup></Menu.Positioner></Menu.Portal>
      </Menu.Root>
    </div>
    {inlineFilters && quickFilters}
    <div className="transaction-sort"><TransactionSort sort={sort} completed={completed} compact={compact} /></div>
    <Button variant="outline" className="transaction-filter-trigger" aria-expanded={showFilters} aria-label={`Filters${activeFilters ? " (" + activeFilters + ")" : ""}`} onClick={() => setShowFilters(!showFilters)}>
      <SlidersHorizontal /><span>Filters</span>{activeFilters > 0 && <b className="statement-filter-count">{activeFilters}</b>}
    </Button>
    {!compact && <Button variant="outline" disabled={exportBusy || loading || !permissions.includes("export")} onClick={() => void download()}>
      {exportBusy ? <Loader2 size={14} className="spin" /> : <Download size={14} />}{selected.length ? "Export selected" : "Download CSV"}
    </Button>}
    {!selected.length && <TransactionMenu label="Transaction tools">{tools}</TransactionMenu>}
    {trash === "yes" && <Button variant="outline" size="sm" className="transaction-exit-trash" aria-label="Exit trash" onClick={() => setTrash("no")}><Trash2 />Trash<X /></Button>}
    {selected.length > 0 && <div className="statement-bulk transaction-bulk">
      <Button variant="outline" size="sm" disabled={selectionBusy || !permissions.includes(statementActionPermissions[bulkAction])}
        aria-label={bulkAction === "complete" ? "Complete selected" : actionNames[bulkAction]} onClick={() => setAction({ ids: selected, action: bulkAction })}>
        <CheckCheck />{actionNames[bulkAction]}
      </Button>
      {trash !== "yes" && <Button variant="outline" size="sm" className="transaction-create" disabled={selectionBusy || !permissions.includes("generate")} aria-label="Create invoice / document" onClick={() => setInvoiceRows([...selectedRows])}>
        <FileText />{compact ? "Create" : "Create invoice / document"}
      </Button>}
      <TransactionMenu label="More selected actions" disabled={selectionBusy}>
        {tools}
        {trash !== "yes" && moreActions.map(action =>
          <Menu.Item key={action} className="searchable-select-option" disabled={!permissions.includes(statementActionPermissions[action])}
            onClick={() => setAction({ ids: selected, action })}>{actionNames[action]}</Menu.Item>)}
        <Menu.Item className="searchable-select-option" disabled={!permissions.includes("export")} onClick={() => void navigator.clipboard.writeText(selectedRows.map(r => [r.date, r.counterparty, r.description, decimalAmount(r.amountMinor,r.currency), r.currency].join("\t")).join("\n")).catch(() => setError("Clipboard access unavailable"))}>Copy selected</Menu.Item>
        <Menu.Item className="searchable-select-option" onClick={() => setSelectedRows([])}>Clear selection</Menu.Item>
      </TransactionMenu>
    </div>}
    </div>
    {showFilters && <div className="statement-more-filters transaction-filters"><div>
      {!inlineFilters && quickFilters}
      <NativeSelect disabled={Boolean(statementContext(company).financialAccountId)} aria-label="Financial account" value={statementContext(company).financialAccountId||financialAccountId} onValueChange={setAccount}><NativeSelectOption value="">All accounts</NativeSelectOption><NativeSelectOption value="unassigned">Unresolved account</NativeSelectOption>{accounts.map(a => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}</NativeSelect>
      <NativeSelect aria-label="PDF filter" value={pdf} onValueChange={setPdf}>{[["all", "All PDFs"], ["yes", "Has PDF"], ["no", "No PDF"]].map(([v,l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect>
      <NativeSelect aria-label="Address filter" value={address} onValueChange={setAddress}>{[["all", "All addresses"], ["yes", "Has address"], ["no", "Missing address"]].map(([v,l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}</NativeSelect>
      <NativeSelect aria-label="Visibility" value={visibility} onValueChange={setVisibility}>{["visible", "hidden", "all"].map(v => <NativeSelectOption key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</NativeSelectOption>)}</NativeSelect>
      <label>Card<Input placeholder={compact ? "Last four" : "Last four or unassigned"} title="Last four digits or unassigned" value={card} onChange={e => setCard(e.target.value)} /></label>
      <label>Minimum amount<Input inputMode="decimal" value={amountFrom} onChange={e => setAmountFrom(e.target.value)} /></label>
      <label>Maximum amount<Input inputMode="decimal" value={amountTo} onChange={e => setAmountTo(e.target.value)} /></label>
      <label>Currency<Input value={currency} placeholder="Any currency" maxLength={4} onChange={event => setCurrency(event.target.value.toUpperCase())} /></label>
      <label>Bank / service<Input value={source} placeholder="Any source" onChange={event => setSource(event.target.value)} /></label>
      <div className="transaction-period">
        <CalendarPeriodPicker ariaLabel="Transaction dates" dateRange={dateRange}
          triggerLabel={from && to ? calendarDateRangeLabel(dateRange) : from ? `From ${from}` : to ? `Through ${to}` : "All dates"}
          onApply={applyRange} presetAriaLabel="Transaction date preset"
          presetOptions={[{ value: "all", label: "All dates" }, ...bankPeriodPresets.map(value => ({ value, label: bankPeriodPresetLabel(value) }))]}
          onSelectPreset={value => value === "all" ? applyRange({ fromDate: "", toDate: "" }) : applyRange(bankPeriodPresetRange(value as BankPeriodPreset, today))} />
        {(from || to) && <Button size="icon" variant="ghost" aria-label="Clear dates" onClick={() => applyRange({ fromDate: "", toDate: "" })}><X /></Button>}
      </div>
    </div></div>}
    <ErrorMessage error={error} />
    <TransactionList rows={list.transactions} selected={selected} busy={loading || selectionBusy} completed={completed}
      compact={compact} expanded={columns === "all"} sort={sort}
      controls={{ permissions, onReview, onCopy, onRemind: setReminder, onCreate: row => setInvoiceRows([row]), onAction: (id, action) => setAction({ ids: [id], action }) }}
      empty={loading ? "Loading saved transactions…" : error ? "Transactions unavailable" : trash === "yes" ? "Trash is empty." : "No transactions match this view."}
      selectPage={<Checkbox aria-label="Select all transactions on this page" disabled={loading || selectionBusy} checked={allSelected}
        indeterminate={list.transactions.some(row => selected.includes(row._id)) && !allSelected}
        onCheckedChange={value => setSelectedRows(current => changeSelectedPage(current, list.transactions, Boolean(value)))} />}
      onSelect={(row, value) => setSelectedRows(current => changeSelectedPage(current, [row], value))} />
    <div className="statement-pagination"><NativeSelect aria-label="Rows per page" value={size} onValueChange={setSize}>{[10,25,50,100].map(n => <NativeSelectOption key={n} value={String(n)}>{n} rows</NativeSelectOption>)}</NativeSelect><span>{list.total ? `${page * pageSize + 1}–${page * pageSize + list.transactions.length} of ${list.total.toLocaleString()}` : loading || error ? "—" : "0 transactions"}{loading && <Loader2 size={13} className="spin" />}</span><div className="row-actions"><Button variant="outline" size="sm" disabled={page === 0 || loading} aria-label="Previous" onClick={() => changePage(-1)}><ChevronLeft size={14} />{!compact && "Previous"}</Button><Button variant="outline" size="sm" disabled={!list.hasMore || loading} aria-label="Next" onClick={() => changePage(1)}>{!compact && "Next"}<ChevronRight size={14} /></Button></div></div>
    </section>
    {reminder&&<TransactionReminder transactionId={reminder} onClose={()=>setReminder(null)} onSaved={onSaved}/>}
    {invoiceRows && <CreateAiInvoice rows={invoiceRows} onClose={() => setInvoiceRows(null)} onSaved={onSaved} />}
    {action && <ActionDialog action={action.action} ids={action.ids} onClose={() => setAction(null)} onSaved={changed => { setSelectedRows(current => current.filter(row => !changed.includes(row._id))); onSaved(); }} />}
  </>;
}

function ActionDialog({ action, ids, onClose, onSaved }: { action: Action; ids: string[]; onClose: () => void; onSaved: (ids: string[]) => void }) {
  const [done, setDone] = useState(0), [stopped, setStopped] = useState(false);
  const [report,setReport]=useState("");
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const descriptions: Record<Action, string> = { reconcile: "Confirm that you checked the linked receipts or invoices for the full amount. This does not mark an invoice paid.", complete: "Resolve the document obligation with evidence or a manual review reason.", done: "Administratively close completed records.", undo_done: "Reopen administrative work while preserving completion evidence.", forget: "Suspend follow-up without claiming completion or payment.", undo_forget: "Resume follow-up.", hide: "Hide from the default view.", unhide: "Return to the visible view.", request: "Mark documentation as requested.", reopen: "Move these transactions back to Needs checking. Linked documents stay attached.", trash: "Move these transactions to Trash. You can restore them later.", restore: "Move these transactions out of Trash." };
  return <StatementModal title={`${actionNames[action]} ${ids.length === 1 ? "transaction" : `${ids.length} transactions`}?`} onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { const report: string[] = []; for (let offset=0;offset<ids.length;offset+=50) { const results = await statementRequest<Array<{id: string; outcome: string; message: string}>>("/transactions/actions", jsonRequest("POST", { ids: ids.slice(offset,offset+50), action, reason: reason || undefined })); const successful = results.filter(r=>r.outcome==="success").map(r=>r.id); setDone(count=>count+successful.length); onSaved(successful); report.push(...results.map(r=>`${r.id}: ${r.outcome} — ${r.message}`)); } setReport(report.join("\n")); setStopped(true); } catch (err) { setStopped(true); setError(`${err instanceof Error ? err.message : "Action failed"}. Stopped here. Close this window and check the list before trying again; the last group may already have changed.`); onSaved([]); } finally { setBusy(false); } }}><p>{descriptions[action]}</p>{(busy || stopped) && <p role="status">{done} of {ids.length} changes confirmed.</p>}<label>Review note{(action === "reopen" || action === "forget") && " (required)"}<Input value={reason} required={action === "reopen" || action === "forget"} onChange={event => setReason(event.target.value)} /></label><ErrorMessage error={error} />{report&&<details><summary>Individual results</summary><pre>{report}</pre></details>}<div className="statement-dialog-footer"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button><Button type="submit" variant={action === "trash" ? "destructive" : "default"} className={action === "trash" ? undefined : "primary-button"} disabled={busy || stopped}>{busy && <Loader2 size={15} className="spin" />}{actionNames[action]}</Button></div></form></StatementModal>;
}
