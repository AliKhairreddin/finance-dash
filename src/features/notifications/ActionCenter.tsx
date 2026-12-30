import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell, CheckCheck, CircleCheck, Clock3, Inbox, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { activePreview, dashboardApiBase } from "@/lib/dashboard-preview";
import type { DashboardSession } from "../../../shared/types";
import { permittedDestination, type InboxPage, type Notice } from "../../../shared/notifications";
import "./actionCenter.css";

const endpoint = dashboardApiBase + "/notifications";
const refreshEvents = ["finance:top-ups-changed", "finance:documents-changed", "finance:actions-changed", "focus", "pageshow"];

function useInbox(history: boolean, cursor: string, refresh: number, section:string) {
  const key = JSON.stringify([history, cursor,section]);
  const [result, setResult] = useState<{ key: string; data: InboxPage }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let busy = false;
    const controller = new AbortController();
    const load = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const params = new URLSearchParams({ view: history ? "history" : "pending", cursor,section });
        const response = await fetch(endpoint + "?" + params, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const data: InboxPage = await response.json();
        if (!controller.signal.aborted) { setResult({ key, data }); setError(false); }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally { busy = false; }
    };
    void load();
    const timer = window.setInterval(load, 10000);
    document.addEventListener("visibilitychange", load);
    for (const event of refreshEvents) window.addEventListener(event, load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      for (const event of refreshEvents) window.removeEventListener(event, load);
    };
  }, [key, history, cursor, refresh,section]);
  return { data: result?.key === key ? result.data : undefined, error };
}

function duration(start: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - start) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
  return Math.floor(minutes / 1440) + "d " + Math.floor(minutes / 60 % 24) + "h";
}

