import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CircleCheck,
  Download,
  Link2,
  Unplug,
} from "lucide-react";
import { activePreview } from "@/lib/dashboard-preview";
import { advance, beirutDay, monday } from "../../../shared/financeClose";
import {
  publishers,
  type Publisher,
  type PublisherState,
  type PublisherWeek,
  type ReportLine,
} from "../../../shared/publisherWeek";
import { Day, Field, Grid, Modal, Money, usd } from "./Book";
import "./publisher-checks.css";

export const localPublisherReview =
  !activePreview &&
  location.origin === "http://127.0.0.1:4173" &&
  !!document.querySelector(
    'meta[name="local-partner-checks"][content="enabled"]',
  );
const api = "/api/publisher-checks";
const names: Record<Publisher, string> = {
  LeadPier: "Organization statistics · daily revenue",
  SmartFinancial: "All campaigns · Eastern time",
  Madrivo: "Everflow · partner reporting key",
  BuyGoods: "Global API Links · Sales by day",
};
const portal: Record<Publisher, string> = {
  LeadPier: "https://dash.leadpier.com/organization-statistics/leads/period",
  SmartFinancial: "https://publishers.smartfinancial.com/dashboard",
  Madrivo: "https://midenity.madrivotracking.com/reporting/date",
  BuyGoods: "https://backoffice.buygoods.com/affoverview",
};
const isApi = (p: Publisher) => p === "BuyGoods" || p === "Madrivo";
const stamp = (time: string) =>
  new Intl.DateTimeFormat("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Beirut",
  }).format(new Date(time)) + " Beirut";
