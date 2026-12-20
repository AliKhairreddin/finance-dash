import { useState, type ReactNode } from "react";
import { Banknote, CheckCircle2, ClipboardCheck, LogOut } from "lucide-react";
import { ActionCenter } from "@/features/notifications/ActionCenter";
import { Button } from "@/components/ui/button";
import { useUrlState } from "@/lib/url-state";
import { monthLabel, needsOwnerReview, ownerForLogin, reviewStatus, type Owner, type OwnerReport, type OwnerTransaction, type ReviewDecision, type ReviewSummary } from "../../../shared/ownerReview";
import type { BalanceView } from "../../../shared/partnerBalances";
import { reportMetricLabels } from "../../../shared/managementReportBreakdown";
import { ReviewStatus, ReviewTable, Signers } from "./ReviewDetails";
import { reviewApi, usd, useReviewData } from "./reviewApi";
import { ReceivedCashFlow } from "./ReceivedCashFlow";
import { PartnerBalances } from "./PartnerBalances";
import { OwnerBankCards } from "./OwnerBankCards";
import { OwnerProfitCards } from "./OwnerProfitCards";
import "./ownerReview.css";

const dashboardViews = ["balance", "accounts", "results", "cash-flow", "transactions", "sign-off"] as const;
type DashboardView = typeof dashboardViews[number];
const dashboardSections = [
  { view: "balance", label: "Company owes you" },
  { view: "accounts", label: "Account balances" },
  { view: "results", label: "Profit and loss" },
  { view: "cash-flow", label: "Cash Flow" }
] as const;

type MonthChoice = { id: string; period: string; query: string; review: ReviewSummary | null };
function publishedMonth(review: ReviewSummary): MonthChoice {
  return { id: review.id, period: review.period, query: new URLSearchParams({ id: review.id }).toString(), review };
}

export function OwnerDashboard({ apiBase, username, previewAmin, distribution, themeToggle }: {
  apiBase: string; username: string; previewAmin: boolean; distribution: boolean; themeToggle: ReactNode;
}) {
  const owner = previewAmin ? "Amin" : ownerForLogin(username)!;
  const [testReviewId] = useUrlState("testReview", "");
  if (testReviewId && !previewAmin) return <main><p>This sign-off test is for Ali and Ali M.</p><a href="/">Open Finance</a></main>;
  return <main className="transaction-reviewer-shell owner-shell">
    <header className="transaction-reviewer-header">
      <div className="transaction-reviewer-brand"><Banknote size={20} /><strong>Finance</strong>
        {previewAmin ? <span>{testReviewId ? "Sign-off test as Amin · decisions stay in this tab" : "Read-only preview · Amin"}</span>
          : <nav aria-label="Partner navigation"><a className="owner-link" href={distribution ? "/?page=owner" : "/?page=distribution"}>
              {distribution ? "Owner dashboard" : "Distribution"}
            </a></nav>}
      </div>
      <div className="transaction-reviewer-account"><span>{previewAmin ? username : owner}</span>{themeToggle}
        {previewAmin ? <a className="secondary-button" href="/?page=preview">Exit preview</a>
          : <a className="secondary-button" href="/logout"><LogOut size={15} /> Log out</a>}
      </div>
    </header>
    <div className="transaction-reviewer-content">
      {!previewAmin && <ActionCenter session={{ role: "owner", username }} compact={distribution || new URLSearchParams(window.location.search).get("ownerView") === "sign-off"} />}
      <OwnerMonthlyDashboard apiBase={apiBase} owner={owner} previewAmin={previewAmin} testReviewId={testReviewId} distribution={distribution} />
    </div></main>;
}

