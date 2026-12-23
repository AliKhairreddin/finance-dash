import { useStatementAccounts } from "./StatementAccountContext";
import { simpleStatementText, statementFieldLabel, statementOrigin, statementActionLabel } from "./statementWords";
import { useEffect, useRef, useState } from "react";
import { Download, FileText, Link2, Loader2, RefreshCw, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PdfPreviewButton } from "@/components/PdfPreview";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { statementAccounts, statementContext } from "../../../shared/statements";
import type { StatementAudit, StatementDocument, StatementEvidence, StatementLink, StatementList } from "../../../shared/statements";
import { TransactionFields, companyName, companyOptions, displayAmount, transactionDraft, transactionPayload, type StatementTransaction } from "./StatementTransactions";
import { ErrorMessage, SelectField, StatementModal, StatusPill, SubmitButton, jsonRequest, statementRequest, useStatementSort } from "./StatementUi";

export function OriginalFile({ document }: { document: StatementDocument }) {
  const url = `/api/statements/documents/${document._id}/file`;
  return <div className="row-actions">{document.contentType === "application/pdf" ? <PdfPreviewButton sourceUrl={url} fileName={document.fileName} /> : <a href={`${url}?inline=1`} target="_blank" rel="noreferrer">View original</a>}<a className="statement-file-link" href={url} download={document.fileName} aria-label={`Download ${document.fileName}`}><Download size={14} />Download</a></div>;
}

export function EvidenceTable({ evidence }: { evidence: StatementEvidence[] }) {
  const sort = useStatementSort("evidence", ["field", "value", "quote", "page"] as const, "page", "asc");
  if (!evidence.length) return <p className="statement-muted">No details have been read from this file yet.</p>;
  return <div className="table-wrap"><table className="data-table statement-evidence"><thead><tr>{sort.head("field", "Detail")}{sort.head("value", "Value found")}{sort.head("quote", "Text in the file")}{sort.head("page", "Page")}</tr></thead><tbody>{[...evidence].sort((a, b) => sort.compare(a[sort.sort], b[sort.sort])).map((item, index) => <tr key={index}><td>{statementFieldLabel(item.field)}</td><td>{item.value}</td><td>{item.quote}</td><td>{item.page ?? "—"}</td></tr>)}</tbody></table></div>;
}

export function DocumentsTable({ documents, companyId, pending, onSaved }: { documents: StatementDocument[]; companyId: string; pending?: boolean; onSaved: () => void }) {
  const [review, setReview] = useState<StatementDocument | null>(null);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("item");
    if (!pending || !id || !/^[a-z0-9]+$/i.test(id)) return;
    let active = true;
    void statementRequest<StatementDocument>(`/documents/${id}`).then(doc => {
      if (active) setReview(doc);
    }).catch(() => { if (active) setLoadError("Document unavailable."); });
    return () => { active = false; };
  }, [pending]);
  const sort = useStatementSort("documents", ["fileName", "companyId", "sender", "subject", "documentType", "origin", "createdAt", "status", "transactionIds"] as const, "createdAt");
  const context = statementContext(companyId);
  const rows = documents.filter(row => (!context.companyId || row.companyId === context.companyId) && (!context.financialAccountId || row.financialAccountId === context.financialAccountId) && (!pending || row.status !== "ready")).sort((a, b) => sort.compare(sort.sort === "companyId" ? companyName(a.companyId) : sort.sort === "transactionIds" ? a.transactionIds.length : a[sort.sort], sort.sort === "companyId" ? companyName(b.companyId) : sort.sort === "transactionIds" ? b.transactionIds.length : b[sort.sort]));
  return <section className="statement-panel"><div className="statement-section-heading"><h2>{pending ? "Needs checking" : "Documents & invoices"}</h2><InfoPopover label="Documents and payment">Invoices and receipts help you check transactions. Adding a file or choosing its company does not mark it paid. Check and confirm bank statement rows before adding them.</InfoPopover></div>
    <div className="table-wrap"><table className="data-table"><thead><tr>{sort.head("fileName", "Document")}{sort.head("companyId", "Company / account")}{sort.head("sender", "Sender")}{sort.head("subject", "Subject")}{sort.head("documentType", "Type")}{sort.head("origin", "Added from")}{sort.head("createdAt", "Received")}{sort.head("status", "Status")}{sort.head("transactionIds", "Transactions")}<th>Actions</th></tr></thead><tbody>{rows.map(row => <tr key={row._id}><td><button className="statement-text-button statement-file-name" onClick={() => setReview(row)}><FileText size={15} />{row.fileName}</button>{row.error && <span className="statement-row-error">{simpleStatementText(row.error)}</span>}</td><td>{companyName(row.financialAccountId||row.companyId)}</td><td>{row.sender||"—"}</td><td>{row.subject||"—"}</td><td>{row.documentType.replaceAll("_", " ")}</td><td>{statementOrigin(row.origin)}</td><td>{new Date(row.createdAt).toLocaleString()}</td><td><StatusPill value={row.status} /></td><td>{row.transactionIds.length}</td><td><Button variant="ghost" size="sm" onClick={() => setReview(row)}>Check</Button></td></tr>)}{!rows.length && <tr><td colSpan={8} className="statement-empty">{pending ? "No documents awaiting review." : "No documents in this view."}</td></tr>}</tbody></table></div>
    <ErrorMessage error={loadError} />
    {review && <DocumentReview document={review} onClose={() => setReview(null)} onSaved={onSaved} />}
  </section>;
}

