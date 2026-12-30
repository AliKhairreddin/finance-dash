import { PdfPreviewButton } from "@/components/PdfPreview";
import { useBook, Field, Modal, Day } from "../operations/Book";
import { beirutDay,entries,advance } from "../../../shared/financeClose";
import { ourEntities } from "../../../shared/companyDocuments";
import { ResponsiveToolbarGroup } from "@/components/ui/filter-toolbar";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, Download, FileText, Loader2, RefreshCw, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { SortableTableHead, compareTableValues, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { useUrlState } from "@/lib/url-state";
import { contractAccept, contractsInbox, type CompanyDocument } from "../../../shared/companyDocuments";
import type { Provider } from "../../../shared/types";

type SortKey = "entity"|"expiry"|"file" | "company" | "received" | "source" | "status";
const statusLabels = { queued: "Queued", processing: "Recognizing company", assigned: "Assigned", needs_review: "Needs assignment" };
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init); const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? "Document request failed"); return body;
}
export function ContractsView({ apiBase, providers }: { apiBase: string; providers: Provider[] }) {
  const book=useBook(),[entity,filter]=useUrlState("contractEntity","all");
  const details=entries(book.rows,"contract");
  const [edit,select]=useState<CompanyDocument>();
  const info=(d:CompanyDocument)=>details.find(e=>e.documentId===d._id);
  const own=(d:CompanyDocument)=>info(d)?.entity||d.suggestedEntity||"";
  const [company, setCompany] = useUrlState("contractCompany", "all");
  const [search, setSearch] = useUrlState("contractSearch", "");
  const [sort, setSort] = useUrlState<SortKey>("contractSort", "received", { allowedValues: ["entity","expiry","file", "company", "received", "source", "status"] });
  const [direction, setDirection] = useUrlState<TableSortDirection>("contractDir", "desc", { allowedValues: ["asc", "desc"] });
  const [documents, setDocuments] = useState<CompanyDocument[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [notice, setNotice] = useState(""), [uploadOpen, setUploadOpen] = useState(false), [assigning, setAssigning] = useState<CompanyDocument | null>(null), [busy, setBusy] = useState(false);
  const [requested, setRequested] = useUrlState("assignContract", "");
  useEffect(() => {
    if (!requested || loading || error) return;
    const row = documents.find(d => d._id === requested);
    if (row) setAssigning(row);
    else setError("The requested contract is no longer available.");
    setRequested("");
  }, [documents, requested, setRequested, loading, error]);
  const requestVersion = useRef(0), loadingRef = useRef(false);
  const load = useCallback(async () => {
    loadingRef.current = true;
    const version = ++requestVersion.current; setLoading(true); setError("");
    try {
      const rows: CompanyDocument[] = []; let cursor: string | null = null;
      do { const result: { page: CompanyDocument[]; isDone: boolean; continueCursor: string } = await request(`${apiBase}/contracts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`); if (version !== requestVersion.current) return; rows.push(...result.page); cursor = result.isDone ? null : result.continueCursor; } while (cursor);
      setDocuments(rows);
    } catch (err) { if (version === requestVersion.current) setError(err instanceof Error ? err.message : "Could not load contracts"); }
    finally { if (version === requestVersion.current) { loadingRef.current = false; setLoading(false); } }
  }, [apiBase]);
  useEffect(() => { void load(); return () => { requestVersion.current++; }; }, [load]);
  useEffect(() => { const timer = setInterval(() => { if (!document.hidden && !loadingRef.current) void load(); }, 15000); return () => clearInterval(timer); }, [load]);
  const providerMap = new Map(providers.map(p => [p.id, p]));
  const companyFor = (d: CompanyDocument) => d.providerId ? providerMap.get(d.providerId) : undefined;
  const [check,selectCheck]=useUrlState("contractCheck","All");
  const labelFor = (d: CompanyDocument) => d.error && d.status === "needs_review" ? "Recognition failed" : d.status === "assigned" && !companyFor(d) ? "Needs assignment" : !info(d)?.entity ? "Confirm our company" : !info(d)?.expires&&!info(d)?.noExpiry?"Check expiry":statusLabels[d.status];
  const unassigned = documents.filter(d => !companyFor(d)).length;
  const today = beirutDay(), horizon = advance(today,30);
  function matchesCheck(d: CompanyDocument, filter: string) {
    const details = info(d), expiry = details?.expires;
    if(filter === "Needs review") return !details?.entity || !companyFor(d) || (!expiry && !details.noExpiry);
    if(filter === "Evergreen") return !!details?.noExpiry;
    if(filter === "Expired") return !!expiry && expiry < today;
    if(filter === "Due / 30 days") return !!expiry && expiry >= today && expiry <= horizon;
    return true;
  }
  const candidates = documents.filter(d => (entity==="all"||entity===(own(d)||"unknown"))&&(company === "all" || (company === "unassigned" ? !companyFor(d) : d.providerId === company)) && [d.fileName, companyFor(d)?.name, d.sender].filter(Boolean).join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const rows = candidates.filter(d => matchesCheck(d, check));
  const value = (d: CompanyDocument) => sort==="entity"?own(d):sort==="expiry"?info(d)?.expires:sort === "file" ? d.fileName : sort === "company" ? companyFor(d)?.name : sort === "source" ? `${d.source} ${d.sender ?? ""}` : sort === "status" ? labelFor(d) : d.createdAt;
  rows.sort((a, b) => compareTableValues(value(a), value(b), direction) || a._id.localeCompare(b._id));
  const head = (key: SortKey, label: string) => <SortableTableHead activeSortKey={sort} direction={direction} onSort={key => { setDirection(sort === key && direction === "asc" ? "desc" : "asc"); setSort(key); }} sortKey={key}>{label}</SortableTableHead>;
  const orderedProviders = [...providers].sort((a, b) => a.name.localeCompare(b.name));
  return <section className="panel contracts-panel">
    <header className="panel-header contracts-header">
      <h2>Contracts</h2>
      <NativeSelect value={entity} aria-label="Our company" onValueChange={filter}><NativeSelectOption value="all">Our companies</NativeSelectOption><NativeSelectOption value="unknown">Unassigned</NativeSelectOption>{[...new Set([...ourEntities,...details.map(d=>d.entity)])].map(e=><NativeSelectOption value={e} key={e}>{e}</NativeSelectOption>)}</NativeSelect>
      <NativeSelect className="contracts-company-filter" aria-label="Filter contracts by company" value={company} onValueChange={setCompany}><NativeSelectOption value="all">All companies</NativeSelectOption><NativeSelectOption value="unassigned">Unassigned{!loading && ` (${unassigned})`}</NativeSelectOption>{orderedProviders.map(p => <NativeSelectOption key={p.id} value={p.id}>{p.name} · {p.type === "client" ? "Client" : "Supplier"}</NativeSelectOption>)}</NativeSelect>
      <Input type="search" aria-label="Search contracts" placeholder="Search documents" value={search} onChange={e => setSearch(e.target.value)} />
      <div className="contracts-header-actions">
        <ResponsiveToolbarGroup label="Contract actions">
          <div className="contracts-inbox"><a href={`mailto:${contractsInbox}`}>{contractsInbox}</a><Button className="icon-button" aria-label="Copy contracts email" onClick={() => { void navigator.clipboard.writeText(contractsInbox).then(() => setNotice("Contracts email copied"), () => setError("Could not copy the email address")); }}><Copy size={14} /></Button><InfoPopover label="Email contracts">Forward attachments here to recognize the company automatically. Uncertain matches appear in Unassigned. Supports PDF, Word (.docx), text and images up to 10 MB each. Sender restrictions are shared with the receipts inbox in Documents settings.</InfoPopover></div>
          <Button className="secondary-button" disabled={loading} onClick={() => void load()} aria-label="Refresh contracts"><RefreshCw size={15} className={loading ? "spin" : ""} /></Button>
        </ResponsiveToolbarGroup>
        <Button className="primary-button" onClick={() => setUploadOpen(true)}><Upload size={15} /><span>Upload documents</span></Button>
      </div>
    </header>
    {error && <div className="inline-error" role="alert">{error}</div>}{notice && <p role="status" className="contracts-notice">{notice}</p>}
    <div className="review-chips">{["All","Needs review","Expired","Due / 30 days","Evergreen"].map(v=><button key={v} aria-pressed={v===check} onClick={()=>selectCheck(v)}>{v} · {candidates.filter(d => matchesCheck(d, v)).length}</button>)}</div><div className="table-wrap"><table className="data-table"><thead><tr>{head("file", "Document")}{head("entity","Our company")}{head("company","Counterparty")}{head("expiry","Expires")}{head("received", "Received")}{head("source", "Source / sender")}{head("status", "Status")}<th scope="col">Actions</th></tr></thead><tbody>
      {rows.map(d => <tr key={d._id}><td className="wrap"><strong>{d.fileName}</strong></td><td><button className="op-mini" disabled={!book.ready} onClick={()=>select(d)}>{own(d)||"Assign"}{d.suggestedEntity&&!info(d)?" · suggested":""}</button></td><td>{companyFor(d)?.name ?? "Unassigned"}</td><td><span className={info(d)?.expires&&info(d)!.expires<=advance(beirutDay(),30)?"status-pill warning":""}>{matchesCheck(d,"Expired")?"Expired · ":matchesCheck(d,"Due / 30 days")?"Due soon · ":""}{info(d)?.expires||(info(d)?.noExpiry?"No expiry":"Unknown")}</span></td><td>{new Date(d.createdAt).toLocaleDateString()}</td><td className="wrap">{d.source === "email" ? "Email" : "Upload"}{d.sender && <small>{d.sender}</small>}</td><td><div className="row-actions"><span className={`status-pill ${companyFor(d)&&info(d)?.entity&&(info(d)?.noExpiry||info(d)?.expires) ? "good" : "warning"}`}>{labelFor(d)}</span><InfoPopover label={`Recognition details for ${d.fileName}`}>{d.providerId && !companyFor(d) ? "The previous company was removed. Assign this document to another company." : d.error ?? d.matchReason ?? "Company recognition is pending."}</InfoPopover></div></td><td><div className="row-actions">{d.contentType==="application/pdf"&&<PdfPreviewButton fileName={d.fileName} sourceUrl={apiBase+"/contracts/"+d._id+"/file"}/>}<a className="icon-button" href={`${apiBase}/contracts/${d._id}/file`} aria-label={`Download ${d.fileName}`}><Download size={15} /></a><Button className="secondary-button" disabled={busy} onClick={() => setAssigning(d)}>{companyFor(d) ? "Move" : "Assign"}</Button>{d.status === "needs_review" && <Button className="icon-button" disabled={busy} aria-label={`Retry company recognition for ${d.fileName}`} onClick={async () => { setBusy(true); setError(""); try { await request(`${apiBase}/contracts/${d._id}/retry`, { method: "POST" }); await load(); } catch (err) { setError(err instanceof Error ? err.message : "Retry failed"); } finally { setBusy(false); } }}><RefreshCw size={14} /></Button>}</div></td></tr>)}
      {!rows.length && <tr><td colSpan={8}><div className="empty-state compact"><FileText size={24} /><strong>{loading ? "Loading documents…" : error ? "Documents could not be loaded" : company === "unassigned" ? "No unassigned documents" : "No documents yet"}</strong></div></td></tr>}
    </tbody></table></div>
    {edit&&<ContractTerms doc={edit} close={()=>select(undefined)}/>}
    {uploadOpen && <ContractUpload apiBase={apiBase} providers={orderedProviders} defaultCompany={providerMap.has(company) ? company : ""} onClose={() => setUploadOpen(false)} onSaved={() => void load()} />}
    {assigning && <AssignContract apiBase={apiBase} document={assigning} providers={orderedProviders} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); void load(); }} />}
  </section>;
}
function ContractUpload({ apiBase, providers, defaultCompany, onClose, onSaved }: { apiBase: string; providers: Provider[]; defaultCompany: string; onClose: () => void; onSaved: () => void }) {
  const book=useBook(),[ours,setOurs]=useState("");
  const [company, setCompany] = useState(defaultCompany), [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); let saved = 0, duplicates = 0;
    try {
      for (const file of files) {
        if (!file.size || file.size > 10 * 1024 * 1024) throw new Error(`${file.name}: choose a file up to 10 MB`);
        setNotice(`Saving ${saved + 1} of ${files.length}…`);
        const result = await request<{id:string,duplicate:boolean}>(`${apiBase}/contracts/upload`, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), ...(company ? { "X-Company-Id": company } : {}) }, body: file });
        saved++; if (result.duplicate) duplicates++;
        else if(ours)await book.post({kind:"contract",documentId:result.id,entity:ours,date:beirutDay(),expires:"",note:""},undefined,0);
      }
      setNotice(`${saved - duplicates} document${saved - duplicates === 1 ? "" : "s"} saved${duplicates ? ` · ${duplicates} already saved; existing company assignments kept` : ""}`); setFiles([]); if (input.current) input.current.value = "";
    } catch (err) { setError(err instanceof Error ? err.message : "Upload failed"); setFiles(files.slice(saved)); setNotice(saved ? `${saved} saved before the error` : ""); }
    finally { setBusy(false); onSaved(); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="document-dialog" showCloseButton={false}><div className="panel-header"><DialogTitle>Upload company documents</DialogTitle><Button className="icon-button" aria-label="Close upload" disabled={busy} onClick={onClose}><X size={18} /></Button></div><form onSubmit={save}>
    <Field label="Our company" value={ours} required={false} options={["",...ourEntities]} set={setOurs} disabled={busy||!book.ready}/>
    <label>Counterparty<NativeSelect aria-label="Upload company" disabled={busy} value={company} onValueChange={setCompany}><NativeSelectOption value="">Recognize automatically</NativeSelectOption>{providers.map(p => <NativeSelectOption value={p.id} key={p.id}>{p.name} · {p.type === "client" ? "Client" : "Supplier"}</NativeSelectOption>)}</NativeSelect></label>
    <label className="document-drop-zone"><Upload size={24} /><span>PDF, Word, text or images · up to 10 MB each</span><Input ref={input} type="file" accept={contractAccept} multiple disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setNotice(""); }} /></label>
    {error && <p className="inline-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}<Button className="primary-button" type="submit" disabled={busy || !files.length}>{busy && <Loader2 size={15} className="spin" />}Upload{files.length ? ` ${files.length} file${files.length === 1 ? "" : "s"}` : ""}</Button>
  </form></DialogContent></Dialog>;
}
function AssignContract({ apiBase, document, providers, onClose, onSaved }: { apiBase: string; document: CompanyDocument; providers: Provider[]; onClose: () => void; onSaved: () => void }) {
  const [company, setCompany] = useState(providers.some(p => p.id === document.providerId) ? document.providerId! : ""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="document-dialog" showCloseButton={false}><div className="panel-header"><DialogTitle>Assign document</DialogTitle><Button className="icon-button" disabled={busy} aria-label="Close assignment" onClick={onClose}><X size={18} /></Button></div><form onSubmit={async e => { e.preventDefault(); setBusy(true); setError(""); try { await request(`${apiBase}/contracts/${document._id}/assign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerId: company || null }) }); onSaved(); } catch (err) { setError(err instanceof Error ? err.message : "Assignment failed"); } finally { setBusy(false); } }}><p className="contracts-filename">{document.fileName}</p><label>Company<NativeSelect aria-label="Assign to company" value={company} onValueChange={setCompany} disabled={busy}><NativeSelectOption value="">Unassigned</NativeSelectOption>{providers.map(p => <NativeSelectOption key={p.id} value={p.id}>{p.name} · {p.type === "client" ? "Client" : "Supplier"}</NativeSelectOption>)}</NativeSelect></label>{error && <p className="inline-error" role="alert">{error}</p>}<Button className="primary-button" type="submit" disabled={busy}>{busy && <Loader2 size={15} className="spin" />}Save assignment</Button></form></DialogContent></Dialog>;
}

function ContractTerms({doc,close}:{doc:CompanyDocument,close:()=>void}){
 const {post,rows}=useBook(),row=rows.find(r=>r.item.kind==="contract"&&r.item.documentId===doc._id);
 const prior=row?.item.kind==="contract"?row.item:undefined;
 const [entity,name]=useState(prior?.entity||doc.suggestedEntity||""),[expires,set]=useState(prior?.expires||""),[noExpiry,mark]=useState(!!prior?.noExpiry),[note,annotate]=useState(prior?.note||"");
 return <Modal title="Contract details" close={close} save={()=>post({kind:"contract",entity:entity.trim(),date:beirutDay(),note,expires,noExpiry,documentId:doc._id},undefined,row?.version??0)}>
 <div className="wide">{doc.fileName}</div>
 <Field label="Our company" value={entity} set={name}/>
 {!noExpiry&&<Day label="Expiry" value={expires} onChange={set}/>}<label><input type="checkbox" checked={noExpiry} onChange={e=>{mark(e.target.checked);set("")}}/> Confirmed no expiry</label>
 <Field label="Agreement type or note" value={note} set={annotate} required={false}/>
 </Modal>
}