function OwnerMonthlyDashboard({ apiBase, owner, previewAmin, testReviewId, distribution }: {
  apiBase: string; owner: Owner; previewAmin: boolean; testReviewId: string; distribution: boolean;
}) {
  const [selected, setSelected] = useUrlState("review", "", { history: "push" });
  const [view, setView] = useUrlState<DashboardView>("ownerView", "balance", { allowedValues: dashboardViews, history: "push" });
  const section = view === "sign-off" ? "balance" : view === "transactions" ? "results" : view;
  const [scope, setScope] = useUrlState("ownerUnit", "company");
  const [activeCategory, setActiveCategory] = useUrlState("ownerCategory", "");
  function drillTo(unit: string, metric: string) {
    setScope(unit); setActiveCategory(metric); setView("results");
    requestAnimationFrame(() => document.getElementById("owner-profit")?.scrollIntoView({ block: "start" }));
  }
  const requestedReview = testReviewId || selected;
  const [refresh, setRefresh] = useState(0);
  const showMonthly = distribution || section !== "cash-flow";
  const list = useReviewData<ReviewSummary[]>(apiBase, !showMonthly ? null : previewAmin ? "list?preview=Amin" : "list", refresh, true);
  const imported = useReviewData<{ importId: string; periods: string[] }>(apiBase, !showMonthly ? null : previewAmin ? "imported?preview=Amin" : "imported", refresh);
  const current = (list.data ?? []).filter(r => r.current);
  const choices = current.map(publishedMonth);
  if (imported.data) {
    const { importId, periods } = imported.data;
    for (const period of periods) {
      if (current.some(r => r.period === period && r.importId === importId)) continue;
      choices.push({ period, id: "pending-" + period, query: new URLSearchParams({ importId, period }).toString(), review: null });
    }
  }
  choices.sort((a, b) => b.period.localeCompare(a.period));
  const selectedReview = list.data?.find(r => r.id === requestedReview);
  const selectedChoice = choices.find(item => item.id === selected) ?? choices.find(item => "pending-" + item.period === selected);
  const choice = distribution ? choices[0] : selectedReview ? publishedMonth(selectedReview) : testReviewId ? undefined : selected
    ? selectedChoice
    : choices.find(item => item.review && needsOwnerReview(item.review, owner)) ?? choices[0];
  const latest = current.find(r => r.period === choice?.period);
  const query = choice && choice.query + (previewAmin ? "&preview=Amin" : "");
  const detail = useReviewData<{ report: OwnerReport; review: ReviewSummary | null }>(apiBase, query ? "report?" + query : null, refresh);
  const error = list.error || imported.error || detail.error;
  const hasCombinedReview = !!detail.data?.review?.combinedBalances?.[owner];
  return <><header className="owner-heading partner-page-heading"><h1>{distribution ? "Distribution" : "Partner dashboard"}</h1>
      {showMonthly && !distribution && !testReviewId && choices.length > 0 && <label>Report month<select value={choice?.id ?? ""} onChange={e => setSelected(e.target.value)}>
        {!choice && <option value="">Choose a month</option>}
        {choice?.review && !choice.review.current && <option value={choice.id}>{monthLabel(choice.period)} · v{choice.review.revision} (superseded)</option>}
        {choices.map(({ id, period, review }) => {
          const decision = review?.decisions.find(d => d.owner === owner);
          const status = decision ? (decision.state === "approved" ? "Approved by you" : "Changes requested")
            : review && needsOwnerReview(review, owner) ? "Needs your review" : review ? reviewStatus(review) : "Pending finance review";
          return <option key={id} value={id}>{monthLabel(period)} · {status}</option>;
        })}</select></label>}</header>
      {!distribution && <nav className="owner-nav partner-section-nav" aria-label="Dashboard sections"><div className="segmented-control">
        {dashboardSections.map(({ view: target, label }) => <button key={target} type="button"
          aria-current={section === target ? "page" : undefined} className={section === target ? "active" : ""}
          onClick={() => setView(target)}>{label}</button>)}
      </div></nav>}
      {showMonthly && (error ? <div role="alert">{error} <Button variant="outline" onClick={() => setRefresh(n => n + 1)}>Retry</Button></div>
        : !list.data || !imported.data ? <p role="status">Loading report months…</p>
        : !choice || !query ? <section className="panel owner-panel"><h2>{requestedReview ? "Report month unavailable" : "No monthly figures available yet"}</h2>
          <p>{testReviewId ? "Reopen the test link for the report you want to review." : selected ? "Choose an available month to continue." : "Monthly figures appear here after finance imports a report."}</p></section>
        : !detail.data ? <p role="status">Loading report…</p>
        : (!distribution || hasCombinedReview) && <ReportSignOff
          openReview={distribution || view === "sign-off" || testReviewId ? undefined : () => setView("sign-off")}
          drillTo={distribution ? undefined : drillTo} period={choice.period} key={query + testReviewId} apiBase={apiBase} owner={owner} mode={testReviewId ? "test" : previewAmin ? "read-only" : "owner"} report={detail.data.report} review={detail.data.review}
          showLatest={latest ? () => setSelected(latest.id) : undefined}
          onDecision={() => { if (!distribution) setSelected(choice.id); setRefresh(n => n + 1); }} />)}
      {(distribution || section === "balance") && <PartnerBalances apiBase={apiBase} preview={previewAmin} refresh={refresh} hideReview={hasCombinedReview} />}
      {!distribution && section === "cash-flow" && <ReceivedCashFlow apiBase={apiBase} preview={previewAmin} />}
      {!distribution && section === "accounts" && <OwnerBankCards apiBase={apiBase} preview={previewAmin} />}
      {!distribution && section === "results" && !error && detail.data && query && <ReportDetails key={query} apiBase={apiBase} query={query}
        report={detail.data.report} transactionsOpen={view === "transactions"} setView={setView}
        scope={scope} setScope={setScope} activeCategory={activeCategory} setActiveCategory={setActiveCategory} drillTo={drillTo} />}
    </>;
}

