import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Menu } from "@base-ui/react/menu";
import { ArrowDown, ArrowDownLeft, ArrowUpDown, ArrowUp, ArrowUpRight, BadgeCheck, CheckCheck, ChevronDown, Ellipsis, FileText, Paperclip, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { statementActionPermissions, statementSortKeys, type StatementSortKey, type StatementTransaction } from "../../../shared/statements";
import { useStatementAccounts } from "./StatementAccountContext";
import { companyName, displayAmount } from "./StatementTransactions";
import { StatusPill, useStatementSort } from "./StatementUi";
import { simpleStatementText, statementOrigin } from "./statementWords";

export type Action = keyof typeof statementActionPermissions;
export const actionNames: Record<Action, string> = {
  reconcile: "Mark checked", complete: "Complete", done: "Mark Done", undo_done: "Undo Done",
  forget: "Forget", undo_forget: "Undo Forget", hide: "Hide", unhide: "Unhide", request: "Request document",
  reopen: "Check again", trash: "Move to Trash", restore: "Restore"
};

const labels: Record<StatementSortKey, string> = {
  date: "Date", companyId: "Company / account", counterparty: "Merchant", description: "Description",
  amountMinor: "Amount", currency: "Currency", status: "Status", reference: "Reference", direction: "Direction",
  source: "Bank / service", account: "Account", cardLastFour: "Card", origin: "Added from",
  generatedInvoiceNumber: "Invoice number", documentState: "Document status", files: "Files",
  completedAt: "Completed on", completedBy: "Completed by", completionReason: "Completion reason"
};
type Sort = ReturnType<typeof useStatementSort<StatementSortKey>>;
const primary: StatementSortKey[] = ["date", "companyId", "counterparty", "description", "amountMinor", "status"];
const extra: StatementSortKey[] = ["currency", "reference", "direction", "source", "account", "cardLastFour", "origin"];
const completionKeys: StatementSortKey[] = ["completedAt", "completedBy", "completionReason"];
export const transactionSortKeys = statementSortKeys.filter(key => !completionKeys.includes(key));

export function useCompactTransactions() {
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 1200px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1200px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);
  return compact;
}

export function TransactionMenu({ label, children, trigger, disabled }: {
  label: string; children: ReactNode; trigger?: ReactNode; disabled?: boolean;
}) {
  return <Menu.Root>
    <Menu.Trigger render={<Button variant={trigger ? "outline" : "ghost"} size={trigger ? "sm" : "icon"} />}
      aria-label={label} disabled={disabled}>{trigger || <Ellipsis />}</Menu.Trigger>
    <Menu.Portal><Menu.Positioner className="searchable-select-positioner" align="end" sideOffset={6} collisionPadding={10}>
      <Menu.Popup className="searchable-select-popup statement-transaction-menu" aria-label={label}>{children}</Menu.Popup>
    </Menu.Positioner></Menu.Portal>
  </Menu.Root>;
}

export function TransactionSort({ sort, completed, compact }: { sort: Sort; completed: boolean; compact: boolean }) {
  const Arrow = sort.order === "asc" ? ArrowUp : ArrowDown;
  const showKey = compact || !primary.includes(sort.sort);
  return <TransactionMenu label={!showKey ? "Sort transactions" : `Sort by ${labels[sort.sort]}, ${sort.order === "asc" ? "ascending" : "descending"}`}
    trigger={!showKey ? <ArrowUpDown size={15} /> : <><span>{labels[sort.sort]}</span><Arrow size={14} /><ChevronDown size={13} /></>}>
    {(completed ? statementSortKeys : transactionSortKeys).map(key =>
      <Menu.Item key={key} className="searchable-select-option" onClick={() => sort.toggle(key)}>
        {labels[key]}{sort.sort === key && <Arrow size={14} />}
      </Menu.Item>)}
  </TransactionMenu>;
}

