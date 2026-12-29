import { useState, useEffect, useRef, type ReactNode } from "react";
import { useUrlState } from "@/lib/url-state";
import { dashboardApiBase as api } from "@/lib/dashboard-preview";
import { Day, Field, Grid, Modal, Money, Tabs, num, usd, useBook, useOptionalBook } from "./Book";
import {
  beirutDay,
  entries,
  monday,
  advance,
  dollars,
  needsVarianceReview,
  type EventOf,
} from "../../../shared/financeClose";
import {
  fundingClose,
  fundingFee,
  paidOn,
  teamName,
  cognitiveLines,
  wagnerLines,
  type Agency,
  type Movement,
} from "../../../shared/fundingClose";
import type { TopUpRequest } from "../../../shared/topUps";
import type { Transaction } from "../../../shared/types";
import type { MediaFundingApiResponse } from "../../../shared/mediaFunding";

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(api + path, { cache: "no-store", signal });
  if (!response.ok) throw Error("Source unavailable");
  return response.json();
}
export function usePaidRequests(enabled = true) {
  const [list, set] = useState<TopUpRequest[] | null>(null),
    [error, fail] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(),
      signal = controller.signal;
    let busy = false;
    async function load() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const result: TopUpRequest[] = [],
          seen = new Set<string>();
        let cursor = "";
        do {
          if (seen.has(cursor)) throw Error();
          seen.add(cursor);
          const page: { page: TopUpRequest[]; isDone: boolean; continueCursor: string } = await get(
            "/top-ups?deleted=false&cursor=" + encodeURIComponent(cursor),
            signal,
          );
          result.push(...page.page.filter((r) => r.status === "paid" && !r.deletedAt));
          if (!page.isDone && !page.continueCursor) throw Error();
          cursor = page.isDone ? "" : page.continueCursor;
        } while (cursor);
        if (!signal.aborted) {
          set(result);
          fail(false);
        }
      } catch {
        if (!signal.aborted) fail(true);
      } finally {
        busy = false;
      }
    }
    void load();
    const timer = setInterval(load, 30000);
    window.addEventListener("finance:top-ups-changed", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("finance:top-ups-changed", load);
    };
  }, [enabled]);
  return { requests: error ? null : list, error };
}
type Allocation = EventOf<"allocation">;
function Allocate({ r, close, tx }: { r: TopUpRequest; close: () => void; tx?: Transaction }) {
  const { rows, post } = useBook();
  const prior = rows.find((x) => x.item.kind === "allocation" && x.item.requestId === r._id);
  const old = prior?.item.kind === "allocation" ? prior.item : null;
  const [method, pay] = useState(old?.method || r.paymentMethod),
    [rate, quote] = useState(old?.rate ?? (r.currency === "USD" ? 1 : NaN)),
    [fee, charge] = useState(
      old?.fee ??
        (teamName(r.team) === "Cognitive" && r.currency === "USD"
          ? (fundingFee(r.commission, r.amount) ?? NaN)
          : 0),
    ),
    [note, annotate] = useState(old?.note ?? "");
  const [exclude, skip] = useState(old?.exclude ?? false);
  const [team, select] = useState(old?.parts[0]?.team || teamName(r.team)),
    [second, also] = useState(old?.parts[1]?.team || ""),
    [first, split] = useState(old?.parts[0]?.amount ?? NaN);
  const [unit, setUnit] = useState("USD");
  const total = dollars(rate * r.amount),
    amount = second ? (unit === "%" ? dollars((first * total) / 100) : first) : total;
  const parts = second
    ? [
        { team, amount },
        { team: second, amount: dollars(total - amount) },
      ]
    : [{ team, amount }];
  const teams = [
    ...new Set(["Cognitive", "Wagner", teamName(r.team), ...entries(rows, "agency").map((x) => x.team)]),
  ];
  const bankId = tx?.id || old?.bankId || r.matchedBankId || "";
  return (
    <Modal
      title={"#" + r.number + " · " + r.companyName}
      close={close}
      save={() =>
        post(
          {
            kind: "allocation",
            requestId: r._id,
            bankId,
            parts,
            rate,
            fee,
            method,
            note,
            date: paidOn(r)!,
            exclude,
          },
          undefined,
          prior?.version ?? 0,
        )
      }
    >
      <div className="op-line wide">
        {paidOn(r)} · {r.amount} {r.currency} {bankId && "· Bank linked"}
      </div>
      <Field
        label="Purpose"
        options={["Ad funding", "Other payment"]}
        value={exclude ? "Other payment" : "Ad funding"}
        set={(v) => skip(v === "Other payment")}
      />
      <Field label="Paid with" value={method} required={false} set={pay} />
      {r.currency !== "USD" && (
        <Field type="number" step="any" label={"USD per " + r.currency} value={rate} set={(v) => quote(num(v))} />
      )}
      <Field label="Team" options={teams} value={team} set={select} />
      <Field
        label="Split with"
        options={["", ...teams.filter((v) => v !== team)]}
        value={second}
        required={false}
        set={also}
      />
      {second && (
        <>
          <Field label={team + " share"} type="number" value={first} set={(v) => split(num(v))} />
          <Field label="Unit" options={["USD", "%"]} value={unit} set={setUnit} />
          <p className="wide">{parts.map((p) => p.team + " " + usd(p.amount)).join(" · ")}</p>
        </>
      )}
      <Field label="Funding fee · USD" type="number" value={fee} set={(v) => charge(num(v))} />
      <Field label="Note" value={note} set={annotate} required={false} />
      {r.commission && <small className="wide">Request commission · {r.commission}</small>}
    </Modal>
  );
}
export function FundingButton({ request, tx }: { request?: TopUpRequest; tx?: Transaction }) {
  const book = useOptionalBook(),
    [open, toggle] = useState(false);
  const { requests, error } = usePaidRequests(open && !!tx);
  const [id, select] = useState("");
  if (!book?.admin || !book.ready) return null;
  const used = entries(book.rows, "allocation");
  const options =
    requests?.filter(
      (r) =>
        (!r.matchedBankId || r.matchedBankId === tx?.id) &&
        !!tx &&
        r.amount === Math.abs(tx.amount) &&
        r.currency === tx.currency &&
        paidOn(r) &&
        !used.some((a) => a.requestId === r._id && a.bankId && a.bankId !== tx.id),
    ) ?? [];
  const linked = tx && used.find((a) => a.bankId === tx.id);
  const r =
    request ??
    options.find((r) => r._id === (id || linked?.requestId) || (!id && !!tx && r.matchedBankId === tx.id));
  const close = () => {
    toggle(false);
    select("");
  };
  return (
    <>
      <button className="op-mini" type="button" onClick={() => toggle(true)}>
        {linked ? linked.parts.map((p) => p.team).join(" / ") : tx ? "Link paid top-up" : "Funding details"}
      </button>
      {open &&
        (r ? (
          <Allocate r={r} tx={tx} close={close} />
        ) : (
          <Modal close={close} title="Link a paid request">
            {options.map((o) => (
              <button className="wide" type="button" key={o._id} onClick={() => select(o._id)}>
                #{o.number} · {o.companyName} · {o.team} · {paidOn(o)}
              </button>
            ))}
            {!options.length && (
              <p className="wide">
                {error
                  ? "Cannot load payments"
                  : !requests
                    ? "Loading…"
                    : "No paid request for this amount and currency."}
              </p>
            )}
          </Modal>
        ))}
    </>
  );
}
function Edit({
  team,
  agency,
  close,
  cutoff,
}: {
  team: string;
  agency?: Agency;
  close: () => void;
  cutoff: string;
}) {
  const { post } = useBook();
  const [item, set] = useState<EventOf<"agency">>({
    kind: "agency",
    team,
    agency: agency?.agency ?? "",
    date: agency?.opening != null ? beirutDay() : cutoff,
    action: agency?.opening != null ? "Adjustment" : "Opening",
    usd: NaN,
    commission: 0,
    note: "",
  });
  const id = useRef(crypto.randomUUID());
  return (
    <Modal
      title={team + " · balance entry"}
      close={close}
      save={() => {
        if (item.action === "Opening" && monday(advance(item.date, 1)) !== advance(item.date, 1))
          throw Error("Use the Sunday closing balance.");
        if (item.action !== "Opening" && agency?.date && item.date <= agency.date)
          throw Error("Choose a date after opening.");
        return post({ ...item, agency: item.agency.trim() }, id.current, 0);
      }}
    >
      <Field label="Agency" value={item.agency} disabled={!!agency} set={(agency) => set({ ...item, agency })} />
      <Field
        label="Type"
        options={[...(agency?.opening != null ? [] : ["Opening"]), "Adjustment", "Spend", "Refund", "Bonus"]}
        value={item.action}
        set={(v) => set({ ...item, action: v as typeof item.action, commission: 0 })}
      />
      <Day
        value={item.date}
        max={beirutDay()}
        label={item.action === "Opening" ? "Through Sunday" : "Effective date"}
        onChange={(date) => set({ ...item, date })}
      />
      <Field
        label={
          item.action === "Adjustment"
            ? "Signed change · USD"
            : item.action === "Spend"
              ? "Spend change · + / − USD"
              : "Amount · USD"
        }
        type="number"
        value={item.usd}
        set={(v) => set({ ...item, usd: num(v) })}
      />
      {item.action === "Spend" && (
        <Field
          label="Additional commission · USD"
          type="number"
          value={item.commission}
          set={(v) => set({ ...item, commission: num(v) })}
        />
      )}
      <Field label="Note" required={false} value={item.note} set={(note) => set({ ...item, note })} />
    </Modal>
  );
}
export function OpenBalance({ children }: { children: ReactNode }) {
  const { rows, admin, ready } = useBook();
  const [team, choose] = useUrlState("balanceTeam", "Cognitive"),
    [view, show] = useUrlState("fundingMode", "Weekly");
  const [dialog, edit] = useState(""),
    [name, open] = useState(""),
    [query, search] = useState("");
  const [source, report] = useState<MediaFundingApiResponse>(),
    [warning, warn] = useState(""),
    [busy, set] = useState(false);
  const [estimate, project] = useState<{ team: string; to: string; lines: EventOf<"week">["lines"] }>();
  const { requests, error } = usePaidRequests(admin && view !== "Sources");
  const today = beirutDay(),
    sunday = advance(monday(today), -1);
  const [end, period] = useUrlState("throughSunday", sunday, {
    isValid: (s) =>
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      monday(advance(s, 1)) === advance(s, 1) &&
      s <= sunday,
  });
  const through = view === "Weekly" ? end : today;
  const preview =
    estimate?.team === team && estimate.to >= monday(today) && view === "To today" ? estimate : undefined;
  const { lines, total } = fundingClose(rows, requests ?? [], team, through, preview);
  const current = lines.find((l) => l.agency === name);
  const week = entries(rows, "week").find(
    (w) => w.team === team && advance(w.date, 6) === (view === "Weekly" ? end : sunday),
  );
  async function check() {
    set(true);
    warn("");
    try {
      if (view === "Weekly") {
        report(await get<MediaFundingApiResponse>("/media-funding"));
        return;
      }
      const fromDate = monday(today);
      const q = "?" + new URLSearchParams({ fromDate, toDate: today });
      if (team === "Wagner") {
        const source = await get<import("../../../shared/wagnerSpend").WagnerSpendResponse>(
          "/media-spend/wagner" + q + "&groupBy=agency",
        );
        if (!source.dataThrough || source.dataThrough < fromDate) throw Error();
        const to = source.dataThrough > today ? today : source.dataThrough;
        const lines = wagnerLines({ ...source, toDate: to });
        if (!lines) throw Error();
        project({ team, to, lines });
      } else {
        const raw = await get<import("../../../shared/mediaSpend").MediaSpendApiResponse>("/media-spend" + q);
        const to = raw.missingDates.length ? advance([...raw.missingDates].sort()[0], -1) : today;
        if (to < fromDate) throw Error();
        const data =
          to === today
            ? raw
            : await get<import("../../../shared/mediaSpend").MediaSpendApiResponse>(
                "/media-spend?" + new URLSearchParams({ fromDate, toDate: to }),
              );
        const lines = cognitiveLines(data, await get("/media-spend/assignments"));
        if (!lines) throw Error();
        project({ team, to, lines });
      }
    } catch {
      report(undefined);
      project(undefined);
      warn("Source incomplete. Weekly records are unchanged.");
    } finally {
      set(false);
    }
  }
  function compare(l: Agency) {
    const provider = source?.providers?.find((p) => p.name.toLowerCase() === l.agency.toLowerCase());
    const data = provider && source?.cognitive?.rows.filter((r) => r.providerId === provider.id);
    if (
      !data?.length ||
      l.balance === null ||
      source?.cognitiveSync?.failed ||
      !data.every((r) => r.spendThrough === end)
    )
      return "Pending";
    const diff = dollars(l.balance - data.reduce((s, r) => s + r.balance, 0));
    return needsVarianceReview(diff) ? usd(diff) : "Within tolerance";
  }
  if (!admin || view === "Sources")
    return (
      <>
        {admin && (
          <div className="op-tabs">
            <button onClick={() => show("Weekly")}>← Open Balance</button>
          </div>
        )}
        {children}
      </>
    );
  return (
    <section className="ops">
      <div className="op-head">
        <h2>Open Balance</h2>
        <Tabs
          items={["Cognitive", "Wagner"]}
          active={team}
          set={(t) => {
            choose(t);
            open("");
            warn("");
          }}
        />
        <button onClick={() => show("Sources")}>Source data</button>
      </div>
      <div className="op-head">
        <Tabs
          items={["Weekly", "Current", "To today", "Payments"]}
          active={view}
          set={(v) => {
            show(v);
            warn("");
          }}
        />
        {view === "Weekly" && (
          <Day
            value={end}
            max={sunday}
            label="Week ending"
            onChange={(s) => {
              const d = advance(monday(s), 6);
              period(d > sunday ? sunday : d);
            }}
          />
        )}
        {view === "Weekly" && team === "Cognitive" && (
          <button disabled={busy} onClick={check}>
            Compare saved sheet
          </button>
        )}
        {view === "To today" && (
          <button disabled={busy} onClick={check}>
            Estimate spend
          </button>
        )}
        <button
          className="op-primary"
          onClick={() => {
            open("");
            edit("new");
          }}
        >
          Add entry
        </button>
      </div>
      {warning && (
        <p role="alert" className="ops-banner">
          {warning}
        </p>
      )}
      {!requests || !ready ? (
        <p>{error ? "Paid requests unavailable. Balance pending." : "Loading balances…"}</p>
      ) : view === "Payments" ? (
        <Grid
          name="paidFunding"
          caption="Funding requests"
          rows={requests.filter(
            (r) =>
              teamName(r.team) === team ||
              entries(rows, "allocation").some(
                (a) => a.requestId === r._id && a.parts.some((p) => p.team === team),
              ),
          )}
          id={(r) => r._id}
          cols={[
            { label: "Request", value: (r) => r.number },
            { label: "Agency", value: (r) => r.companyName },
            { label: "Date", value: paidOn },
            { label: "Amount", value: (r) => r.amount, show: (r) => r.amount + " " + r.currency },
            {
              label: "Method",
              value: (r) =>
                entries(rows, "allocation").find((a) => a.requestId === r._id)?.method || r.paymentMethod,
            },
          ]}
          actions={(r) => <FundingButton request={r} />}
        />
      ) : (
        <>
          <div className="op-stats">
            <div className="op-highlight">
              {team} · {view === "To today" ? (preview ? "Estimate" : "Awaiting spend") : "Balance"}
              <strong>{usd(view === "To today" && !preview ? null : total)}</strong>
              <small>Through {through}</small>
            </div>
            <div>
              Paid since opening<strong>{usd(lines.reduce((s, l) => s + l.payments, 0))}</strong>
              <small>{view === "Weekly" ? "Through Sunday" : "Includes current payments"}</small>
            </div>
            <div>
              Spend through<strong>{preview?.to ?? (week ? advance(week.date, 6) : "Pending")}</strong>
              <small>{preview ? "Estimate only" : week ? "7 / 7 days" : "Waiting for complete coverage"}</small>
            </div>
          </div>
          <input
            type="search"
            className="op-search"
            placeholder="Find an agency"
            aria-label="Find an agency"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Grid
            name="fundingClose"
            caption="Agency position"
            rows={lines.filter((r) => r.agency.toLowerCase().includes(query.toLowerCase()))}
            id={(r) => r.agency}
            cols={[
              {
                label: "Agency",
                value: (r) => r.agency,
                show: (r) => (
                  <button
                    className="op-text"
                    onClick={() => {
                      open(r.agency);
                      edit("detail");
                    }}
                  >
                    {r.agency}
                  </button>
                ),
              },
              Money<Agency>("Opening", (r) => r.opening),
              Money<Agency>("Paid", (r) => r.payments),
              Money<Agency>("Spend", (r) => r.spend),
              Money<Agency>("Fees", (r) => r.commission),
              Money<Agency>("Other", (r) => r.other),
              {
                label: "Balance",
                value: (r) => r.balance,
                show: (r) =>
                  r.balance === null ? (
                    <span className="op-pill wait">{r.pending[0]}</span>
                  ) : (
                    <b>{usd(r.balance)}</b>
                  ),
              },
              ...(source && team === "Cognitive" && view === "Weekly" ? [{ label: "Sheet", value: compare }] : []),
            ]}
            actions={(r) => (
              <button
                onClick={() => {
                  open(r.agency);
                  edit("entry");
                }}
              >
                Adjust
              </button>
            )}
            empty="No agency balances. Enter confirmed Sunday openings."
          />
          {source && team === "Cognitive" && view === "Weekly" && (
            <small>
              Sheet updated {source.cognitive?.modifiedAt ?? "unknown"} ·{" "}
              {source.cognitiveSync?.failed ? "Sync failed" : "Only matching periods compared"}
            </small>
          )}
        </>
      )}
      {dialog === "detail" && current && (
        <Modal title={current.agency + " · " + team} close={() => edit("")}>
          <div className="wide">
            <div className="op-line">
              Opening · {current.date}
              <b>{usd(current.opening)}</b>
            </div>
            <Grid
              name="agencyMovements"
              caption="Agency activity"
              rows={current.movements.map((m, i) => ({ ...m, i }))}
              id={(m) => String(m.i)}
              cols={[
                { label: "Date", value: (r) => r.date },
                {
                  label: "Source",
                  value: (r) => r.source,
                  show: (r) => (
                    <>
                      {r.source}
                      <small>{r.note}</small>
                    </>
                  ),
                },
                Money<Movement>("Paid", (m) => m.payment),
                Money<Movement>("Spend", (m) => m.spend),
                Money<Movement>("Fees", (m) => m.commission),
                Money<Movement>("Other", (m) => m.other),
              ]}
            />
          </div>
        </Modal>
      )}
      {["entry", "new"].includes(dialog) && (
        <Edit team={team} cutoff={end} agency={current} close={() => edit("")} />
      )}
    </section>
  );
}