function ReportSignOff({ apiBase, owner, mode, period, report, review: publishedReview, openReview, drillTo, showLatest, onDecision }: {
  period: string; apiBase: string; owner: Owner; mode: "owner" | "read-only" | "test"; report: OwnerReport; review: ReviewSummary | null;
  openReview?: () => void; drillTo?: (unit: string, metric: string) => void; showLatest?: () => void; onDecision: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [testDecision, setTestDecision] = useState<ReviewDecision | null>(null);
  const review = mode === "test" && publishedReview
    ? { ...publishedReview, current: true, priorConfirmation: undefined, invitedOwners: [owner], decisions: testDecision ? [testDecision] : [] }
    : publishedReview;
  const [showComment, setShowComment] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const balance = review?.combinedBalances?.[owner];
  const ownDecision = review?.decisions.find(d => d.owner === owner);
  const canDecide = !!review && needsOwnerReview(review, owner);
  const verifyBalance = !openReview && !!balance && canDecide && mode === "owner";
  const currentBalance = useReviewData<BalanceView>(apiBase, verifyBalance ? "partner-balances" : null, attempt);
  const currentStatement = currentBalance.data?.snapshot?.partners.find(p => p.name === owner);
  const balanceReady = !verifyBalance || (!!currentStatement && currentStatement.review?.id === review?.id
    && currentBalance.data?.snapshot?.asOf === balance?.asOf && currentStatement.revision === balance?.revision);
  async function decide(state: "changes" | "approved") {
    if (mode === "read-only" || !review || !canDecide || (state === "approved" && !balanceReady)) return;
    if (mode === "test") {
      setTestDecision({ owner, state, comment: state === "changes" ? comment.trim() : "", at: Date.now() });
      setComment(""); setShowComment(false);
      return;
    }
    setBusy(true); setError("");
    try {
      await reviewApi(apiBase, "decision", { id: review.id, state, comment: state === "changes" ? comment.trim() : "",
        ...(balance && state === "approved" && { expectedBalance: { asOf: balance.asOf, revision: balance.revision } }) });
      onDecision();
    } catch (e) { setError(e instanceof Error ? e.message : "Decision could not be saved."); }
    finally { setBusy(false); }
  }
  const headline = report.company.metrics.filter(m => ["revenue", "gross-profit", "net-profit"].includes(m.key));
  return <>{review && !review.current && <div role="status" className="owner-panel panel">This version was superseded. <Button variant="outline" onClick={showLatest}>Open current version</Button></div>}
    <section id="owner-signoff" className="panel partner-review-card" aria-labelledby="partner-review-title">
      <header className="partner-review-header"><h2 id="partner-review-title"><ClipboardCheck size={20} aria-hidden="true" />
        {balance ? "Report and balance sign-off" : "Management report review"}</h2>
        <div className="partner-review-controls"><span className="partner-review-state" data-state={ownDecision?.state ?? (canDecide ? "pending" : "")}>
          {ownDecision?.state === "approved" ? <><CheckCircle2 size={15} aria-hidden="true" />Approved by you</>
            : ownDecision ? "Changes requested" : canDecide ? "Your sign-off needed" : review?.priorConfirmation ? "Previously signed off" :
              review ? "Not awaiting your sign-off" : "Pending finance review"}</span>
        {openReview && <Button type="button" variant={canDecide ? "default" : "outline"} onClick={openReview}>
          {canDecide ? "Review and sign off" : "View review"}</Button>}</div>
      </header>
      {!openReview && <><div className={balance ? "partner-review-figures paired" : "partner-review-figures"}>
        {balance && <section className="partner-review-distribution" aria-label="Distribution figures"><h3>Distribution</h3>
          <p>As of <time dateTime={balance.asOf}>{new Date(balance.asOf + "T00:00:00Z").toLocaleDateString("en-US", {
            month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
          })}</time> · USD</p><dl><div><dt>Company owes you</dt><dd>{usd(balance.owed)}</dd></div></dl></section>}
        <section className="partner-review-management" aria-label="Management figures">
          <h3>Management report</h3><p>{monthLabel(period)}{review && ` · Version ${review.revision}`} · USD</p>
          <dl>{headline.map(m => <div key={m.key}><dt>{reportMetricLabels[m.key]}</dt><dd>
            {!drillTo ? usd(m.value) : <button className="partner-metric-link" aria-label={reportMetricLabels[m.key] + " " + usd(m.value) + ", view breakdown"}
              onClick={() => drillTo(report.company.id, m.key)}>{usd(m.value)}</button>}</dd></div>)}</dl>
        </section>
      </div>
      <div className="partner-review-decision">
        {ownDecision?.state === "approved" && <p role="status">{balance ? "You approved the report and balance" : "You approved this report"} on {new Date(ownDecision.at).toLocaleString()}.</p>}
        {ownDecision?.state === "changes" && <p role="status">You requested changes on {new Date(ownDecision.at).toLocaleString()}. {ownDecision.comment}</p>}
      {verifyBalance && !balanceReady && <p role="status">{currentBalance.error
        ? <>Could not verify the latest balance. <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>Retry</Button></>
        : currentBalance.data ? "The figures have changed. Finance needs to publish an updated review." : "Checking the latest balance…"}</p>}
      {review && canDecide && <div className="owner-actions">{showComment && <label>What should finance change?<textarea autoFocus maxLength={2000} value={comment} onChange={e => setComment(e.target.value)} /></label>}
        <div>{showComment ? <><Button disabled={busy || !comment.trim()} onClick={() => decide("changes")}>Send change request</Button> <Button variant="outline" disabled={busy} onClick={() => setShowComment(false)}>Cancel</Button></>
          : <><Button disabled={mode === "read-only" || busy || !balanceReady} onClick={() => decide("approved")}>{balance ? "Approve report and balance" : "Approve " + monthLabel(review.period)}</Button> <Button variant="outline" disabled={mode === "read-only" || busy} onClick={() => setShowComment(true)}>Request changes</Button></>}</div></div>}
      {mode === "test" && testDecision && <Button variant="outline" onClick={() => setTestDecision(null)}>Reset test</Button>}
      {error && <p role="alert">{error} <button onClick={onDecision}>Reload report</button></p>}
        {review && <details className="partner-approval-history"><summary>Approval history</summary><ReviewStatus review={review} /><Signers review={review} /></details>}
      </div></>}
    </section>
  </>;
}

function ReportDetails({ apiBase, query, report, transactionsOpen, setView, scope, setScope, activeCategory, setActiveCategory, drillTo }: {
  apiBase: string; query: string; report: OwnerReport; transactionsOpen: boolean; setView: (view: DashboardView) => void;
  scope: string; setScope: (id: string) => void; activeCategory: string; setActiveCategory: (key: string) => void;
  drillTo: (unit: string, metric: string) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useUrlState("ownerTxnFilter", "");
  const [segment, setSegment] = useUrlState("ownerTxnSegment", "");
  const transactions = useReviewData<OwnerTransaction[]>(apiBase, "transactions?" + query, attempt, true);
  const selected = report.units.find(u => u.id === scope) ?? report.company;
  const matches = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const unitSegment = selected.id === report.company.id ? "" : selected.name;
  const ledgerLabels = new Set(transactions.data?.filter(t => !unitSegment || matches(t.segment, unitSegment))
    .flatMap(t => [t.segment.trim().toLowerCase(), t.nature.trim().toLowerCase()]));
  const segmentRows = (transactions.data ?? []).filter(t => !segment || matches(t.segment, segment));
  const associated = (row: OwnerTransaction, label: string) => matches(row.segment, label) || matches(row.nature, label);
  function openTransactions(label: string) { setFilter(label); setSegment(unitSegment); setView("transactions"); }
  function lineLabel(label: string) {
    return ledgerLabels.has(label.trim().toLowerCase()) ? <button className="owner-link" onClick={() => openTransactions(label)}>{label}</button> : label;
  }
  return <><nav className="owner-nav" aria-label="Report details"><div className="segmented-control">
      <button className={!transactionsOpen ? "active" : ""} aria-pressed={!transactionsOpen} onClick={() => setView("results")}>Monthly results</button>
      <button className={transactionsOpen ? "active" : ""} aria-pressed={transactionsOpen} onClick={() => setView("transactions")}>Transactions</button>
    </div></nav>
    {!transactionsOpen && <section id="owner-profit" className="panel owner-panel"><div className="owner-heading"><h2>Profit and loss</h2>
      <label>Business unit<select value={selected.id} onChange={e => setScope(e.target.value)}>
        {[report.company, ...report.units].map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select></label></div>
      <OwnerProfitCards unit={selected} active={activeCategory} setActive={setActiveCategory} drillTo={drillTo} lineLabel={lineLabel} />
      {ledgerLabels.has(selected.name.trim().toLowerCase()) && <Button variant="outline" onClick={() => openTransactions("")}>View {selected.name} transactions</Button>}</section>}
    {transactionsOpen && <section className="panel owner-panel"><div className="owner-heading"><h2>Reported bank transactions</h2>
      {segment && <Button variant="outline" onClick={() => setSegment("")}>{segment} · Clear segment</Button>}
      <label>Category or segment<select value={filter} onChange={e => setFilter(e.target.value)}><option value="">All</option>
        {[...new Set([...(filter ? [filter] : []), ...segmentRows.flatMap(t => [t.segment, t.nature])])].sort().map(label => <option key={label}>{label}</option>)}</select></label></div>
      {transactions.error ? <p role="alert">{transactions.error} <Button onClick={() => setAttempt(n => n + 1)}>Retry</Button></p> : !transactions.data ? <p role="status">Loading transactions…</p> :
        <ReviewTable name="ownerTxn" caption="Bank entries dated in the selected month" empty="No reported transactions match this selection."
          rows={segmentRows.filter(t => !filter || associated(t, filter))}
          mobileRow={row => <details className="owner-mobile-entry"><summary><span>{row.nature}<small>{row.date}</small></span><strong>{usd(row.usd)}</strong></summary>
            <dl>{[["Bank", row.bank], ["Segment", row.segment], ["Account type", row.type], ["Currency", row.currency],
              ["Amount", row.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })]].map(([label, value]) =>
              <div key={label}><dt>{label}</dt><dd>{value || "—"}</dd></div>)}</dl></details>}
          columns={[{ key: "date", label: "Date" }, { key: "bank", label: "Bank" }, { key: "segment", label: "Segment" }, { key: "nature", label: "Category" },
            { key: "type", label: "Account type" }, { key: "currency", label: "Currency" }, { key: "amount", label: "Amount", show: r => r.amount.toLocaleString("en-US", { minimumFractionDigits: 2 }) }, { key: "usd", label: "USD", show: r => usd(r.usd) }]} />}</section>}
  </>;
}