export function DocumentReview({ document, onClose, onSaved }: { document: StatementDocument; onClose: () => void; onSaved: () => void }) {
  const accounts=useStatementAccounts();
  const [companyId, setCompany] = useState(document.companyId || ""), [documentType, setType] = useState(document.documentType);
  const [financialAccountId, setAccount] = useState(document.financialAccountId ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const initial = (() => { try { return JSON.parse(document.extracted || "{}"); } catch { return {}; } })() as { amount?: string | number; currency?: string; counterparty?: string; reference?: string; issueDate?: string; dueDate?: string };
  const [amount, setAmount] = useState(String(initial.amount ?? "")), [currency, setCurrency] = useState(initial.currency || "");
  const [metadata, setMetadata] = useState({ counterparty: initial.counterparty || "", reference: initial.reference || "", issueDate: initial.issueDate || "", dueDate: initial.dueDate || "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  return <StatementModal title={document.fileName} onClose={onClose} busy={busy} wide>
    <div className="statement-document-toolbar"><StatusPill value={document.status} /><OriginalFile document={document} />{(["failed", "needs_review"].includes(document.status) || document.quarantined) && <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await statementRequest(`/documents/${document._id}/retry`, jsonRequest("POST", { releaseQuarantine: document.quarantined })); onSaved(); onClose(); } catch (err) { setError(err instanceof Error ? err.message : "Retry failed"); } finally { setBusy(false); } }}><RefreshCw size={14} />{document.quarantined ? "Allow AI to read file" : "Read file again"}</Button>}</div>
    {document.origin === "email" && <dl className="statement-provenance"><div><dt>Sender</dt><dd>{document.sender || "Not recorded"}</dd></div><div><dt>Subject</dt><dd>{document.subject || "No subject"}</dd></div><div><dt>Message</dt><dd>{document.messageId || "Not recorded"}</dd></div><div><dt>Original email</dt><dd><a href={`/api/statements/documents/${document._id}/email`}>Download original email</a></dd></div></dl>}
    {document.reviewReasons.length > 0 && <div className="statement-validation"><strong>Needs checking</strong><ul>{document.reviewReasons.map((reason, index) => <li key={index}>{simpleStatementText(reason)}</li>)}</ul></div>}
    <ErrorMessage error={error || document.error || ""} />
    <DocumentSuggestions document={document}/><EvidenceTable evidence={document.evidence} />
    {document.extracted && <details className="statement-extraction"><summary>All details read from the file</summary><pre>{formatExtraction(document.extracted)}</pre></details>}
    <form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { await statementRequest(`/documents/${document._id}`, jsonRequest("PATCH", { companyId: companyId || undefined, financialAccountId: financialAccountId || undefined, documentType, reviewed: confirmed, amount: amount || undefined, currency: currency || undefined, extracted: JSON.stringify({ ...initial, ...metadata }) })); onSaved(); onClose(); } catch (err) { setError(err instanceof Error ? err.message : "Review could not be saved"); } finally { setBusy(false); } }}>
      <div className="statement-fields"><SelectField label="Company" value={companyId} onChange={v => { setCompany(v); setAccount(""); }} options={companyOptions} /><SelectField label="Financial account" value={financialAccountId} onChange={setAccount} options={[{value:"",label:"Unresolved / unspecified"},...accounts.filter(a=>a.companyId===companyId).map(a=>({value:a.id,label:a.name}))]} /><SelectField label="Document type" value={documentType} onChange={value => setType(value as typeof documentType)} options={[{ value: "unknown", label: "Unknown" }, { value: "invoice", label: "Invoice" }, { value: "receipt", label: "Receipt" }, { value: "bank_statement", label: "Bank statement" }, { value: "supporting", label: "Other document" }]} /><label>Document amount<Input inputMode="decimal" value={amount} required={confirmed && ["invoice", "receipt"].includes(documentType)} onChange={event => setAmount(event.target.value)} /></label><label>Currency<Input pattern="[A-Z]{3,4}" maxLength={4} value={currency} required={confirmed && ["invoice", "receipt"].includes(documentType)} onChange={event => setCurrency(event.target.value.toUpperCase())} /></label>{([["counterparty", "Paid to / received from"], ["reference", "Document reference"], ["issueDate", "Document date"], ["dueDate", "Due date"]] as const).map(([key, label]) => <label key={key}>{label}<Input type={key.endsWith("Date") ? "date" : "text"} value={metadata[key]} onChange={event => setMetadata(current => ({ ...current, [key]: event.target.value }))} /></label>)}</div>
      <label className="statement-checkbox"><Checkbox checked={confirmed} onCheckedChange={value => setConfirmed(Boolean(value))} /><span>I checked the original file and fixed the problems shown here.</span></label>
      <div className="statement-dialog-footer"><Button type="button" variant="outline" onClick={() => setLinking(true)} disabled={busy || document.status !== "ready"}><Link2 size={15} />Link a transaction</Button><SubmitButton busy={busy} disabled={document.quarantined || ["queued", "processing"].includes(document.status)}>Save review</SubmitButton></div>
    </form>
    {linking && <DocumentLink document={document} onClose={() => setLinking(false)} onSaved={() => { onSaved(); onClose(); }} />}
  </StatementModal>;
}

