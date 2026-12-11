import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatTopUpAmount, type FlexCognitiveFunds, type FlexTopUpReceipt } from "../../../shared/topUps";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function FlexCognitiveCard({ apiBase, readOnly }: { apiBase: string; readOnly: boolean }) {
  const url = `${apiBase}/media-funding/flex-cognitive`;
  const [data, setData] = useState<FlexCognitiveFunds | null>(null);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [submitted, setSubmitted] = useState<FlexTopUpReceipt | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = false;
    async function refresh() {
      if (active || document.hidden) return;
      active = true;
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const next: FlexCognitiveFunds = await response.json();
        if (!controller.signal.aborted) { setData(next); setLoadError(""); }
      } catch {
        if (!controller.signal.aborted) setLoadError("Couldn’t refresh Flex Cognitive.");
      } finally { active = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [url, submitted]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || readOnly) return;
    setSending(true);
    setSendError("");
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionId, amount: Number(amount) }) });
      if (!response.ok) {
        const reason = await response.json().catch(() => null);
        throw new Error(reason?.message || "Couldn’t confirm the request. Retry to check it.");
      }
      const result: FlexTopUpReceipt = await response.json();
      setData(previous => previous && ({ ...previous, requests: [result, ...previous.requests.filter(r => r.number !== result.number)].slice(0, 10) }));
      setSubmitted(result);
      setOpen(false);
      setSubmissionId(crypto.randomUUID());
      setAmount("");
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Couldn’t confirm the request. Retry to check it.");
    } finally { setSending(false); }
  }

  const balance = data?.balance;
  return <section className="panel flex-cognitive-funds" aria-label="Flex Cognitive">
    <div className="flex-cognitive-heading">
      <div><strong>Flex Cognitive</strong><span>Available cash · USD</span></div>
      <div><strong>{balance ? dollars.format(balance.available) : data || loadError ? "Unavailable" : "Loading…"}</strong>
        {balance && <small>{Date.now() - Date.parse(balance.asOf) > 30 * 60_000 ? "Last reported" : "As of"} {dateTime.format(new Date(balance.asOf))}</small>}
      </div>
      <Button variant="outline" disabled={!balance || readOnly} title={readOnly ? "Read-only preview" : undefined}
        onClick={() => { setSendError(""); setOpen(true); }}>Request Flex top-up</Button>
    </div>
    {loadError && <p className="inline-error" role="alert">{loadError}</p>}
    {submitted && <p role="status">Request #{submitted.number} submitted for approval.</p>}
    {!!data?.requests.length && <details><summary>Recent Flex requests ({data.requests.length})</summary>
      <ul>{data.requests.map(r => <li key={r.number}>#{r.number} · {formatTopUpAmount(r.amount, "USD")} · <strong>{r.status}</strong> · {dateTime.format(new Date(r.createdAt))}</li>)}</ul>
    </details>}
    <Dialog open={open} onOpenChange={value => { if (!sending) setOpen(value); }}>
      <DialogContent><DialogTitle>Request Flex Cognitive top-up</DialogTitle>
        <form className="flex-cognitive-form" onSubmit={submit}>
          <label>Amount (USD)<Input required type="number" inputMode="decimal" min="0.01" max="1000000000" step="0.01"
            value={amount} onChange={event => setAmount(event.target.value)} disabled={sending} /></label>
          {sendError && <p className="inline-error" role="alert">{sendError}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={sending} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={sending || !amount}>{sending ? "Submitting…" : "Submit for approval"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
