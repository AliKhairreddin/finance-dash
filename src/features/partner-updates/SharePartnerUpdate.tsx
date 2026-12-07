import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { useUrlState } from "@/lib/url-state";
import { partnerReportLabel, partnerUpdateRecipients, type PartnerRecipientName, type PartnerReportKind, type PartnerUpdateStatus } from "../../../shared/partnerUpdates";

const apiBase = import.meta.env.VITE_API_BASE || "/api";
const active = (status: PartnerUpdateStatus) => ["queued", "preparing", "sending"].includes(status.status);
const validId = (value: string) => /^[a-f0-9-]{36}$/.test(value);

async function request(path: string, body?: object): Promise<PartnerUpdateStatus> {
  const response = await fetch(`${apiBase}/partner-updates/${path}`, {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(60_000),
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "Partner update could not be loaded.");
  return result;
}

export function SharePartnerUpdate({ reportKind }: { reportKind: PartnerReportKind }) {
  const [id, setId] = useUrlState("partnerUpdate", "", { isValid: validId });
  const [intent, setIntent] = useUrlState<string>("partnerShare", "", { allowedValues: ["select"] });
  const [open, setOpen] = useState(Boolean(id || intent));
  const [review, setReview] = useState(false);
  const [retryReview, setRetryReview] = useState(false);
  const [selected, setSelected] = useState<PartnerRecipientName[]>([]);
  const [status, setStatus] = useState<PartnerUpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollVersion, setPollVersion] = useState(0);
  const submitting = useRef(false);
  const attempted = useRef<{ id: string; recipients: PartnerRecipientName[]; reportKind: PartnerReportKind } | null>(null);

  useEffect(() => {
    if (!id || !open || busy) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await request(id);
        if (stopped) return;
        setStatus(next); setError(null);
        if (active(next)) timer = setTimeout(() => void poll(), 2000);
      } catch (caught) {
        if (!stopped) setError(caught instanceof Error ? caught.message : "Could not check delivery.");
      }
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id, open, busy, pollVersion]);

  function choose() {
    setId(""); setStatus(null); setError(null); setReview(false); setRetryReview(false);
    setSelected([]); attempted.current = null; setOpen(true);
  }
  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) { setReview(false); setRetryReview(false); setIntent(""); }
  }
  async function send(retry = false) {
    if (submitting.current) return;
    if (!retry && !attempted.current && !selected.length) return;
    const nextId = id || crypto.randomUUID();
    if (!retry && !attempted.current) attempted.current = { id: nextId, recipients: selected, reportKind };
    submitting.current = true; setBusy(true); setError(null); setReview(false); setRetryReview(false);
    setId(nextId); setIntent("");
    try {
      const body = retry ? { confirmed: true } : { recipients: attempted.current!.recipients, reportKind: attempted.current!.reportKind, confirmed: true };
      setStatus(await request(nextId + (retry ? "/retry" : ""), body));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not confirm the delivery."); }
    finally { submitting.current = false; setBusy(false); }
  }
  const running = busy || Boolean(status && active(status));
  const title = partnerReportLabel(id && status ? status.reportKind : reportKind);
  const retryNames = status?.recipients.filter(person => ["failed", "pending"].includes(person.status)).map(person => person.name) ?? [];
  const confirming = review || retryReview;
  const confirmationNames = retryReview ? retryNames : selected;
  return <>
    <Button className="icon-text-button share-partner-action" aria-label={running ? "Sharing…" : "Share with partners"} type="button" onClick={() => id ? setOpen(true) : choose()} title="Choose Telegram recipients">
      {running ? <Loader2 size={15} className="spin" /> : <Send size={15} />} {running ? "Sharing…" : <span>Share<span className="compact-action-label"> with partners</span></span>}
    </Button>
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{confirming ? "Are you sure?" : id ? "Partner update" : "Share with partners"}</DialogTitle>
          <DialogDescription>{title} · Telegram</DialogDescription>
        </DialogHeader>
        {confirming ? <p>Send <strong>{title}</strong> to <strong>{confirmationNames.join(", ")}</strong>?</p> : !id ? <>
          <div className="partner-update-source flex items-center gap-2">
            <span>{reportKind === "cash-flow" ? "Latest saved cash-flow snapshot" : "Current open invoices"}</span>
            <InfoPopover label="What partners receive">{reportKind === "cash-flow" ? "The PNG uses the most recent saved snapshot. Save edits before sharing." : "The PNG includes open invoices, labeled drafts, and manual receivables across all dashboard filters."}</InfoPopover>
          </div>
          <fieldset className="grid gap-1"><legend className="mb-1 font-medium">Recipients</legend>
            {partnerUpdateRecipients.map(name => <label key={name} className="flex min-h-10 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={selected.includes(name)} onChange={event => setSelected(event.target.checked ? partnerUpdateRecipients.filter(person => person === name || selected.includes(person)) : selected.filter(person => person !== name))} />
              {name}
            </label>)}
          </fieldset>
        </> : <>
          {running && <p role="status" className="flex items-center gap-2"><Loader2 size={16} className="spin" />{status?.status === "sending" ? "Sending…" : "Preparing report…"}</p>}
          {!status && !running && !error && <p role="status">Checking delivery…</p>}
          {status?.status === "complete" && <p role="status" className="flex items-center gap-2"><Check size={16} />Delivery complete</p>}
          {status && <ul className="space-y-2" aria-label="Recipient delivery results">{status.recipients.map(recipient => <li key={recipient.name}>
            <strong>{recipient.name}</strong> · {recipient.status === "unconfirmed" ? "delivery unconfirmed — check Telegram" : recipient.status}
            {recipient.error && <p className="text-xs text-muted-foreground">{recipient.error}</p>}
          </li>)}</ul>}
        </>}
        {(error || status?.error) && <p className="inline-error" role="alert">{error ?? status?.error}</p>}
        <DialogFooter showCloseButton>
          {confirming ? <>
            <Button variant="outline" onClick={() => { setReview(false); setRetryReview(false); }}>Back</Button>
            <Button onClick={() => void send(retryReview)}><Send size={15} />Confirm send</Button>
          </> : !id ? <Button disabled={!selected.length} onClick={() => setReview(true)}>Review recipients</Button> : <>
            {!running && status && retryNames.length > 0 && ["failed", "partial"].includes(status.status) && <Button onClick={() => setRetryReview(true)}>Review retry</Button>}
            {!running && error && <Button variant="outline" onClick={() => setPollVersion(value => value + 1)}>Check delivery</Button>}
            {!running && !status && error && attempted.current?.id === id && <Button onClick={() => setReview(true)}>Review same request</Button>}
            {!running && status && !active(status) && <Button onClick={choose}>New update</Button>}
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