function formatExtraction(value: string): string { try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; } }

function DocumentLink({ document, onClose, onSaved }: { document: StatementDocument; onClose: () => void; onSaved: () => void }) {
  const [query, setQuery] = useState(""), [rows, setRows] = useState<StatementTransaction[]>([]), [selected, setSelected] = useState("");
  const [amount, setAmount] = useState(""), [note, setNote] = useState("");
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [limited, setLimited] = useState(false);
  useEffect(() => { const abort = new AbortController(); setLoading(true); const params = new URLSearchParams({ search: query, limit: "50", ...(document.companyId ? { companyId: document.companyId } : {}), ...(document.financialAccountId ? {financialAccountId: document.financialAccountId} : {}) }); void statementRequest<StatementList>(`/transactions?${params}`, { signal: abort.signal }).then(result => { setRows(result.transactions.filter(row => row.status !== "completed")); setLimited(result.hasMore || result.truncated); setError(""); }).catch(err => { if (!abort.signal.aborted) setError(String(err instanceof Error ? err.message : err)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); }); return () => abort.abort(); }, [query, document.companyId, document.financialAccountId]);
  return <StatementModal title="Link document to transaction" onClose={onClose} busy={busy}><form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { await statementRequest(`/documents/${document._id}/link`, jsonRequest("POST", { transactionId: selected, amount: amount || undefined, note: note || undefined })); onSaved(); } catch (err) { setError(err instanceof Error ? err.message : "Link failed"); } finally { setBusy(false); } }}><label>Search transactions<Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Description or reference" /></label><SelectField label="Transaction" value={selected} options={[{ value: "", label: loading ? "Loading transactions…" : "Choose transaction" }, ...rows.map(row => ({ value: row._id, label: `${row.date} · ${row.description} · ${displayAmount(row.amountMinor, row.currency)}` }))]} onChange={setSelected} />{limited && <p className="statement-warning">Showing a limited set of transactions. Refine the search to find an older record.</p>}<div className="statement-fields"><label>Amount to link<Input inputMode="decimal" placeholder="Remaining transaction amount" value={amount} onChange={event => setAmount(event.target.value)} /></label><label>Note<Input value={note} onChange={event => setNote(event.target.value)} /></label></div><ErrorMessage error={error} /><div className="statement-dialog-footer"><SubmitButton busy={busy} disabled={!selected || loading}>Link evidence</SubmitButton></div></form></StatementModal>;
}

