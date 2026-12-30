import {Grid as WeekGrid,useOptionalBook,Modal as QuickModal,Field as QuickField,Day,num,Tabs as QuickTabs} from "../operations/Book";
import {usePaidRequests} from "../operations/OpenBalance";
import {fundingClose} from "../../../shared/fundingClose";
import {beirutDay,entries,monday,advance} from "../../../shared/financeClose";
import { Collections } from "@/features/receivables/Collections";
import { ReceivablesTracker } from "@/features/receivables/ReceivablesTracker";
import { PaymentForecast } from "@/features/income/PaymentForecast";
import { ClientPaymentHistory } from "@/features/income/ClientPaymentHistory";
import { providerCashFlowLines } from "../../../shared/providerCashFlow";
import type { MediaFundingApiResponse } from "../../../shared/mediaFunding";
import { openItemDeletionBlockReason } from "../../../shared/manualReceivables";
import { Checkbox } from "@/components/ui/checkbox";
import { documentTransactionLink } from "../../../shared/financialDocuments";
import {
  Download,
  Edit3,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  TrendingUp,
  WalletCards,
  X
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { Textarea } from "@/components/ui/textarea";
import { evaluateCashFlowAmount, type CashFlowSectionKey } from "../../../shared/cashFlow";
import { CalendarDatePicker } from "@/components/ui/calendar-period-picker";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { compareTableValues, SortableTableHead, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { ResponsiveToolbarGroup, ToolbarSearchField } from "@/components/ui/filter-toolbar";
import { InvoiceEditorDialog } from "@/features/income/IncomeViews";
import { downloadInvoicePdfFile } from "@/lib/invoice-download";
import { useUrlState } from "@/lib/url-state";
import { cashFlowCashAccountGroups, cashFlowSnapshotTotals as snapshotTotals, cashFlowUsdTotal as usdTotal } from "../../../shared/cashFlowReport";
import { convertCurrencyTotalsToUsd, sumCurrencyTotals } from "../../../shared/currencyTotals";
import { downloadCashFlowPng } from "./exportCashFlowPng";
import { SharePartnerUpdate } from "../partner-updates/SharePartnerUpdate";
import { financeOperatingDate } from "../../../shared/operatingDate";
import { invoiceOutstanding, isLiquidAccountBalance } from "../../../shared/income";
import type {
  CashFlowLine,
  CashFlowSnapshot,
  CreateInvoicePayload,
  CreateManualReceivablePayload,
  DashboardSnapshot,
  FxRate,
  Invoice,
  LedgerItem,
  SaveCashFlowSnapshotPayload,
  UpdateInvoicePayload
} from "../../../shared/types";

type CashFlowLineSortKey = "amount" | "currency" | "included" | "name" | "notes" | "dueDate";
type OpenReceivableSortKey = "expectedDate" | "amount" | "dueDate" | "name" | "source" | "status" | "currency" | "notes";

const apiBase = import.meta.env.VITE_API_BASE || "/api";

const sectionDefinitions: Array<{ key: CashFlowSectionKey; label: string }> = [
  { key: "cashAccounts", label: "Cash in accounts" },
  { key: "receivables", label: "Receivables" },
  { key: "openBalances", label: "Open balances" },
  { key: "payables", label: "Payables" },
  { key: "investments", label: "Investments" }
];

function money(value: number, currency = "USD"): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(value);
}

function invalidCashFlowLine(item: CashFlowLine): boolean {
  if (!Number.isFinite(item.amount)) return true;
  if (item.formula === undefined) return false;
  try { evaluateCashFlowAmount(item.formula); return false; } catch { return true; }
}

function shortMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1
  }).format(value);
}

function dateLabel(value?: string): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
}

function line(id: string, name: string, amount: number, currency: string, notes?: string, dueDate?: string): CashFlowLine {
  return { id, name, amount: Number(amount.toFixed(2)), currency: currency.toUpperCase(), notes, dueDate };
}

function invoiceCashFlowLine(invoice: Invoice, dashboard: DashboardSnapshot): CashFlowLine | null {
  if (invoice.documentType !== "sales_invoice" || (invoice.status === "paid"||invoice.status==="draft")) return null;
  const outstanding = invoiceOutstanding(invoice, dashboard.paymentAllocations);
  if (outstanding <= 0) return null;
  const provider = invoice.providerId
    ? dashboard.providers.find((item) => item.id === invoice.providerId)
    : undefined;
  return line(
    `cash-flow-invoice-${invoice.id}`,
    provider?.name ?? invoice.customerName,
    outstanding,
    invoice.currency,
    invoice.invoiceNumber,
    invoice.dueDate
  );
}

function liveCashFlowDraft(dashboard: DashboardSnapshot, funding: MediaFundingApiResponse | null): SaveCashFlowSnapshotPayload {
  const groupedInvoiceReceivables = new Map<string, CashFlowLine & { invoiceCount: number }>();
  for (const invoice of dashboard.invoices) {
    const invoiceLine = invoiceCashFlowLine(invoice, dashboard);
    if (!invoiceLine) continue;
    const providerKey = invoice.providerId ?? invoiceLine.name.trim().toLowerCase();
    const key = `${providerKey}:${invoiceLine.currency}`;
    const existing = groupedInvoiceReceivables.get(key);
    groupedInvoiceReceivables.set(key, existing
      ? {
          ...existing,
          amount: Number((existing.amount + invoiceLine.amount).toFixed(2)),
          dueDate: [existing.dueDate, invoiceLine.dueDate].filter((value): value is string => Boolean(value)).sort()[0],
          invoiceCount: existing.invoiceCount + 1
        }
      : {
          ...invoiceLine,
          id: `cash-flow-invoices-${key}`.slice(0, 200),
          invoiceCount: 1
        });
  }
  const invoiceReceivables = [...groupedInvoiceReceivables.values()].map(({ invoiceCount, ...item }) => ({
    ...item,
    notes: invoiceCount === 1 ? item.notes : `${invoiceCount} unpaid invoices`
  }));
  const manualReceivables = dashboard.receivables
    .filter((item) => item.source === "manual")
    .map((item) => line(`cash-flow-manual-${item.id}`, item.name, item.balance, item.currency, item.notes, item.dueDate));
  const cashAccounts = [
    ...dashboard.accounts
      .filter(isLiquidAccountBalance)
      .map((item) => line(item.revolutEntity ? `cash-flow-account-revolut:${item.revolutEntity}:${item.id}` : `cash-flow-account-${item.id}`, item.name, item.balance, item.currency)),
    ...dashboard.holdings
      .filter((item) => item.kind === "cash")
      .map((item) => line(`cash-flow-holding-${item.id}`, item.name, item.balance, item.asset, item.notes))
  ];
  return {
    asOfDate: financeOperatingDate(),
    cashAccounts,
    receivables: [...invoiceReceivables, ...manualReceivables],
    openBalances: providerCashFlowLines(funding),
    payables: dashboard.payables.map((item) => line(`cash-flow-payable-${item.id}`, item.supplier, item.balance, item.currency, item.category)),
    investments: [
      ...dashboard.investments.map((item) => line(item.id, item.name, item.balance, item.currency, item.notes)),
      ...dashboard.holdings
        .filter((item) => item.kind !== "cash")
        .map((item) => line(`cash-flow-investment-${item.id}`, item.name, item.balance, item.asset, item.notes))
    ]
  };
}

function snapshotPayload(snapshot: CashFlowSnapshot): SaveCashFlowSnapshotPayload {
  return {
    id: snapshot.id,
    asOfDate: snapshot.asOfDate,
    cashAccounts: snapshot.cashAccounts,
    receivables: snapshot.receivables,
    openBalances: snapshot.openBalances,
    payables: snapshot.payables,
    investments: snapshot.investments,
    cashGrowthPercent: snapshot.cashGrowthPercent,
    spendGrowthPercent: snapshot.spendGrowthPercent,
    notes: snapshot.notes,
    profitGrowthPercent: snapshot.profitGrowthPercent
  };
}