function Completion({ row }: { row: StatementTransaction }) {
  const reason = row.completionReason;
  const method = reason?.startsWith("manual_review:") ? "Manual review"
    : reason?.startsWith("automatic_rule:") ? "Automatic rule"
    : reason === "generated_document" ? "Generated document"
    : reason === "uploaded_pdf" ? "Uploaded PDF"
    : !reason || reason === "historical_completion_reason_unverified" ? "Historical reason unverified" : reason;
  const detail = reason?.match(/^(?:manual_review|automatic_rule):\s*(.+)/s)?.[1];
  return <div className="transaction-completion">
    <div><CheckCheck size={15} /><strong>{method}</strong>{detail && <span>{detail}</span>}</div>
    <div><span>{row.completedBy ? `By ${row.completedBy}` : "Actor unverified"}</span>{row.completedAt &&
      <time dateTime={row.completedAt}>{new Date(row.completedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>}</div>
  </div>;
}

function Files({ row, review, permissions }: { row: StatementTransaction; review: () => void; permissions: string[] }) {
  const count = row.documentIds.length;
  const invoice = row.generatedInvoiceId && permissions.includes("download");
  return <div className="transaction-tags">
    {row.documentState && <StatusPill value={row.documentState} />}
    {row.generatedInvoiceState === "draft" && <span>Draft</span>}
    {invoice && <a className="statement-row-pdf" aria-label={`Open invoice PDF ${row.generatedInvoiceNumber}`} title={row.generatedInvoiceNumber}
      href={`/api/statements/created-invoices/${row.generatedInvoiceId}/${row.generatedInvoiceState === "ready" ? "file" : "preview"}`}
      target="_blank" rel="noreferrer"><FileText size={14} />PDF</a>}
    {count > 0 && permissions.includes("documents") && <button className="statement-text-button" onClick={review}>
      <Paperclip size={13} />{count} {count === 1 ? "file" : "files"}
    </button>}
    {!count && !row.documentState && !invoice && "—"}
  </div>;
}

type RowControls = {
  permissions: string[];
  onReview: (row: StatementTransaction, files?: boolean) => void;
  onCreate: (row: StatementTransaction) => void;
  onCopy: (row: StatementTransaction) => void;
  onRemind: (id: string) => void;
  onAction: (id: string, action: Action) => void;
};
function Actions({ row, compact, controls }: { row: StatementTransaction; compact: boolean; controls: RowControls }) {
  const { permissions, onReview, onCreate, onRemind, onCopy, onAction } = controls;
  const can = (action: Action) => permissions.includes(statementActionPermissions[action]);
  const completed = row.status === "completed";
  const done = row.doneAt ? "undo_done" : "done";
  const resolve = completed ? "reopen" : "complete";
  const actions: Action[] = [
    ...(!compact ? [resolve, done] as Action[] : []),
    row.forgottenAt ? "undo_forget" : "forget", row.hiddenAt ? "unhide" : "hide",
    ...(!completed ? ["reopen" as const] : []), "trash"
  ];
  if (row.deletedAt) return <Button variant="outline" size="sm" disabled={!can("restore")} onClick={() => onAction(row._id, "restore")}><RotateCcw />Restore</Button>;
  const attach = !completed && permissions.includes("documents");
  return <div className={compact ? "transaction-card-actions" : "row-actions"}>
    {compact && <Button variant="outline" onClick={() => onReview(row, attach)}>{attach ? <Paperclip /> : <FileText />}{attach ? "Attach" : "Review"}</Button>}
    <Button variant="outline" size="sm" className="transaction-create" aria-label="Create invoice / document"
      disabled={!permissions.includes("generate")} title={!permissions.includes("generate") ? "Generation permission required" : undefined} onClick={() => onCreate(row)}>
      {compact ? <><Sparkles />{row.direction === "in" ? "Create invoice" : "Create record"}</> : <><FileText />Create</>}
    </Button>
    {compact && <>
      <Button variant="outline" className="transaction-complete" disabled={!can(resolve)} onClick={() => onAction(row._id, resolve)}>
        {completed ? <RotateCcw /> : <CheckCheck />}{actionNames[resolve]}
      </Button>
      <Button variant="outline" className="transaction-done" disabled={!completed || !can(done)} title={!completed ? "Complete this transaction first" : undefined}
        onClick={() => onAction(row._id, done)}><BadgeCheck />{row.doneAt ? "Undo Done" : "Done"}</Button>
    </>}
    <TransactionMenu label={`Actions for ${row.description}`} trigger={compact ? <><Ellipsis />More</> : <ChevronDown />}>
      <Menu.Item className="searchable-select-option" onClick={() => onReview(row)}>Review / edit / attach / history</Menu.Item>
      <Menu.Item className="searchable-select-option" disabled={!permissions.includes("entry")} onClick={() => onCopy(row)}>Duplicate entry</Menu.Item>
      <Menu.Item className="searchable-select-option" disabled={!permissions.includes("reminders")} onClick={() => onRemind(row._id)}>Set reminder</Menu.Item>
      {actions.map(action => <Menu.Item className="searchable-select-option" key={action}
        disabled={!can(action) || (action === "done" && !completed) || (action === "trash" && row.status !== "pending")}
        onClick={() => onAction(row._id, action)}>{actionNames[action]}</Menu.Item>)}
    </TransactionMenu>
  </div>;
}

type ListProps = {
  rows: StatementTransaction[]; selected: string[]; busy: boolean; completed: boolean; compact: boolean; expanded: boolean;
  sort: Sort; controls: RowControls; empty: string; selectPage: ReactNode; onSelect: (row: StatementTransaction, checked: boolean) => void;
};

export function TransactionList({ rows, selected, busy, completed, compact, expanded, sort, controls, empty, selectPage, onSelect }: ListProps) {
  const accounts = useStatementAccounts();
  const columns = expanded ? [...primary, ...extra] : primary;
  const span = columns.length + 2;
  const entries = rows.map((row, index) => {
    const month = row.date.slice(0, 7);
    const heading = completed && sort.sort === "date" && month !== rows[index - 1]?.date.slice(0, 7)
      ? new Date(month + "-01T00:00:00Z").toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" }) : null;
    const checked = selected.includes(row._id);
    const select = <Checkbox aria-label={`Select ${row.description}`} checked={checked} disabled={busy} onCheckedChange={v => onSelect(row, Boolean(v))} />;
    const files = <Files row={row} permissions={controls.permissions} review={() => controls.onReview(row, true)} />;
    const actions = <Actions row={row} compact={compact} controls={controls} />;
    const fields: Partial<Record<StatementSortKey, ReactNode>> = {
      date: <time dateTime={row.date}>{row.date}</time>,
      companyId: <span className="statement-company-chip ours">{companyName(row.financialAccountId || row.companyId, accounts)}</span>,
      counterparty: <div className="statement-merchant-inline">
        <span className={`statement-company-chip ${row.counterpartyKind === "ours" ? "ours" : "other"}`}>{row.counterparty || "—"}</span>
        {row.merchantResearch && <InfoPopover label={`Company research for ${row.counterparty}`}><MerchantResearch value={row.merchantResearch} /></InfoPopover>}
        {row.counterpartyAddressMissing && <small className="statement-missing-address"><TriangleAlert size={13} />Address missing</small>}
      </div>,
      description: <><button className="statement-text-button" onClick={() => controls.onReview(row)}>{row.description}</button>
        {row.reviewReasons.length > 0 && <InfoPopover label={`Review issues for ${row.description}`}>{row.reviewReasons.map(simpleStatementText).join(" · ")}</InfoPopover>}</>,
      amountMinor: <span className={`statement-direction ${row.direction}`}>{row.direction === "in" ? "+" : "−"}{displayAmount(row.amountMinor, row.currency)}</span>,
      currency: row.currency, reference: row.reference || "—", source: row.source, account: row.account || "—",
      cardLastFour: row.cardLastFour ? `•••• ${row.cardLastFour}` : "—", origin: statementOrigin(row.origin),
      direction: <span className={`statement-direction ${row.direction}`}>{row.direction === "in" ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}{row.direction === "in" ? "In" : "Out"}</span>,
      status: <div className="transaction-tags"><StatusPill value={row.status} />{row.doneAt && <StatusPill value="done" />}
        {row.forgottenAt && <StatusPill value="forgotten" />}{row.hiddenAt && <StatusPill value="hidden" />}</div>
    };
    if (compact) return <Fragment key={row._id}>
      {heading && <h2 className="transaction-month">{heading}</h2>}
      <article className="transaction-card" aria-label={row.description} data-selected={checked || undefined}>
        <dl>
          <dt>Select</dt><dd>{select}</dd>
          <dt>Date</dt><dd>{fields.date}</dd>
          <dt>Merchant</dt><dd>{fields.counterparty}</dd>
          <dt>{row.financialAccountId ? "Account" : "Company"}</dt><dd>{fields.companyId}</dd>
          {row.cardLastFour && <><dt>Card</dt><dd>{fields.cardLastFour}</dd></>}
          <dt>Description</dt><dd>{fields.description}</dd>
          <dt>Reference</dt><dd>{fields.reference}</dd>
          <dt>Amount + currency</dt><dd>{fields.amountMinor}</dd>
          <dt>Status</dt><dd>{fields.status}</dd>
          <dt>Files</dt><dd>{files}</dd>
          {expanded && (["source", "account", "origin", "direction"] as const).map(key =>
            <Fragment key={key}><dt>{labels[key]}</dt><dd>{fields[key]}</dd></Fragment>)}
        </dl>
        {completed && <Completion row={row} />}
        <div className="transaction-actions-label">Actions</div>{actions}
      </article>
    </Fragment>;
    return <Fragment key={row._id}>
      {heading && <tr><th colSpan={span} className="transaction-month">{heading}</th></tr>}
      <tr className="transaction-data" data-selected={checked || undefined}>
        <td>{select}</td>
        {columns.map(key => <td key={key} className={`transaction-${key}`}>{fields[key]}{key === "status" && files}</td>)}
        <td>{actions}</td>
      </tr>
      {completed && <tr className="transaction-detail" data-selected={checked || undefined}>
        <td colSpan={span}><Completion row={row} /></td>
      </tr>}
    </Fragment>;
  });
  if (compact) return <div className="transaction-cards" aria-busy={busy}>{entries.length ? entries : <div className="statement-empty">{empty}</div>}</div>;
  return <div className={`table-wrap statement-transactions-table ${expanded ? "all-columns" : "primary-columns"}${completed ? " completed-transactions" : ""}`} aria-busy={busy}>
    <table className="data-table"><thead><tr><th>{selectPage}</th>
      {columns.map(key => sort.head(key, key === "status" ? "Status / files" : labels[key]))}<th>Actions</th>
    </tr></thead><tbody>{entries.length ? entries : <tr><td colSpan={span} className="statement-empty">{empty}</td></tr>}</tbody></table>
  </div>;
}
function MerchantResearch({value}:{value:string}) { const data=JSON.parse(value); return <div><strong>{data.status}</strong>{data.error&&<p>{data.error}</p>}{data.profile&&<><p>{data.profile.category}</p><p>{data.profile.address}</p><p>{data.profile.description}</p>{data.profile.sources?.map((url:string)=><a key={url} href={url} target="_blank" rel="noreferrer">{url}</a>)}</>}</div>; }
