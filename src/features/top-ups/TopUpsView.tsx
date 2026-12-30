import {FundingButton} from "../operations/OpenBalance";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, FileText, Loader2, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { PdfPreviewButton } from "@/components/PdfPreview";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { SortableTableHead, compareTableValues, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { useUrlState } from "@/lib/url-state";
import { topUpTypeLabel, isCryptoTopUp, topUpAmountDecimals, type TopUpPaymentDetails, type TopUpRequest } from "../../../shared/topUps";
import "./topUps.css";
async function request<T>(url: string, init?: RequestInit): Promise<T> { const r = await fetch(url, init); const body = await r.json(); if (!r.ok) throw new Error(body.message || "Could not load top-up requests"); return body; }
const amount = (n: number | undefined, currency: string) => n === undefined ? "—" : `${n.toLocaleString(undefined, { minimumFractionDigits: isCryptoTopUp(currency) ? 0 : 2, maximumFractionDigits: topUpAmountDecimals(currency) })} ${currency}`;
const title = (s: string) => s.split("_").map(v => v[0]?.toUpperCase() + v.slice(1)).join(" ");
const columns = ["number", "requestType", "companyName", "team", "amount", "lastThreeDaysSpend", "expectedThreeDaysSpend", "status", "createdAt"] as const;
type Sort = typeof columns[number];
const labels: Record<Sort, string> = { number: "Request", requestType: "Type", companyName: "Recipient", team: "Team / member", amount: "Amount", lastThreeDaysSpend: "Last 3 days", expectedThreeDaysSpend: "Next 3 days", status: "Status", createdAt: "Submitted" };
export function useTopUpSummary(apiBase: string, enabled: boolean) {
  const [count, setCount] = useState<number | null>(0);
  useEffect(() => { if (!enabled) return; let cancelled = false;
    const refresh = () => { if (document.visibilityState !== "visible") return; void request<{ pending: number; approved: number }>(`${apiBase}/top-ups/summary`).then(s => { if (!cancelled) setCount(s.pending + s.approved); }).catch(() => { if (!cancelled) setCount(null); }); };
    refresh(); const timer = window.setInterval(refresh, 15000); window.addEventListener("finance:top-ups-changed", refresh); return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener("finance:top-ups-changed", refresh); };
  }, [apiBase, enabled]); return count;
}
export function TopUpsView({ apiBase, administrator = false }: { apiBase: string; administrator?: boolean }) {
  const [rows, setRows] = useState<TopUpRequest[]>([]); const [busy, setBusy] = useState(true); const [error, setError] = useState(""); const [selected, setSelected] = useUrlState("topUpRequest", "");
  const [search, setSearch] = useUrlState("topUpSearch", ""); const [status, setStatus] = useUrlState("topUpStatus", "all", { allowedValues: ["all", "pending", "approved", "paid", "rejected", "deleted"] });
  const [sort, setSort] = useUrlState<Sort>("topUpSort", "createdAt", { allowedValues: columns }); const [direction, setDirection] = useUrlState<TableSortDirection>("topUpDirection", "desc", { allowedValues: ["asc", "desc"] });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTargets, setDeleteTargets] = useState<TopUpRequest[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState("");
  const deleted = status === "deleted";
  useEffect(() => { setSelectedIds([]); }, [search, status]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const result: TopUpRequest[] = []; let cursor: string | null = null;
    do { const page: { page: TopUpRequest[]; isDone: boolean; continueCursor: string } = await request(`${apiBase}/top-ups?deleted=${deleted}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal }); result.push(...page.page); cursor = page.isDone ? null : page.continueCursor; } while (cursor);
    setRows(result); setError("");
  }, [apiBase, deleted]);
  useEffect(() => { const controller = new AbortController(); let loading = false;
    const run = async () => { if (loading || document.visibilityState !== "visible") return; loading = true; try { await refresh(controller.signal); } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load requests"); } finally { loading = false; if (!controller.signal.aborted) setBusy(false); } };
    void run(); const timer = window.setInterval(run, 10000); return () => { controller.abort(); window.clearInterval(timer); };
  }, [refresh]);
  const sortValue = (r: TopUpRequest) => sort === "requestType" ? topUpTypeLabel(r) : sort === "team" ? `${r.team ?? ""} ${r.member}` : r[sort];
  const visible = rows.filter(r => (status === "deleted" ? !!r.deletedAt : !r.deletedAt && (status === "all" || r.status === status)) && [r.number, r.companyName, r.team, r.member, r.notes, r.currency, r.network, r.walletAddress].join(" ").toLowerCase().includes(search.toLowerCase())).sort((a, b) => compareTableValues(sortValue(a), sortValue(b), direction) || a.number - b.number);
  const selectable = visible.filter(r => !r.deletedAt && !["creating", "uncertain"].includes(r.draftStatus));
  const chosen = selectable.filter(r => selectedIds.includes(r._id));
  const allSelected = selectable.length > 0 && chosen.length === selectable.length;
  const detail = rows.find(r => r._id === selected);
  useEffect(()=>{
    if(administrator&&!apiBase.startsWith("/api/preview/")&&detail?.status==="pending"&&!detail.deletedAt){
      const id=detail._id;
      const timer=setTimeout(()=>void markSeen([id]),650);
      return ()=>clearTimeout(timer);
    }
  },[administrator,apiBase,detail?._id,detail?.status,detail?.deletedAt]);
  async function deleteSelected() {
    if (!deleteTargets) return;
    setDeleting(true); setDeleteError(""); let completed = 0;
    try {
      for (let offset = 0; offset < deleteTargets.length; offset += 200) {
        const batch = deleteTargets.slice(offset, offset + 200);
        await request(`${apiBase}/top-ups/delete-batch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requests: batch.map(r => ({ id: r._id, version: r.version })) }) });
        completed += batch.length;
        setSelectedIds(ids => ids.filter(id => !batch.some(r => r._id === id)));
      }
      setDeleteTargets(null);
    } catch (e) {
      setDeleteError(`${completed ? `${completed} requests deleted. ` : ""}${e instanceof Error ? e.message : "Deletion failed"} Close this dialog and review the remaining requests before retrying.`);
    } finally {
      if (completed) { setNotice(`${completed} request${completed === 1 ? "" : "s"} deleted. Restore them from Deleted requests.`); window.dispatchEvent(new Event("finance:top-ups-changed")); }
      await refresh().catch(e => setError(String(e))); setDeleting(false);
    }
  }
  async function markSeen(ids:string[]){
    setDeleting(true);
    try{
      for(let offset=0;offset<ids.length;offset+=25)await request(apiBase+"/notifications",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:ids.slice(offset,offset+25),requests:true})});
      setNotice("Notifications cleared. Approval status is unchanged.");
      setSelectedIds([]);
    }catch{setError("Could not clear all notifications.")}finally{
      setDeleting(false);window.dispatchEvent(new Event("finance:actions-changed"));
    }
  }
  const payable=chosen.filter(r=>r.status==="approved");
  async function markSelected(){
    if(!payable.length||deleting||!confirm("Record "+payable.length+" completed payments? Only approved requests will be marked paid. This updates Telegram and does not transfer funds."))return;
    setDeleting(true);setNotice("");setError("");
    const done=new Set<string>(),failed:number[]=[];
    try{
     for(const r of payable){
       try{await request(apiBase+"/top-ups/"+r._id+"/action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"paid",version:r.version})});done.add(r._id)}
       catch{failed.push(r.number)}
     }
     setSelectedIds(old=>old.filter(id=>!done.has(id)));
     await refresh();
     setNotice(done.size+" marked paid"+(failed.length?". Check requests #"+failed.join(", #"):""));
    }catch{setError("Refresh the list to verify payment status.")}finally{setDeleting(false);window.dispatchEvent(new Event("finance:top-ups-changed"))}
  }
  const deleteLabel = chosen.length ? `Delete selected (${chosen.length})` : "Delete selected";
  return <section className="panel wide-panel topup-requests">
    <header className="panel-header topup-toolbar">
      <div className="topup-heading">
        <div>
          <h2>Top-up requests</h2>
          <div className="topup-request-count">
            {chosen.length > 0 ? `${chosen.length} of ${visible.length} selected` : `${visible.length} ${visible.length === 1 ? "request" : "requests"}`}
            {administrator && !deleted && selectable.length < visible.length && (
              <InfoPopover label="Requests unavailable for deletion">Requests with a Revolut draft being created or awaiting reconciliation cannot be deleted yet.</InfoPopover>
            )}
          </div>
        </div>
        <div className="row-actions">
          <Button variant="outline" aria-label="Refresh" title="Refresh" disabled={busy} onClick={() => {
            setBusy(true);
            void refresh().catch(e => setError(String(e))).finally(() => setBusy(false));
          }}>
            <RefreshCw className={busy ? "spin" : ""} size={15} /><span className="topup-action-label">Refresh</span>
          </Button>
          <a className="secondary-button" aria-label="Request form" title="Request form" href="/top-up" target="_blank" rel="noreferrer">
            <ExternalLink size={15} /><span className="topup-form-label">Request form</span>
          </a>
        </div>
      </div>
      <div className="topup-list-controls">
        <Input aria-label="Search top-up requests" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} />
        <NativeSelect aria-label="Filter top-up status" value={status} onValueChange={value => setStatus(value as typeof status)}>
          <NativeSelectOption value="all">All statuses</NativeSelectOption>
          <NativeSelectOption value="pending">Pending approval</NativeSelectOption>
          <NativeSelectOption value="approved">Approved · awaiting payment</NativeSelectOption>
          <NativeSelectOption value="paid">Paid</NativeSelectOption>
          <NativeSelectOption value="rejected">Rejected</NativeSelectOption>
          <NativeSelectOption value="deleted">Deleted requests</NativeSelectOption>
        </NativeSelect>
        {administrator && !deleted && <>
          <Button className="topup-select-all" variant="outline" disabled={!selectable.length || deleting} onClick={() => setSelectedIds(allSelected ? [] : selectable.map(r => r._id))}>
            {allSelected ? "Clear selection" : "Select all"}
          </Button>
          {chosen.some(r=>r.status==="pending")&&<Button disabled={deleting} variant="outline" onClick={()=>markSeen(chosen.filter(r=>r.status==="pending").map(r=>r._id))}>Read</Button>}
          {<Button data-bulk-paid="true" className="primary-button" disabled={deleting||!payable.length} onClick={markSelected}>Mark paid · {payable.length}</Button>}
          {!!chosen.length&&<Button variant="destructive" aria-label={deleteLabel} title={deleteLabel} disabled={!chosen.length || deleting} onClick={() => { setDeleteTargets(chosen); setDeleteError(""); }}>
            <Trash2 size={15} /><span className="topup-action-label">{deleteLabel}</span>
          </Button>}
        </>}
      </div>
    </header>
    {!deleted&&!busy&&<div className="review-chips">{(["all","pending","approved","paid"] as const).map((s,i)=><button type="button" key={s} aria-pressed={status===s} onClick={()=>{setStatus(s);setSelectedIds([])}}>{["All requests","Approval","Awaiting payment","Paid"][i]} · {rows.filter(r=>!r.deletedAt&&(s==="all"||s===r.status)).length}</button>)}</div>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {busy && !rows.length ? <p role="status"><Loader2 className="spin" size={18} /> Loading requests…</p> :
      <div className="table-wrap">
        <table className="data-table topup-request-table">
          <thead>
            <tr>
              {administrator && !deleted && <th scope="col"><Checkbox aria-label="Select all matching deletable requests" disabled={!selectable.length || deleting} checked={allSelected} indeterminate={!allSelected && chosen.length > 0} onCheckedChange={checked => setSelectedIds(checked === true ? selectable.map(r => r._id) : [])} /></th>}
              {columns.map(key => (
                <SortableTableHead key={key} sortKey={key} activeSortKey={sort} direction={direction}
                  onSort={key => {
                    setDirection(sort === key && direction === "asc" ? "desc" : "asc");
                    setSort(key);
                  }}>
                  {labels[key]}
                </SortableTableHead>
              ))}
              <th scope="col">Invoice</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(r => {
              const created = new Date(r.createdAt);
              return <tr key={r._id}>
                {administrator && !deleted && <td className="topup-choice"><Checkbox aria-label={`Select request #${r.number}`} disabled={deleting || !selectable.some(item => item._id === r._id)} checked={chosen.some(item => item._id === r._id)} onCheckedChange={checked => setSelectedIds(ids => checked === true ? [...ids.filter(id => id !== r._id), r._id] : ids.filter(id => id !== r._id))} /></td>}
                <td className="topup-number"><Button variant="link" onClick={() => setSelected(r._id)}>#{r.number}</Button></td>
                <td className="topup-type">{topUpTypeLabel(r)}</td>
                <td className="topup-recipient">
                  <Button className="topup-company-button" variant="link" onClick={() => setSelected(r._id)}>{r.companyName}</Button>
                  {!r.kind && !r.providerId && !isCryptoTopUp(r.currency) && <small>New provider · awaiting approval</small>}
                </td>
                <td className="topup-member">{r.team}<small>{r.member}</small></td>
                <td className="topup-sum">{amount(r.amount, r.currency)}</td>
                <td className="topup-previous"><small>{labels.lastThreeDaysSpend} · USD</small>{amount(r.lastThreeDaysSpend, "USD")}</td>
                <td className="topup-next"><small>{labels.expectedThreeDaysSpend} · USD</small>{amount(r.expectedThreeDaysSpend, "USD")}</td>
                <td className="topup-state">
                  <span className={`status-pill ${r.status === "paid" ? "good" : "warning"}`}>{title(r.status)}</span>
                  {administrator&&r.proof&&<a href={apiBase+"/top-ups/"+r._id+"/proof"} target="_blank" rel="noreferrer">Payment proof · {r.proof.actor}</a>}
    {r.matchedBankId&&<small>Confirmed by bank · {r.matchedBankId}</small>}
    {administrator&&r.status==="paid"&&!r.deletedAt&&<FundingButton request={r}/>}
    {r.notificationError && <small className="inline-error">Telegram delivery failed</small>}
                </td>
                <td className="topup-created">{created.toLocaleDateString()}<small>{created.toLocaleTimeString()}</small></td>
                <td className="topup-invoice">{!r.documentId || !r.fileName ? "—" : r.contentType === "application/pdf" ? <PdfPreviewButton sourceUrl={`${apiBase}/top-ups/${r._id}/invoice`} fileName={r.fileName} /> : <a href={`${apiBase}/top-ups/${r._id}/invoice`} target="_blank" rel="noreferrer">View invoice</a>}</td>
              </tr>;
            })}
            {!visible.length && <tr><td colSpan={columns.length + 1 + (administrator && !deleted ? 1 : 0)}>
              No top-up requests{search || status !== "all" ? " match these filters" : " yet"}.
            </td></tr>}
          </tbody>
        </table>
      </div>}
    {deleteTargets && <Dialog open onOpenChange={open => { if (!open && !deleting) setDeleteTargets(null); }}><DialogContent><DialogTitle>Delete {deleteTargets.length} selected request{deleteTargets.length === 1 ? "" : "s"}?</DialogTitle><p>These requests will move to Deleted requests and can be restored. Invoices and history will be retained. Existing Revolut drafts must be managed in Revolut.</p><p>Requests {deleteTargets.map(r => `#${r.number}`).join(", ")}</p>{deleteError && <p role="alert" className="inline-error">{deleteError}</p>}<div className="row-actions"><Button variant="outline" disabled={deleting} onClick={() => setDeleteTargets(null)}>{deleteError ? "Close" : "Cancel"}</Button><Button variant="destructive" disabled={deleting || !!deleteError} onClick={() => void deleteSelected()}>{deleting ? "Deleting…" : `Delete ${deleteTargets.length} requests`}</Button></div></DialogContent></Dialog>}
    {detail && <TopUpDetail key={detail._id} record={detail} apiBase={apiBase} administrator={administrator} onClose={() => setSelected("")} onSaved={() => { void refresh(); window.dispatchEvent(new Event("finance:top-ups-changed")); }} />}
  </section>;
}
function TopUpDetail({ record: r, apiBase, administrator, onClose, onSaved }: { record: TopUpRequest; apiBase: string; administrator: boolean; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""); const [adjust, setAdjust] = useState(String(r.amount)); const [draftReview, setDraftReview] = useState(false); const [confirmDelete, setConfirmDelete] = useState(false);
  const [walletCopied, setWalletCopied] = useState(false);
  const [walletCopyError, setWalletCopyError] = useState("");
  useEffect(() => {
    if (!walletCopied) return;
    const timer = window.setTimeout(() => setWalletCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [walletCopied]);
  async function copyWalletAddress() {
    if (!r.walletAddress?.trim()) return;
    setWalletCopied(false); setWalletCopyError("");
    try {
      await navigator.clipboard.writeText(r.walletAddress);
      setWalletCopied(true);
    } catch {
      setWalletCopyError("Could not copy the wallet address. Allow clipboard access in your browser and try again.");
    }
  }
  async function act(action: "approve" | "adjust" | "paid" | "reject") { setBusy(true); setError(""); try { await request(`${apiBase}/top-ups/${r._id}/action`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, version: r.version, ...(action === "adjust" ? { amount: Number(adjust) } : {}) }) }); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } finally { setBusy(false); } }
  async function changeDeleted() { setBusy(true); setError(""); try { await request(`${apiBase}/top-ups/${r._id}/${r.deletedAt ? "restore" : "delete"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: r.version }) }); onSaved(); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } finally { setBusy(false); } }
  const crypto = isCryptoTopUp(r.currency);
  const values: [string, string][] = [["Request type", topUpTypeLabel(r)], [r.kind ? "Destination" : crypto ? "Recipient" : "Company", r.companyName], ["Priority", r.priority], ["Member", r.member], ["Team", r.team], ["Amount", amount(r.amount, r.currency)], ["Status", title(r.status)],
    ...(r.kind === "flex_cognitive" ? [["Last reported balance at request", amount(r.openBalance, r.currency)]] as [string, string][] : crypto ? [["Network", r.network ?? "—"], ["Wallet address", r.walletAddress ?? "—"]] as [string, string][] : [["Send from", r.entity === "dn" ? "Digital Nudge OU" : "LoveMeDo BV"], ["Commission", r.commission ?? "—"], ["Open balance", amount(r.openBalance, r.currency)], ["Last three days spend", amount(r.lastThreeDaysSpend, "USD")], ["Expected next three days", amount(r.expectedThreeDaysSpend, "USD")], ["Payment method", r.paymentMethod || "Not specified"], ["BM names", r.bmNames.join(", ") || "—"], ["Account names", r.accountNames.join(", ") || "—"]] as [string, string][]),
    ["Telegram", r.notificationError?"Update failed · "+r.notificationError:"No error reported"],["Proof",r.proof?"Attached by "+r.proof.actor:r.documentId?"Request document":"Optional"],["Bank",r.matchedBankId?"Matched":"No linked transaction"],["Funding",r.status!=="paid"?"Not yet paid":crypto?"Verify USD allocation":"Check team allocation in Open Balance"],["Submitted", new Date(r.createdAt).toLocaleString()], ["Original amount", amount(r.originalAmount, r.currency)]];
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="topup-detail"><DialogTitle>{topUpTypeLabel(r)} request #{r.number}</DialogTitle><dl className="topup-detail-grid">{values.map(([key, value]) => key === "Wallet address" ? <div key={key} className="topup-wallet-detail"><dt>{key}</dt><dd><div className="topup-wallet-value"><span>{value}</span>{r.walletAddress?.trim() && <Button type="button" variant="outline" size="sm" aria-label="Copy wallet address" onClick={() => void copyWalletAddress()}>{walletCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}<span aria-live="polite">{walletCopied ? "Copied" : "Copy"}</span></Button>}</div>{walletCopyError && <p className="inline-error" role="alert">{walletCopyError}</p>}</dd></div> : <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    {r.wiseLink && <p><a href={r.wiseLink} target="_blank" rel="noreferrer">Wise payment link <ExternalLink size={13} /></a></p>}{r.notes && <><h3>Notes</h3><p style={{ whiteSpace: "pre-wrap" }}>{r.notes}</p></>}
    {r.documentId && r.fileName && <div className="row-actions">{r.contentType === "application/pdf" ? <PdfPreviewButton sourceUrl={`${apiBase}/top-ups/${r._id}/invoice`} fileName={r.fileName} /> : <a href={`${apiBase}/top-ups/${r._id}/invoice`} target="_blank" rel="noreferrer">View invoice</a>}<a href={`/?page=documents&documentSearch=${encodeURIComponent(r.fileName)}`}><FileText size={14} /> View in Documents</a></div>}
    {r.notificationError && <p className="inline-error" role="alert">{r.notificationError} {administrator && <Button variant="link" onClick={() => { void request(`${apiBase}/top-ups/${r._id}/retry-notification`, { method: "POST" }).then(onSaved).catch(e => setError(String(e))); }}>Retry notification</Button>}</p>}
    {administrator && !r.deletedAt && r.status === "pending" && <div className="row-actions"><Button className="primary-button" disabled={busy} onClick={() => void act("approve")}><Check size={15} /> Approve</Button><Button variant="destructive" disabled={busy} onClick={() => void act("reject")}>Reject</Button><Input aria-label="Adjusted amount" type="number" min={10 ** -topUpAmountDecimals(r.currency)} step={10 ** -topUpAmountDecimals(r.currency)} value={adjust} onChange={e => setAdjust(e.target.value)} /><Button variant="outline" disabled={busy || Number(adjust) === r.amount} onClick={() => void act("adjust")}>Adjust amount</Button></div>}
    {administrator && !r.deletedAt && r.status === "approved" && <div className="row-actions"><Button className="primary-button" disabled={busy || ["creating", "uncertain"].includes(r.draftStatus)} onClick={() => void act("paid")}>Mark paid</Button><InfoPopover label="Marking a top-up paid">Records your confirmation that this payment was completed elsewhere. This button does not send money or alter the bank ledger.</InfoPopover></div>}
    {!r.kind && !crypto && <><h3>Revolut draft <InfoPopover label="Revolut draft details">Revolut and bank transfer requests prepare an unsent draft after approval. The invoice stays in Documents; the Revolut payment draft endpoint does not accept file attachments. Your finance team must review and send the draft in Revolut. The approved request amount is used even if the invoice total differs. A saved Revolut recipient can be used when invoice details are unreadable. An interrupted draft response requires checking Revolut before proceeding.</InfoPopover></h3><p><span className="status-pill">{title(r.draftStatus)}</span>{r.draftId && <> · {r.draftId}</>}</p>{r.draftError && <p className="inline-error" role="alert">{r.draftError}</p>}{r.draftWarning && <p role="status">{r.draftWarning}</p>}
    {administrator && !r.deletedAt && r.status === "approved" && ["needs_review", "failed"].includes(r.draftStatus) && <Button variant="outline" onClick={() => setDraftReview(v => !v)}>{draftReview ? "Close draft review" : "Review invoice and prepare draft"}</Button>}
    {draftReview && !r.deletedAt && <DraftReview apiBase={apiBase} record={r} onSaved={onSaved} />}
    {administrator && !r.deletedAt && r.status === "approved" && r.draftStatus === "uncertain" && <DraftReconciliation apiBase={apiBase} record={r} onSaved={onSaved} />}
    </>}
    {r.deletedAt && <p role="status">Deleted by {r.deletedBy} · {new Date(r.deletedAt).toLocaleString()}</p>}
    {administrator && <div className="topup-delete-actions">{r.deletedAt ? <Button variant="outline" disabled={busy} onClick={() => void changeDeleted()}><Undo2 size={15} /> Restore request</Button> : confirmDelete ? <><p>Delete request #{r.number}? You can restore it from Deleted requests. Its invoice and history will remain available.{r.draftId && " Its Revolut draft will remain in Revolut and must be reviewed there."}</p><div className="row-actions"><Button variant="outline" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="destructive" disabled={busy} onClick={() => void changeDeleted()}>{busy ? "Deleting…" : "Delete request"}</Button></div></> : <Button variant="outline" disabled={busy || ["creating", "uncertain"].includes(r.draftStatus)} onClick={() => setConfirmDelete(true)}><Trash2 size={15} /> Delete request</Button>}</div>}
    {error && <p className="inline-error" role="alert">{error}</p>}<h3>History</h3><ul className="topup-events">{r.events.map((e, i) => <li key={i}><span>{title(e.action)} · {e.actor} · {amount(e.amount, r.currency)}</span><time dateTime={e.at}>{new Date(e.at).toLocaleString()}</time></li>)}</ul>
  </DialogContent></Dialog>;
}
function DraftReview({ record: r, apiBase, onSaved }: { record: TopUpRequest; apiBase: string; onSaved: () => void }) {
  const [details, setDetails] = useState<TopUpPaymentDetails>(r.paymentDetails ?? { payerEntity: "", beneficiary: "", iban: "", bic: "", reference: "", amount: null, currency: r.currency, notes: "" }); const [account, setAccount] = useState(""); const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string; state: string }[]>([]); const [reviewed, setReviewed] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [bankFormat, setBankFormat] = useState(r.paymentDetails?.accountNumber ? "us" : "iban");
  useEffect(() => { let cancelled = false; void request<typeof accounts>(`${apiBase}/top-ups/${r._id}/draft-options`).then(a => { if (!cancelled) setAccounts(a.filter(a => a.currency === r.currency && a.state === "active")); }).catch(e => { if (!cancelled) setError(String(e)); }); return () => { cancelled = true; }; }, [apiBase, r._id, r.currency]);
  return <form className="topup-draft-form" onSubmit={async e => { e.preventDefault(); setBusy(true); setError(""); try { await request(`${apiBase}/top-ups/${r._id}/draft`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ details, sourceAccountId: account, reviewed }) }); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Draft failed"); } finally { setBusy(false); } }}>
    <p>Invoice payer: <strong>{details.payerEntity === "dn" ? "Digital Nudge OU" : details.payerEntity === "lmd" ? "LoveMeDo BV" : "Needs verification"}</strong></p><p>Draft amount: <strong>{amount(r.amount, r.currency)}</strong></p><label>Beneficiary<Input required maxLength={200} value={details.beneficiary} onChange={e => { setDetails({ ...details, beneficiary: e.target.value }); setReviewed(false); }} /></label>
    <label>Bank account format<select value={bankFormat} onChange={e => { const value = e.target.value; setBankFormat(value); setDetails({ ...details, iban: "", accountNumber: "", routingNumber: "", bankCountry: value === "us" ? "US" : "" }); setReviewed(false); }}><option value="iban">IBAN</option><option value="us">US account · ABA routing</option></select></label>
    {(bankFormat === "us" ? ["accountNumber", "routingNumber"] as const : ["iban", "bic"] as const).map(key => <label key={key}>{({ iban: "Invoice beneficiary IBAN", bic: "BIC", accountNumber: "US account number", routingNumber: "ABA routing number" })[key]}<Input required={key !== "bic"} maxLength={200} value={details[key] ?? ""} onChange={e => { setDetails({ ...details, [key]: e.target.value }); setReviewed(false); }} /></label>)}
    <label>Payment reference<Input required maxLength={100} value={details.reference} onChange={e => { setDetails({ ...details, reference: e.target.value }); setReviewed(false); }} /></label>
    <label>Funding account<select required value={account} onChange={e => { setAccount(e.target.value); setReviewed(false); }}><option value="">Select account</option>{accounts.map(a => <option value={a.id} key={a.id}>{a.name} · {a.currency} · {a.id.slice(-8)}</option>)}</select></label>
    <label><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required /> I verified the invoice, approved amount, beneficiary and funding account for {r.entity === "dn" ? "Digital Nudge OU" : "LoveMeDo BV"}.</label>
    <Button className="primary-button" disabled={busy || !reviewed || !account}>{busy ? "Preparing…" : "Create unsent Revolut draft"}</Button>{error && <p className="inline-error" role="alert">{error}</p>}
  </form>;
}

function DraftReconciliation({ record, apiBase, onSaved }: { record: TopUpRequest; apiBase: string; onSaved: () => void }) {
  const [draftId, setDraftId] = useState(""); const [confirmed, setConfirmed] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  return <form className="topup-draft-form" onSubmit={async e => { e.preventDefault(); setBusy(true); setError(""); try { await request(`${apiBase}/top-ups/${record._id}/reconcile-draft`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftId: draftId.trim(), confirmedNoDraft: confirmed }) }); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Reconciliation failed"); } finally { setBusy(false); } }}>
    <label>Existing Revolut draft ID<Input value={draftId} onChange={e => setDraftId(e.target.value)} placeholder="Paste the matching draft ID, if one exists" /></label>
    {!draftId.trim() && <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> I checked Revolut and confirmed no draft was created for this request.</label>}
    <Button variant="outline" disabled={busy || (!draftId.trim() && !confirmed)}>{busy ? "Checking…" : "Reconcile draft result"}</Button>{error && <p className="inline-error" role="alert">{error}</p>}
  </form>;
}