function EditableCashFlowSection({
  sectionKey,
  title,
  lines,
  rates,
  saving,
  onSave,
  onLive,
  onChange
}: {
  sectionKey: CashFlowSectionKey;
  title: string;
  lines: CashFlowLine[];
  rates: FxRate[];
  saving: boolean;
  onSave: () => void;
  onLive: () => void;
  onChange: (lines: CashFlowLine[]) => void;
}) {
  const [editing,edit]=useState(false);
  const [cashView, setCashView] = useUrlState("cashFlowCashView", "accounts", { allowedValues: ["accounts", "details"] });
  const [cashGroup, setCashGroup] = useUrlState("cashFlowCashGroup", "");
  const showAccounts = sectionKey === "cashAccounts" && cashView === "accounts";
  const selectedGroup = sectionKey === "cashAccounts" && cashGroup ? cashFlowCashAccountGroups(lines).find(group => group.key === cashGroup) : undefined;
  const [sortKey, setSortKey] = useUrlState<CashFlowLineSortKey>(`cashFlow${sectionKey}Sort`, "name", {
    allowedValues: ["amount", "currency", "included", "name", "notes", "dueDate"]
  });
  const [sortDirection, setSortDirection] = useUrlState<TableSortDirection>(`cashFlow${sectionKey}Order`, "asc", {
    allowedValues: ["asc", "desc"]
  });
  const [query, setQuery] = useUrlState(`cashFlow${sectionKey}Query`, "");
  const sortValue = (item: CashFlowLine) => sortKey === "included" ? !item.excludedFromTotals : item[sortKey];
  const visibleLines = (selectedGroup?.lines ?? lines).filter(item => `${item.name} ${item.notes ?? ""} ${item.currency}`.toLowerCase().includes(query.trim().toLowerCase())).sort((left, right) =>
    compareTableValues(sortValue(left), sortValue(right), sortDirection) || left.id.localeCompare(right.id)
  );

  function requestSort(next: CashFlowLineSortKey) {
    if (next === sortKey) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortKey(next);
      setSortDirection(next === "amount" ? "desc" : "asc");
    }
  }

  function update(id: string, patch: Partial<CashFlowLine>) {
    onChange(lines.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  return (
    <section className="panel cash-flow-editor-section">
      <div className="panel-header compact-panel-header">
        <div><h3>{title}</h3><span>{lines.some(invalidCashFlowLine) ? "—" : money(usdTotal(lines, rates))}</span></div>
        <div className="row-actions">
          <ResponsiveToolbarGroup label={`${title} actions`} compactBelow={620}>
            {sectionKey === "cashAccounts" && <Button type="button" className="icon-text-button" onClick={() => { setCashView(showAccounts ? "details" : "accounts"); setCashGroup(""); }}>{showAccounts ? "Balance details" : "Account totals"}</Button>}
            <Button className="icon-text-button" type="button" disabled={saving} onClick={onLive}><RefreshCw size={14} /> Live values</Button>

          </ResponsiveToolbarGroup>
        <Button
          className="icon-text-button"
          type="button"
          onClick={() => { edit(true);onChange([...lines, line(`cash-flow-line-${crypto.randomUUID()}`, selectedGroup?.name ?? "", 0, "USD")]); if (sectionKey === "cashAccounts") setCashView("details"); }}
        >
          <Plus size={14} /> Add row
        </Button>
        </div>
      </div>
      {sectionKey === "openBalances" && <div className="list-toolbar"><ToolbarSearchField ariaLabel="Search open balances" placeholder="Search balances" value={query} onChange={setQuery} /></div>}
      {!showAccounts&&<Button className="icon-text-button" onClick={()=>edit(!editing)}>{editing?"Done":"Edit rows"}</Button>}
      {showAccounts ? <CashAccountSummary lines={lines} rates={rates} onEdit={(key) => { setCashGroup(key); setCashView("details"); }} onAdd={(name) => { onChange([...lines, line(`cash-flow-line-${crypto.randomUUID()}`, name, 0, "USD")]); setCashGroup(name.toLowerCase()); setCashView("details"); }} /> : <div className="table-wrap">
        <table className="data-table cash-flow-entry-table">
          <thead><tr>
            <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="name">Name</SortableTableHead>
            <SortableTableHead activeSortKey={sortKey} className="amount" direction={sortDirection} onSort={requestSort} sortKey="amount" description="Enter an amount or arithmetic such as =1000+250-50. The result updates immediately; formulas are saved with the snapshot.">Amount / formula</SortableTableHead>
            <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="currency">Currency</SortableTableHead>
            <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="included">Included</SortableTableHead>
            <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="dueDate">Due</SortableTableHead>
            <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="notes">Notes</SortableTableHead>
            <th scope="col">Actions</th>
          </tr></thead>
          <tbody>
            {visibleLines.length > 0 ? visibleLines.map((item) => (
              <tr key={item.id}>
                {!editing?<><td>{item.name}</td><td className="amount">{invalidCashFlowLine(item)?"Pending":item.amount.toLocaleString("en-US",{minimumFractionDigits:2})}</td><td>{item.currency}</td><td>{item.excludedFromTotals?"No":"Yes"}</td><td>{item.dueDate||"—"}</td><td>{item.notes}</td><td><Button onClick={()=>edit(true)} aria-label={"Edit "+item.name}><Edit3 size={14}/></Button></td></>:<>
                <td><Input aria-label={`${title} name`} value={item.name} onChange={(event) => update(item.id, { name: event.target.value })} /></td>
                <td className="amount"><CashFlowAmountInput item={item} title={title} onChange={(patch) => update(item.id, patch)} /></td>
                <td><Input aria-label={`${item.name || title} currency`} maxLength={12} value={item.currency} onChange={(event) => update(item.id, { currency: event.target.value.toUpperCase() })} /></td>
                <td><input aria-label={`Include ${item.name || "row"} in totals`} checked={!item.excludedFromTotals} className="cash-flow-include-checkbox" type="checkbox" onChange={(event) => update(item.id, { excludedFromTotals: event.target.checked ? undefined : true })} /></td>
                <td><CalendarDatePicker ariaLabel={(item.name||title)+" due date"} value={item.dueDate??""} onChange={v=>update(item.id,{dueDate:v||undefined})}/></td>
                <td><Input aria-label={`${item.name || title} notes`} maxLength={256} value={item.notes ?? ""} onChange={(event) => update(item.id, { notes: event.target.value || undefined })} /></td>
                <td><Button className="icon-button destructive-icon-button" type="button" aria-label={`Remove ${item.name || "row"}`} onClick={() => onChange(lines.filter((lineItem) => lineItem.id !== item.id))}><Trash2 size={14} /></Button></td></>}
              </tr>
            )) : <tr><td colSpan={7}>No rows</td></tr>}
          </tbody>
        </table>
      </div>}
    </section>
  );
}

function CashAccountSummary({ lines, rates, onEdit, onAdd }: {
  lines: CashFlowLine[];
  rates: FxRate[];
  onEdit: (key: string) => void;
  onAdd: (name: string) => void;
}) {
  type SortKey = "report" | "name" | "amount";
  const [sortKey, setSortKey] = useUrlState<SortKey>("cashFlowAccountSort", "report", { allowedValues: ["report", "name", "amount"] });
  const [direction, setDirection] = useUrlState<TableSortDirection>("cashFlowAccountOrder", "asc", { allowedValues: ["asc", "desc"] });
  const groups = cashFlowCashAccountGroups(lines, true).map(group => {
    const included = group.lines.filter(item => !item.excludedFromTotals);
    const invalid = included.some(invalidCashFlowLine) || included.some(item => !item.currency.trim());
    const usd = invalid ? null : convertCurrencyTotalsToUsd(sumCurrencyTotals(included, item => item.amount), rates);
    const missing = invalid ? [] : convertCurrencyTotalsToUsd(sumCurrencyTotals(included, item => Math.abs(item.amount)), rates).excludedCurrencies;
    return { ...group, amount: group.lines.length && !invalid && !missing.length ? usd?.totalUsd : undefined, missing, invalid };
  });
  if (sortKey !== "report") groups.sort((a, b) => compareTableValues(a[sortKey], b[sortKey], direction) || a.key.localeCompare(b.key));
  function requestSort(key: SortKey) {
    if (key === sortKey) setDirection(current => current === "asc" ? "desc" : "asc");
    else { setSortKey(key); setDirection("asc"); }
  }
  return <>
    <div className="cash-flow-account-order"><Button type="button" variant="ghost" aria-pressed={sortKey === "report"} onClick={() => { setSortKey("report"); setDirection("asc"); }}>Report order{sortKey === "report" ? " ✓" : ""}</Button></div>
    <div className="table-wrap"><table className="data-table cash-flow-account-summary" aria-label="Cash account totals">
      <thead><tr>
        <SortableTableHead activeSortKey={sortKey} direction={direction} onSort={requestSort} sortKey="name">Account</SortableTableHead>
        <SortableTableHead activeSortKey={sortKey} direction={direction} onSort={requestSort} sortKey="amount" className="amount" description="Included balances converted to USD. Open balance details to edit individual currencies, formulas, and exclusions.">Balance (USD)</SortableTableHead>
        <th scope="col">Actions</th>
      </tr></thead>
      <tbody>{groups.map(group => <tr key={group.key}>
        <td>{group.name}</td>
        <td className="amount">{money(group.amount ?? NaN)}{group.missing.length > 0 && <span className="inline-error">Missing rate: {group.missing.join(", ")}</span>}{group.invalid && <span className="inline-error">Check balance details</span>}{!group.lines.length && <InfoPopover label={`${group.name} balance`}>{group.key === "mercury" ? "No Mercury balance loaded. Sync the bank or add a manual balance." : "No balance recorded. Add a balance to include this account in the snapshot."}</InfoPopover>}</td>
        <td><Button type="button" className="icon-text-button" aria-label={group.lines.length ? `Edit ${group.name} balances` : `Add ${group.name} balance`} onClick={() => group.lines.length ? onEdit(group.key) : onAdd(group.name)}>{group.lines.length ? <Edit3 size={14} /> : <Plus size={14} />}{group.lines.length ? "Edit" : "Add balance"}</Button></td>
      </tr>)}</tbody>
    </table></div>
  </>;
}

function CashFlowAmountInput({ item, title, onChange }: { item: CashFlowLine; title: string; onChange: (patch: Partial<CashFlowLine>) => void }) {
  const [input, setInput] = useState(item.formula ?? String(item.amount));
  useEffect(() => { setInput(item.formula ?? String(item.amount)); }, [item.formula, item.amount]);
  let error: string | null = null;
  try { evaluateCashFlowAmount(input); } catch (caught) { error = caught instanceof Error ? caught.message : "Invalid formula"; }
  return <><Input aria-label={`${item.name || title} amount`} aria-invalid={Boolean(error)} maxLength={257} value={input} onChange={event => {
    const value = event.target.value;
    setInput(value);
    try {
      onChange({ amount: evaluateCashFlowAmount(value), formula: value.trim().startsWith("=") ? value.trim() : undefined });
    } catch {
      onChange({ formula: value });
    }
  }} />{error ? <small className="inline-error" role="alert">{error}</small> : item.formula ? <small>{money(item.amount, item.currency)}</small> : null}</>;
}

function TrendChart({ snapshots, rates }: { snapshots: CashFlowSnapshot[]; rates: FxRate[] }) {
  const rows = [...snapshots].sort((left, right) => left.asOfDate.localeCompare(right.asOfDate)).slice(-12);
  if (rows.length < 2) return <div className="cash-flow-chart-empty">Save two dated snapshots to show trends.</div>;
  const width = 760;
  const height = 280;
  const padding = { top: 22, right: 20, bottom: 42, left: 64 };
  const series = [
    { key: "cash" as const, label: "Cash", color: "#0ea5e9" },
    { key: "receivables" as const, label: "Receivables", color: "#8b5cf6" },
    { key: "payables" as const, label: "Payables", color: "#ef4444" },
    { key: "assets" as const, label: "Assets", color: "#16a34a" }
  ];
  const values = rows.map((row) => ({ date: row.asOfDate, ...snapshotTotals(row, rates) }));
  const maximum = Math.max(1, ...values.flatMap((row) => series.map((item) => row[item.key])));
  const x = (index: number) => padding.left + index * ((width - padding.left - padding.right) / (values.length - 1));
  const y = (value: number) => height - padding.bottom - (value / maximum) * (height - padding.top - padding.bottom);
  return (
    <svg className="cash-flow-chart" role="img" aria-label="Cash flow position trend" viewBox={`0 0 ${width} ${height}`}>
      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
        const value = maximum * ratio;
        return <g key={ratio}><line x1={padding.left} x2={width - padding.right} y1={y(value)} y2={y(value)} className="cash-flow-chart-axis-grid" /><text x={padding.left - 10} y={y(value) + 4} textAnchor="end">{shortMoney(value)}</text></g>;
      })}
      {series.map((item) => (
        <polyline key={item.key} fill="none" stroke={item.color} strokeWidth="3" points={values.map((row, index) => `${x(index)},${y(row[item.key])}`).join(" ")} />
      ))}
      {values.map((row, index) => <text key={row.date} x={x(index)} y={height - 14} textAnchor="middle">{row.date.slice(5)}</text>)}
      {series.map((item, index) => <g key={item.key} transform={`translate(${padding.left + index * 130},8)`}><rect width="12" height="12" rx="3" fill={item.color} /><text x="18" y="11">{item.label}</text></g>)}
    </svg>
  );
}

