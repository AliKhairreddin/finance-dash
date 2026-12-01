import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useUrlState } from "@/lib/url-state";
import { paymentKinds, type BalanceView, type PartnerStatement } from "../../../shared/partnerBalances";
import { ReviewTable } from "./ReviewDetails";
import { usd, useReviewData } from "./reviewApi";
import "./ownerReview.css";

type Payment = PartnerStatement["payments"][number];
function nativeAmount(row: Payment) {
  return row.amount === null ? "Not recorded" : row.amount.toLocaleString("en-US", { style: "currency", currency: row.currency });
}
function PartnerDetails({ partner, openingPeriod }: { partner: PartnerStatement; openingPeriod: string }) {
  return <div className="owner-breakdown partner-statement">
    <dl className="partner-equation">
      <div><dt>{openingPeriod} carryforward</dt><dd>{usd(partner.opening)}</dd></div>
      <div><dt>Net change</dt><dd>{usd(partner.movement)}</dd></div>
      <div><dt>Crypto allocation</dt><dd>{usd(partner.crypto)}</dd></div>
      <div><dt>Balance owed</dt><dd>{usd(partner.owed)}</dd></div>
    </dl>
    <details className="partner-payments"><summary>Net change breakdown</summary>
      <dl className="partner-equation">
        <div><dt>Salary remaining</dt><dd>{usd(partner.salaryRemaining)}</dd></div>
        <div><dt>Distributions remaining</dt><dd>{usd(partner.distributionRemaining)}</dd></div>
      </dl>
    </details>
    <details className="partner-payments"><summary>Payments and notes ({partner.payments.length})</summary>
      <dl className="partner-equation">{paymentKinds.map(kind => <div key={kind}><dt>{kind} paid</dt><dd>{usd(partner.paid[kind])}</dd></div>)}</dl>
      <ReviewTable name="partnerPayment" rows={partner.payments} caption={partner.name + " payment history"} empty="No payment entries recorded."
        columns={[{ key: "date", label: "Date", show: p => p.date || "Not recorded" }, { key: "kind", label: "Category" },
          { key: "amount", label: "Amount", show: nativeAmount }, { key: "currency", label: "Currency" },
          { key: "note", label: "Payment note", show: p => <span className="partner-note">{p.note || "—"}</span> }]}
        mobileRow={p => <div className="partner-payment-entry"><div className="owner-mobile-line"><span>{p.kind}<small>{p.date || "Date not recorded"}</small></span>
          <strong>{nativeAmount(p)} <small>{p.currency}</small></strong></div>{p.note && <p className="partner-note">{p.note}</p>}</div>} />
    </details>
  </div>;
}

export function PartnerBalances({ apiBase, finance = false, preview = false }: { apiBase: string; finance?: boolean; preview?: boolean }) {
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useUrlState("balancePartner", "");
  const { data, error } = useReviewData<BalanceView>(apiBase, "partner-balances" + (preview ? "?preview=Amin" : ""), retry);
  const snapshot = data?.snapshot;
  const active = finance ? snapshot?.partners.find(p => p.name === selected) : snapshot?.partners[0];
  const heading = finance ? "Partner balances" : "Company owes you";
  const amount = finance ? snapshot?.total : active?.owed;
  const stale = data?.checkedAt && Date.now() - data.checkedAt > 36 * 60 * 60 * 1000;
  function select(name: string) { setSelected(name === selected ? "" : name); }
  return <section className="panel owner-panel partner-balances" aria-label={heading}>
    <header className="owner-heading"><div><h2>{heading}</h2>{snapshot && <p>As of {snapshot.asOf} · {snapshot.coverage}</p>}</div>
      {amount != null && <strong className="partner-headline">{usd(amount)}</strong>}</header>
    {error ? <p role="alert">Could not load partner balances. <Button variant="outline" onClick={() => setRetry(n => n + 1)}>Retry</Button></p>
      : !data ? <p role="status">Loading partner balances…</p> : !snapshot && <p role="status">Partner balances are awaiting a verified import.</p>}
    {data?.checkedAt && <small className="partner-sync">Last synced {new Date(data.checkedAt).toLocaleString()}</small>}
    {(data?.failed || stale) && <p role="status">{data?.failed ? "The latest source refresh failed." : "The source refresh is overdue."}{snapshot && " Showing the last verified balances."}</p>}
    {finance && snapshot && <ReviewTable name="partnerBalance" caption="Amounts owed by the company, in USD" empty="No partner balances recorded."
      rows={snapshot.partners.map(p => ({ id: p.name, name: p.name, opening: p.opening, movement: p.movement, crypto: p.crypto, owed: p.owed }))}
      columns={[{ key: "name", label: "Partner", show: r => <button type="button" className="owner-link" aria-expanded={r.name === selected} onClick={() => select(r.name)}>{r.name}</button> },
        { key: "opening", label: snapshot.openingPeriod, show: r => usd(r.opening) }, { key: "movement", label: "Net change", show: r => usd(r.movement) },
        { key: "crypto", label: "Crypto", show: r => usd(r.crypto) }, { key: "owed", label: "Balance owed", show: r => <strong>{usd(r.owed)}</strong> }]}
      mobileRow={r => <button className="owner-mobile-line partner-mobile-select" aria-expanded={r.name === selected} onClick={() => select(r.name)}><span>{r.name}</span><strong>{usd(r.owed)}</strong></button>} />}
    {active && snapshot && <div key={active.name}>{finance ? <h3>{active.name} · Balance breakdown</h3> : null}
      <PartnerDetails partner={active} openingPeriod={snapshot.openingPeriod} /></div>}
  </section>;
}
