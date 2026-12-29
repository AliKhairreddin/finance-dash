import { useState, useEffect, type ReactNode } from "react";
import { dashboardApiBase as api } from "@/lib/dashboard-preview";
import { useUrlState } from "@/lib/url-state";
import { Modal, Grid, Field, Day, Tabs, num, usd, useBook } from "./Book";
import {
  beirutDay,
  monday,
  advance,
  validDay,
  dollars,
  type EventOf,
  type RecordRow,
} from "../../../shared/financeClose";
import { identifyPartner, cycleFor, netEarning } from "../../../shared/weeklyIncome";
import { trackerAmounts, type TrackerItem, type TrackerReceipt } from "../../../shared/receivablesTracker";
import { invoiceOutstanding } from "../../../shared/income";
import type { RedTrackReport } from "../../../shared/redtrack";
type Earning = EventOf<"earning">;
type Tracker = { items: TrackerItem[]; receipts: TrackerReceipt[]; canEdit: boolean };
function EditRevenue({
  date,
  row,
  close,
  name,
  template,
}: {
  date: string;
  row?: RecordRow;
  close: () => void;
  name: string;
  template?: Earning;
}) {
  const old = row?.item.kind === "earning" ? row.item : null;
  const { post } = useBook(),
    [e, set] = useState<Earning>(
      old ?? {
        kind: "earning",
        date,
        partner: name,
        account: template?.account ?? "",
        team: template?.team ?? "",
        cycle: template?.cycle ?? cycleFor(name, ""),
        leads: NaN,
        clicks: 0,
        payer: template?.payer ?? name,
        due: "",
        source: template?.source ?? "",
        fee: 0,
        note: "",
      },
    );
  const [mode, change] = useState("USD"),
    [fee, charge] = useState(e.fee);
  const gross = dollars(e.leads + e.clicks),
    feeUSD = mode === "%" ? dollars((gross * fee) / 100) : fee;
  function identity(partner: string, account: string) {
    const p = identifyPartner(partner),
      olm =
        (p === "LeadPier" && /olm|dudu/i.test(account)) || (p === "SmartFinancial" && /olm|sandra/i.test(account));
    set({ ...e, partner, account, payer: olm ? "OLM" : partner, cycle: cycleFor(partner, account) });
  }
  return (
    <Modal
      title={"Account · " + date + " – " + advance(date, 6)}
      close={close}
      label="Save revenue"
      save={() => {
        if (/red\s*track/i.test(e.source)) throw Error("Enter the source partner dashboard.");
        return post({ ...e, fee: feeUSD }, undefined, row?.version ?? 0);
      }}
    >
      <Field label="Partner" disabled={!!old} value={e.partner} set={(v) => identity(v, e.account)} />
      <Field label="Account" disabled={!!old} value={e.account} set={(v) => identity(e.partner, v)} />
      <Field
        label="Team"
        disabled={!!old}
        options={["", "Cognitive", "Wagner"]}
        value={e.team}
        set={(team) => set({ ...e, team })}
      />
      <Field label="Dashboard or reference" value={e.source} set={(source) => set({ ...e, source })} />
      <Field
        label="Lead or other revenue · USD"
        type="number"
        value={e.leads}
        set={(v) => set({ ...e, leads: num(v) })}
      />
      <Field
        label="Click revenue · USD"
        type="number"
        value={e.clicks}
        set={(v) => set({ ...e, clicks: num(v) })}
      />
      <Field label="Payer" value={e.payer} set={(payer) => set({ ...e, payer })} />
      <Field
        label="Invoice cycle"
        disabled={cycleFor(e.partner, e.account) === "monthly"}
        value={e.cycle}
        options={["weekly", "monthly"]}
        set={(cycle) => set({ ...e, cycle: cycle as Earning["cycle"] })}
      />
      <Field label="Deduction" type="number" value={fee} set={(v) => charge(num(v))} />
      <Field label="Unit" value={mode} options={["USD", "%"]} set={change} />
      <Day label="Expected payment" value={e.due} onChange={(due) => set({ ...e, due })} />
      <Field label="Settlement note" value={e.note} required={false} set={(note) => set({ ...e, note })} />
      <div className="op-line wide">
        <b>
          {usd(gross)} − {usd(feeUSD)}
        </b>
        <strong>Expected {usd(gross - feeUSD)}</strong>
      </div>
    </Modal>
  );
}
function Track({
  row,
  close,
  done,
}: {
  row: RecordRow & { item: Earning };
  close: () => void;
  done: () => Promise<void>;
}) {
  const { dashboard } = useBook(),
    e = row.item;
  const clients = dashboard.providers
    .filter((p) => p.type === "client")
    .sort((a, b) => a.name.localeCompare(b.name));
  const [id, select] = useState(""),
    payer = clients.find((p) => p.id === id);
  return (
    <Modal
      title={"Open without invoice · " + e.account}
      label="Add to Open Invoices"
      close={close}
      disabled={!payer}
      save={async () => {
        if (!payer) return;
        const at = new Date().toISOString();
        const item: TrackerItem = {
          key: "weekly:" + row.key,
          payer: payer.name,
          providerId: payer.id,
          entity: "dn",
          currency: "USD",
          amount: netEarning(e),
          kind: /^olm$/i.test(e.payer) ? "tariq" : /^(acp|hcp)$/i.test(e.partner) ? "earnings" : "manual",
          category: e.cycle === "monthly" ? "Monthly" : "Weekly",
          stream: e.partner + " · " + e.account,
          week: advance(e.date, 7),
          period: e.date + " – " + advance(e.date, 6),
          expectedDate: e.due || undefined,
          dateOverride: !!e.due,
          payerSent: false,
          sent: false,
          archived: false,
          revision: 0,
          createdAt: at,
          updatedAt: at,
        };
        const r = await fetch(api + "/receivables-tracker/item", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item }),
        });
        if (!r.ok) throw Error((await r.json()).message || "Review existing balances before adding.");
        await done();
      }}
    >
      <label className="op-field wide">
        <span>Confirm payer · {e.payer}</span>
        <select required value={id} onChange={(v) => select(v.target.value)}>
          <option value="">Choose…</option>
          {clients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="wide">
        Digital Nudge · {usd(netEarning(e))} · {e.cycle}
      </p>
    </Modal>
  );
}
function Draft({ rows, close, done }: { rows: Row[]; close: () => void; done: () => Promise<void> }) {
  const { dashboard } = useBook();
  const payer = rows[0].payer;
  const clients = dashboard.providers.filter(
    (p) =>
      p.type === "client" &&
      [p.name, ...p.aliases].some(
        (n) => identifyPartner(n).toLowerCase() === identifyPartner(payer).toLowerCase(),
      ),
  );
  const [providerId, select] = useState(clients.length === 1 ? clients[0].id : "");
  const total = dollars(rows.reduce((s, r) => s + (r.total ?? 0), 0));
  return (
    <Modal
      title={"Review weekly draft · " + payer}
      label="Create local draft"
      disabled={!providerId}
      close={close}
      save={async () => {
        const response = await fetch(api + "/finance-book/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerId,
            lines: rows.map((r) => ({ key: r.id, version: r.record!.version })),
          }),
        });
        if (!response.ok) throw Error((await response.json()).message || "Check the existing invoices.");
        await done();
      }}
    >
      <label className="op-field wide">
        <span>Invoice recipient</span>
        <select required value={providerId} onChange={(e) => select(e.target.value)}>
          <option value="">Confirm client or add the payer alias in Companies</option>
          {clients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {rows.map((r) => (
        <div className="op-line wide" key={r.id}>
          {r.account} · {r.team}
          <b>{usd(r.total)}</b>
        </div>
      ))}
      <div className="op-line wide">
        Total · Digital Nudge<b>{usd(total)}</b>
      </div>
      <small className="wide">
        All eligible accounts for this payer and week. Review in Invoices before saving to Merit.
      </small>
    </Modal>
  );
}
type Row = {
  id: string;
  invoiceNumber?: string;
  name: string;
  team: string;
  account: string;
  lead?: number;
  click?: number;
  total?: number;
  currency: string;
  due?: string;
  status: string;
  payer: string;
  template?: Earning;
  record?: RecordRow & { item: Earning };
  tracked?: TrackerItem;
};
export function WeeklyRevenue({ children, refresh }: { children: ReactNode; refresh: () => Promise<void> }) {
  const { dashboard, rows, ready, admin } = useBook();
  const [draft, prepare] = useState<Row[]>();
  const [page, show] = useUrlState("revenueView", "Weekly"),
    [start, choose] = useUrlState("incomeMonday", advance(monday(beirutDay()), -7), {
      isValid: (s) => validDay(s) && s === monday(s),
    });
  const end = advance(start, 6),
    [tracker, received] = useState<Tracker>(),
    [discovery, inspect] = useState<RedTrackReport>(),
    [attempt, reload] = useState(0),
    [query, search] = useState(""),
    [pending, open] = useState<{ name: string; row?: Row; track?: boolean }>();
  useEffect(() => {
    if (page !== "Weekly") return;
    const ctl = new AbortController();
    inspect(undefined);
    received(undefined);
    const read = async <T,>(path: string, apply: (data: T) => void) => {
      try {
        const res = await fetch(api + path, { signal: ctl.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (!ctl.signal.aborted) apply(data);
      } catch {}
    };
    void read<Tracker>("/receivables-tracker", received);
    void read<RedTrackReport>("/redtrack?" + new URLSearchParams({ fromDate: start, toDate: end }), inspect);
    return () => ctl.abort();
  }, [page, start, attempt]);
  const active = [
    ...new Set(
      (discovery?.rows ?? [])
        .filter((r) => r.conversions || r.allConversions || r.revenue || r.allRevenue)
        .map((r) => {
          const name = identifyPartner(r.offer);
          return name === r.offer.trim() &&
            ![
              "Kissterra",
              "LeadPier",
              "SmartFinancial",
              "Madrivo",
              "Motive Interactive",
              "ACP",
              "HCP",
              "DATA GRANDE",
            ].includes(name)
            ? identifyPartner(r.offerSource)
            : name;
        })
        .filter(Boolean),
    ),
  ];
  const list: Row[] = [];
  for (const run of [...dashboard.revenueRuns].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (run.periodStart !== start || run.periodEnd !== end || list.some((l) => l.id === "run:" + run.partnerId))
      continue;
    const invoice = dashboard.invoices.find((i) => i.id === run.invoiceId || i.revenueRunIds.includes(run.id));
    const status = invoice
      ? invoice.status === "paid"
        ? "Paid"
        : invoice.status === "draft"
          ? "Draft"
          : invoiceOutstanding(invoice, dashboard.paymentAllocations) < invoice.amount
            ? "Partial"
            : invoice.meritDeliveryStatus === "delivered"
              ? "Emailed"
              : "Saved"
      : run.status;
    list.push({
      id: "run:" + run.partnerId,
      name: identifyPartner(run.partnerName),
      team: run.teamName ?? "—",
      account: run.partnerName,
      invoiceNumber: invoice?.invoiceNumber,
      lead: ["failed", "skipped"].includes(run.status) ? undefined : run.leadRevenue,
      click: ["failed", "skipped"].includes(run.status) ? undefined : run.clickRevenue,
      total: ["failed", "skipped"].includes(run.status) ? undefined : run.revenue,
      currency: run.currency,
      status,
      payer: invoice?.customerName ?? run.partnerName,
      due:
        dashboard.invoicePredictions.find((p) => p.invoiceId === invoice?.id)?.predictedDate ?? invoice?.dueDate,
    });
  }
  for (const record of rows.filter(
    (r): r is RecordRow & { item: Earning } => r.item.kind === "earning" && r.item.date === start,
  )) {
    const e = record.item,
      tracked = tracker?.items.find((i) => i.key === "weekly:" + record.key);
    const invoice = dashboard.invoices.find((i) => i.weeklyKeys?.includes(record.key));
    const state = invoice
      ? invoice.status === "paid"
        ? "Paid"
        : invoice.status === "draft"
          ? "Draft"
          : invoiceOutstanding(invoice, dashboard.paymentAllocations) < invoice.amount
            ? "Partial"
            : invoice.meritDeliveryStatus === "delivered"
              ? "Emailed"
              : "Saved"
      : tracked && tracker
        ? trackerAmounts(tracked, tracker.receipts, dashboard.invoices, dashboard.paymentAllocations).status
        : "";
    list.push({
      id: record.key,
      name: e.partner,
      team: e.team,
      account: e.account,
      lead: e.leads,
      click: e.clicks,
      total: netEarning(e),
      currency: "USD",
      payer: e.payer,
      invoiceNumber: invoice?.invoiceNumber,
      due: invoice?.dueDate ?? tracked?.expectedDate ?? e.due,
      status: state || (e.cycle === "monthly" ? "Monthly" : "Review"),
      record,
      tracked,
    });
  }
  // Carry forward identities for active partners only. Prior amounts, deductions,
  // dates and notes never become this week's numbers.
  const known = rows
    .flatMap(({ item }) => (item.kind === "earning" && item.date < start ? [item] : []))
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const template of known) {
    const partner = identifyPartner(template.partner);
    if (
      !active.includes(partner) ||
      list.some(
        (l) =>
          identifyPartner(l.name) === partner &&
          l.account.trim().toLowerCase() === template.account.trim().toLowerCase() &&
          l.team === template.team,
      )
    )
      continue;
    list.push({
      id: "check:" + JSON.stringify([partner, template.account, template.team]),
      name: template.partner,
      team: template.team,
      account: template.account,
      payer: template.payer,
      status: "Check account",
      currency: "USD",
      template,
    });
  }
  const eligible = (r: Row) =>
    !!r.record &&
    !r.tracked &&
    !r.invoiceNumber &&
    r.record.item.cycle === "weekly" &&
    cycleFor(r.name, r.account) === "weekly" &&
    (r.total ?? 0) > 0;
  const subset = list.filter((l) =>
    [l.name, identifyPartner(l.name), l.account, l.team, l.payer]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const money = (n: number | undefined, c: string) =>
    n === undefined ? "—" : c === "USD" ? usd(n) : n.toFixed(2) + " " + c;
  return (
    <section className="ops">
      <div className="op-head">
        <h2>Revenue</h2>
        <Tabs items={["Weekly", "Source reports"]} active={page} set={show} />
      </div>
      {page === "Source reports" ? (
        children
      ) : (
        <>
          <div className="op-head">
            <Day value={start} label="Week starting" onChange={(v) => choose(monday(v))} />
            <b>Through {end}</b>
            <input
              type="search"
              className="op-search"
              aria-label="Search accounts"
              placeholder="Company, account, team"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button className="op-primary" disabled={!ready} onClick={() => open({ name: "" })}>
              Add revenue
            </button>
          </div>
          <div className="op-stats">
            <div className="op-highlight">
              Recorded · USD
              <strong>
                {ready && subset.some((r) => r.currency === "USD" && r.total !== undefined)
                  ? usd(subset.reduce((s, l) => s + (l.currency === "USD" ? (l.total ?? 0) : 0), 0))
                  : "—"}
              </strong>
              <small>
                {subset.filter((r) => r.total !== undefined).length} of {subset.length} accounts · after deductions
              </small>
            </div>
            <div>
              Activity signals<strong>{active.length || "—"}</strong>
              <small>
                {discovery?.syncedDates?.length === 7 ? "7 days · saved RedTrack source" : "Incomplete coverage"}
              </small>
            </div>
            <div>
              Payment tracking<strong>{tracker ? "Connected" : "Pending"}</strong>
              <small>Reporting Monday · {advance(start, 7)}</small>
            </div>
          </div>
          <div className="op-actions">
            {active.map((p) => (
              <button
                key={p}
                onClick={() =>
                  list.some((r) => identifyPartner(r.name) === p)
                    ? search(query === p ? "" : p)
                    : open({ name: p })
                }
              >
                {p} · {list.filter((r) => identifyPartner(r.name) === p).length}
              </button>
            ))}
            <a href="/?page=redtrack">Review RedTrack</a>
          </div>
          <Grid
            name="weeklyRevenue"
            caption="Partner revenue"
            rows={subset}
            id={(r) => r.id}
            cols={[
              {
                label: "Partner",
                value: (r) => r.name,
                show: (r) => (
                  <>
                    <b>{r.name}</b>
                    <small>
                      {r.team} · {r.account}
                    </small>
                  </>
                ),
              },
              { label: "Leads", value: (r) => r.lead ?? null, show: (r) => money(r.lead, r.currency) },
              { label: "Clicks", value: (r) => r.click ?? null, show: (r) => money(r.click, r.currency) },
              {
                label: "Net",
                value: (r) => r.total ?? null,
                show: (r) => (
                  <>
                    <b>{money(r.total, r.currency)}</b>
                    {!!r.record?.item.fee && <small>Fee {usd(r.record.item.fee)}</small>}
                  </>
                ),
              },
              { label: "Payer", value: (r) => r.payer },
              {
                label: "Status",
                value: (r) => r.status,
                show: (r) => (
                  <span
                    className={
                      "op-pill " +
                      (["Paid", "Received"].includes(r.status)
                        ? "ready"
                        : r.status === "failed"
                          ? "issue"
                          : "wait")
                    }
                  >
                    {r.status}
                  </span>
                ),
              },
              {
                label: "Expected",
                value: (r) => r.due || "—",
                show: (r) =>
                  ["Paid", "Received"].includes(r.status) ? (
                    "—"
                  ) : r.due && r.due < beirutDay() ? (
                    <span className="op-pill issue">{r.due}</span>
                  ) : (
                    r.due || "—"
                  ),
              },
            ]}
            actions={(r) =>
              r.invoiceNumber ? (
                <a href={"/?page=invoices&invoiceTab=all&invoiceQuery=" + encodeURIComponent(r.invoiceNumber)}>
                  {r.invoiceNumber}
                </a>
              ) : r.template ? (
                <button onClick={() => open({ name: r.name, row: r })}>Check account</button>
              ) : r.tracked ? (
                <a
                  href={
                    "/?page=cash-flow-invoices&receivablesView=tracker&trackerItem=" +
                    encodeURIComponent(r.tracked.key)
                  }
                >
                  Details
                </a>
              ) : r.record ? (
                <>
                  <button disabled={!tracker} onClick={() => open({ name: r.name, row: r })}>
                    Edit
                  </button>
                  {admin && tracker && end < beirutDay() && eligible(r) && (
                    <button
                      onClick={() =>
                        prepare(
                          list.filter(
                            (i) =>
                              eligible(i) &&
                              identifyPartner(i.payer).toLowerCase() === identifyPartner(r.payer).toLowerCase(),
                          ),
                        )
                      }
                    >
                      Draft
                    </button>
                  )}
                  {tracker?.canEdit && !!r.total && r.total > 0 && (
                    <button onClick={() => open({ name: r.name, row: r, track: true })}>Track</button>
                  )}
                </>
              ) : (
                <button onClick={() => show("Source reports")}>Source</button>
              )
            }
          />
          {draft && <Draft rows={draft} done={refresh} close={() => prepare(undefined)} />}
          {pending &&
            (pending.track && pending.row?.record ? (
              <Track
                row={pending.row.record}
                close={() => open(undefined)}
                done={async () => {
                  reload((n) => n + 1);
                  await refresh();
                }}
              />
            ) : (
              <EditRevenue
                date={start}
                row={pending.row?.record}
                name={pending.name}
                template={pending.row?.template}
                close={() => open(undefined)}
              />
            ))}
        </>
      )}
    </section>
  );
}