function CompositionChart({ snapshot, rates }: { snapshot: Pick<CashFlowSnapshot, CashFlowSectionKey>; rates: FxRate[] }) {
  const totals = snapshotTotals(snapshot, rates);
  const rows = [
    { label: "Cash", value: totals.cash, color: "#0ea5e9" },
    { label: "Receivables", value: totals.receivables, color: "#8b5cf6" },
    { label: "Open balances", value: totals.openBalances, color: "#f59e0b" },
    { label: "Payables", value: totals.payables, color: "#ef4444" },
    { label: "Investments", value: totals.investments, color: "#16a34a" }
  ];
  const maximum = Math.max(1, ...rows.map((row) => Math.abs(row.value)));
  return <div className="cash-flow-composition" role="img" aria-label="Current cash flow composition">{rows.map((row) => <div key={row.label}><span>{row.label}</span><div><i style={{ background: row.color, width: `${Math.max(2, Math.abs(row.value) / maximum * 100)}%` }} /></div><strong>{money(row.value)}</strong></div>)}</div>;
}

export function CashFlowPositionView({
  dashboard,
  canShareUpdates,
  onSave
}: {
  dashboard: DashboardSnapshot;
  canShareUpdates: boolean;
  onSave: (payload: SaveCashFlowSnapshotPayload) => Promise<CashFlowSnapshot>;
}) {
  const [funding, setFunding] = useState<MediaFundingApiResponse | null>(null);
  const [fundingLoading, setFundingLoading] = useState(true);
  const [fundingError, setFundingError] = useState<string | null>(null);
  async function loadFunding(signal?: AbortSignal) {
    setFundingLoading(true);
    try {
      const response = await fetch(`${apiBase}/media-funding`, { signal });
      if (!response.ok) throw new Error("Provider balances could not be loaded. Retry live values.");
      const next = await response.json() as MediaFundingApiResponse;
      setFunding(next);
      setFundingError(null);
      return next;
    } catch (error) {
      if (!signal?.aborted) setFundingError(error instanceof Error ? error.message : "Provider balances unavailable");
    } finally {
      if (!signal?.aborted) setFundingLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void loadFunding(controller.signal);
    return () => controller.abort();
  }, [dashboard.asOf]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useUrlState("cashFlowSnapshot", "live");
  const [draft, setDraft] = useState<SaveCashFlowSnapshotPayload>(() => {
    const selected = dashboard.cashFlowSnapshots.find((item) => item.id === selectedSnapshotId);
    return selected ? snapshotPayload(selected) : liveCashFlowDraft(dashboard, funding);
  });
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const selectedSnapshot = dashboard.cashFlowSnapshots.find((item) => item.id === selectedSnapshotId);

  const loadedSnapshotId = useRef(selectedSnapshotId);
  const dirtySections = useRef(new Set<CashFlowSectionKey>());
  useEffect(() => {
    if (loadedSnapshotId.current !== selectedSnapshotId) {
      loadedSnapshotId.current = selectedSnapshotId;
      dirtySections.current.clear();
      setDraft(selectedSnapshot ? snapshotPayload(selectedSnapshot) : liveCashFlowDraft(dashboard, funding));
    } else if (selectedSnapshotId === "live") {
      const live = liveCashFlowDraft(dashboard, funding);
      setDraft(current => ({ ...current, ...Object.fromEntries(sectionDefinitions
        .filter(section => !dirtySections.current.has(section.key))
        .map(section => [section.key, live[section.key]])) }));
    }
  }, [selectedSnapshotId, dashboard, funding]);

  const preview: CashFlowSnapshot = {
    ...draft,
    id: draft.id ?? "preview",
    createdAt: selectedSnapshot?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  const ledger=useOptionalBook(),{requests,error:paymentError,retry:retryPayments}=usePaidRequests(ledger?.admin===true);
  const [weekly,stage]=useState(false);
  const thisMonday=monday(beirutDay());
  const bankReport=entries(ledger?.rows??[],"treasury").find(t=>t.date===thisMonday);
  const weeklyLines=["Cognitive","Wagner"].map(team=>({team,total:requests&&ledger?.ready?fundingClose(ledger.rows,requests,team,advance(thisMonday,-1)).total:null}));
  const sourceLedger=bankReport?.ledger;
  const [reviewedCapture,confirmCapture]=useState("");
  const [confirmedBills, confirmBills] = useState("");
  const billKey = JSON.stringify([thisMonday, bankReport?.at, draft.payables]);
  const suppliers = [
    {label:"Google", name:/\bgoogle(?: ads)?\b/i},
    {label:"P2W", name:/\b(?:p2w|point\s*(?:2|to)\s*web)\b/i},
    {label:"TikTok", name:/\btik\s*tok\b/i},
  ];
  const capturedClock=bankReport?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Beirut",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(bankReport.at)):"";
  const delayed=weekly && !!bankReport && capturedClock!=="07:00" && reviewedCapture!==bankReport.at;
  const missingFx=[...new Set([...(sourceLedger?.receivables??[]),...(sourceLedger?.payables??[])].map(l=>l.currency).filter(c=>c!=="USD"&&!bankReport?.quotes.some(q=>q.asset===c&&q.rate>0)))];
  const savedMonday=dashboard.cashFlowSnapshots.find(s=>s.asOfDate===thisMonday);
  const initialDraft=useRef(selectedSnapshotId==="live");
  function beginWeek(automatic=false){
   if(!bankReport||!ledger?.ready)return;
   if(dashboard.cashFlowSnapshots.some(s=>s.asOfDate===thisMonday)){setSaveError("That week is already saved. Select the dated snapshot.");return}
   if(!automatic&&!confirm("Start a draft with the Monday bank report? Unsaved edits will be discarded."))return;
   const base=liveCashFlowDraft(dashboard,null);
   if(!bankReport.ledger){setSaveError("Receivable and payable cut-off missing. Review historical balances before creating a snapshot.");return}
   if(missingFx.length){setSaveError("Missing Monday FX · "+missingFx.join(", "));return}
   const lockUsd=(l:CashFlowLine)=>{
     if(l.currency==="USD")return l;
     const quote=bankReport.quotes.find(q=>q.asset===l.currency)!;
     return line(l.id,l.name,l.amount*quote.rate,"USD",`${l.currency} ${l.amount} × ${quote.rate} · ${quote.at} · ${l.notes??""}`,l.dueDate)
   };
   base.receivables=bankReport.ledger.receivables.map(l=>({...l,dueDate:l.dueDate||undefined})).map(lockUsd);
   base.payables=bankReport.ledger.payables.map(lockUsd);
   const accounts=bankReport.accounts.map((a,i)=>line("weekly-bank-"+i,a.name,a.usd,"USD",bankReport.at));
   for(const n of ["Trust","Kraken","Relay"])accounts.push({...line("manual-"+n,n,0,"USD"),formula:""});
   const balances=weeklyLines.map(l=>({...line("weekly-"+l.team,l.team,l.total??0,"USD"),...(l.total===null?{formula:""}:{})}));
   loadedSnapshotId.current="live";setSelectedSnapshotId("live");stage(true);setSaveError(null);setNotice(null);
   dirtySections.current=new Set(sectionDefinitions.map(s=>s.key));
   setDraft({...base,asOfDate:thisMonday,cashAccounts:accounts,openBalances:balances,investments:[...base.investments.filter(l=>!/revolut/i.test(l.name)),{...line("weekly-revolut","Revolut Crypto",bankReport.crypto??0,"USD"),...(bankReport.crypto===null?{formula:""}:{})}],notes:"Bank cut-off "+bankReport.at+" · spend through "+advance(thisMonday,-1)});
  }
  useEffect(()=>{
    if(!initialDraft.current||!ledger?.admin||!ledger.ready||selectedSnapshotId!=="live"||weekly||dirtySections.current.size)return;
    initialDraft.current=false;
    if(savedMonday)setSelectedSnapshotId(savedMonday.id);
    else if(sourceLedger&&!missingFx.length)beginWeek(true);
  },[ledger?.admin,ledger?.ready,selectedSnapshotId,sourceLedger,savedMonday,weekly]);
  const weekLocked=ledger?.admin&&weekly;
  useEffect(()=>{
    if(!weekLocked||!ledger?.ready||!requests)return;
    setDraft(old=>{
     let changed=false;
     const openBalances=old.openBalances.map(l=>{
       const item=weeklyLines.find(t=>"weekly-"+t.team===l.id);
       if(item?.total==null||l.formula!==""||l.amount!==0)return l;
       changed=true;
       return line(l.id,l.name,item.total,"USD","Spend through "+advance(thisMonday,-1))
     });
     return changed?{...old,openBalances}:old
    });
  },[weekLocked,ledger?.rows,ledger?.ready,requests,thisMonday]);
  const usesProviderBalances = selectedSnapshotId === "live" && !dirtySections.current.has("openBalances");
  const providerIssue = usesProviderBalances ? fundingError || (fundingLoading || !funding ? "Loading provider balances…"
    : !funding.providers.length ? "No current provider balances. Check the weekly close or Open Balance." : funding.providers.some(provider => provider.estimatedBalance === null) ? "Some provider balances await reconciliation. Review Provider balances before saving or exporting this snapshot." : null) : null;
  const unavailable=new Set<string>();
  const subtotal=(lines:CashFlowLine[])=>{
   if(lines.some(invalidCashFlowLine))return NaN;
   const included=lines.filter(l=>!l.excludedFromTotals);
   if(included.some(l=>!l.currency.trim())){unavailable.add("Missing currency");return NaN}
   const result=convertCurrencyTotalsToUsd(sumCurrencyTotals(included,l=>l.amount),dashboard.fxRates);
   const missing=[...result.excludedCurrencies,...result.staleCurrencies];
   missing.forEach(c=>unavailable.add(c));
   return missing.length?NaN:result.totalUsd;
  };
  const cash=subtotal(preview.cashAccounts),receivables=subtotal(preview.receivables),openBalances=providerIssue?NaN:subtotal(preview.openBalances),payables=subtotal(preview.payables),investments=subtotal(preview.investments);
  const approximateCash=cash+receivables+openBalances,profit=approximateCash-payables;
  const totals={cash,receivables,openBalances,payables,investments,approximateCash,profit,assets:profit+investments};
  const invalidAmounts=!Number.isFinite(totals.assets);
  const previous=dashboard.cashFlowSnapshots.filter(s=>s.asOfDate<preview.asOfDate).sort((a,b)=>b.asOfDate.localeCompare(a.asOfDate))[0];
  const before=previous?snapshotTotals(previous,dashboard.fxRates):null;
  function setSection(key: CashFlowSectionKey, lines: CashFlowLine[]) {
    dirtySections.current.add(key);
    setDraft((current) => ({ ...current, [key]: lines }));
    setNotice(null);
    setSaveError(null);
  }

  async function save(section?: CashFlowSectionKey) {
    if(weekly && section){setSaveError("Use Save all to keep the Monday cut-off together.");return}
    if(unavailable.size){setSaveError("Check exchange rates before saving.");return}
    if(delayed){setSaveError("Check Monday movements around the cut-off first.");return}
    if(weekly && confirmedBills!==billKey){setSaveError("Check Monday supplier balances in Weekly close before saving.");return}
    if(weekly&&weeklyLines.some(l=>l.total===null)){setSaveError("Wait for both team balances before saving.");return}
    if(weekly&&draft.asOfDate!==thisMonday){setSaveError("Use the bank report date.");return}
    if (providerIssue && (!selectedSnapshot || !section || section === "openBalances")) { setSaveError(providerIssue); return; }
    if ((section ? draft[section] : sectionDefinitions.flatMap(item => draft[item.key])).some(invalidCashFlowLine)) { setSaveError("Enter valid amounts for every row before saving."); return; }
    setSaving(true);
    setNotice(null);
    setSaveError(null);
    try {
      const baseline = selectedSnapshot ? snapshotPayload(selectedSnapshot) : liveCashFlowDraft(dashboard, funding);
      const saved = await onSave(section ? { ...baseline, id: draft.id, asOfDate: draft.asOfDate, [section]: draft[section], section } : draft);
      if (section) {
        dirtySections.current.delete(section);
        setDraft(current => ({ ...current, id: saved.id, [section]: saved[section] }));
      } else {
        dirtySections.current.clear();
        stage(false);setDraft(snapshotPayload(saved));
      }
      loadedSnapshotId.current = saved.id;
      setSelectedSnapshotId(saved.id);
      setNotice(`Saved ${dateLabel(saved.asOfDate)}`);
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : "Cash flow snapshot could not be saved");
    } finally {
      setSaving(false);
    }
  }

  async function exportPng() {
    if (providerIssue) { setExportError(providerIssue); return; }
    setExporting(true);
    setExportError(null);
    try {
      await downloadCashFlowPng(preview, dashboard.cashFlowSnapshots, dashboard.fxRates);
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : "Cash flow image could not be exported");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="cash-flow-page-stack" aria-busy={saving}>
      <section className="cash-flow-topbar position-toolbar">
        <div><p className="eyebrow">Weekly position</p><h1>Cash Flow</h1></div>
        <div className="cash-flow-topbar-actions">
          <NativeSelect disabled={saving} aria-label="Cash flow snapshot" value={selectedSnapshotId} onValueChange={v=>{initialDraft.current=false;stage(false);setSelectedSnapshotId(v)}}>
            <NativeSelectOption value="live">{weekly?"Monday draft · "+thisMonday:"Live estimate · "+draft.asOfDate}</NativeSelectOption>
            {dashboard.cashFlowSnapshots.map((snapshot) => <NativeSelectOption key={snapshot.id} value={snapshot.id}>{dateLabel(snapshot.asOfDate)}</NativeSelectOption>)}
          </NativeSelect>
          <CalendarDatePicker disabled={saving||weekly} ariaLabel="Cash flow date" value={draft.asOfDate} max={financeOperatingDate()} onChange={asOfDate => setDraft(current => ({ ...current, asOfDate }))} />
          <ResponsiveToolbarGroup label="Position actions" compactBelow={1050}>
            <Button type="button" disabled={saving||weekly||(!savedMonday&&(!bankReport||!ledger?.ready))} title={bankReport?"Monday report · "+bankReport.at:"Awaiting the Monday bank report"} onClick={()=>savedMonday?setSelectedSnapshotId(savedMonday.id):beginWeek()}>{weekly?"Week loaded":savedMonday?"View week":"New week"} · {thisMonday}</Button>
            <Button className="icon-text-button" type="button" disabled={saving || fundingLoading} onClick={() => { initialDraft.current=false;stage(false);void loadFunding(); dirtySections.current.clear(); setSelectedSnapshotId("live"); setDraft(liveCashFlowDraft(dashboard, funding)); }}><RefreshCw size={15} /> Use live values</Button>
            <Button className="icon-text-button" type="button" title="Download portrait PNG" disabled={exporting || !draft.asOfDate || invalidAmounts} onClick={() => void exportPng()}>{exporting ? <Loader2 className="spin" size={15} /> : <Download size={15} />} Export PNG</Button>
          </ResponsiveToolbarGroup>
          {canShareUpdates && !invalidAmounts && !!selectedSnapshot && <SharePartnerUpdate reportKind="cash-flow" />}
          <Button className="primary-button" type="button" disabled={saving || !draft.asOfDate || invalidAmounts || (weekly && (delayed || confirmedBills!==billKey || weeklyLines.some(l=>l.total===null)))} onClick={() => void save()}>{saving ? <Loader2 className="spin" size={15} /> : <Save size={15} />} Save all</Button>
        </div>
      </section>
      {unavailable.size>0&&<div className="inline-error">Check currency or exchange rates · {Array.from(unavailable).join(", ")}</div>}
      {delayed&&bankReport&&<div role="alert" className="review-tools"><strong>Bank report captured at {capturedClock} Beirut · review movements since 07:00</strong><a target="_blank" rel="noreferrer" href={"/?page=banks&allBankFrom="+thisMonday+"&allBankTo="+thisMonday}>Check Monday transfers ↗</a><button type="button" onClick={()=>{confirmCapture(bankReport.at);setSaveError(null)}}>I checked the cut-off</button></div>}
      {missingFx.length>0&&<div className="inline-error" role="status">Missing Monday FX · {missingFx.join(", ")}. Weekly draft unavailable.</div>}
      {weekly&&<div className="ops-banner">Monday bank balances frozen · Enter Trust, Kraken and Relay. Check the supplier balances below, then use Save all.</div>}
      {providerIssue && <div className="inline-error" role="status">{providerIssue} <a href="/?page=media-funding">Open Balance →</a></div>}
      {notice && <div className="cash-flow-save-notice" role="status">{notice}</div>}
      {saveError && <div className="inline-error" role="alert">{saveError}</div>}
      {exportError && <div className="inline-error" role="alert">{exportError}</div>}
      {ledger?.admin&&<details className="ops op-box monday-close" open={true}>
        <summary>Weekly close · {advance(thisMonday,-7)} – {advance(thisMonday,-1)}
          <span className={"op-pill "+(sourceLedger&&!missingFx.length&&weeklyLines.every(l=>l.total!==null)?"ready":"wait")}>
           {!bankReport?"Missing 07:00 bank snapshot":!bankReport.ledger?"Missing ledger cut-off":missingFx.length?"Awaiting FX":paymentError?"Check paid requests":weeklyLines.some(l=>l.total===null)?"Check balances":"Balances available"}
          </span>
        </summary>
        <div className="op-actions">
          <a className="op-link" href={"/?page=banks&hideCards=1&allBankFrom="+advance(thisMonday,-7)+"&allBankTo="+advance(thisMonday,-1)}>Transfers</a>
          <a className="op-link" href="/?page=revenue">Revenue</a>
          <a className="op-link" href="/?page=cash-flow-invoices">Open invoices</a>
          <a className="op-link" href={"/?page=media-spend&mediaFrom="+advance(thisMonday,-7)+"&mediaTo="+advance(thisMonday,-1)}>Spend coverage</a>
        </div>
        <WeekGrid caption="Monday balance sources" name="mondayReview" rows={[
          {name:"Bank snapshot",amount:bankReport?.accounts.reduce((s,a)=>s+a.usd,0)??null,source:bankReport?.at??"Pending",href:"banks"},
          ...weeklyLines.map(l=>({name:l.team,amount:l.total,source:l.total===null?"Check opening, FX or spend":"Through Sunday",href:"media-funding&balanceTeam="+l.team})),
          {name:"Revolut Crypto",amount:bankReport?.crypto??null,source:bankReport?.crypto==null?"Awaiting quote":"Investment",href:"distribution"}
        ]} id={r=>r.name} cols={[{label:"Source",value:r=>r.name,show:r=><a href={"/?page="+r.href}>{r.name}</a>},{label:"Coverage",value:r=>r.source},{label:"USD",value:r=>r.amount,show:r=>r.amount===null?"—":money(r.amount)}]}/>
        <div className="review-tools"><strong>Monday {thisMonday} · 07:00 Beirut</strong><a href="/?page=top-ups">Funding requests</a><a href="/?page=expenses&expenseFilter=reconcile">Check linked bills</a>
      {paymentError&&<button onClick={retryPayments}>Retry payments</button>}</div>
      {weekly&&<div className="review-wallets">{draft.cashAccounts.filter(l=>l.id.startsWith("manual-")).map(wallet=><label key={wallet.id}>{wallet.name} · USD
        <Input disabled={saving} inputMode="decimal" aria-label={wallet.name+" Monday USD"} placeholder="Enter balance" value={wallet.formula??String(wallet.amount)}
        onChange={event=>{const value=event.currentTarget.value;let amount=0;
        try{amount=evaluateCashFlowAmount(value)}catch{/* Invalid fields keep the snapshot unsaved. */}
        setSection("cashAccounts",draft.cashAccounts.map(l=>l.id!==wallet.id?l:{...l,amount,formula:value}))}}
        onBlur={()=>{if(!invalidCashFlowLine(wallet)&&!wallet.formula?.startsWith("="))setSection("cashAccounts",draft.cashAccounts.map(l=>l.id===wallet.id?{...l,formula:undefined}:l))}}/>
      </label>)}</div>}
      {weekly && <div className="review-tools weekly-bills">
        <strong>Supplier check</strong>
        {suppliers.map(s => {
          const lines = draft.payables.filter(l => s.name.test(l.name));
          return <span key={s.label}>{s.label} · {lines.length ? lines.map(l=>money(l.amount,l.currency)).join(" + ") : "No line"}</span>;
        })}
        <label><input type="checkbox" checked={confirmedBills===billKey} disabled={saving} onChange={e=>{confirmBills(e.target.checked?billKey:"");setSaveError(null)}}/> I checked supplier balances</label>
        <small>Use Payables below to add missing amounts. Check whether each unlisted supplier applies this week.</small>
      </div>}
      {bankReport?.ledger?<small>Receivables and supplier bills frozen with bank report · Review Trust, Kraken and Relay.</small>:<small>Missing cut-off. Check Report history before using live balances.</small>}
      </details>}
      {before&&previous&&Number.isFinite(totals.assets)&&Number.isFinite(before.assets)&&<details className="op-box"><summary>Change in net position · {previous.asOfDate} → {preview.asOfDate} · {money(totals.assets-before.assets)}</summary>{(["cash","receivables","openBalances","payables","investments","assets"] as const).map(k=><div className="review-tools" key={k}><b>{k==="assets"?"Net assets":k==="openBalances"?"Open balance":k}</b><span>{money(before[k])} → {money(totals[k])}</span><b>{money(totals[k]-before[k])}</b></div>)}</details>}
      <section className="cash-flow-metric-grid" aria-label="Cash flow totals">
        <CashFlowMetric label="Cash" value={totals.cash} tone="cash" />
        <CashFlowMetric label="Receivables" value={totals.receivables} tone="receivable" />
        <CashFlowMetric label="Open balances" value={totals.openBalances} tone="open-balance" />
        <CashFlowMetric label="Approximate cash" value={totals.approximateCash} tone="approximate" />
        <CashFlowMetric label="Payables" value={totals.payables} tone="payable" />
        <CashFlowMetric label="Net operating position" value={totals.profit} tone="profit" />
        <CashFlowMetric label="Investments" value={totals.investments} tone="investment" />
        <CashFlowMetric label="Total assets" value={totals.assets} tone="assets" />
      </section>
      <details className="panel cash-flow-snapshot-details"><summary>Report notes & changes</summary>
        <div className="panel-header compact-panel-header"><div><p className="eyebrow">Snapshot</p><h2>Details</h2></div></div>
        <label className="cash-flow-report-note">Report note <InfoPopover label="Report notes">Notes are saved with the dated snapshot and included in exported reports.</InfoPopover><Textarea disabled={saving} aria-label="Cash flow report note" maxLength={1000} value={draft.notes ?? ""} onChange={event => setDraft(current => ({ ...current, notes: event.target.value || undefined }))} /></label>
        <div className="cash-flow-growth-inputs">
          <label>Cash growth (%)<Input disabled={saving} aria-label="Cash growth percent" type="number" step="0.01" value={draft.cashGrowthPercent ?? ""} onChange={(event) => setDraft((current) => ({ ...current, cashGrowthPercent: event.target.value === "" ? undefined : Number(event.target.value) }))} /></label>
          <label>Spend growth (%)<Input disabled={saving} aria-label="Spend growth percent" type="number" step="0.01" value={draft.spendGrowthPercent ?? ""} onChange={(event) => setDraft((current) => ({ ...current, spendGrowthPercent: event.target.value === "" ? undefined : Number(event.target.value) }))} /></label>
          <label>Position change (%)<Input disabled={saving} aria-label="Profit growth percent" type="number" step="0.01" value={draft.profitGrowthPercent ?? ""} onChange={(event) => setDraft((current) => ({ ...current, profitGrowthPercent: event.target.value === "" ? undefined : Number(event.target.value) }))} /></label>
        </div>
      </details>
      <fieldset disabled={saving} className="cash-flow-editor-fieldset">
      <div className="cash-flow-editor-grid">
        {sectionDefinitions.map((section) => <EditableCashFlowSection key={section.key} sectionKey={section.key} title={section.label} lines={draft[section.key]} rates={dashboard.fxRates} saving={saving || (section.key === "openBalances" && fundingLoading)} onSave={() => void save(section.key)} onLive={() => {
          if(weekly){
            if(section.key==="openBalances"){
              setSection(section.key,weeklyLines.map(l=>({...line("weekly-"+l.team,l.team,l.total??0,"USD"),...(l.total===null?{formula:""}:{})})));
            }else setSaveError("Monday balances are fixed. Use Edit for a documented correction.");
            return;
          }
          if (section.key === "openBalances") {
            setSection(section.key, draft.openBalances);
            void loadFunding().then(next => { if (next) setSection("openBalances", providerCashFlowLines(next)); });
          } else setSection(section.key, liveCashFlowDraft(dashboard, funding)[section.key]);
        }} onChange={(lines) => setSection(section.key, lines)} />)}
      </div>
      </fieldset>
      {!invalidAmounts && <section className="cash-flow-chart-grid">
        <article className="panel"><div className="panel-header"><div><p className="eyebrow">Trend</p><h2>Position history</h2></div><TrendingUp size={19} /></div><TrendChart snapshots={[...dashboard.cashFlowSnapshots.filter((item) => item.id !== preview.id), preview]} rates={dashboard.fxRates} /></article>
        <article className="panel"><div className="panel-header"><div><p className="eyebrow">Mix</p><h2>Current composition</h2></div><WalletCards size={19} /></div><CompositionChart snapshot={preview} rates={dashboard.fxRates} /></article>
      </section>}
    </div>
  );
}

function CashFlowMetric({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <article className={`cash-flow-metric ${tone}`}><span>{label}</span><strong>{money(value)}</strong></article>;
}

type OpenReceivableRow = {
  id: string;
  name: string;
  source: string;
  status: string;
  amount: number;
  currency: string;
  dueDate?: string;
  expectedDate?: string;
  notes?: string;
  invoice?: Invoice;
  manual?: LedgerItem;
};

export function CashFlowOpenInvoicesView(props: Omit<Parameters<typeof LegacyOpenInvoicesView>[0], "viewPicker"> & { onTrackerChanged: () => Promise<void>; collections: boolean }) {
  const [view, setView] = useUrlState("receivablesView", "invoices", { allowedValues: props.collections ? ["invoices", "tracker", "collections"] : ["invoices", "tracker"] });
  const viewPicker = <NativeSelect className="cash-flow-view-select" aria-label="Open invoices view" value={view} onValueChange={value => setView(value as typeof view)}>
    <NativeSelectOption value="invoices">Open invoices</NativeSelectOption>
    <NativeSelectOption value="tracker">Receivables tracker</NativeSelectOption>
    {props.collections && <NativeSelectOption value="collections">Collections</NativeSelectOption>}
  </NativeSelect>;
  if (props.collections && view === "collections") return <Collections viewPicker={viewPicker} onChanged={props.onTrackerChanged} />;
  return view === "tracker"
    ? <ReceivablesTracker viewPicker={viewPicker} dashboard={props.dashboard} onChanged={props.onTrackerChanged} />
    : <LegacyOpenInvoicesView {...props} viewPicker={viewPicker} />;
}

function LegacyOpenInvoicesView({
  viewPicker, dashboard,onReceive,onTrackerChanged,
  canShareUpdates,
  onCreateManualReceivable,
  onUpdateManualReceivable,
  onDeleteOpenItems,
  onPrepareInvoiceEdit,
  onUpdateInvoice
}: {
  viewPicker: ReactNode;
  onTrackerChanged:()=>Promise<void>;
  onReceive:(id:string,payload:import("../../../shared/types").RecordInvoicePaymentPayload)=>Promise<void>;
  dashboard: DashboardSnapshot;
  canShareUpdates: boolean;
  onCreateManualReceivable: (payload: CreateManualReceivablePayload) => Promise<void>;
  onUpdateManualReceivable: (id: string, payload: CreateManualReceivablePayload) => Promise<void>;
  onDeleteOpenItems: (ids: string[]) => Promise<void>;
  onPrepareInvoiceEdit: (invoiceId: string) => Promise<CreateInvoicePayload>;
  onUpdateInvoice: (invoiceId: string, payload: UpdateInvoicePayload) => Promise<Invoice>;
}) {
  const [query, setQuery] = useUrlState("cashFlowOpenQuery", "");
  const [receive,select]=useState<OpenReceivableRow>();
  const canCollect=useOptionalBook()?.admin;
  const [unbilled,collect]=useState<OpenReceivableRow[]>([]);
  const [receiptInfo,setReceiptInfo]=useState<Record<string,number>>({});
  useEffect(()=>{
    const ctl=new AbortController();
    if(canCollect) void fetch(apiBase+"/receivables-tracker",{signal:ctl.signal}).then(r=>r.ok?r.json():null).then(d=>{
      if(!d?.items ||ctl.signal.aborted)return;
      setReceiptInfo(Object.fromEntries(d.items.map((item:{key:string,amount:number})=>["tracker:"+item.key,item.amount])));
    }).catch(()=>{});
    return ()=>ctl.abort()
  },[canCollect,dashboard.receivables]);
  const [bucket,filter]=useUrlState("collectionFilter","All");
  const [, setReceivablesView] = useUrlState("receivablesView", "invoices");
  const [, setTrackerCreate] = useUrlState("trackerCreate", "closed");
  const [matchFilter, setMatchFilter] = useUrlState("cashFlowOpenMatch", "all", { allowedValues: ["all", "matched", "unmatched"] });
  const [sortKey, setSortKey] = useUrlState<OpenReceivableSortKey>("cashFlowOpenSort", "dueDate", {
    allowedValues: ["amount", "dueDate", "expectedDate", "name", "source", "status", "currency", "notes"]
  });
  const [sortDirection, setSortDirection] = useUrlState<TableSortDirection>("cashFlowOpenOrder", "asc", {
    allowedValues: ["asc", "desc"]
  });
  const [dialogKind, setDialogKind] = useState<"commission" | "receivable" | null>(null);
  const [selectedIds, setSelectedIds] = useState(new Set<string>());
  const [deleting, setDeleting] = useState(false);
  const [deleteRows, setDeleteRows] = useState<OpenReceivableRow[]>([]);
  const [editingManual, setEditingManual] = useState<LedgerItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const rows = useMemo<OpenReceivableRow[]>(() => [
    ...dashboard.invoices.flatMap((invoice) => {
      const lineItem = invoiceCashFlowLine(invoice, dashboard);
      if (!lineItem) return [];
      return [{
        id: invoice.id,
        name: lineItem.name,
        source: invoice.invoiceNumber || "Dashboard invoice",
        status: `${lineItem.amount<invoice.amount?"Partial":"Open"}${invoice.transactionId ? " · Matched" : ""}`,
        amount: lineItem.amount,
        currency: lineItem.currency,
        dueDate: invoice.dueDate,
        expectedDate: dashboard.invoicePredictions.find(item => item.invoiceId === invoice.id)?.predictedDate,
        notes: invoice.description,
        invoice
      }];
    }),
    ...dashboard.receivables.filter((item) => item.source === "manual").map((item) => ({
      id: item.id,
      name: item.name,
      source: item.id.startsWith("tracker:") ? "Tracked receivable" : item.notes?.toLowerCase().includes("commission") ? "Commission" : "Manual receivable",
      status: receiptInfo[item.id]>item.balance?"Partial":"Open",
      amount: item.balance,
      currency: item.currency,
      expectedDate: item.dueDate,
      notes: item.notes,
      manual: item
    }))
  ], [dashboard.invoices, dashboard.paymentAllocations, dashboard.providers, dashboard.receivables, dashboard.invoicePredictions,receiptInfo]);
  const visibleRows = rows
    .filter(r=>bucket==="All"||bucket==="Invoiced"&&r.invoice||bucket==="Without invoice"&&r.manual||bucket==="Partial"&&r.status.startsWith("Partial")||bucket==="ACP + HCP"&&/\b(?:ACP|HCP|Auto Coverage Pro|Home Coverage Pro)\b/i.test([r.name,r.notes].join(" "))||bucket==="Overdue"&&(r.expectedDate||r.dueDate||"9999")<beirutDay())
    .filter(row => matchFilter === "all" || (matchFilter === "matched" ? Boolean(row.invoice?.transactionId) : !row.invoice?.transactionId))
    .filter((row) => `${row.name} ${row.source} ${row.status} ${row.currency} ${row.notes ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((left, right) => compareTableValues(left[sortKey], right[sortKey], sortDirection) || left.id.localeCompare(right.id));
  const total = usdTotal(visibleRows.map((row) => line(row.id, row.name, row.amount, row.currency)), dashboard.fxRates);

  const selectedRows = visibleRows.filter(row => selectedIds.has(row.id));
  const deletionReason = selectedRows.map(row => row.id.startsWith("tracker:") ? "Manage tracked balances in Receivables tracker" : row.invoice ? openItemDeletionBlockReason(row.invoice, dashboard.paymentAllocations) : undefined).find(Boolean);

  function exportRows() {
    const exported = selectedRows.length ? selectedRows : visibleRows;
    const cell = (value: string | number | undefined) => typeof value === "number" ? String(value) : `"${(value ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const csv = [["Company / item", "Source", "Status", "Due date", "Expected payment", "Estimate basis", "Bank pattern confidence", "Bank pattern stale", "Amount", "Currency", "Notes"], ...exported.map(row => {
      const prediction = dashboard.invoicePredictions.find(item => item.invoiceId === row.id);
      return [row.name, row.source, row.status, row.dueDate, row.expectedDate, prediction?.dateLabel ?? prediction?.basis ?? (row.manual ? "manual" : undefined), prediction?.bankPattern?.confidence,
        prediction?.bankPattern ? String(prediction.bankPattern.stale) : undefined, row.amount, row.currency, row.notes];
    })].map(row => row.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `open-invoices-${financeOperatingDate()}.csv`;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function confirmDelete() {
    setDeleting(true); setEditError(null);
    try {
      await onDeleteOpenItems(deleteRows.map(row => row.id));
      setSelectedIds(new Set()); setDeleteRows([]);
    } catch (caught) { setEditError(caught instanceof Error ? caught.message : "Open items could not be deleted"); }
    finally { setDeleting(false); }
  }

  function requestSort(next: OpenReceivableSortKey) {
    if (next === sortKey) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortKey(next);
      setSortDirection(next === "amount" ? "desc" : "asc");
    }
  }

  async function editInvoice(invoice: Invoice) {
    setEditingId(invoice.id);
    setEditError(null);
    try {
      if (invoice.status === "open" && invoice.externalId) {
        const details = await onPrepareInvoiceEdit(invoice.id);
        setEditingInvoice({
          ...invoice,
          amount: details.amount,
          description: details.description,
          periodStart: details.periodStart,
          periodEnd: details.periodEnd,
          taxId: details.taxId
        });
      } else {
        setEditingInvoice(invoice);
      }
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Invoice details could not be loaded");
    } finally {
      setEditingId(null);
    }
  }

  async function downloadInvoice(invoice: Invoice) {
    setDownloadingId(invoice.id);
    setEditError(null);
    try {
      await downloadInvoicePdfFile(invoice, apiBase);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Invoice PDF could not be downloaded");
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="cash-flow-page-stack open-work">
      <div className="ops review-tools"><QuickTabs items={["All","Invoiced","Without invoice","ACP + HCP","Partial","Overdue"]} active={bucket} set={filter}/>
{["Received","Needs review","Tariq follow-ups"].map(name=><a key={name} href={"/?page=cash-flow-invoices&receivablesView=tracker&trackerView="+encodeURIComponent(name)}>{name}</a>)}</div>
{canCollect&&selectedRows.length>0&&<div className="ops review-tools"><strong>{selectedRows.length} selected</strong>
{selectedRows.every(r=>r.manual)&&new Set(selectedRows.map(r=>r.currency)).size===1&&selectedRows.length<=25?<button className="op-primary" onClick={()=>collect(selectedRows)}>Record receipt</button>:<span>Group up to 25 unbilled items in one currency. Record invoices individually.</span>}
<button onClick={()=>setSelectedIds(new Set())}>Clear selection</button></div>}
{unbilled.length>0&&<CollectManual rows={unbilled} close={()=>collect([])} refresh={async()=>{setSelectedIds(new Set());await onTrackerChanged()}}/>}
      {receive&&<QuickReceive r={receive} close={()=>select(undefined)} save={onReceive}/>}
      <header className="cash-flow-topbar open-items-toolbar">
        <h1 className="screen-reader-only">Open invoices</h1>
        {viewPicker}
        <div className="open-items-filters"><ToolbarSearchField ariaLabel="Search open invoices and receivables" placeholder="Search open items" value={query} onChange={setQuery} /><NativeSelect aria-label="Filter open invoices by bank match" value={matchFilter} onValueChange={value => setMatchFilter(value as typeof matchFilter)}><NativeSelectOption value="all">All bank matches</NativeSelectOption><NativeSelectOption value="matched">Matched</NativeSelectOption><NativeSelectOption value="unmatched">Unmatched</NativeSelectOption></NativeSelect></div>
        <div className="open-items-actions">
          <ResponsiveToolbarGroup label="Open invoice actions" activeCount={selectedRows.length} compactBelow={1660}>
            <Button className="icon-text-button" type="button" disabled={!visibleRows.length} onClick={exportRows}><Download size={15} /> {selectedRows.length ? `Export selected (${selectedRows.length})` : "Export all"}</Button>
            <Button className="icon-text-button destructive-icon-button" type="button" disabled={!selectedRows.length || Boolean(deletionReason) || selectedRows.length > 200} onClick={() => setDeleteRows(selectedRows)}><Trash2 size={15} /> Delete selected{selectedRows.length ? ` (${selectedRows.length})` : ""}</Button>
            {deletionReason && <InfoPopover label="Why these items cannot be deleted">{deletionReason}</InfoPopover>}

            <Button className="icon-text-button" type="button" onClick={() => { setTrackerCreate("open"); setReceivablesView("tracker"); }}><Plus size={15} /> Add receivable</Button>
            <Button className="primary-button" type="button" onClick={() => setDialogKind("commission")}><Plus size={15} /> Add Sanjin commission</Button>
          </ResponsiveToolbarGroup>
          {canShareUpdates && <SharePartnerUpdate reportKind="open-invoices" />}
        </div>
      </header>
      <section className="cash-flow-open-summary">
        <article><FileText size={19} /><span>Open items</span><strong>{visibleRows.length}</strong></article>
        <article><WalletCards size={19} /><span>Approximate total</span><strong>{money(total)}</strong></article>
      </section>
      <section className="panel">
        {editError && <div className="inline-error" role="alert">{editError}</div>}
        <div className="table-wrap">
          <table className="data-table cash-flow-open-table">
            <thead><tr>
              <th scope="col"><Checkbox aria-label="Select all visible open items" checked={visibleRows.length > 0 && selectedRows.length === visibleRows.length} indeterminate={selectedRows.length > 0 && selectedRows.length < visibleRows.length} onCheckedChange={checked => setSelectedIds(checked ? new Set(visibleRows.map(row => row.id)) : new Set())} /></th>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="name">Company / item</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="source">Source</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="status">Status / match</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="dueDate">Due date</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="expectedDate">Expected payment</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} className="amount" direction={sortDirection} onSort={requestSort} sortKey="amount">Amount</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="currency">Currency</SortableTableHead>
              <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="notes">Notes</SortableTableHead>
              <th scope="col">Actions</th>
            </tr></thead>
            <tbody>{visibleRows.length > 0 ? visibleRows.map((row) => <tr key={row.id}>
              <td><Checkbox aria-label={`Select ${row.name} ${row.source}`} checked={selectedIds.has(row.id)} onCheckedChange={checked => setSelectedIds(current => { const next = new Set(current); if (checked) next.add(row.id); else next.delete(row.id); return next; })} /></td>
              <td><strong>{row.name}</strong></td>
              <td>{row.source}</td>
              <td><span className={`status-pill invoice-status-${row.invoice?.status ?? "open"}`}>{row.status}</span>{row.invoice?.transactionId && <a href={documentTransactionLink(row.invoice.transactionId)}>View transaction</a>}</td>
              <td>{row.invoice ? dateLabel(row.dueDate) : "—"}</td>
              <td>{row.invoice ? <PaymentForecast invoice={row.invoice} prediction={dashboard.invoicePredictions.find(item => item.invoiceId === row.id)} /> : dateLabel(row.expectedDate)}</td>
              <td className="amount"><strong>{money(row.amount, row.currency)}</strong></td>
              <td>{row.currency}</td>
              <td><div className="open-invoice-notes"><span>{row.notes || "—"}</span>{row.notes && row.notes.length > 60 && <InfoPopover label={`notes for ${row.source}`}>{row.notes}</InfoPopover>}</div></td>
              <td><div className="row-actions">
                {row.manual&&canCollect&&<Button className="icon-text-button" onClick={()=>collect([row])}>Received</Button>}
                {row.manual && <Button className="icon-text-button" type="button" onClick={() => row.id.startsWith("tracker:") ? window.location.assign("/?page=cash-flow-invoices&receivablesView=tracker") : setEditingManual(row.manual!)}><Edit3 size={14} /> Edit</Button>}
                {row.invoice && <>
                  <Button className="icon-text-button" disabled={!!row.invoice.meritReplacementId} onClick={()=>select(row)}>Received</Button>
                  <Button className="icon-text-button" type="button" disabled={editingId !== null} onClick={() => void editInvoice(row.invoice!)}>{editingId === row.id ? <Loader2 className="spin" size={14} /> : <Edit3 size={14} />} Edit</Button>
                  {row.invoice.externalId && <Button className="icon-text-button" type="button" disabled={downloadingId !== null} onClick={() => void downloadInvoice(row.invoice!)}>{downloadingId === row.id ? <Loader2 className="spin" size={14} /> : <Download size={14} />} PDF</Button>}
                </>}
                <Button className="icon-text-button destructive-icon-button" type="button" disabled={Boolean(row.invoice && openItemDeletionBlockReason(row.invoice, dashboard.paymentAllocations))} onClick={() => setDeleteRows([row])}><Trash2 size={14} /> Delete</Button>
                {row.invoice && openItemDeletionBlockReason(row.invoice, dashboard.paymentAllocations) && <InfoPopover label={`Why ${row.source} cannot be deleted`}>{openItemDeletionBlockReason(row.invoice, dashboard.paymentAllocations)}</InfoPopover>}
              </div></td>
            </tr>) : <tr><td colSpan={10}>No open items</td></tr>}</tbody>
          </table>
        </div>
      </section>
      <ClientPaymentHistory report={dashboard.paymentHistory} />
      {deleteRows.length > 0 && createPortal(<div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="delete-open-items-title">
        <h2 id="delete-open-items-title">Delete {deleteRows.length} open {deleteRows.length === 1 ? "item" : "items"}?</h2>
        <p>{deleteRows.map(row => row.name).slice(0, 5).join(", ")}{deleteRows.length > 5 ? ` and ${deleteRows.length - 5} more` : ""}</p>
        <p>This permanently removes the selected items from the dashboard. Nothing in Merit will be changed.</p>
        {deleteRows.some(row => row.invoice && (row.invoice.origin === "revenue" || row.invoice.revenueRunIds.length > 0)) && <p>Earned revenue stays saved. Deleted drafts will not be recreated automatically for the same period.</p>}
        {deleteRows.some(row => row.invoice?.transactionId) && <p>Linked bank transactions will be kept and unlinked from these drafts.</p>}
        {editError && <div className="inline-error" role="alert">{editError}</div>}
        <div className="modal-actions"><Button type="button" disabled={deleting} onClick={() => setDeleteRows([])}>Cancel</Button><Button type="button" variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? "Deleting…" : "Delete"}</Button></div>
      </div></div>, document.body)}
      {editingManual && <ManualReceivableDialog kind="receivable" item={editingManual} onClose={() => setEditingManual(null)} onSubmit={async payload => { await onUpdateManualReceivable(editingManual.id, payload); setEditingManual(null); }} />}
      {dialogKind && <ManualReceivableDialog kind={dialogKind} onClose={() => setDialogKind(null)} onSubmit={async (payload) => { await onCreateManualReceivable(payload); setDialogKind(null); }} />}
      {editingInvoice && <InvoiceEditorDialog
        dashboard={dashboard}
        invoice={editingInvoice}
        onClose={() => setEditingInvoice(null)}
        onSubmit={async (payload) => {
          const updated = await onUpdateInvoice(editingInvoice.id, payload as UpdateInvoicePayload);
          setEditingInvoice(null);
          return updated;
        }}
      />}
    </div>
  );
}