async function request(start: string, payload?: object) {
  const res = await fetch(api + "?start=" + encodeURIComponent(start), {
    cache: "no-store",
    redirect: "error",
    method: payload ? "POST" : "GET",
    headers: {
      "X-Finance-Review": "local",
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    body: payload ? JSON.stringify({ ...payload, start }) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.message || "Unable to check this account.");
  return data as PublisherState;
}
export function PublisherSettings() {
  const [accounts, set] = useState<PublisherState>();
  const start = advance(monday(beirutDay()), -7);
  useEffect(() => {
    let mounted = true;
    void request(start)
      .then((data) => {
        if (mounted) set(data);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [start]);
  return (
    <section className="pc-settings">
      <div>
        <strong>Publisher reports</strong>
        <small>
          Local checks ·{" "}
          {accounts
            ? accounts.connected.length +
              " API accounts · " +
              accounts.weeks.length +
              " reports last week"
            : "Check report access"}
        </small>
      </div>
      <a
        href={"/?page=revenue&revenueView=Partner+checks&incomeMonday=" + start}
      >
        Connections &amp; tests <ArrowUpRight size={15} />
      </a>
    </section>
  );
}
type Action = {
  type: "connect" | "retry" | "review" | "clear";
  source: Publisher;
  account?: string;
};
function Form({
  action,
  start,
  close,
  update,
}: {
  action: Action;
  start: string;
  close: () => void;
  update: (v: PublisherState) => void;
}) {
  const { type, source } = action;
  const [account, set] = useState(action.account ?? ""),
    [through, date] = useState(""),
    [total, amount] = useState(""),
    [rows, put] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const end = advance(start, 6);
  const label =
    source === "BuyGoods"
      ? "Sales by day JSON link"
      : "Madrivo Partner API key";
  return (
    <Modal
      title={
        source +
        " · " +
        (type === "clear"
          ? "Clear local checks"
          : type === "review"
            ? "Review portal report"
            : "Test connection")
      }
      close={close}
      label={
        type === "clear"
          ? "Clear account"
          : type === "review"
            ? "Compare report"
            : "Test connection"
      }
      save={async () => {
        update(
          await request(start, {
            source,
            account,
            action: type === "review" || type === "clear" ? type : "test",
            ...(type === "connect"
              ? { credential: input.current?.value.trim() }
              : type === "review"
                ? { through, rows, total }
                : {}),
          }),
        );
      }}
    >
      {type === "clear" ? (
        <p className="wide">
          Remove all local reports and any temporary key for {account}. This
          leaves the partner account unchanged.
        </p>
      ) : (
        <>
          <strong className="wide">
            {start} – {end} · USD
          </strong>
          {type === "retry" ? (
            <p className="wide">
              Read this week again for {account}. A failed check keeps the
              previous result.
            </p>
          ) : (
            <div className="wide">
              <Field
                label="Account label"
                value={account}
                set={set}
                placeholder={
                  source === "Madrivo" ? "Partner name and ID" : "Account name"
                }
              />
            </div>
          )}
          {type === "connect" && (
            <>
              <label className="op-field wide">
                {label}
                <input
                  ref={input}
                  type="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={4096}
                  aria-label={label}
                />
              </label>
              <small className="wide">
                Read only ·{" "}
                {source === "BuyGoods"
                  ? "BuyGoods sends this report through api.clickcrm.com."
                  : "The partner key must be issued by the network."}{" "}
                Access stays in local server memory for one hour or until
                restart. The date comes from this week selector.
              </small>
            </>
          )}
          {type === "review" && (
            <>
              <Day
                label="Report through Sunday"
                value={through}
                max={end}
                onChange={date}
              />
              <Field label="Report total · USD" value={total} set={amount} />
              <label className="op-field wide">
                {source === "LeadPier"
                  ? "Date and revenue · 7 days"
                  : "Campaign with ID and revenue"}
                <textarea
                  required
                  rows={7}
                  value={rows}
                  onChange={(e) => put(e.target.value)}
                  placeholder={
                    source === "LeadPier"
                      ? start + "\t125.00"
                      : "Auto (1234)\t125.00"
                  }
                  aria-label="Report rows"
                  maxLength={25000}
                />
              </label>
              <small className="wide">
                Paste two tab-separated columns without headers. Use{" "}
                {source === "LeadPier"
                  ? "YYYY-MM-DD and daily revenue from Period."
                  : "the campaign label including (ID) and Total Rev."}{" "}
                Only aggregate rows, no lead details.
              </small>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
function Detail({ week }: { week: PublisherWeek }) {
  const sums = (type: string) =>
    week.rows.reduce(
      (s, r) =>
        s +
        (new RegExp("\\b" + type + "\\b", "i").test(r.label)
          ? Math.round(r.amount * 100)
          : 0),
      0,
    ) / 100;
  const auto = sums("Auto"),
    home = sums("Home");
  const grouped =
    week.source === "SmartFinancial" &&
    week.rows.every(
      (r) => /\bAuto\b/i.test(r.label) !== /\bHome\b/i.test(r.label),
    );
  return (
    <details className="pc-report">
      <summary>
        Report details · {week.rows.length}{" "}
        {week.source === "SmartFinancial" ? "campaigns" : "days"}
      </summary>
      <p>
        {week.basis} · {week.start} – {week.end}
      </p>
      {week.gross !== undefined && (
        <p>
          Gross {usd(week.gross)} · Voided {usd(week.voided)} · Net{" "}
          {usd(week.amount)}
        </p>
      )}
      {grouped && (
        <p>
          Auto {usd(auto)} · Home {usd(home)}
        </p>
      )}
      {week.rounding !== 0 && (
        <p>Daily rounding · {usd(week.rounding)} · using the portal total</p>
      )}
      <Grid
        name={"publisher" + week.source}
        caption={week.source + " report rows"}
        rows={week.rows}
        id={(r) => r.label}
        cols={[
          {
            label: week.source === "SmartFinancial" ? "Campaign" : "Date",
            value: (r) => r.label,
          },
          Money<ReportLine>("USD", (r) => r.amount),
        ]}
      />
    </details>
  );
}
export function PublisherChecks({
  start,
  choose,
}: {
  start: string;
  choose: (s: string) => void;
}) {
  const [data, set] = useState<PublisherState>(),
    [action, open] = useState<Action>(),
    [error, fail] = useState("");
  const last = advance(monday(beirutDay()), -7);
  useEffect(() => {
    let current = true;
    const load = () =>
      request(start)
        .then((d) => {
          if (current) {
            set(d);
            fail("");
          }
        })
        .catch(() => {
          if (current)
            fail(
              start > last
                ? "Choose a completed week."
                : "Local partner checks unavailable. Check the preview server.",
            );
        });
    void load();
    const refresh = window.setInterval(load, 60000);
    return () => {
      current = false;
      window.clearInterval(refresh);
    };
  }, [start]);
  const weeks = data?.weeks ?? [];
  return (
    <section className="pc">
      <div className="op-head">
        <Day
          label="Week starting"
          value={start}
          onChange={(d) => choose(monday(d))}
          max={advance(last, 6)}
        />
        <b>Through {advance(start, 6)}</b>
        {start !== last && (
          <button onClick={() => choose(last)}>Last full week</button>
        )}
      </div>
      <div className="pc-notice">
        <strong>Read-only · real reports</strong>
        <span>
          Separate from the sample ledger. Local reports clear on restart.
        </span>
      </div>
      {error && (
        <p role="alert" className="ops-banner">
          {error}
        </p>
      )}
      {!data && !error ? (
        <p role="status">Reading local reports…</p>
      ) : (
        data && (
          <div className="pc-list">
            {publishers.map((source) => {
              const connected = data.connected.filter(
                (x) => x.source === source,
              );
              const results = weeks.filter((x) => x.source === source);
              const accounts = [
                ...new Set([
                  ...results.map((r) => r.account),
                  ...connected.map((r) => r.account),
                ]),
              ];
              const direct = isApi(source);
              return (
                <article key={source} className="pc-partner">
                  <header>
                    <div>
                      <h3>{source}</h3>
                      <small>{names[source]}</small>
                    </div>
                    <a
                      title="Open partner dashboard"
                      href={portal[source]}
                      rel="noreferrer"
                      target="_blank"
                      aria-label={"Open " + source + " portal"}
                    >
                      <ArrowUpRight size={18} />
                    </a>
                  </header>
                  {accounts.map((account) => {
                    const week = results.find((w) => w.account === account);
                    const connection = connected.find(
                      (x) => x.account === account,
                    );
                    return (
                      <div key={account} className="pc-account">
                        <div className="pc-line">
                          <b>{account}</b>
                          <span
                            className={
                              "pc-status " + (week?.via === "API" ? "api" : "")
                            }
                          >
                            {week?.via === "API" ? (
                              <>
                                <CircleCheck size={14} /> API result
                              </>
                            ) : week ? (
                              "Dashboard report"
                            ) : (
                              "No result for week"
                            )}
                          </span>
                        </div>
                        {week && (
                          <>
                            <div className="pc-summary">
                              <strong className="pc-amount">
                                {usd(week.amount)}
                              </strong>
                              <small>Checked {stamp(week.checkedAt)}</small>
                            </div>
                            <Detail week={week} />
                          </>
                        )}
                        {connection && (
                          <small>
                            Temporary access until {stamp(connection.expiresAt)}
                          </small>
                        )}
                        <div className="pc-line">
                          {connection && (
                            <button
                              onClick={() =>
                                open({ type: "retry", source, account })
                              }
                            >
                              Test connection
                            </button>
                          )}
                          <button
                            type="button"
                            className="pc-clear"
                            onClick={() =>
                              open({ type: "clear", source, account })
                            }
                          >
                            <Unplug size={13} />
                            Clear local data
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {!accounts.length && (
                    <p>
                      {source === "Madrivo"
                        ? "Partner key required. No revenue imported."
                        : direct
                          ? "No verified API connection"
                          : "Reporting API unconfirmed"}
                    </p>
                  )}
                  <footer>
                    {direct ? (
                      <button onClick={() => open({ type: "connect", source })}>
                        <Link2 size={15} />
                        {connected.length ? "Add account" : "Connect & test"}
                      </button>
                    ) : (
                      <button onClick={() => open({ type: "review", source })}>
                        <Download size={15} />
                        Review report
                      </button>
                    )}
                    {source === "Madrivo" && !connected.length && (
                      <a
                        href="https://helpdesk.everflow.io/collaborator/using-your-partner-platform-api-key"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Where to find the key ↗
                      </a>
                    )}
                    {!direct && accounts.length > 0 && (
                      <small>Reporting API pending</small>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )
      )}
      {action && (
        <Form
          action={action}
          start={start}
          close={() => open(undefined)}
          update={set}
        />
      )}
    </section>
  );
}
