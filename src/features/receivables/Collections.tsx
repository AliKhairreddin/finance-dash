import { useEffect, useState, type ReactNode } from "react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { addresses, scheduledPayment, templateFields, weekdays, netDays, termsDate, type CollectionPolicy, type PaymentTiming, type PaymentTerms } from "../../../shared/collections";
import { trackerClock } from "../../../shared/receivablesTracker";
import { CalendarDatePicker } from "@/components/ui/calendar-period-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { SortableTableHead, compareTableValues } from "@/components/ui/sortable-table-head";
import { financeMailbox, collectionCallback } from "../../../shared/collectionMailbox";
import { dashboardApiBase } from "@/lib/dashboard-preview";
import { useUrlState } from "@/lib/url-state";
import { ArrowLeft, CircleCheck, RefreshCw, Settings } from "lucide-react";
import "./collections.css";

type Data = FunctionReturnType<typeof api.collections.list>;
type Client = Data["clients"][number];
type Row = Data["rows"][number];
type History = FunctionReturnType<typeof api.collections.history>;
type Change = FunctionArgs<typeof api.collections.save>["change"];
type Action = Extract<Change, { kind: "invoice" }>["action"];
const queueLink = "/?page=cash-flow-invoices&receivablesView=collections";
const settingsLink = "/?page=settings&settingsSection=collections";
const endpoint = dashboardApiBase + "/collections";
const date = (s: string) => s ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(s)) : "—";
const amount = (r: Row) => r.currency + " " + r.outstanding.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function request<T>(path = "", change?: Change): Promise<T> {
  const res = await fetch(endpoint + path, change ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) } : {});
  const value = await res.json();
  if (!res.ok) throw new Error(value.message || "Collections unavailable.");
  return value;
}
function useCollections(onChanged?: () => Promise<void>) {
  const [data, setData] = useState<Data>(), [error, setError] = useState(""), [busy, setBusy] = useState(false), [saved, setSaved] = useState("");
  async function run(change?: Change) {
    setBusy(true); setError(""); setSaved("");
    try {
      if (change) await request("", change);
      const latest = await request<Data>();
      setData(latest);
      if (change) {
        setSaved("Saved");
        if (onChanged) await onChanged().catch(() => setError("Saved. Refresh the dashboard to see updated dates."));
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load collections."); }
    finally { setBusy(false); }
  }
  useEffect(() => { void run(); }, []);
  const notice = error ? <div role="alert" className="inline-error">{error} <Button size="sm" onClick={() => run()}>Reload</Button></div>
    : !data ? <p role="status">Loading collections…</p> : null;
  return { data, run, notice, busy, saved };
}
type Save = (change: Change) => Promise<void>;

function Mode() {
  return <span className="collect-mode">Review only<InfoPopover label="Review only">Client email is disabled. Reviews never send mail or count as contact. Record external reminders in the invoice history. Gmail monitoring requires a connected mailbox.</InfoPopover></span>;
}
function PolicyFields({ value, update }: { value: CollectionPolicy; update: (p: CollectionPolicy) => void }) {
  const fields = [["firstDays", "First reminder · business days"], ["interval", "Repeat · business days"], ["escalateAfter", "Escalate to Ali · reminders"], ["escalatedInterval", "Then repeat · calendar days"]] as const;
  return <>
    <div className="collect-grid">
      <label>Time in Beirut<Input required type="time" value={value.time} onChange={e => update({ ...value, time: e.target.value })} /></label>
      {fields.map(([key, title]) => <label key={key}>{title}<Input type="number" min={1} max={90} required value={value[key] || ""} onChange={e => update({ ...value, [key]: Number(e.target.value) })} /></label>)}
    </div>
    <details className="collect-templates"><summary>Reminder templates</summary>
      <div className="collect-block">
        <span className="collect-line">Available fields {templateFields.map(f => <code key={f}>{"{" + f + "}"}</code>)}</span>
        <label>Subject<Input required maxLength={180} value={value.subject} onChange={e => update({ ...value, subject: e.target.value })} /></label>
        {([["first", "First reminder"], ["follow", "Follow-up"], ["escalated", "After escalation"]] as const).map(([key, title]) =>
          <label key={key}>{title}<Textarea required rows={6} maxLength={3000} value={value[key]} onChange={e => update({ ...value, [key]: e.target.value })} /></label>)}
      </div>
    </details>
  </>;
}

function Timing({ profile, invoiceDays, update }: {
  profile: Client["value"]; invoiceDays?: number; update: (terms: PaymentTerms, timing: PaymentTiming) => void
}) {
  const { timing: value, terms } = profile;
  const [issued, setIssued] = useState(trackerClock().date);
  const [custom, setCustom] = useState(terms.kind === "net" && !netDays.includes(terms.days));
  const options: Record<PaymentTiming["kind"], PaymentTiming> = {
    history: { kind: "history" }, terms: { kind: "terms" }, weekly: { kind: "weekly", day: 1 },
    after: { kind: "after", days: 14 }, cycle: { kind: "cycle", days: 14, start: issued }, monthly: { kind: "monthly", day: 1 }
  };
  const choice = terms.kind === "net" ? custom ? "custom" : String(terms.days) : terms.kind;
  function changeTerms(choice: string) {
    setCustom(choice === "custom");
    const updated: PaymentTerms = choice === "invoice" || choice === "receipt" ? { kind: choice }
      : choice === "eom" ? { kind: "eom", days: 0 } : { kind: "net", days: choice === "custom" ? 21 : Number(choice) };
    update(updated, value.kind === "history" ? { kind: "terms" } : value);
  }
  const valid = [terms, value].every(v => !("days" in v) || (Number.isInteger(v.days) && v.days >= (v.kind === "eom" ? 0 : 1) && v.days <= 365));
  const sampleDue = invoiceDays == null ? "" : new Date(Date.parse(issued) + invoiceDays * 86400000).toISOString().slice(0, 10);
  const term = valid && termsDate(terms, issued, sampleDue, issued);
  const example = valid && (term || value.kind === "after") ? scheduledPayment(value, issued, term || undefined) : undefined;
  return <div className="collect-grid">
    <label>Payment terms<select value={choice} onChange={e => changeTerms(e.target.value)}>
      <option value="invoice">Use invoice due date</option><option value="receipt">Due upon receipt</option>
      {netDays.map(n => <option key={n} value={n}>Net {n}</option>)}
      <option value="custom">Custom net terms</option><option value="eom">End of month (EOM)</option>
    </select></label>
    {terms.kind === "net" && custom && <label>Net days<Input type="number" required min={1} max={365} value={terms.days || ""} onChange={e => update({ ...terms, days: Number(e.target.value) }, value)} /></label>}
    {terms.kind === "eom" && <label>Days after month-end<Input type="number" required min={0} max={365} value={terms.days} onChange={e => update({ ...terms, days: Number(e.target.value) }, value)} /></label>}
    <label>Expected payment basis<select value={value.kind} onChange={e => update(terms, options[e.target.value as PaymentTiming["kind"]])}>
      <option value="history">Payment history estimate</option><option value="terms">Per payment terms</option>
      <option value="weekly">Weekly payment run</option><option value="cycle">Fixed payment cycle</option>
      <option value="monthly">Monthly payment run</option><option value="after">Days after invoice delivery</option>
    </select></label>
    {value.kind === "weekly" && <label>Payment day<select value={value.day} onChange={e => update(terms, { ...value, day: Number(e.target.value) })}>
      {weekdays.map((day, n) => <option key={day} value={n}>{day}</option>)}</select></label>}
    {value.kind === "monthly" && <label>Day of month<select value={value.day} onChange={e => update(terms, { ...value, day: Number(e.target.value) })}>
      {Array.from({ length: 31 }, (_, n) => <option key={n}>{n + 1}</option>)}</select></label>}
    {"days" in value && <label>{value.kind === "cycle" ? "Cycle length in days" : "Days after delivery"}<Input required min={1} max={365} type="number" value={value.days || ""} onChange={e => update(terms, { ...value, days: Number(e.target.value) })} /></label>}
    {value.kind === "cycle" && <div>Known payment date<CalendarDatePicker ariaLabel="Known payment date" value={value.start} onChange={start => update(terms, { ...value, start })} /></div>}
    {value.kind !== "history" && <><div>Example invoice date<CalendarDatePicker ariaLabel="Example invoice date" value={issued} onChange={setIssued} /></div>
      <div>Expected payment<output>{example ? date(example.date) : valid ? "Requires invoice due date" : "Check interval"}</output></div></>}
  </div>;
}

function ClientFields({ client, policy, save, busy }: { client: Client; policy: CollectionPolicy; save: Save; busy: boolean }) {
  const [value, set] = useState(client.value), [to, setTo] = useState(value.to.join(", ")), [cc, setCc] = useState(value.cc.join(", "));
  return <form className="collect-block" onSubmit={e => { e.preventDefault(); void save({ kind: "contact", providerId: client.providerId, revision: client.revision, value: { ...value, to: addresses(to), cc: addresses(cc) } }); }}>
    <Timing profile={value} invoiceDays={client.terms} update={(terms, timing) => set({ ...value, terms, timing })} />
    <div className="collect-grid">
      <label>Billing email(s)<Input placeholder="Comma-separated addresses" value={to} onChange={e => { setTo(e.target.value); set({ ...value, verified: false }); }} /></label>
      <label>CC<Input value={cc} onChange={e => { setCc(e.target.value); set({ ...value, verified: false }); }} /></label>
    </div>
    <div className="collect-line">
      <label><input type="checkbox" checked={value.verified} onChange={e => set({ ...value, verified: e.target.checked })} /> Contacts verified</label>
      <label><input type="checkbox" checked={value.paused} onChange={e => set({ ...value, paused: e.target.checked })} /> Pause this client</label>
      <label><input type="checkbox" checked={!!value.override} onChange={e => set({ ...value, override: e.target.checked ? { ...policy, paused: false } : null })} /> Custom reminders</label>
      <InfoPopover label="Payment rules">Net terms count calendar days from the invoice date. Payment runs use the first scheduled day on or after the terms date and after delivery. The example assumes same-day delivery. An invoice override or client promise takes priority. Collections never changes Merit or follows up before the original due date.</InfoPopover>
    </div>
    {value.override && <PolicyFields value={value.override} update={override => set({ ...value, override })} />}
    <Button disabled={busy} type="submit">Save client settings</Button>
  </form>;
}

function Defaults({ cfg, save, busy }: { cfg: Data["cfg"]; save: Save; busy: boolean }) {
  const [value, set] = useState(cfg.value);
  return <form className="collect-block" onSubmit={e => { e.preventDefault(); void save({ kind: "policy", value, revision: cfg.revision }); }}>
    <div className="collect-line"><h3>Default reminders</h3>
      <InfoPopover label="Reminder schedule">Count weekdays after the later of the expected payment and invoice due dates. Weekend follow-ups move to Monday. Only recorded reminders advance the schedule. A recorded reply pauses follow-ups.</InfoPopover>
      <label><input type="checkbox" checked={value.paused} onChange={e => set({ ...value, paused: e.target.checked })} /> Pause all clients</label>
    </div>
    <PolicyFields value={value} update={set} />
    <Button type="submit" disabled={busy}>Save defaults</Button>
  </form>;
}

function GmailConnection() {
  type Status = FunctionReturnType<typeof api.collectionMailbox.status>;
  const [info, setInfo] = useState<Status>(), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [result, setResult] = useUrlState("gmail", "");
  async function load() {
    try { setInfo(await request<Status>("/gmail/status")); }
    catch { setError("Cannot check Gmail status."); }
  }
  useEffect(() => { void load(); }, []);
  async function update(action: "connect" | "disconnect") {
    setBusy(true); setError(""); setResult("");
    try {
      const response = await fetch(endpoint + "/gmail/" + action, { method: "POST" });
      if (!response.ok) throw new Error("Gmail setup unavailable.");
      if (action === "connect") window.location.assign((await response.json()).url);
      else await load();
    } catch { setError("Unable to update the mailbox connection."); }
    finally { setBusy(false); }
  }
  return <div className="collect-block">
    <div className="collect-line"><h3>Gmail</h3><span>{financeMailbox}</span>
      {info && <span className="collect-mode">{!info.configured ? "Google app setup required" : info.reconnect ? "Reconnect" : info.connected ? "Monitoring replies" : "Not connected"}</span>}
      <span>Sending disabled</span>
      <InfoPopover label="Gmail permissions">Connect the Finance Google account to check new senders and subject lines every five minutes. Only replies matching verified contacts and a unique open invoice are recorded. No message bodies, attachments or sending permission. Reconnecting starts at the current mailbox position.</InfoPopover>
    </div>
    {info && !info.configured && <details><summary>Google Workspace setup</summary>
      <p>Enable the Gmail API for an internal Google OAuth web app. Register this redirect URI and configure the client credentials in production Convex.</p>
      <code>{collectionCallback}</code>
    </details>}
    {(error || info?.issue || result === "failed") && <div className="collect-warning" role="alert">{error || info?.issue || "Authorization failed. Sign in with " + financeMailbox + "."}</div>}
    {info && <div className="collect-line">
      {info.configured && (!info.connected || info.reconnect) && <Button disabled={busy} onClick={() => update("connect")}>{info.reconnect ? "Reconnect Gmail" : "Connect Gmail"}</Button>}
      {info.connected && <><span>Last check · {new Date(info.lastSuccess).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}</span>
        <Button disabled={busy} variant="outline" onClick={() => update("disconnect")}>Disconnect</Button></>}
    </div>}
  </div>;
}

export function CollectionSettings({ onChanged }: { onChanged?: () => Promise<void> }) {
  const { data, notice, run, busy, saved } = useCollections(onChanged);
  const [id, setId] = useUrlState("collectionClient", "");
  if (!data) return notice;
  const clients = [...data.clients].sort((a,b) => a.name.localeCompare(b.name));
  const selected = clients.find(c => c.providerId === id);
  return <section className="panel collections">
    <div className="collect-bar"><h2>Collections</h2><Mode /><span role="status">{saved}</span><a href={queueLink}>Review queue ({data.rows.length})</a></div>
    {notice}
    <div className="collect-block">
      <div className="collect-line"><h3>Client settings</h3><select aria-label="Client settings" value={id} onChange={e => setId(e.target.value)}>
        <option value="">Choose a client</option>{clients.map(c => <option key={c.providerId} value={c.providerId}>{c.name}</option>)}</select>
      </div>
      {selected && <ClientFields key={selected.providerId + ":" + selected.revision} client={selected} policy={data.cfg.value} save={run} busy={busy} />}
    </div>
    <GmailConnection />
    <Defaults key={data.cfg.revision} cfg={data.cfg} save={run} busy={busy} />
  </section>;
}

function ActivityLog({ id }: { id: string }) {
  const [history, setHistory] = useState<History>(), [historyError, setHistoryError] = useState("");
  useEffect(() => {
    void request<History>("?history=" + encodeURIComponent(id)).then(setHistory).catch(e => setHistoryError(e.message));
  }, [id]);
  return <>
        {historyError && <div role="alert">{historyError}</div>}
        {history?.map((h, i) => <article key={i}><strong>{h.action}</strong><small>{h.actor} · {new Date(h.at).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}</small>
          {h.note && <details><summary>Details</summary>{h.note}</details>}</article>)}
  </>;
}

function Archive() {
  const [all, setAll] = useState<FunctionReturnType<typeof api.collections.closed>>();
  const [id, setId] = useState(""), [error, setError] = useState("");
  useEffect(() => {
    void request<FunctionReturnType<typeof api.collections.closed>>("?closed=1").then(setAll).catch(e => setError(e.message));
  }, []);
  return <div className="collect-block">
    <h3>Closed invoices</h3>
    {error ? <p role="alert">{error}</p> : all?.length ?
      <select aria-label="Closed invoice" value={id} onChange={e => setId(e.target.value)}><option value="">Choose from the last 200 cases</option>
        {all.map(item => <option key={item.invoiceId} value={item.invoiceId}>{item.label}</option>)}</select>
      : <p>{all ? "No closed cases yet." : "Loading history…"}</p>}
    {id && <ActivityLog key={id} id={id} />}
  </div>;
}

const actions = {
  note: "Add note", delivery: "Confirm invoice sent elsewhere", date: "Confirm expected date",
  promise: "Record payment promise", reply: "Record reply and pause", dispute: "Flag dispute and pause",
  pause: "Pause follow-ups", resume: "Resume follow-ups", contact: "Log reminder sent elsewhere"
} as const;

function InvoiceReview({ row: r, client, save, busy, back }: { row: Row; client?: Client; save: Save; busy: boolean; back: () => void }) {
  const [draft, setDraft] = useState(r.draft);
  const [action, setAction] = useState<keyof typeof actions>("note");
  const [note, setNote] = useState(""), [day, setDay] = useState(trackerClock().date);
  const today = trackerClock().date;
  const changed = draft.subject !== r.draft.subject || draft.body !== r.draft.body;
  const apply = (action: Action, date = "", note = "") => save({
    kind: "invoice", invoiceId: r.invoiceId, revision: r.revision, basis: r.basis, action, note, date,
    ...(action === "edit" ? { draft } : {})
  });
  return <>
    <div className="collect-bar">
      <Button variant="outline" onClick={back}><ArrowLeft /> Queue</Button>
      <h2>{r.name}</h2><Mode /><a href={"/?page=invoices&invoiceTab=all&invoiceQuery=" + encodeURIComponent(r.number)}>Invoice {r.number}</a>
    </div>
    <div className="collect-facts">
      <div>Outstanding<strong>{amount(r)}</strong></div><div>Due<strong>{date(r.due)}</strong></div>
      <div>{r.dateSource}<strong>{date(r.expected)}</strong></div>
      <div>Reminder target<strong>{r.next ? date(r.next) + " · " + r.time : "Pending"}</strong></div>
      <div>Reminders logged<strong>{r.attempts}</strong></div>
    </div>
    <div className="collect-detail">
      <div className="collect-block">
        <div className="collect-line"><h3>Reminder draft</h3><span className="collect-mode">{r.status}</span>
          {r.reviewedBy && <span>Reviewed by {r.reviewedBy}</span>}</div>
        {r.issues.length > 0 && <div className="collect-warning">{r.issues.join(" · ")}</div>}
        <div className="collect-addresses"><span>From · {financeMailbox} · Sending disabled</span>To · {client?.value.to.join(", ") || "No billing contact"}
          {!!client?.value.cc.length && <div>CC · {client.value.cc.join(", ")}</div>}
          {client && <a href={settingsLink + "&collectionClient=" + encodeURIComponent(client.providerId)}>Edit client settings</a>}
        </div>
        <label>Subject<Input value={draft.subject} maxLength={240} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></label>
        <label>Message<Textarea rows={10} maxLength={5000} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
        <div className="collect-line">
          {changed && <Button disabled={busy} onClick={() => apply("edit")}>Save draft</Button>}
          {r.edited && <Button variant="outline" disabled={busy} onClick={() => apply("reset")}>Restore template</Button>}
          {!changed && ["Ready for review", "Escalated"].includes(r.status) && <Button disabled={busy} onClick={() => apply("review")}><CircleCheck /> Mark reviewed</Button>}
        </div>
      </div>
      <div className="collect-block">
        <h3>Activity</h3>
        <form className="collect-block" onSubmit={e => { e.preventDefault(); void apply(action, day, note); }}>
          <select value={action} aria-label="Record activity" onChange={e => {
            const key = e.target.value as keyof typeof actions;
            setAction(key); setNote(""); setDay(key === "date" && r.expected ? r.expected : today);
          }}>
            {(Object.keys(actions) as (keyof typeof actions)[]).filter(k => k === "delivery" ? !r.delivered : k === "contact" ? r.delivered : k === "resume" ? !!r.hold : k !== "pause" || !r.hold).map(k => <option key={k} value={k}>{actions[k]}</option>)}
          </select>
          {["delivery", "contact", "date", "promise"].includes(action) && <CalendarDatePicker ariaLabel={actions[action]} value={day}
            min={action === "promise" ? today : undefined} max={["delivery", "contact"].includes(action) ? today : undefined} onChange={setDay} />}
          {action !== "date" && <Textarea aria-label="Activity details" rows={3} maxLength={4000} value={note}
            required={["delivery", "reply", "dispute", "contact", "note"].includes(action)}
            placeholder={action === "delivery" ? "Where was it sent? Add delivery evidence." : action === "reply" ? "Paste or summarize the reply" : action === "contact" ? "Recipient and message sent outside Finance" : "Details"}
            onChange={e => setNote(e.target.value)} />}
          <div className="collect-line"><Button variant="outline" type="submit" disabled={busy || changed}>Save activity</Button>
            {changed && <span>Save draft edits first</span>}
            {r.hasOverride && <Button type="button" variant="ghost" disabled={busy || changed} onClick={() => apply("clearDate")}>Restore client timing</Button>}
            {r.proof && <Button type="button" variant="ghost" disabled={busy || changed} onClick={() => apply("unconfirm")}>Undo delivery confirmation</Button>}
            {r.promised && <Button type="button" variant="ghost" disabled={busy || changed} onClick={() => apply("promise")}>Clear promise</Button>}</div>
        </form>
        <ActivityLog id={r.invoiceId} />
      </div>
    </div>
  </>;
}

const columns = { name: "Client", number: "Invoice", outstanding: "Balance", due: "Due", expected: "Expected", dateSource: "Source", next: "Reminder", attempts: "Contacts", status: "Status" };
const keys = Object.keys(columns) as (keyof typeof columns)[];
const filters = ["All open", "Closed", "Needs review", "Ready for review", "Reviewed", "Scheduled", "Paused", "Reply received", "Disputed", "Escalated"] as const;

export function Collections({ viewPicker, onChanged }: { viewPicker: ReactNode; onChanged?: () => Promise<void> }) {
  const { data, notice, run, busy, saved } = useCollections(onChanged);
  const [sort, setSort] = useUrlState("collectionSort", "next", { allowedValues: keys });
  const [direction, setDirection] = useUrlState("collectionOrder", "asc", { allowedValues: ["asc", "desc"] as const });
  const [filter, setFilter] = useUrlState("collectionFilter", "All open", { allowedValues: filters });
  const [query, setQuery] = useUrlState("collectionQuery", "");
  const [id, setId] = useUrlState("collectionInvoice", "", { history: "push" });
  const selected = data?.rows.find(r => r.invoiceId === id);
  const rows = (data?.rows ?? []).filter(r => (filter === "All open" || filter === r.status) &&
    [r.name, r.number, r.currency, r.status, ...r.issues].join(" ").toLowerCase().includes(query.toLowerCase()))
    .sort((a,b) => compareTableValues(a[sort], b[sort], direction));
  if (data && id) return <section className="panel collections">{notice}
    {selected ? <InvoiceReview key={id + ":" + selected.revision} row={selected} client={data.clients.find(c => c.providerId === selected.providerId)}
      back={() => setId("")} save={run} busy={busy} /> : <div className="collect-bar">Invoice is no longer open. <Button onClick={() => setId("")}>Back to queue</Button></div>}
    <span className="sr-only" role="status">{saved}</span>
  </section>;
  return <section className="panel collections">
    <header className="collect-bar collect-toolbar">
      {viewPicker}{filter !== "Closed" && <span>{rows.length}</span>}<Mode />
      <div className="collect-filter">{filter !== "Closed" && <Input type="search" aria-label="Search collections" value={query} onChange={e => setQuery(e.target.value)} placeholder="Client or invoice" />}
        <select aria-label="Reminder status" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>{filters.map(v => <option key={v}>{v}</option>)}</select></div>
      <Button variant="outline" size="icon" aria-label="Refresh saved collections" disabled={busy} onClick={() => run()}><RefreshCw /></Button>
      <a href={settingsLink} aria-label="Collections settings"><Settings size={18} /></a>
    </header>
    {notice}
    {data && filter === "Closed" && <Archive />}
    {data && filter !== "Closed" && <><div className="collect-bank-line">
      {data.banks.map(b => <span key={b.source} className={b.issue ? "collect-warning" : ""}>{b.source} · {b.issue || "Current"}</span>)}
      <InfoPopover label="Bank freshness">{data.banks.map(b => <p key={b.source}>{b.source} · through {date(b.through)} · {b.synced ? new Date(b.synced).toLocaleString("en-GB", { timeZone: "Asia/Beirut" }) : "Missing"}</p>)}Times in Beirut. Failed or stale feeds put reminders on hold.</InfoPopover>
    </div>
    <div className="table-wrap"><table className="data-table collect-table">
      <thead><tr>{keys.map(k => <SortableTableHead key={k} sortKey={k} activeSortKey={sort} direction={direction} onSort={key => {
        setDirection(key === sort && direction === "asc" ? "desc" : "asc"); setSort(key);
      }}>{columns[k]}</SortableTableHead>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.invoiceId}>
        <td data-label="Client"><button className="collect-link" onClick={() => setId(r.invoiceId)}>{r.name}</button></td>
        <td data-label="Invoice">{r.number}</td><td data-label="Balance">{amount(r)}</td><td data-label="Due">{date(r.due)}</td><td data-label="Expected">{date(r.expected)}</td>
        <td data-label="Source">{r.dateSource}</td><td data-label="Reminder">{date(r.next)}</td><td data-label="Contacts">{r.attempts}</td>
        <td data-label="Status"><button className="collect-link" onClick={() => setId(r.invoiceId)}>{r.status}</button>{r.issues.length > 0 && <small>{r.issues.join(" · ")}</small>}</td>
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="collect-bar">No matching open invoices.</p>}</>}
  </section>;
}