function Entry({ item, mark, busy, history }: {
  item: Notice; mark: (item: Notice, open: boolean) => void; busy: boolean; history: boolean;
}) {
  const pending = item.kind === "action" && !item.closedAt;
  const overdue = pending && item.dueAt <= Date.now();
  return <article className="notice-entry" data-overdue={overdue} data-unread={!item.read}>
    <div className="notice-body">
      <div className="notice-heading">
        {!item.read && <span className="notice-dot" aria-label="Unread" role="img" />}
        {history && <span className="notice-kind">{pending ? "Action required" : item.kind === "info" ? "Information" : "Completed"}</span>}
        <strong>{item.title}</strong>
        <span className="notice-state">{item.status}</span>
      </div>
      <p>{[item.company, item.department, item.period].filter(Boolean).join(" · ")}</p>
      <p>{item.description}</p>
      <div className="notice-meta">
        <span>Submitted by {item.submittedBy || "Unknown"} · <time dateTime={new Date(item.submittedAt).toISOString()}
          title={new Date(item.submittedAt).toLocaleString()}>{new Date(item.submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</time></span>
        {pending && <span className="notice-age" title={"Due " + new Date(item.dueAt).toLocaleString()}>
          <Clock3 size={13} />{overdue && "Overdue · "}Pending {duration(item.startedAt)}</span>}
        {item.closedAt && <span>Closed {new Date(item.closedAt).toLocaleDateString()}</span>}
      </div>
    </div>
    <div className="notice-actions">
      {!item.read && <Button disabled={busy} variant="ghost" size="sm" onClick={() => mark(item, false)}><CheckCheck />Mark read</Button>}
      <Button disabled={busy} variant={pending ? "default" : "outline"} onClick={() => mark(item, true)}>
        {pending ? "Review Now" : "Open"}<ArrowUpRight /></Button>
    </div>
  </article>;
}

export function ActionCenter({ session, compact = false }: { session: DashboardSession; compact?: boolean }) {
  if (activePreview) return null;
  return <InboxView key={session.role + ":" + session.username} session={session} compact={compact} />;
}

function InboxView({ session, compact }: { session: DashboardSession; compact: boolean }) {
  const [view, setView] = useState<"pending" | "history" | null>(null);
  const [pages, setPages] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(false);
  const history = view === "history";
  const [section,choose]=useState("review");
  const [picked,pick]=useState<string[]>([]);
  useEffect(()=>pick([]),[section,view,pages]);
  async function markPicked(){
   if(!picked.length||busy)return;
   setBusy(true);setFailure(false);
   try{
    if(!(await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:picked})})).ok)throw Error();
    pick([]);setRefresh(n=>n+1)
   }catch{setFailure(true)}finally{setBusy(false)}
  }
  const { data, error } = useInbox(history, pages.at(-1) ?? "", refresh,section);
  useEffect(()=>{if(data?.topUps!==undefined)window.dispatchEvent(new CustomEvent("finance:top-count",{detail:data.topUps}))},[data]);
  async function readAll(){
    if(busy||!data)return;
    setBusy(true);setFailure(false);
    try{
      let cursor="";
      const seen=new Set<string>();
      do{
        if(seen.has(cursor))throw Error();seen.add(cursor);
        const response=await fetch(endpoint+"?"+new URLSearchParams({view:"pending",cursor,section}),{cache:"no-store"});
        if(!response.ok)throw Error();
        const page:InboxPage=await response.json();
        const ids=page.items.filter(x=>!x.read&&permittedDestination(session,x.href)).map(x=>x.id);
        if(ids.length&&!(await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids})})).ok)throw Error();
        cursor=page.next??"";
      }while(cursor);
    }catch{setFailure(true)}finally{setPages([]);setBusy(false);setRefresh(n=>n+1)}
  }
  const list = useRef<HTMLDivElement>(null);
  function show(next: typeof view) { setView(next); setPages([]); setFailure(false); }
  async function mark(item: Notice, open: boolean) {
    if (busy || !permittedDestination(session, item.href)) return;
    setFailure(false);
    if (!item.read) {
      setBusy(true);
      try {
        const result = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id }) });
        if (!result.ok) throw new Error();
        setRefresh(n => n + 1);
      } catch { setFailure(true); }
      finally { setBusy(false); }
    }
    if (open) window.location.assign(item.href);
  }
  const items = (data?.items ?? []).filter(item => permittedDestination(session, item.href));
  const bankItems=history?[]:items.filter(i=>i.department==="Banking"&&i.status==="Needs category");
  const visible=!bankItems.length?items:items.filter(i=>!bankItems.includes(i));
  const bankDays=bankItems.map(i=>i.period).filter((s):s is string=>!!s).sort();
  const bankLink="/?"+new URLSearchParams({page:"banks",bankMatch:"needs-review",allBankFrom:bankDays[0]||"",allBankTo:bankDays.at(-1)||""});
  const count=section==="top-ups"?data?.topUps:data?.pending;
  const groups=new Map<string,Notice[]>();
  for(const item of items){
    const key=item.department==="Banking"&&item.status==="Needs category"?"Categorize bank transactions":item.status==="Waiting Finance Review"?"Monthly reports":item.status||item.title;
    groups.set(key,[...(groups.get(key)??[]),item]);
  }
  const unread=items.filter(i=>!i.read).map(i=>i.id);
  const entries = (modal: boolean) => <>
    {!history&&<div className="op-head">
    <div className="op-tabs">{["review",...(session.role==="administrator"?["top-ups"]:[])].map(s=><button key={s} disabled={busy} aria-pressed={s===section} onClick={()=>{choose(s);setPages([])}}>{s==="review"?"Finance review · "+(data?.pending??"…"):"Top-ups · "+(data?.topUps??"…")}</button>)}</div>
    <Button size="sm" variant="outline" disabled={!count||busy} onClick={readAll}>{section==="top-ups"?"Clear notifications":"Mark all read"}</Button></div>}
    {(failure || error) && <div className="notice-feedback" role="alert">{failure ? "Couldn’t mark as read." : "Couldn’t refresh notifications."}
      <Button size="sm" variant="ghost" onClick={() => { setFailure(false); setRefresh(n => n + 1); }}><RefreshCw />Refresh</Button></div>}
    {!data && !error && <div className="notice-feedback" role="status">Loading…</div>}
    {data && data.indexing && <div className="notice-feedback" role="status">Indexing existing items…</div>}
    {data && !error && !data.indexing && !items.length && <div className="notice-feedback" role="status">
      <CircleCheck size={16} />{pages.length ? "End of list" : history ? "No notifications yet" : "No pending actions"}</div>}
    {!modal&&items.length>0&&<div className="review-groups">{Array.from(groups).slice(0,3).map(([label,group])=><button type="button" key={label} onClick={()=>show("pending")}>
      <span className="v2-dot" data-new={group.some(i=>!i.read)}/><b>{label}</b><small>{group[0].company||group[0].department} · {group[0].period||group[0].title}</small>
      <span>{group.length} in view ↗</span></button>)}</div>}
    {modal&&!history&&!!unread.length&&<div className="review-tools"><button onClick={()=>pick(picked.length===unread.length?[]:unread)}>{picked.length===unread.length?"Clear selection":"Select all unread on page"}</button>
    <button disabled={!picked.length||busy} onClick={markPicked}>{section==="top-ups"?"Dismiss":"Mark read"} ({picked.length})</button></div>}
    {modal&&!!bankItems.length&&<article className="notice-entry"><div className="notice-body"><div className="notice-heading">
      {bankItems.some(r=>!r.read)&&<span className="notice-dot" role="img" aria-label="Unread"/>}<strong>Categorize bank transactions</strong></div>
      <p>{bankDays[0]}{bankDays.at(-1)!==bankDays[0]?" – "+bankDays.at(-1):""}</p></div>
      <a className="op-mini" href={bankLink}>Open queue <ArrowUpRight size={15}/></a></article>}
    {modal&&visible.map(item => <div key={item.id} className="review-notice">{!history&&!item.read&&<input type="checkbox" aria-label={"Select "+item.title} checked={picked.includes(item.id)} onChange={()=>pick(picked.includes(item.id)?picked.filter(id=>id!==item.id):[...picked,item.id])}/>}<Entry item={item} mark={mark} history={history} busy={busy} /></div>)}
  </>;
  return <section className={"action-center" + (compact ? " compact" : " panel")} aria-label="Action Required">
    <header className="notice-toolbar">
      <Button variant="ghost" onClick={() => show("pending")}><Inbox />Action Required
        <span className="notice-count">{data ? (data.pending+(data.topUps??0)).toLocaleString()+" records":"…"}</span></Button>
      <Button variant="ghost" onClick={() => show("history")} aria-label={"Notifications" + (data ? ", " + data.unread + " unread" : "")}>
        <Bell /><span className="notice-label">Notifications</span>
        {!!data?.unread && <span className="notice-count unread">{data.unread}</span>}
      </Button>
    </header>
    {!compact && !view && <>{entries(false)}
      {(count ?? 0) > 5 && <Button variant="ghost" className="notice-more" onClick={() => show("pending")}>View all {count} records</Button>}</>}
    <Dialog open={!!view} onOpenChange={open => { if (!open) show(null); }}>
      <DialogContent className="notice-dialog">
        <DialogTitle>Notifications</DialogTitle>
        <div className="segmented-control">
          <button type="button" className={history ? "" : "active"} aria-pressed={!history} onClick={() => show("pending")}>Action Required {data?.pending}</button>
          <button type="button" className={history ? "active" : ""} aria-pressed={history} onClick={() => show("history")}>History</button>
        </div>
        <div className="notice-list" ref={list} key={view}>{entries(true)}</div>
        {(!!pages.length || data?.next) && <div className="notice-footer">
          <Button variant="outline" disabled={!pages.length} onClick={() => { setPages(p => p.slice(0, -1)); list.current?.scrollTo(0, 0); }}>Previous</Button>
          <span>Page {pages.length + 1}</span>
          <Button variant="outline" disabled={!data?.next} onClick={() => { if (data?.next) setPages(p => [...p, data.next!]); list.current?.scrollTo(0, 0); }}>Next</Button>
        </div>}
      </DialogContent>
    </Dialog>
  </section>;
}