export function TransactionReview({ transaction, documents, focusFiles, onClose, onSaved }: { transaction: StatementTransaction; focusFiles?: boolean; documents: StatementDocument[]; onClose: () => void; onSaved: () => void }) {
  const evidence = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusFiles) return;
    const frame = requestAnimationFrame(() => {
      evidence.current?.focus({ preventScroll: true });
      evidence.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusFiles]);
  const [draft, setDraft] = useState(() => transactionDraft(transaction));
  const [reviewed, setReviewed] = useState(false);
  const [documentId, setDocument] = useState(""), [amount, setAmount] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [audit, setAudit] = useState<StatementAudit[]>([]), [auditError, setAuditError] = useState("");
  const [reviewDoc, setReviewDoc] = useState<StatementDocument | null>(null);
  const [extraDocuments, setExtraDocuments] = useState<StatementDocument[]>([]);
  const [links, setLinks] = useState<StatementLink[]>([]);
  const [candidates, setCandidates] = useState<StatementDocument[]>([]), [candidatePage, setCandidatePage] = useState({ continueCursor: "", isDone: true }), [candidateBusy, setCandidateBusy] = useState(false);
  const linkSort = useStatementSort("linkedEvidence", ["file", "amount", "currency", "note"] as const, "file", "asc");
  const linked = [...new Map([...documents, ...extraDocuments].map(doc => [doc._id, doc])).values()].filter(doc => transaction.documentIds.includes(doc._id));
  const available = candidates.filter(doc => doc.status === "ready" && doc.financialAccountId === transaction.financialAccountId && !transaction.documentIds.includes(doc._id) && (!doc.companyId || doc.companyId === transaction.companyId));
  useEffect(() => { const abort = new AbortController(); void statementRequest<StatementAudit[]>(`/audit?entityId=${encodeURIComponent(transaction._id)}`, { signal: abort.signal }).then(setAudit).catch(err => { if (!abort.signal.aborted) setAuditError(err instanceof Error ? err.message : "History unavailable"); }); return () => abort.abort(); }, [transaction._id]);
  useEffect(() => { const abort = new AbortController(); void Promise.all(transaction.documentIds.filter(id => !documents.some(doc => doc._id === id)).map(id => statementRequest<StatementDocument>(`/documents/${id}`, { signal: abort.signal }))).then(setExtraDocuments).catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Linked documents unavailable"); }); return () => abort.abort(); }, [transaction.documentIds, documents]);
  useEffect(() => { const abort = new AbortController(); void statementRequest<StatementLink[]>(`/transactions/${transaction._id}/links`, { signal: abort.signal }).then(setLinks).catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Allocations unavailable"); }); return () => abort.abort(); }, [transaction._id]);
  useEffect(() => { const abort = new AbortController(); setCandidateBusy(true); void statementRequest<{ documents: StatementDocument[]; continueCursor: string; isDone: boolean }>(`/documents?companyId=${transaction.companyId || "all"}`, { signal: abort.signal }).then(result => { setCandidates(result.documents); setCandidatePage(result); }).catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Documents unavailable"); }).finally(() => { if (!abort.signal.aborted) setCandidateBusy(false); }); return () => abort.abort(); }, [transaction.companyId]);
  const sortedLinks = linked.map(doc => ({ doc, link: links.find(link => link.documentId === doc._id) })).sort((a, b) => linkSort.compare(linkSort.sort === "file" ? a.doc.fileName : linkSort.sort === "amount" ? a.link?.amountMinor : a.link?.[linkSort.sort], linkSort.sort === "file" ? b.doc.fileName : linkSort.sort === "amount" ? b.link?.amountMinor : b.link?.[linkSort.sort]));
  return <StatementModal title="Review transaction" onClose={onClose} busy={busy} wide>
    <div className="statement-document-toolbar"><StatusPill value={transaction.status} /><span className="statement-muted">{statementOrigin(transaction.origin)} · created by {transaction.createdBy}</span>{transaction.importId && <a href={`/api/statements/imports/${transaction.importId}/file`} className="statement-file-link"><Download size={14} />Original statement</a>}</div>
    {transaction.reviewReasons.length > 0 && <div className="statement-validation"><ul>{transaction.reviewReasons.map((reason, index) => <li key={index}>{simpleStatementText(reason)}</li>)}</ul></div>}
    {transaction.sourceCorrectionJson&&<div className="statement-validation"><strong>Updated Revolut record</strong><p>{(()=>{const r=JSON.parse(transaction.sourceCorrectionJson);return `${r.date} · ${r.counterparty||r.description} · ${r.direction==="out"?"−":"+"}${displayAmount(r.amountMinor,r.currency)} · ${r.status}`})()}</p><Button type="button" variant="outline" onClick={()=>{setDraft(transactionDraft(JSON.parse(transaction.sourceCorrectionJson!)));setReviewed(false)}}>Use updated values for review</Button></div>}
    <form onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { await statementRequest(`/transactions/${transaction._id}`, jsonRequest("PATCH", { ...transactionPayload(draft), revision: transaction.revision, reviewed })); onSaved(); onClose(); } catch (err) { setError(err instanceof Error ? err.message : "Transaction could not be saved"); } finally { setBusy(false); } }}>
      <TransactionFields draft={draft} onChange={setDraft} disabled={busy || transaction.status === "completed"} />{transaction.status !== "completed" && <label className="statement-checkbox"><Checkbox checked={reviewed} onCheckedChange={value => setReviewed(Boolean(value))} /><span>I checked this transaction and fixed the problems shown here.</span></label>}<ErrorMessage error={error} /><div className="statement-dialog-footer"><SubmitButton busy={busy} disabled={transaction.status === "completed"}>Save changes</SubmitButton></div>
    </form>
    <section ref={evidence} tabIndex={-1} aria-label="Transaction documents" className="statement-evidence-section"><div className="statement-section-heading"><h3>Other documents</h3><InfoPopover label="When to mark a transaction checked">Choose a company and link checked documents for the full amount. Marking a transaction checked does not mark an invoice paid.</InfoPopover></div>
      {linked.length ? <div className="table-wrap"><table className="data-table"><thead><tr>{linkSort.head("file", "Document")}{linkSort.head("amount", "Amount linked")}{linkSort.head("currency", "Currency")}{linkSort.head("note", "Note")}<th>Actions</th></tr></thead><tbody>{sortedLinks.map(({ doc, link }) => <tr key={doc._id}><td><button className="statement-text-button statement-file-name" onClick={() => setReviewDoc(doc)}><FileText size={16} />{doc.fileName}</button></td><td>{link ? displayAmount(link.amountMinor, link.currency).replace(` ${link.currency}`, "") : "File only"}</td><td>{link?.currency || "—"}</td><td>{link?.note || "—"}</td><td><div className="row-actions"><OriginalFile document={doc} /><Button variant="ghost" size="icon" aria-label={`Unlink ${doc.fileName}`} disabled={busy || transaction.status === "completed"} onClick={async () => { setBusy(true); setError(""); try { await statementRequest(`/documents/${doc._id}/unlink`, jsonRequest("POST", { transactionId: transaction._id })); onSaved(); onClose(); } catch (err) { setError(err instanceof Error ? err.message : "Document could not be unlinked"); } finally { setBusy(false); } }}><Unlink size={14} /></Button></div></td></tr>)}</tbody></table></div> : <p className="statement-muted">{transaction.documentIds.length ? "Loading linked documents…" : "No documents linked."}</p>}
      {transaction.status !== "completed" && <><form className="statement-link-form" onSubmit={async event => { event.preventDefault(); setBusy(true); setError(""); try { await statementRequest(`/documents/${documentId}/link`, jsonRequest("POST", { transactionId: transaction._id, amount: amount || undefined, note: note || undefined })); onSaved(); onClose(); } catch (err) { setError(err instanceof Error ? err.message : "Document could not be linked"); } finally { setBusy(false); } }}><SelectField label="Checked document" value={documentId} options={[{ value: "", label: candidateBusy ? "Loading documents…" : "Choose document" }, ...available.map(doc => ({ value: doc._id, label: doc.fileName }))]} onChange={setDocument} /><label>Amount to link<Input inputMode="decimal" value={amount} placeholder="Remaining amount" onChange={event => setAmount(event.target.value)} /></label><label>Note<Input value={note} onChange={event => setNote(event.target.value)} /></label><SubmitButton busy={busy} disabled={!documentId}><Link2 size={14} />Link</SubmitButton></form>{!candidatePage.isDone && <div className="statement-list-coverage"><span>More documents are available.</span><Button variant="outline" size="sm" disabled={candidateBusy} onClick={async () => { setCandidateBusy(true); try { const result = await statementRequest<{ documents: StatementDocument[]; continueCursor: string; isDone: boolean }>(`/documents?${new URLSearchParams({ companyId: transaction.companyId || "all", cursor: candidatePage.continueCursor })}`); setCandidates(current => [...current, ...result.documents]); setCandidatePage(result); } catch (err) { setError(err instanceof Error ? err.message : "Documents unavailable"); } finally { setCandidateBusy(false); } }}>Load more documents</Button></div>}</>}
    </section>
    <details className="statement-history"><summary>Change history</summary><ErrorMessage error={auditError} />{audit.length ? <ol>{audit.map(item => <li key={item._id}><strong>{statementActionLabel(item.action)}</strong><span>{item.actor} · {new Date(item.createdAt).toLocaleString()}</span><p>{readableHistory(item.details)}</p></li>)}</ol> : !auditError && <p className="statement-muted">No history recorded.</p>}</details>
    {reviewDoc && <DocumentReview document={reviewDoc} onClose={() => setReviewDoc(null)} onSaved={onSaved} />}
  </StatementModal>;
}

function readableHistory(value:string) { try { const data=JSON.parse(value); if(data.before&&data.after) return Object.keys(data.after).filter(key=>JSON.stringify(data.before[key])!==JSON.stringify(data.after[key])).map(key=>`${key.replace(/([A-Z])/g," $1")}: ${String(data.before[key]??"—")} → ${String(data.after[key]??"—")}`).join(" · "); return Object.entries(data).filter(([key])=>!key.toLowerCase().includes("storage")).map(([key,value])=>`${key}: ${typeof value==="object"?"updated":String(value)}`).join(" · "); } catch { return value; } }

function DocumentSuggestions({document}:{document:StatementDocument}){
 const[data,setData]=useState<{routing:Array<{companyId:string;financialAccountId?:string;reason:string}>;matches:Array<{id:string;date:string;description:string;financialAccountId?:string;amountMinor:string;currency:string}>}|null>(null),[error,setError]=useState("");
 useEffect(()=>{void statementRequest<NonNullable<typeof data>>(`/documents/${document._id}/suggestions`).then(setData).catch(e=>setError(e.message));},[document._id]);
 return <details><summary>Routing and transaction suggestions</summary><ErrorMessage error={error}/>{data?.routing.map((r,i)=><p key={i}>{companyName(r.financialAccountId||r.companyId)} · {r.reason}</p>)}{data?.matches.map(r=><p key={r.id}>{r.date} · {r.description} · {displayAmount(r.amountMinor,r.currency)} · {companyName(r.financialAccountId)}</p>)}{data&&!data.matches.length&&!data.routing.length&&<p>No supported match found. Choose the account and transaction after reviewing the original.</p>}</details>;
}
