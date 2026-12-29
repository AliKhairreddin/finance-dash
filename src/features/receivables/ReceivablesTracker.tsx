import { CalendarDatePicker } from "@/components/ui/calendar-period-picker";
import { Modal as QuickModal,Day,Field as QuickField,num } from "../operations/Book";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ResponsiveToolbarGroup } from "@/components/ui/filter-toolbar";
import { useEffect, useState, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import type { DashboardSnapshot } from "../../../shared/types";
import { defaultTrackerRules, resolveTrackerDate, trackerAmounts, trackerClock, trackerInView, trackerTiming, trackerViews, trackerWeek, type TrackerItem, type TrackerReportRow, type TrackerView, type TrackerReceipt } from "../../../shared/receivablesTracker";
import { bankLegalEntities } from "../../../shared/bankLegalEntities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { SortableTableHead, compareTableValues, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { useUrlState } from "@/lib/url-state";
import { Download, Plus, Settings, Upload } from "lucide-react";
import "./receivables.css";
type Data = FunctionReturnType<typeof api.receivables.list> & { eligibleUsers: string[]; canEdit: boolean };
type Report = FunctionReturnType<typeof api.receivables.previewReport>;
type Detail = FunctionReturnType<typeof api.receivables.detail>;
type Candidate = FunctionReturnType<typeof api.receivables.candidateReceipts>[number];
const root = `${import.meta.env.VITE_API_BASE || "/api"}/receivables-tracker`;
async function request<T>(path: string, payload?: unknown): Promise<T> { const response = await fetch(`${root}${path}`, payload === undefined ? { credentials: "include" } : { method: "POST", credentials: "include", headers: payload instanceof FormData ? undefined : { "Content-Type": "application/json" }, body: payload instanceof FormData ? payload : JSON.stringify(payload) }); const data = await response.json(); if (!response.ok) throw new Error(data.message ?? "Request failed"); return data as T; }
const entities = [{ id: "dn", legalName: "Digital Nudge" }, { id: "lmd", legalName: "LoveMeDo" }, ...bankLegalEntities, { id: "olm", legalName: "One Love Media" }];
const money = (n: number, c: string) => `${c} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function Table<T>({ rows, columns, id, actions }: { rows: T[]; columns: { key: string; label: string; value: (r: T) => string | number | undefined; render?: (r: T) => ReactNode }[]; id: string; actions?: (r: T) => ReactNode }) {
  const [sort, setSort] = useUrlState(`${id}Sort`, columns[0].key, { allowedValues: columns.map(c => c.key) });
  const [direction, setDirection] = useUrlState<TableSortDirection>(`${id}Order`, "asc", { allowedValues: ["asc", "desc"] });
  const col = columns.find(c => c.key === sort) ?? columns[0];
  return <div className="table-wrap"><table className="data-table"><thead><tr>{columns.map(c => <SortableTableHead key={c.key} sortKey={c.key} activeSortKey={sort} direction={direction} onSort={key => { setDirection(key === sort && direction === "asc" ? "desc" : "asc"); setSort(key); }}>{c.label}</SortableTableHead>)}{actions && <th>Actions</th>}</tr></thead><tbody>{[...rows].sort((a, b) => compareTableValues(col.value(a), col.value(b), direction)).map((r, i) => <tr key={i}>{columns.map(c => <td key={c.key}>{c.render ? c.render(r) : c.value(r) ?? "—"}</td>)}{actions && <td>{actions(r)}</td>}</tr>)}</tbody></table>{!rows.length && <p className="tracker-empty">No items in this view.</p>}</div>;
}
function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) { return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="tracker-dialog"><DialogTitle>{title}</DialogTitle>{children}</DialogContent></Dialog>; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="tracker-field"><span>{label}</span>{children}</label>; }
export function ReceivablesTracker({ viewPicker, dashboard, onChanged }: { viewPicker: ReactNode; dashboard: DashboardSnapshot; onChanged: () => Promise<void> }) {
  const [quick,select]=useState<{item:TrackerItem,remaining:number}>();
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [view, setView] = useUrlState<TrackerView>("trackerView", "This week", { allowedValues: trackerViews });
  const [query, setQuery] = useUrlState("trackerQuery", "");
  const [createMode, setCreateMode] = useUrlState("trackerCreate", "closed", { allowedValues: ["closed", "open"] });
  const [editing, setEditing] = useState<TrackerItem | null>(null), [detailItem, setDetailItem] = useState<TrackerItem | null>(null);
  const [showUpload, setShowUpload] = useState(false), [showSettings, setShowSettings] = useState(false), [reports, setReports] = useState<Report[]>([]), [report, setReport] = useState<Report | null>(null);
  const [itemKey, clearItem] = useUrlState("trackerItem", "");
  const [reportKey, clearReport] = useUrlState("trackerReport", "");
  const [deliveryKey, clearDelivery] = useUrlState("trackerDelivery", "");
  useEffect(() => {
    if (!data || !data.canEdit) return;
    if (itemKey) {
      const item = data.items.find(i => i.key === itemKey);
      if (!item) setError("This receivable is no longer available.");
      else if (item.review || !item.expectedDate || item.kind === "monthly") setEditing(item);
      else setDetailItem(item);
      clearItem("");
    } else if (reportKey) {
      const draft = reports.find(r => r.key === reportKey);
      if (draft) setReport(draft);
      else setError("This report is no longer available.");
      clearReport("");
    } else if (deliveryKey) setShowSettings(true);
  }, [data, reports, itemKey, reportKey, deliveryKey, clearItem, clearReport]);
  async function load() { const [next, drafts] = await Promise.all([request<Data>(deliveryKey ? "?delivery=" + encodeURIComponent(deliveryKey) : ""), request<Report[]>(reportKey ? "/reports?key=" + encodeURIComponent(reportKey) : "/reports")]); setData(next); setReports(drafts); }
  useEffect(() => { void load().catch(e => setError(String(e.message))); }, []);
  useEffect(() => { if (createMode === "open" && data?.canEdit) { setCreateMode("closed"); create(); } }, [createMode, data?.canEdit]);
  async function act(work: () => Promise<unknown>, close?: () => void) { setBusy(true); setError(""); try { await work(); await Promise.all([load(), onChanged()]); close?.(); } catch (e) { setError(e instanceof Error ? e.message : "Action failed"); throw e; } finally { setBusy(false); } }
  const items = (data?.items ?? []).map(item => ({ ...item, ...trackerAmounts(item, data?.receipts ?? [], dashboard.invoices, dashboard.paymentAllocations), dueDate: dashboard.invoices.find(i => i.id === item.invoiceId)?.dueDate, timing: trackerTiming(item, trackerAmounts(item, data?.receipts ?? [], dashboard.invoices, dashboard.paymentAllocations).outstanding), evidence: (data?.receipts ?? []).filter(r => r.itemKey === item.key).map(r => `${r.paidAt} ${r.bank}`).join(" · ") || dashboard.paymentAllocations.filter(a => a.invoiceId === item.invoiceId && a.transactionId).map(a => `${a.paidAt} ${a.source}`).join(" · ") })).filter(i => trackerInView(i, i, view) && `${i.payer} ${i.period} ${i.category} ${i.stream} ${i.reference} ${i.currency}`.toLowerCase().includes(query.toLowerCase()));
  const pending = reports.filter(r => r.rows.length > r.accepted.length);
  function create() { const now = new Date().toISOString(); setEditing({ key: crypto.randomUUID(), payer: "", currency: "USD", amount: 0, kind: "manual", week: trackerWeek(trackerClock().date), payerSent: false, sent: false, archived: false, revision: 0, createdAt: now, updatedAt: now }); }
  function exportCsv() { const values = [["Payer", "Period", "Category", "Stream", "Invoice", "Outstanding", "Received", "Currency", "Due date", "Expected date", "Date basis", "Status", "Bank evidence"], ...items.map(i => [i.payer, i.period, i.category, i.stream, i.reference, i.outstanding, i.received, i.currency, i.dueDate, i.expectedDate, i.dateBasis, i.status, i.evidence])]; const csv = values.map(r => r.map(v => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`).join(",")).join("\r\n"); const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv" })); const a = document.createElement("a"); a.href = url; a.download = `receivables-${trackerClock().date}.csv`; a.click(); URL.revokeObjectURL(url); }
  return <div className="cash-flow-page-stack">
    <header className="cash-flow-topbar tracker-header">
      <h1 className="screen-reader-only">Receivables tracker</h1>
      {viewPicker}
      <div className="tracker-list-controls">
        <NativeSelect aria-label="Receivable views" value={view} onValueChange={value => setView(value as TrackerView)}>
          {trackerViews.map(v => <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>)}
        </NativeSelect>
        <Input aria-label="Search tracker" placeholder="Search payer, invoice or period" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <div className="tracker-header-actions"><span>{items.length} items</span>
        <InfoPopover label="Tracker dates and source coverage">Expected dates use Asia/Beirut. Overdue starts the day after the expected payment. Report-paid lines do not independently prove bank receipt. <ul>{dashboard.integrationStatus.filter(s => (["revolut", "slash", "mercury"].includes(s.id) || (s.configured && ["flex", "amex"].includes(s.id)))).map(s => <li key={s.id}>{s.label}: {s.mode} · {s.issue ?? s.message}</li>)}</ul></InfoPopover>
        <ResponsiveToolbarGroup label="Tracker actions" compactBelow={1220}>
          <Button onClick={exportCsv}><Download size={15} /> Export</Button>{data?.canEdit && <><Button onClick={() => setShowUpload(true)}><Upload size={15} /> Weekly update</Button><Button onClick={create}><Plus size={15} /> Add receivable</Button><Button aria-label="Tracker settings" onClick={() => setShowSettings(true)}><Settings size={15} /></Button></>}
        </ResponsiveToolbarGroup>
      </div>
    </header>
    {error && <div className="inline-error" role="alert">{error}</div>}
    {!data && !error && <p role="status">Loading saved receivables…</p>}
    <section className="panel">
      {dashboard.integrationStatus.some(s => (["revolut", "slash", "mercury"].includes(s.id) || (s.configured && ["flex", "amex"].includes(s.id))) && (!s.configured || s.mode === "partial" || Boolean(s.issue))) && <div className="tracker-health">Bank coverage may be incomplete. <a href="/?page=settings">View source health</a></div>}
      <Table id="tracker" rows={items} columns={[
        { key: "payer", label: "Payer", value: i => i.payer, render: i => <button className="tracker-link" onClick={() => setDetailItem(i)}>{i.payer}</button> },
        { key: "entity", label: "Entity", value: i => i.entity, render: i => entities.find(e => e.id === i.entity)?.legalName ?? "Confirm entity" },
        { key: "period", label: "Period / stream", value: i => `${i.period ?? ""} ${i.stream ?? ""}` },
        { key: "category", label: "Category", value: i => i.category ?? i.kind },
        { key: "reference", label: "Invoice", value: i => i.reference },
        { key: "currency", label: "Currency", value: i => i.currency },
        { key: "outstanding", label: "Outstanding", value: i => i.outstanding, render: i => money(i.outstanding, i.currency) },
        { key: "received", label: "Received", value: i => i.received, render: i => money(i.received, i.currency) },
        { key: "dueDate", label: "Due date", value: i => i.dueDate },
        { key: "expectedDate", label: "Expected payment", value: i => i.expectedDate, render: i => <span className={i.timing === "Overdue" ? "tracker-overdue" : ""}>{i.expectedDate ?? "Confirm date"}<InfoPopover label={`Expected date for ${i.payer}`}>{i.dateBasis ?? "Select a date or an unambiguous approved calendar slot"} · {i.dateConfidence ?? "Unconfirmed"}<br />{i.timing}</InfoPopover></span> },
        { key: "status", label: "Status", value: i => i.review ?? i.status, render: i => <span>{i.review ? "Needs review" : i.status}{i.review && <InfoPopover label="Review reason">{i.review}</InfoPopover>}</span> },
        { key: "evidence", label: "Bank evidence", value: i => i.evidence }
      ]} actions={data?.canEdit ? i => <>{!i.invoiceId&&i.kind!=="monthly"&&!i.review&&i.outstanding>0&&<Button disabled={busy} size="sm" onClick={()=>select({item:data.items.find(v=>v.key===i.key)!,remaining:i.outstanding})}>Received</Button>}<Button size="sm" variant="ghost" onClick={() => setEditing(data!.items.find(item => item.key === i.key)!)}>Edit</Button></> : undefined} />
    </section>
    {view === "Needs review" && <section className="panel"><h2 className="tracker-section-title">Weekly report drafts</h2><Table id="trackerReports" rows={pending} columns={[{ key: "week", label: "Week", value: r => r.week }, { key: "origin", label: "Source", value: r => r.origin }, { key: "pending", label: "Pending rows", value: r => r.rows.length - r.accepted.length }, { key: "detail", label: "Source open total", value: r => r.detail }, { key: "gap", label: "Summary gap", value: r => r.gap }]} actions={r => <Button onClick={() => setReport(r)}>Review</Button>} /></section>}
    {data && data.recipients.length === 0 && <div className="tracker-health">Receipt notifications are off. {data.canEdit && <button className="tracker-link" onClick={() => setShowSettings(true)}>Select finance recipients</button>}</div>}
    {quick&&<Receipt {...quick} close={()=>select(undefined)} save={receipt=>act(()=>request("/receipt",{receipt}))}/>}
    {editing && data && <ItemEditor item={editing} dashboard={dashboard} rules={data.rules} busy={busy} onClose={() => setEditing(null)} onSave={item => act(() => request("/item", { item, expectedRevision: editing.revision || undefined }), () => setEditing(null))} />}
    {showUpload && <UploadReport busy={busy} onClose={() => setShowUpload(false)} onUpload={form => act(async () => { const draft = await request<Report>("/upload", form); setReport(draft); }, () => setShowUpload(false))} />}
    {report && <ReviewReport report={report} dashboard={dashboard} busy={busy} canEdit={Boolean(data?.canEdit)} onClose={() => setReport(null)} onPreview={r => act(async () => { setReport(await request<Report>("/review", r)); })} onSave={keys => act(async () => { await request("/save-report", { key: report.key, rowKeys: keys }); setReport(null); })} />}
    {detailItem && data && <ItemDetail item={detailItem} dashboard={dashboard} data={data} busy={busy} onClose={() => setDetailItem(null)} onAction={(path, payload) => act(() => request(path, payload))} />}
    {showSettings && data && <TrackerSettings data={data} busy={busy} onClose={() => { clearDelivery(""); setShowSettings(false); }} onSave={payload => act(() => request("/settings", payload), () => setShowSettings(false))} onRetry={key => act(() => request("/retry", { key, confirmedNotDelivered: true }))} />}
  </div>;
}
function ItemEditor({ item, dashboard, rules, busy, onClose, onSave }: { item: TrackerItem; dashboard: DashboardSnapshot; rules: Data["rules"]; busy: boolean; onClose: () => void; onSave: (i: TrackerItem) => Promise<unknown> }) {
  const [draft, setDraft] = useState(item), [month, setMonth] = useState(""), [slot, setSlot] = useState(""), [error, setError] = useState("");
  const set = (name: keyof TrackerItem, value: unknown) => setDraft(d => ({ ...d, [name]: value || undefined }));
  return <Modal title={item.revision ? "Edit receivable" : "Add receivable"} onClose={onClose}><form className="tracker-form" onSubmit={e => { e.preventDefault(); void onSave(draft).catch(e => setError(e.message)); }}>
    {error && <div className="inline-error" role="alert">{error}</div>}
    <div className="form-grid"><Field label="Client"><select required disabled={Boolean(item.invoiceId)} value={draft.providerId ?? ""} onChange={e => { const p = dashboard.providers.find(p => p.id === e.target.value); setDraft(d => ({ ...d, providerId: p?.id, payer: p?.name ?? "" })); }}><option value="">Choose client</option>{dashboard.providers.filter(p => p.type === "client").map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Receiving legal entity"><select required disabled={Boolean(item.invoiceId)} value={draft.entity ?? ""} onChange={e => set("entity", e.target.value)}><option value="">Confirm entity</option>{entities.map(e => <option value={e.id} key={e.id}>{e.legalName}</option>)}</select></Field>
    <Field label="Amount"><Input required type="number" min="0.01" step="0.01" disabled={Boolean(item.invoiceId)} value={draft.amount || ""} onChange={e => set("amount", Number(e.target.value))} /></Field><Field label="Original currency"><Input required maxLength={3} disabled={Boolean(item.invoiceId)} value={draft.currency} onChange={e => set("currency", e.target.value.toUpperCase())} /></Field>
    <Field label="Type"><select disabled={Boolean(item.invoiceId)} value={draft.kind} onChange={e => set("kind", e.target.value)}><option value="manual">Expected receivable</option><option value="tariq">Tariq / before invoice</option><option value="earnings">ACP + HCP earnings</option>{item.kind === "invoice" && <option value="invoice">Invoice</option>}{item.kind === "monthly" && <option value="monthly">Monthly invoice task</option>}</select></Field><Field label="Period"><Input type="month" value={draft.period ?? ""} onChange={e => set("period", e.target.value)} /></Field>
    <Field label="Stream / account name"><Input value={draft.stream ?? ""} onChange={e => set("stream", e.target.value)} /></Field><Field label="Category"><Input value={draft.category ?? ""} onChange={e => set("category", e.target.value)} placeholder="Leads or Clicks" /></Field>
    <Field label="Expected payment"><CalendarDatePicker ariaLabel="Expected payment date" value={draft.expectedDate ?? ""} onChange={day => { set("expectedDate", day); set("dateBasis", "Manual date"); set("dateConfidence", "confirmed"); }} /></Field><Field label="Reporting Monday"><CalendarDatePicker ariaLabel="Reporting Monday" value={draft.week} onChange={day => set("week", day)} /></Field>
    <Field label="Receiving bank account (optional)"><select value={draft.accountId ?? ""} onChange={e => set("accountId", e.target.value)}><option value="">Any account in the selected entity</option>{dashboard.accounts.filter(a => ["wise", "revolut", "slash", "mercury"].includes(a.source) && a.currency === draft.currency).map(a => <option value={a.id} key={a.id}>{a.name} · {a.currency}</option>)}</select></Field><Field label="Payment reference"><Input value={draft.reference ?? ""} onChange={e => set("reference", e.target.value)} /></Field></div>
    <details><summary>Use operating calendar</summary><div className="form-grid"><Field label="Receipt cycle month"><Input type="month" value={month} onChange={e => setMonth(e.target.value)} /></Field><Field label="Weekday slot"><select value={slot} onChange={e => setSlot(e.target.value)}><option value="">Use unique default</option>{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d, i) => <option value={i} key={d}>{d}</option>)}</select></Field></div><Button type="button" onClick={() => { const result = resolveTrackerDate({ payer: draft.payer, week: draft.week, cycleMonth: month || undefined, slot: slot ? Number(slot) : undefined, stream: draft.stream }, rules); if (!result.expectedDate) setError("Choose a concrete date; this calendar has an ambiguous slot or is only a historical hint."); else { setDraft(d => ({ ...d, ...result })); setError(""); } }}>Apply calendar date</Button></details>
    <label className="tracker-check"><input type="checkbox" checked={draft.payerSent} onChange={e => setDraft(d => ({ ...d, payerSent: e.target.checked }))} />Payer says payment was sent</label>
    {item.review && <div className="inline-error">{item.review}<label className="tracker-check"><input type="checkbox" checked={!draft.review} onChange={e => setDraft(d => ({ ...d, review: e.target.checked ? undefined : item.review }))} />I reviewed the correction and confirmed this balance</label></div>}
    <div className="modal-actions"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>Save receivable</Button></div>
  </form></Modal>;
}
function UploadReport({ busy, onClose, onUpload }: { busy: boolean; onClose: () => void; onUpload: (f: FormData) => Promise<unknown> }) {
  const [week, setWeek] = useState(trackerWeek(trackerClock().date)), [text, setText] = useState(""), [files, setFiles] = useState<File[]>([]), [summary, setSummary] = useState(""), [error, setError] = useState("");
  return <Modal title="Weekly update" onClose={onClose}><form className="tracker-form" onSubmit={e => { e.preventDefault(); const f = new FormData(); f.set("week", week); f.set("text", text); if (summary) f.set("summary", summary); files.forEach(file => f.append("files", file)); void onUpload(f).catch(e => setError(e.message)); }}>
    {error && <div className="inline-error" role="alert">{error}</div>}<div className="form-grid"><Field label="Reporting Monday · Beirut"><CalendarDatePicker ariaLabel="Reporting Monday" value={week} onChange={day => setWeek(day)} /></Field><Field label="Source summary total (optional)"><Input type="number" step="0.01" value={summary} onChange={e => setSummary(e.target.value)} /></Field></div>
    <Field label="Report text or CSV"><Textarea rows={9} value={text} onChange={e => setText(e.target.value)} placeholder="Paste the weekly report" /></Field><Field label="Screenshots, album or CSV"><Input type="file" multiple accept="image/png,image/jpeg,image/webp,.csv,.txt" onChange={e => setFiles(Array.from(e.target.files ?? []))} /></Field>
    <InfoPopover label="Weekly report recognition">Only green amount cells indicate source-paid lines. Source-paid is a report assertion and never independently settles an invoice. Review original currencies, dates and legal entities before saving. CSV columns include week, section, payer, amount, currency, reference, period, source, category, expected, paid, entity and stream.</InfoPopover><div className="modal-actions"><Button type="button" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || (!text.trim() && !files.length)}>{busy ? "Reading report…" : "Review report"}</Button></div>
  </form></Modal>;
}
function ReviewReport({ report, dashboard, busy, canEdit, onClose, onPreview, onSave }: { report: Report; dashboard: DashboardSnapshot; busy: boolean; canEdit: boolean; onClose: () => void; onPreview: (r: Report) => Promise<unknown>; onSave: (keys: string[]) => Promise<unknown> }) {
  const [draft, setDraft] = useState(report), [dirty, setDirty] = useState(false), [row, setRow] = useState<TrackerReportRow | null>(null), [error, setError] = useState("");
  useEffect(() => { setDraft(report); setDirty(false); }, [report]);
  const valid = report.rows.filter(r => !r.issue && !report.accepted.includes(r.key));
  return <Modal title={`Review weekly report · ${report.week}`} onClose={onClose}>
    {error && <div className="inline-error" role="alert">{error}</div>}<div className="tracker-report-summary"><span>Source open detail <strong>{report.detail.toLocaleString()}</strong></span><span>Summary <strong>{report.summary?.toLocaleString() ?? "Not supplied"}</strong></span><span>Unallocated gap <strong>{report.gap?.toLocaleString() ?? "—"}</strong></span></div>
    {report.issues.map(i => <div className="inline-error" key={i}>{i}</div>)}<p>{valid.length} validated rows ready · {report.accepted.length} already saved · {report.rows.filter(r => r.issue).length} need review</p>
    <div className="tracker-files">{report.files.map(f => <a key={f.storageId} href={`${root}/file?key=${encodeURIComponent(report.key)}&id=${encodeURIComponent(f.storageId)}`}>{f.name}</a>)}</div>
    <Table id="trackerImport" rows={draft.rows} columns={[{ key: "payer", label: "Payer", value: r => r.payer }, { key: "period", label: "Period", value: r => r.period }, { key: "source", label: "Source / category", value: r => `${r.source ?? r.section} ${r.category ?? ""}` }, { key: "reference", label: "Invoice", value: r => r.reference }, { key: "amount", label: "Source amount", value: r => r.amount }, { key: "currency", label: "Original currency", value: r => r.currency }, { key: "entity", label: "Entity", value: r => r.entity }, { key: "expected", label: "Expected", value: r => r.expected }, { key: "paid", label: "Source status", value: r => r.paid ? "Paid in report" : "Open in report" }, { key: "review", label: "Review", value: r => report.accepted.includes(r.key) ? "Saved" : r.issue ?? "Validated", render: r => <span>{report.accepted.includes(r.key) ? "Saved" : r.issue ? "Needs review" : "Validated"}<InfoPopover label={`Source details for ${r.payer}`}>{r.issue ?? "Current live data takes precedence"}<pre>{r.raw}</pre></InfoPopover></span> }]} actions={canEdit ? r => <Button disabled={report.accepted.includes(r.key)} onClick={() => setRow(r)}>Review row</Button> : undefined} />
    {row && <div className="tracker-row-editor"><h3>{row.payer} · source line {row.line ?? row.key.slice(-5)}</h3><div className="form-grid">
      <Field label="Known client"><select value={row.providerId ?? ""} onChange={e => setRow({ ...row, providerId: e.target.value || undefined })}><option value="">Choose client</option>{dashboard.providers.filter(p => p.type === "client").map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Entity"><select value={row.entity ?? ""} onChange={e => setRow({ ...row, entity: e.target.value || undefined })}><option value="">Confirm entity</option>{entities.map(e => <option key={e.id} value={e.id}>{e.legalName}</option>)}</select></Field>
      <Field label="Original currency"><Input value={row.currency ?? ""} onChange={e => setRow({ ...row, currency: e.target.value.toUpperCase() })} /></Field><Field label="Amount"><Input type="number" step="0.01" value={row.amount} onChange={e => setRow({ ...row, amount: Number(e.target.value) })} /></Field>
      <Field label="Period"><Input type="month" value={row.period ?? ""} onChange={e => setRow({ ...row, period: e.target.value })} /></Field><Field label="Expected date"><CalendarDatePicker ariaLabel="Expected payment date" value={row.expected ?? ""} onChange={day => setRow({ ...row, expected: day || undefined })} /></Field>
      <Field label="Source"><Input value={row.source ?? ""} onChange={e => setRow({ ...row, source: e.target.value })} /></Field><Field label="Category"><Input value={row.category ?? ""} onChange={e => setRow({ ...row, category: e.target.value })} /></Field>
      <Field label="Existing invoice"><select value={row.invoiceId ?? ""} onChange={e => setRow({ ...row, invoiceId: e.target.value || undefined })}><option value="">No linked invoice</option>{dashboard.invoices.filter(i => i.documentType === "sales_invoice").map(i => <option value={i.id} key={i.id}>{i.invoiceNumber} · {i.customerName} · {money(i.amount, i.currency)}</option>)}</select></Field>
      <Field label="Source line identity"><Input value={row.line ?? ""} onChange={e => setRow({ ...row, line: e.target.value || undefined })} /></Field></div>
      <label className="tracker-check"><input type="checkbox" checked={row.paid} onChange={e => setRow({ ...row, paid: e.target.checked })} />Amount is marked paid in the source</label>
      <Button onClick={() => { setDraft(d => ({ ...d, rows: d.rows.map(r => r.key === row.key ? { ...row, issue: undefined, confidence: "Administrator reviewed source" } : r) })); setRow(null); setDirty(true); }}>Source line reviewed</Button>
    </div>}
    <div className="modal-actions"><Button onClick={onClose}>Close</Button>{canEdit && <><Button disabled={busy || !dirty} onClick={() => void onPreview(draft).catch(e => setError(e.message))}>Recheck changes</Button><Button disabled={busy || dirty || !valid.length} onClick={() => void onSave(valid.map(r => r.key)).catch(e => setError(e.message))}>Save {valid.length} validated rows</Button></>}</div>
  </Modal>;
}
function ItemDetail({ item, dashboard, data, busy, onClose, onAction }: { item: TrackerItem; dashboard: DashboardSnapshot; data: Data; busy: boolean; onClose: () => void; onAction: (path: string, payload: unknown) => Promise<unknown> }) {
  const [detail, setDetail] = useState<Detail | null>(null), [candidates, setCandidates] = useState<Candidate[]>([]), [error, setError] = useState("");
  const [invoiceId, setInvoiceId] = useState(item.invoiceId ?? ""), [evidence, setEvidence] = useState(""), [amount, setAmount] = useState(""), [paidAt, setPaidAt] = useState(trackerClock().date), [candidate, setCandidate] = useState<Candidate | null>(null), [bankAmount, setBankAmount] = useState(""), [reason, setReason] = useState("");
  const current = data.items.find(i => i.key === item.key) ?? item;
  async function refresh() { const [d, c] = await Promise.all([request<Detail>(`/detail?key=${encodeURIComponent(item.key)}`), request<Candidate[]>(`/candidates?key=${encodeURIComponent(item.key)}`)]); setDetail(d); setCandidates(c); }
  useEffect(() => { void refresh().catch(e => setError(e.message)); }, [item.key]);
  async function action(path: string, payload: unknown) { try { setError(""); await onAction(path, payload); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Action failed"); } }
  const totals = trackerAmounts(current, data.receipts, dashboard.invoices, dashboard.paymentAllocations);
  return <Modal title={`${item.payer} · ${item.period ?? "Receipt details"}`} onClose={onClose}>
    {error && <div className="inline-error" role="alert">{error}</div>}<p>{totals.status} · {money(totals.outstanding, totals.currency)} outstanding · {money(totals.received, totals.currency)} received</p>
    {current.kind === "tariq" && data.canEdit && <Button disabled={busy || current.checkedDate === trackerClock().date} onClick={() => void action("/checked", { key: current.key })}>{current.checkedDate === trackerClock().date ? "Checked today" : "Checked today — ask Tariq"}</Button>}
    {current.invoiceId && <a href={`/?page=invoices&invoiceQuery=${encodeURIComponent(current.reference ?? "")}`}>Open linked invoice and payment review</a>}
    {current.kind === "monthly" && !current.sent && <a href="/?page=invoices">Create and send through Invoices</a>}
    {data.canEdit && !current.invoiceId && <details><summary>Link existing invoice</summary><div className="list-toolbar"><select aria-label="Invoice to link" value={invoiceId} onChange={e => setInvoiceId(e.target.value)}><option value="">Choose invoice</option>{dashboard.invoices.filter(i => i.documentType === "sales_invoice").map(i => <option value={i.id} key={i.id}>{i.invoiceNumber} · {i.customerName} · {money(i.amount, i.currency)}</option>)}</select><Button disabled={busy || !invoiceId} onClick={() => void action("/link", { key: current.key, invoiceId })}>Link invoice</Button></div></details>}
    {detail && <><h3>Source breakdown</h3><Table id="trackerSources" rows={detail.sources} columns={[{ key: "source", label: "Source", value: r => r.source ?? r.section }, { key: "period", label: "Period", value: r => r.period }, { key: "category", label: "Category", value: r => r.category }, { key: "amount", label: "Source amount", value: r => r.amount }, { key: "paid", label: "Source status", value: r => r.paid ? "Marked paid" : "Open" }, { key: "date", label: "Expected date", value: r => r.expected }]} />
    <h3>Receipt evidence</h3><Table id="trackerReceipts" rows={detail.receipts} columns={[{ key: "date", label: "Credited date", value: r => r.paidAt }, { key: "amount", label: "Amount", value: r => r.amount, render: r => money(r.amount, r.currency) }, { key: "currency", label: "Currency", value: r => r.currency }, { key: "bank", label: "Bank / account", value: r => `${r.bank} ${r.account}` }, { key: "state", label: "State", value: r => r.state }, { key: "evidence", label: "Evidence", value: r => r.evidence, render: r => <InfoPopover label="Receipt evidence">{r.evidence}<br />{r.transactionId ?? "Manual evidence"}<br />{r.reversalReason}</InfoPopover> }]} actions={data.canEdit ? r => r.state === "active" ? <Button disabled={busy || !reason.trim()} onClick={() => void action("/reverse", { key: r.key, reason })}>Reverse</Button> : null : undefined} />
    {data.canEdit && detail.receipts.some(r => r.state === "active") && <Field label="Reason required to correct / reverse a receipt"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>}
    </>}
    {data.canEdit && !current.invoiceId && current.kind !== "monthly" && totals.outstanding > 0 && <details><summary>Review bank candidates or record receipt evidence</summary><Table id="trackerCandidates" rows={candidates} columns={[{ key: "date", label: "Date", value: c => c.date }, { key: "payer", label: "Payer", value: c => c.payer }, { key: "amount", label: "Amount", value: c => c.amount }, { key: "currency", label: "Currency", value: c => c.currency }, { key: "bank", label: "Bank / account", value: c => `${c.bank} ${c.account}` }, { key: "reason", label: "Review", value: c => c.reason }]} actions={c => <div className="tracker-row-actions"><Button onClick={() => { setCandidate(c); setPaidAt(c.date); setAmount(String(Math.min(c.amount, totals.outstanding))); setBankAmount(String(c.amount)); }}>Select</Button><Button disabled={busy} onClick={() => void action("/reject", { key: current.key, transactionId: c.id, reason: reason || "Administrator rejected suggested receipt" })}>Reject</Button></div>} />
      <form className="tracker-form" onSubmit={e => { e.preventDefault(); const receipt: TrackerReceipt = { key: crypto.randomUUID(), itemKey: current.key, transactionId: candidate?.id, amount: Number(amount), currency: current.currency, bankAmount: candidate ? Number(bankAmount) : Number(amount), bankCurrency: candidate?.currency ?? current.currency, paidAt, bank: candidate?.bank ?? "Manual evidence", account: candidate?.account ?? "Manually confirmed", evidence, actor: "", state: "active", createdAt: new Date().toISOString() }; void action("/receipt", { receipt }).then(() => { setCandidate(null); setAmount(""); setEvidence(""); }); }}>
        {candidate && <p>Selected bank receipt: {candidate.payer} · {candidate.date} · {money(candidate.amount, candidate.currency)} <Button type="button" onClick={() => setCandidate(null)}>Clear</Button></p>}
        <div className="form-grid"><Field label={`Amount received · ${current.currency}`}><Input required type="number" step="0.01" min="0.01" max={totals.outstanding} value={amount} onChange={e => setAmount(e.target.value)} /></Field><Field label="Actual credited date"><CalendarDatePicker ariaLabel="Date received" value={paidAt} disabled={Boolean(candidate)} onChange={day => setPaidAt(day)} /></Field>{candidate && <Field label={`Cash allocated from bank · ${candidate.currency}`}><Input required type="number" step="0.01" min="0.01" max={candidate.amount} value={bankAmount} onChange={e => setBankAmount(e.target.value)} /></Field>}</div>
        <Field label="Receipt evidence / allocation explanation"><Textarea required maxLength={2000} value={evidence} onChange={e => setEvidence(e.target.value)} /></Field><Button disabled={busy || !evidence.trim() || Number(amount) <= 0} type="submit">Confirm receipt allocation</Button>
      </form></details>}
    {detail && <details><summary>History</summary><Table id="trackerAudit" rows={detail.audit} columns={[{ key: "date", label: "Date", value: a => a.createdAt }, { key: "actor", label: "By", value: a => a.actor }, { key: "action", label: "Action", value: a => a.action }, { key: "detail", label: "Details", value: a => a.detail, render: a => <InfoPopover label="History details"><pre>{a.detail}</pre></InfoPopover> }]} /></details>}
  </Modal>;
}
function TrackerSettings({ data, busy, onClose, onSave, onRetry }: { data: Data; busy: boolean; onClose: () => void; onSave: (payload: unknown) => Promise<unknown>; onRetry: (key: string) => Promise<unknown> }) {
  const [target] = useUrlState("trackerDelivery", "");
  const [recipients, setRecipients] = useState(data.recipients), [time, setTime] = useState(data.reminderTime), [rules, setRules] = useState(data.rules), [confirmed, setConfirmed] = useState(false), [error, setError] = useState("");
  return <Modal title="Receivables settings" onClose={onClose}><form className="tracker-form" onSubmit={e => { e.preventDefault(); void onSave({ recipients: recipients.filter(Boolean), reminderTime: time, rules }).catch(e => setError(e.message)); }}>
    {error && <div className="inline-error" role="alert">{error}</div>}<h3>Private finance notifications</h3><div className="form-grid">{[0, 1, 2].map(index => <Field key={index} label={`Finance recipient ${index + 1}`}><select value={recipients[index] ?? ""} onChange={e => setRecipients(r => { const next = [...r]; next[index] = e.target.value; return next; })}><option value="">Choose authorized private chat</option>{data.eligibleUsers.map(u => <option value={u} key={u}>{u}</option>)}</select></Field>)}<Field label="Reminder time · Asia/Beirut"><Input required type="time" value={time} onChange={e => setTime(e.target.value)} /></Field></div><Button type="button" onClick={() => setRecipients([])}>Turn notifications off</Button>
    <details><summary>Editable operating calendar</summary>{rules.map((rule, index) => <fieldset className="tracker-rule" key={index}><legend>{rule.payer}</legend><div className="form-grid"><Field label="Timing label"><Input value={rule.label} onChange={e => setRules(r => r.map((v, i) => i === index ? { ...v, label: e.target.value } : v))} /></Field><Field label="Rule type"><select value={rule.kind} onChange={e => setRules(r => r.map((v, i) => i === index ? { ...v, kind: e.target.value as typeof v.kind, slots: [], approved: false } : v))}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="hint">Historical hint / window</option></select></Field><Field label={rule.kind === "weekly" ? "Weekday slots (0=Mon … 6=Sun)" : "Month days (1–31)"}><Input disabled={rule.kind === "hint"} value={rule.slots.join(",")} onChange={e => setRules(r => r.map((v, i) => i === index ? { ...v, slots: e.target.value ? e.target.value.split(",").map(Number) : [] } : v))} /></Field><Field label="Stream override (optional)"><Input value={rule.stream ?? ""} onChange={e => setRules(r => r.map((v, i) => i === index ? { ...v, stream: e.target.value || undefined } : v))} /></Field></div><label className="tracker-check"><input type="checkbox" disabled={rule.kind === "hint"} checked={rule.approved} onChange={e => setRules(r => r.map((v, i) => i === index ? { ...v, approved: e.target.checked } : v))} />Approved schedule</label></fieldset>)}<Button type="button" onClick={() => setRules(defaultTrackerRules)}>Restore documented defaults</Button></details>
    <div className="modal-actions"><Button type="button" onClick={onClose}>Close</Button><Button type="submit" disabled={busy || (new Set(recipients.filter(Boolean)).size !== recipients.filter(Boolean).length)}>Save settings</Button></div>
    </form><details open={!!target}><summary>Notification delivery history</summary><label className="tracker-check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />I checked the private chat and the message was not delivered</label><Table id="trackerDeliveries" rows={target ? data.deliveries.filter(d => d.key === target) : data.deliveries} columns={[{ key: "date", label: "Created", value: d => d.createdAt }, { key: "recipient", label: "Recipient", value: d => d.recipient }, { key: "event", label: "Message", value: d => d.text, render: d => <InfoPopover label="Notification text">{d.text}</InfoPopover> }, { key: "state", label: "Delivery", value: d => d.state }, { key: "attempts", label: "Attempts", value: d => d.attempts }, { key: "error", label: "Issue", value: d => d.error }]} actions={d => ["uncertain", "disabled"].includes(d.state) ? <Button disabled={!confirmed || busy} onClick={() => void onRetry(d.key).catch(e => setError(e.message))}>Retry</Button> : null} /></details>
  </Modal>;
}

function Receipt({item,remaining,close,save}:{item:TrackerItem,remaining:number,close:()=>void,save:(receipt:TrackerReceipt)=>Promise<void>}){
 const [amount,set]=useState(remaining),[bank,pick]=useState(""),[paidAt,date]=useState(trackerClock().date),[ref,change]=useState("");
 const [key]=useState(()=>crypto.randomUUID());
 return <QuickModal title={"Received · "+item.payer} close={close} label="Record receipt" disabled={!(amount>0)||amount>remaining||!bank} save={()=>save({key,itemKey:item.key,amount,currency:item.currency,bankAmount:amount,bankCurrency:item.currency,paidAt,bank,account:bank,actor:"",state:"active",createdAt:new Date().toISOString(),evidence:"Manual confirmation · "+bank+" · "+paidAt+" "+ref})}>
 <QuickField label="Received into" value={bank} set={pick} placeholder="Bank or wallet"/>
 <QuickField type="number" label={"Amount · "+item.currency} value={amount} set={v=>set(num(v))}/>
 <Day label="Received on" value={paidAt} max={trackerClock().date} onChange={date}/>
 <QuickField label="Reference" value={ref} required={false} set={change}/>
 <b>Remaining {money(remaining-amount,item.currency)}</b></QuickModal>
}
