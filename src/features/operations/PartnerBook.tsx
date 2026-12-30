import { FundingButton } from "./OpenBalance";
import { useState, useRef, type ReactNode } from "react";
import { useUrlState } from "@/lib/url-state";
import {
  validDay,
  advance,
  beirutDay,
  monday,
  entries,
  partners,
  coreProjects,
  partnerPosition,
  dollars,
  monthResult,
  sharesFor,
  type Month,
  type Partner,
  type EventOf,
  type RecordRow,
} from "../../../shared/financeClose";
import type { Transaction, FxRate } from "../../../shared/types";
import {
  Day,
  Field,
  Grid,
  Modal,
  Money,
  Tabs,
  num,
  usd,
  useBook,
  useOptionalBook,
} from "./Book";

type Payment = EventOf<"payment">;
const methods = [
  "Trust",
  "Kraken",
  "Revolut",
  "Wise",
  "Slash",
  "Mercury",
  "Flex",
  "Other",
];
export function datedRate(asset: string, day: string, rates: FxRate[]) {
  if (asset === "USD") return 1;
  return (
    rates.find(
      (r) =>
        r.asset === asset && !r.stale && beirutDay(new Date(r.asOf)) === day,
    )?.rateUsd ?? NaN
  );
}
export function PayDialog({
  close,
  tx,
  row,
}: {
  close: () => void;
  tx?: Transaction;
  row?: RecordRow;
}) {
  const { dashboard, post, ready, rows: ledger } = useBook();
  const lookup = (currency: string, date: string) => {
    const frozen = entries(ledger, "treasury")
      .find((s) => s.date === date)
      ?.quotes.find(
        (q) =>
          q.asset === currency &&
          q.rate > 0 &&
          beirutDay(new Date(q.at)) === date,
      );
    return currency === "USD"
      ? 1
      : (frozen?.rate ?? datedRate(currency, date, dashboard.fxRates));
  };
  const id = useRef(crypto.randomUUID());
  const prior = row?.item.kind === "payment" ? row.item : null;
  const date = tx?.date.slice(0, 10) ?? beirutDay();
  const [p, set] = useState<Payment>(
    prior ?? {
      kind: "payment",
      date,
      who: "" as Partner,
      purpose: "" as Payment["purpose"],
      method: tx?.source || "Trust",
      recipient: tx?.counterparty || tx?.rawName || "",
      note: "",
      currency: tx?.currency || "USD",
      rate: lookup(tx?.currency || "USD", date),
      amount: tx ? Math.abs(tx.amount) : NaN,
      ...(tx ? { bankId: tx.id } : {}),
    },
  );
  const update = (patch: Partial<Payment>) => set({ ...p, ...patch });
  return (
    <Modal
      title={prior ? "Payment details" : "Record a partner payment"}
      label={prior ? "Save details" : "Record payment"}
      close={close}
      disabled={!ready}
      save={() =>
        post(
          p,
          prior && !prior.bankId ? row!.key.slice(8) : id.current,
          row?.version ?? 0,
        )
      }
    >
      <Field
        label="Partner"
        value={p.who}
        options={["", ...partners]}
        set={(v) => update({ who: v as Partner })}
      />
      <Field
        label="Payment type"
        value={p.purpose}
        options={["", "Distribution", "Salary", "CP operation cost"]}
        set={(v) => update({ purpose: v as Payment["purpose"] })}
      />
      <Field
        label="Paid to"
        value={p.recipient}
        set={(v) => update({ recipient: v })}
      />
      <Field
        label="Paid from"
        value={p.method}
        options={tx || prior ? undefined : methods}
        disabled={!!tx || !!prior}
        set={(v) => update({ method: v })}
      />
      {tx || prior ? (
        <strong>Paid on {p.date}</strong>
      ) : (
        <Day
          label="Payment date"
          value={p.date}
          max={beirutDay()}
          onChange={(date) =>
            update({
              date,
              rate: lookup(p.currency, date),
            })
          }
        />
      )}
      <Field
        label="Currency"
        value={p.currency}
        set={(s) =>
          update({
            currency: s.toUpperCase(),
            rate: lookup(s.toUpperCase(), p.date),
          })
        }
        disabled={!!tx || !!prior}
      />
      <Field
        label="Amount paid"
        type="number"
        step="any"
        value={p.amount}
        disabled={!!tx || !!prior}
        set={(s) => update({ amount: num(s) })}
      />
      {p.currency !== "USD" && (
        <Field
          label={"USD per " + p.currency + " · " + p.date}
          type="number"
          step="any"
          value={p.rate}
          disabled={!!prior}
          set={(s) => update({ rate: num(s) })}
        />
      )}
      <div className="op-line wide">
        <span>{prior ? "Locked USD value" : "USD value at payment date"}</span>
        <strong>{usd(dollars(p.amount * p.rate))}</strong>
      </div>
      {p.currency !== "USD" && !prior && (
        <small className="wide">
          {Number.isFinite(lookup(p.currency, p.date)) &&
          p.rate === lookup(p.currency, p.date)
            ? "Same-day saved rate"
            : "Manual rate · confirm against the payment record"}{" "}
          · locked when saved
        </small>
      )}
      <div className="wide">
        <Field
          label="Payment note · optional"
          placeholder="Add a note to remember this payment"
          value={p.note}
          set={(s) => update({ note: s })}
          required={false}
        />
      </div>
      <small className="wide">
        Records a completed payment. No money will be sent.
      </small>
    </Modal>
  );
}
export function CodeMovement({ tx }: { tx: Transaction }) {
  const book = useOptionalBook(),
    [open, set] = useState("");
  if (
    !book ||
    !book.ready ||
    tx.direction !== "out" ||
    tx.statementOnly ||
    !["posted", "settled"].includes(tx.status)
  )
    return null;
  const expense = book.rows.find(
    (r) => r.item.kind === "expense" && r.item.transactionId === tx.id,
  );
  const pay = book.rows.find(
    (r) => r.item.kind === "payment" && r.item.bankId === tx.id,
  );
  if (
    book.rows.some(
      (r) => r.item.kind === "allocation" && r.item.bankId === tx.id,
    )
  )
    return <FundingButton tx={tx} />;
  if (pay?.item.kind === "payment")
    return (
      <>
        {book.admin && (
          <button className="op-mini" onClick={() => set("pay")}>
            {pay.item.who} · {pay.item.purpose}
          </button>
        )}
        {open && <PayDialog row={pay} close={() => set("")} />}
      </>
    );
  return (
    <details className="op-assignment">
      <summary>
        {expense?.item.kind === "expense"
          ? expense.item.project + " · " + expense.item.category
          : "Allocate"}
      </summary>
      <div className="op-actions">
        {!expense && book.admin && <FundingButton tx={tx} />}
        {!expense && book.admin && (
          <button className="op-mini" onClick={() => set("pay")}>
            Partner payment
          </button>
        )}
        <button className="op-mini" onClick={() => set("expense")}>
          {expense?.item.kind === "expense"
            ? expense.item.project + " · " + expense.item.category
            : "Operating cost"}
        </button>
        {open === "pay" && <PayDialog tx={tx} close={() => set("")} />}
        {open === "expense" && (
          <ExpenseCode row={expense} tx={tx} close={() => set("")} />
        )}
      </div>
    </details>
  );
}
function ExpenseCode({
  row,
  tx,
  close,
}: {
  row?: RecordRow;
  tx: Transaction;
  close: () => void;
}) {
  const { dashboard, post, rows } = useBook();
  const date = tx.date.slice(0, 10);
  const [e, set] = useState<EventOf<"expense">>(
    row?.item.kind === "expense"
      ? row.item
      : {
          kind: "expense",
          date,
          transactionId: tx.id,
          entity: tx.accountName,
          project:
            entries(rows, "categoryRule").find(
              (r) =>
                r.enabled &&
                r.category.toLowerCase() === tx.category?.toLowerCase(),
            )?.project ?? "",
          category: tx.category || "",
          usd: dollars(
            Math.abs(tx.amount) *
              datedRate(tx.currency, date, dashboard.fxRates),
          ),
          note: "",
        },
  );
  return (
    <Modal
      title="Assign operating cost"
      close={close}
      save={() => post(e, undefined, row?.version ?? 0)}
    >
      <Day
        label="Service date"
        value={e.date}
        onChange={(date) => set({ ...e, date })}
      />
      <Field
        label="Company"
        value={e.entity}
        set={(entity) => set({ ...e, entity })}
      />
      <Field
        label="Project"
        value={e.project}
        options={[
          "",
          ...new Set([
            ...coreProjects,
            ...entries(rows, "rule").map((rule) => rule.project),
          ]),
        ]}
        set={(project) => set({ ...e, project })}
      />
      <Field
        label="Expense category"
        value={e.category}
        set={(category) => set({ ...e, category })}
      />
      <Field
        label="USD value"
        value={e.usd}
        type="number"
        disabled={tx.currency === "USD"}
        set={(s) => set({ ...e, usd: num(s) })}
      />
      <Field
        label="Note"
        required={false}
        value={e.note}
        set={(note) => set({ ...e, note })}
      />
    </Modal>
  );
}
function Basis({ mode, close }: { mode: string; close: () => void }) {
  const { post, ready } = useBook(),
    [date, day] = useState(
      mode === "rule"
        ? beirutDay().slice(0, 7) + "-01"
        : mode === "opening"
          ? "2026-12-31"
          : monday(beirutDay()),
    );
  const [values, set] = useState<number[]>(partners.map(() => NaN)),
    [note, annotate] = useState(""),
    [project, name] = useState("");
  return (
    <Modal
      title={
        mode === "opening"
          ? "Opening balances · USD without crypto"
          : mode === "crypto"
            ? "Monday · Revolut crypto"
            : "Project allocation"
      }
      close={close}
      disabled={!ready}
      save={() =>
        mode === "opening"
          ? post(
              { kind: "opening", date, balances: values, note },
              undefined,
              0,
            )
          : mode === "crypto"
            ? post({ kind: "crypto", date, usd: values[0], note }, undefined, 0)
            : post(
                {
                  kind: "rule",
                  date,
                  shares: values,
                  project: project.trim(),
                  note,
                },
                undefined,
                0,
              )
      }
    >
      <Day
        label={mode === "rule" ? "Effective from · first day" : "As of"}
        value={date}
        onChange={day}
      />
      {mode === "rule" && <Field label="Project" value={project} set={name} />}
      {partners.map((p, i) =>
        mode === "crypto" && i > 0 ? null : (
          <Field
            key={p}
            label={
              mode === "crypto"
                ? "Revolut Crypto · USD"
                : p + (mode === "rule" ? " %" : " · USD")
            }
            type="number"
            value={values[i]}
            set={(s) => set(values.map((x, j) => (i === j ? num(s) : x)))}
          />
        ),
      )}
      <Field
        label={mode === "opening" ? "Opening source or reference" : "Note"}
        required={mode === "opening"}
        value={note}
        set={annotate}
      />
      {mode === "rule" && (
        <strong className="wide">
          Allocated · {values.reduce((s, n) => s + (n || 0), 0)}%
        </strong>
      )}
      {mode === "opening" && (
        <div className="wide op-box">
          <b>Without crypto · {date}</b>
          {partners.map((p, i) => (
            <div className="op-line" key={p}>
              {p}
              <strong>
                {usd(Number.isFinite(values[i]) ? values[i] : null)}
              </strong>
            </div>
          ))}
        </div>
      )}
      {mode === "opening" && (
        <p className="wide ops-banner">
          Include everything through this date. Only subsequent movements will
          count. This opening is locked on save.
        </p>
      )}
    </Modal>
  );
}
export function PartnerBook({ children }: { children: ReactNode }) {
  const { ready, rows, admin } = useBook(),
    [day, choose] = useUrlState("positionDate", beirutDay(), {
      isValid: validDay,
    });
  const [panel, set] = useState(""),
    [person, who] = useUrlState("holder", "All"),
    [edit, select] = useState<RecordRow>();
  const [view, show] = useUrlState("balanceView", "Balances"),
    [missing, filter] = useState(false),
    [purpose, byType] = useUrlState("paymentPurpose", "All"),
    [breakdown, inspect] = useState<string>();
  const { lines, start, quote } = partnerPosition(rows, day),
    close = () => {
      set("");
      select(undefined);
    };
  const ruleList = entries(rows, "rule");
  const activity = rows
    .filter(
      (r): r is RecordRow & { item: Payment } =>
        r.item.kind === "payment" &&
        r.item.date <= day &&
        (person === "All" || person === r.item.who) &&
        (purpose === "All" || r.item.purpose === purpose) &&
        (!missing || !r.item.note.trim()),
    )
    .sort((a, b) => b.item.date.localeCompare(a.item.date));
  const total = (k: "rest" | "total" | "crypto", part = lines) =>
    part.some((r) => r[k] === null)
      ? null
      : dollars(part.reduce((s, p) => s + p[k]!, 0));
  const periods = entries(rows, "month")
    .filter(
      (m) =>
        m.status === "approved" &&
        m.date <= day &&
        m.date > (start?.date ?? ""),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="ops">
      <div className="op-head">
        <h2>Partner balance</h2>
        <Day value={day} onChange={choose} label="Through" />
        {admin && (
          <button
            className="op-primary"
            disabled={!ready}
            onClick={() => set("payment")}
          >
            Record payment
          </button>
        )}
      </div>
      <Tabs
        items={[
          "Balances",
          "Payable",
          "Paid",
          "Project rules",
          "Sheet history",
        ]}
        active={view}
        set={show}
      />
      {!ready ? (
        <p>Waiting for the finance ledger…</p>
      ) : view === "Sheet history" ? (
        children
      ) : (
        <>
          {view === "Balances" && (
            <>
              {quote && quote.date < monday(day) && (
                <p className="review-warning">
                  Crypto last valued {quote.date} · awaiting this Monday’s quote
                </p>
              )}
              {breakdown && (
                <div className="op-box">
                  {lines
                    .filter((r) => r.who === breakdown)
                    .map((r) => (
                      <div key={r.who}>
                        <div className="review-tools">
                          <b>
                            {r.who} · {day}
                          </b>
                          <button onClick={() => inspect(undefined)}>
                            Close
                          </button>
                        </div>
                        <p>
                          {start
                            ? "Opening " + start.date + " · " + usd(r.opening)
                            : "Opening pending"}{" "}
                          + {usd(r.due)} payable − {usd(r.paid)} paid ={" "}
                          {usd(r.rest)}
                        </p>
                        <p>
                          ¼ Revolut · {quote?.date ?? "pending"} ·{" "}
                          {usd(r.crypto)} · including crypto {usd(r.total)}
                        </p>
                        <small>{start?.note}</small>
                      </div>
                    ))}
                </div>
              )}
              {!start && (
                <div className="ops-banner">
                  Opening balances pending. See Sheet history for the imported
                  position.
                  {admin && (
                    <button onClick={() => set("opening")}>Set opening</button>
                  )}
                </div>
              )}
              <div className="op-stats">
                <div className="op-highlight">
                  Rest without crypto<strong>{usd(total("rest"))}</strong>
                  <small>
                    {start
                      ? "Opening through " + start.date
                      : "Awaiting opening"}
                  </small>
                </div>
                <div>
                  Revolut crypto<strong>{usd(total("crypto"))}</strong>
                  <small>{quote?.date ?? "Awaiting Monday valuation"}</small>
                </div>
                <div>
                  Rest incl. crypto<strong>{usd(total("total"))}</strong>
                  <small>All partners</small>
                </div>
              </div>
              <Grid
                name="partnerBook"
                caption="Partner balances in USD"
                rows={lines}
                id={(r) => r.who}
                cols={[
                  {
                    label: "Partner",
                    value: (r) => r.who,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => {
                          who(r.who);
                          show("Paid");
                        }}
                      >
                        {r.who}
                      </button>
                    ),
                  },
                  {
                    label: "Opening",
                    value: (r) => (start ? r.opening : null),
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => inspect(r.who)}
                      >
                        {usd(start ? r.opening : null)}
                      </button>
                    ),
                  },
                  {
                    label: "Payable",
                    value: (r) => r.due,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => {
                          who(r.who);
                          show("Payable");
                        }}
                      >
                        {usd(r.due)}
                      </button>
                    ),
                  },
                  {
                    label: "Paid",
                    value: (r) => r.paid,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => {
                          who(r.who);
                          show("Paid");
                        }}
                      >
                        {usd(r.paid)}
                      </button>
                    ),
                  },
                  {
                    label: "Without crypto",
                    value: (r) => r.rest,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => inspect(r.who)}
                      >
                        {usd(r.rest)}
                      </button>
                    ),
                  },
                  {
                    label: "Crypto",
                    value: (r) => r.crypto,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => inspect(r.who)}
                      >
                        {usd(r.crypto)}
                      </button>
                    ),
                  },
                  {
                    label: "Rest",
                    value: (r) => r.total,
                    show: (r) => (
                      <button
                        className="op-text"
                        onClick={() => inspect(r.who)}
                      >
                        {usd(r.total)}
                      </button>
                    ),
                  },
                ]}
              />
              <div className="op-head">
                <strong>East · {usd(total("total", lines.slice(0, 1)))}</strong>
                <strong>West · {usd(total("total", lines.slice(1)))}</strong>
                {admin && (
                  <button onClick={() => set("crypto")}>Add valuation</button>
                )}
              </div>
            </>
          )}
          {["Payable", "Paid"].includes(view) && (
            <Tabs items={["All", ...partners]} active={person} set={who} />
          )}
          {view === "Paid" && (
            <>
              <label>
                <select
                  aria-label="Payment type"
                  value={purpose}
                  onChange={(e) => byType(e.target.value)}
                >
                  {["All", "Salary", "Distribution", "CP operation cost"].map(
                    (v) => (
                      <option key={v}>{v}</option>
                    ),
                  )}
                </select>{" "}
                <input
                  type="checkbox"
                  checked={missing}
                  onChange={(e) => filter(e.target.checked)}
                />{" "}
                Missing note
              </label>
              <Grid
                name="postedPayments"
                caption="Recorded payments"
                rows={activity}
                id={(r) => r.key}
                cols={[
                  { label: "Date", value: (r) => r.item.date },
                  { label: "Partner", value: (r) => r.item.who },
                  { label: "Type", value: (r) => r.item.purpose },
                  { label: "Recipient", value: (r) => r.item.recipient },
                  { label: "Source", value: (r) => r.item.method },
                  {
                    label: "Paid",
                    value: (r) => r.item.amount,
                    show: (r) => r.item.amount + " " + r.item.currency,
                  },
                  { label: "FX", value: (r) => r.item.rate },
                  Money<(typeof activity)[number]>("USD", (r) =>
                    dollars(r.item.amount * r.item.rate),
                  ),
                  {
                    label: "Note",
                    value: (r) => r.item.note,
                    show: (r) =>
                      r.item.note || (
                        <span className="op-pill wait">Add note</span>
                      ),
                  },
                ]}
                actions={(r) => (
                  <button
                    onClick={() => {
                      select(r);
                      set("payment");
                    }}
                  >
                    Details
                  </button>
                )}
              />
            </>
          )}
          {view === "Payable" && (
            <Grid
              name="dueMonth"
              caption="Payable by month"
              rows={periods
                .flatMap((m) => {
                  const res = monthResult(m);
                  return res.payable.map((p, i) => ({
                    ...p,
                    date: m.date,
                    from: res.detail
                      .map((d) => d.project + " " + usd(d.portions[i]))
                      .join(" · "),
                  }));
                })
                .filter((r) => person === "All" || r.who === person)}
              id={(r) => r.who + r.date}
              cols={[
                { label: "Month", value: (r) => r.date },
                { label: "Partner", value: (r) => r.who },
                Money<ReturnType<typeof monthResult>["payable"][number]>(
                  "Salary / CP cost",
                  (r) => r.fixed,
                ),
                {
                  label: "Distribution",
                  value: (r) => r.distribution,
                  show: (r) => (
                    <details>
                      <summary>{usd(r.distribution)}</summary>
                      <small>{r.from}</small>
                    </details>
                  ),
                },
                Money<ReturnType<typeof monthResult>["payable"][number]>(
                  "Total",
                  (r) => r.total,
                ),
              ]}
              empty="No approved close in this period."
            />
          )}
          {view === "Project rules" && (
            <>
              <div className="op-head">
                <h3>Effective on {day}</h3>
                {admin && (
                  <button onClick={() => set("rule")}>Add dated rule</button>
                )}
              </div>
              <Grid
                name="projectRules"
                caption="Partner allocation"
                rows={[
                  ...new Set([
                    ...coreProjects,
                    ...ruleList.map((r) => r.project),
                  ]),
                ].map((project) => ({
                  project,
                  w: sharesFor(project, day, ruleList),
                }))}
                id={(r) => r.project}
                cols={[
                  { label: "Project", value: (r) => r.project },
                  ...partners.map((p, i) => ({
                    label: p,
                    value: (r: { w: number[] }) =>
                      r.w.length
                        ? Math.round(
                            (10000 * r.w[i]) / r.w.reduce((a, b) => a + b, 0),
                          ) / 100
                        : null,
                    show: (r: { w: number[] }) =>
                      r.w.length
                        ? (
                            (100 * r.w[i]) /
                            r.w.reduce((a, b) => a + b, 0)
                          ).toFixed(2) + "%"
                        : "Unset",
                  })),
                ]}
              />
            </>
          )}
        </>
      )}
      {panel === "payment" ? (
        <PayDialog row={edit} close={close} />
      ) : (
        panel && <Basis mode={panel} close={close} />
      )}
    </section>
  );
}
