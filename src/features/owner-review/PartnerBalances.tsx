import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useUrlState } from "@/lib/url-state";
import { paymentKinds, type BalanceView, type PartnerStatement, type ReviewedStatement } from "../../../shared/partnerBalances";
import { monthLabel } from "../../../shared/ownerReview";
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

function signOffStatus(review: ReviewedStatement["review"]) {
  if (!review) return "Awaiting finance review";
  if (review.state === "approved") return "Signed off";
  return review.state === "changes" ? "Changes requested" : "Awaiting sign-off";
}

function BalanceSignOff({ partner, canReview }: { partner: ReviewedStatement; canReview: boolean }) {
  const review = partner.review;
  const url = review && "/?page=owner&review=" + encodeURIComponent(review.id) + "&ownerView=sign-off#owner-signoff";
  return <div className="partner-signoff">
    <span>{signOffStatus(review)}{review && " · " + monthLabel(review.period) + " report and Distribution balance"}
      {review?.decidedAt && " · " + new Date(review.decidedAt).toLocaleString()}</span>
    {canReview && url && <a className="secondary-button" href={url}>{review.state === "pending" ? "Review and sign off" : "View review"}</a>}
  </div>;
}

export function PartnerBalances({ apiBase, finance = false, preview = false, title, refresh = 0, hideReview = false }: { apiBase: string; finance?: boolean; preview?: boolean; title?: string; refresh?: number; hideReview?: boolean }) {
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useUrlState("balancePartner", "");
  const { data, error } = useReviewData<BalanceView>(apiBase, "partner-balances" + (preview ? "?preview=Amin" : ""), retry + refresh);
  const snapshot = data?.snapshot;
  const active = finance ? snapshot?.partners.find(p => p.name === selected) : snapshot?.partners[0];
  const heading = title ?? (finance ? "Partner balances" : "Company owes you");
  const amount = finance ? snapshot?.total : active?.owed;
  const stale = data?.checkedAt && Date.now() - data.checkedAt > 36 * 60 * 60 * 1000;
  function select(name: string) { setSelected(name === selected ? "" : name); }
  const Heading = title ? "h1" : "h2";
  return <section className="panel owner-panel partner-balances" aria-label={heading}>
    <header className="owner-heading"><div><Heading>{heading}</Heading>{snapshot && <p>As of {snapshot.asOf} · {snapshot.coverage}</p>}</div>
      {amount != null && <div className="partner-total">{finance && <small>Total owed · USD</small>}<strong className="partner-headline">{usd(amount)}</strong></div>}</header>
    {error ? <p role="alert">Could not load partner balances. <Button variant="outline" onClick={() => setRetry(n => n + 1)}>Retry</Button></p>
      : !data ? <p role="status">Loading partner balances…</p> : !snapshot && <p role="status">Partner balances are awaiting a verified import.</p>}
    {data?.checkedAt && <small className="partner-sync">Last synced {new Date(data.checkedAt).toLocaleString()}</small>}
    {(data?.failed || stale) && <p role="status">{data?.failed ? "The latest source refresh failed." : "The source refresh is overdue."}{snapshot && " Showing the last verified balances."}</p>}
    {finance && snapshot && <ReviewTable name="partnerBalance" caption="Amounts owed by the company, in USD" empty="No partner balances recorded."
      rows={snapshot.partners.map(p => ({ id: p.name, name: p.name, opening: p.opening, movement: p.movement, crypto: p.crypto, distributionsPaid: p.paid.Distributions, owed: p.owed, status: signOffStatus(p.review) }))}
      columns={[{ key: "name", label: "Partner", show: r => <button type="button" className="owner-link" aria-expanded={r.name === selected} onClick={() => select(r.name)}>{r.name}</button> },
        { key: "opening", label: snapshot.openingPeriod, show: r => usd(r.opening) }, { key: "movement", label: "Net change", show: r => usd(r.movement) },
        { key: "crypto", label: "Crypto", show: r => usd(r.crypto) }, { key: "distributionsPaid", label: "Distributions paid", show: r => usd(r.distributionsPaid) },
        { key: "owed", label: "Balance owed", show: r => <strong>{usd(r.owed)}</strong> },
        { key: "status", label: "Sign-off" }]}
      mobileRow={r => <button className="owner-mobile-line partner-mobile-select" aria-expanded={r.name === selected} onClick={() => select(r.name)}><span>{r.name}<small>{r.status}</small></span><strong>{usd(r.owed)}</strong></button>} />}
    {active && snapshot && <div key={[active.name, snapshot.asOf, active.revision].join("-")}>{finance ? <h3>{active.name} · Balance breakdown</h3> : null}
      <PartnerDetails partner={active} openingPeriod={snapshot.openingPeriod} />
      {!hideReview && <BalanceSignOff partner={active} canReview={!finance && !preview} />}</div>}
  </section>;
}