function ManualReceivableDialog({
  kind,
  item,
  onClose,
  onSubmit
}: {
  kind: "commission" | "receivable";
  item?: LedgerItem;
  onClose: () => void;
  onSubmit: (payload: CreateManualReceivablePayload) => Promise<void>;
}) {
  const [name, setName] = useState(item?.name ?? (kind === "commission" ? "Sanjin commission" : ""));
  const [amount, setAmount] = useState(item ? String(item.balance) : "");
  const [currency, setCurrency] = useState(item?.currency ?? "USD");
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  const [notes, setNotes] = useState(item?.notes ?? (kind === "commission" ? "Commission" : ""));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ name, amount: Number(amount), currency, dueDate: dueDate || undefined, notes: notes || undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Open item could not be saved");
      setSubmitting(false);
    }
  }

  return createPortal(<div className="modal-backdrop" role="presentation"><form className="modal payment-modal" role="dialog" aria-modal="true" aria-labelledby="manual-receivable-title" onSubmit={submit}>
    <div className="modal-header"><div><p className="eyebrow">Cash Flow</p><h2 id="manual-receivable-title">{item ? "Edit receivable" : kind === "commission" ? "Add Sanjin commission" : "Add receivable without invoice"}</h2></div><Button className="icon-button" type="button" aria-label="Close" onClick={onClose}><X size={18} /></Button></div>
    {error && <div className="inline-error">{error}</div>}
    <label>Name<Input value={name} onChange={(event) => setName(event.target.value)} /></label>
    <div className="form-grid"><label>Amount<Input type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label><label>Currency<Input maxLength={12} value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></label></div>
    <label>Expected payment date<CalendarDatePicker ariaLabel="Expected payment date" value={dueDate} onChange={day => setDueDate(day)} /></label>
    <label>Note<Input value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    <div className="modal-actions"><Button className="secondary-button" type="button" onClick={onClose} disabled={submitting}>Cancel</Button><Button className="primary-button" type="submit" disabled={submitting || !name.trim() || Number(amount) <= 0 || !currency.trim()}>{submitting ? <Loader2 className="spin" size={15} /> : <Save size={15} />} Save</Button></div>
  </form></div>, document.body);
}

function QuickReceive({r,close,save}:{r:OpenReceivableRow,close:()=>void,save:(id:string,p:import("../../../shared/types").RecordInvoicePaymentPayload)=>Promise<void>}){
 const [paidAt,date]=useState(beirutDay()),[amount,change]=useState(r.amount),[bank,pick]=useState(""),[note,add]=useState("");
 return <QuickModal title={"Received · "+r.name} label="Record receipt" close={close} disabled={!bank||!(amount>0)||amount>r.amount} save={()=>save(r.id,{source:bank as import("../../../shared/types").PaymentSource,amount,paidAt,note:note||undefined})}>
 <QuickField label="Received via" value={bank} options={["","revolut","slash","mercury","flex","wise","amex","kraken","trust","cash","other"]} set={pick}/>
 <QuickField label={"Amount · "+r.currency} type="number" value={amount} set={v=>change(num(v))}/>
 <Day label="Received on" value={paidAt} max={beirutDay()} onChange={date}/>
 <QuickField label="Reference or note" value={note} set={add} required={false}/>
 <div className="wide op-line"><span>Remaining</span><b>{money(r.amount-amount,r.currency)}</b></div>
 <small className="wide">Updates the dashboard. Merit payment confirmation is separate.</small>
 </QuickModal>
}

function CollectManual({rows,close,refresh}:{rows:OpenReceivableRow[],close:()=>void,refresh:()=>Promise<void>}){
 const [requestId]=useState(()=>crypto.randomUUID());
 const [paidAt,date]=useState(beirutDay()),[amounts,change]=useState(rows.map(r=>r.amount)),[bank,pick]=useState(""),[reference,add]=useState("");
 const currency=rows[0].currency;
 const lines=rows.map((r,i)=>({id:r.id,amount:amounts[i],expected:r.amount,payer:r.name,currency:r.currency}));
 const amount=amounts.reduce((sum,n)=>sum+n,0);
 return <QuickModal title={rows.length===1?"Received · "+rows[0].name:"Allocate deposit"} label="Record receipt" close={close}
   disabled={!bank||lines.some(l=>!(l.amount>0)||l.amount>l.expected||l.currency!==currency)}
   save={async()=>{
    const r=await fetch(apiBase+"/receivables-tracker/collect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({lines,paidAt,bank,reference,requestId})});
    if(!r.ok)throw Error((await r.json().catch(()=>null))?.message||"Receipt unavailable. Refresh the balance.");
    await refresh()
   }}>
 <QuickField label="Received via" value={bank} options={["","Revolut","Slash","Mercury","Flex","Wise","Amex","Kraken","Trust","Cash","Other"]} set={pick}/>
 <Day label="Received on" value={paidAt} max={beirutDay()} onChange={date}/>
 {rows.map((r,i)=><QuickField key={r.id} label={r.name+" · "+money(r.amount,currency)} type="number" value={amounts[i]} set={v=>change(old=>old.map((n,j)=>i===j?num(v):n))}/>)}
 <QuickField label="Note or bank reference" value={reference} set={add} required={false}/>
 <div className="wide op-line"><span>Received {money(amount,currency)}</span><b>Remaining {money(rows.reduce((s,r)=>s+r.amount,0)-amount,currency)}</b></div>
 </QuickModal>
}
