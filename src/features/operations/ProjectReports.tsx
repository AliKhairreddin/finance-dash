import { useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  PencilLine,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import { activePreview, dashboardApiBase } from "@/lib/dashboard-preview";
import { type Project } from "../../../shared/financeClose";
import {
  leadPierChannels,
  leadPierChannel,
  leadPierUsersHeader,
  leadPierUsersUrl,
} from "../../../shared/leadPier";
import {
  sourceLabels,
  coverageProjects,
  worksheetResult,
} from "../../../shared/projectWorksheet";
import {
  sources,
  firstDay,
  checkPeriod,
  mediaReport,
  grandeReport,
  buyerLines,
  buyerDestinations,
  externalBuyer,
  prepareProjects,
  type Source,
  type Report,
  type Item,
  type Buyer,
} from "../../../shared/projectReports";
import { Grid, Money, usd, useBook } from "./Book";
import "./project-reports.css";

const detail: Record<Source, { title: string; href: string; help: string }> = {
  "Lead Prosper": {
    title: "Buyer revenue & returns",
    href: "https://app.leadprosper.io/analytics?page=direct_post",
    help: "Auto 29264 and Home 34982 · Eastern time. Review each buyer before using its revenue.",
  },
  QuinStreet: {
    title: "Lead & click revenue",
    href: "https://finance.thatcanadian.dev/?page=revenue",
    help: "QMP · Auto Insurance and Home Insurance. Both daily reports must cover the full period. Apply after Pacific midnight.",
  },
  MediaAlpha: {
    title: "Publisher Reports",
    href: "https://insurance-exchange.mediaalpha.com/#analytics/pub-reports",
    help: "Group by Product, Pacific time. Copy the Auto and Home rows with the header, or import the aggregate CSV.",
  },
  "Data Grande": {
    title: "Digital Nudge · Optics",
    href: "https://ops.datagrande.io/optics/report/view",
    help: "Use Campaign and Revenue, including paused campaigns. Optional Date column in YYYY-MM-DD. Omit totals. Postback, profit and spend are ignored.",
  },
  LeadPier: {
    title: "Amin · Email & SMS",
    href: leadPierUsersUrl,
    help: "Open Amin’s Organization Statistics → Leads → Users. Check the dates and remove extra filters. Use Copy above the table, then paste here. Only the four verified P. Keys can update project revenue.",
  },
};
const local =
  location.hostname === "127.0.0.1" || location.hostname === "localhost";
const test =
  location.origin === "http://127.0.0.1:4191" &&
  !!document.querySelector(
    'meta[name="local-project-reports"][content="enabled"]',
  );
const fromApi = (s: Source) => s === "Lead Prosper" || s === "QuinStreet";
type Props = {
  projects: Project[];
  through: string;
  locked: boolean;
  edit: (p: Project) => void;
  apply: (ps: Project[]) => void;
  busy: boolean;
};
function lastCheck(source: Source, projects: Project[], through: string) {
  const expected = source === "Data Grande" ? ["Data Grande"] : ["ACP", "HCP"];
  const receipts = projects
    .filter((p) => expected.includes(p.project))
    .flatMap(
      (p) => p.worksheet?.checks?.filter((c) => c.source === source) ?? [],
    );
  if (!receipts.length) return "Not imported";
  if (receipts.some((c) => c.through !== through)) return "Check period";
  if (source === "LeadPier") {
    const seen = receipts.reduce((n, c) => n + c.fields.length, 0);
    if (seen < leadPierChannels.length) return seen + " of 4 · review";
  }
  if (receipts.length !== expected.length) return "Partial";
  return "In worksheet";
}
function WorksheetSummary({
  through,
  p,
  edit,
  locked,
}: {
  through: string;
  p: Project;
  edit: (p: Project) => void;
  locked: boolean;
}) {
  const w = p.worksheet;
  let result;
  try {
    if (w) result = worksheetResult(p.project, w.values);
  } catch {
    result = undefined;
  }
  const differentDate = !!w && w.through !== through;
  const hasData = !differentDate && p.mode === "detail" && (!w || !!result);
  const mixed = w?.checks?.some((c) => c.through !== w.through);
  const modified = w?.checks?.some((c) =>
    c.fields.some((i, j) => w.values[i] !== c.amounts[j]),
  );
  return (
    <section className="pr-project">
      <header>
        <h3>{p.project}</h3>
        <span className={"op-pill " + (locked ? "ready" : "wait")}>
          {locked
            ? "Approved"
            : p.mode === "pending"
              ? "Pending"
              : modified
                ? "Adjusted"
                : "Draft"}
        </span>
      </header>
      <strong>{usd(hasData && !mixed ? p.revenue : null)}</strong>
      <small>
        {w
          ? mixed
            ? "Mixed dates · update sources"
            : differentDate
              ? "Worksheet dated " + w.through + " · choose that cutoff"
              : (w.checked ? "Adjusted revenue" : "Provisional revenue") +
                " · through " +
                w.through
          : p.mode === "pending"
            ? "Revenue pending"
            : "Monthly input"}
      </small>
      <div className="pr-sums">
        <span>Spend · manual</span>
        <b>
          {usd(hasData && (!w || w.checked || p.spend !== 0) ? p.spend : null)}
        </b>
        <span>Net profit</span>
        <b>
          {usd(
            p.mode === "net"
              ? p.net
              : hasData && !mixed && w?.checked && result
                ? result.net
                : null,
          )}
        </b>
      </div>
      {!locked && (
        <button type="button" onClick={() => edit(p)}>
          <PencilLine size={14} /> {p.mode === "pending" ? "Add" : "Edit"}{" "}
          {p.project} figures
        </button>
      )}
      {w?.checks?.map((c) => (
        <details key={c.source}>
          <summary>
            {c.source} · {c.through}
          </summary>
          <small>
            {c.method} ·{" "}
            {new Date(c.at).toLocaleString("en-GB", {
              timeZone: "Asia/Beirut",
            })}{" "}
            Beirut
          </small>
          {c.leads !== undefined && (
            <small>Campaign leads · {c.leads.toLocaleString("en-US")}</small>
          )}
          {c.fields.map((i, j) => (
            <small key={i}>
              {sourceLabels(p.project)[i]} · {usd(c.amounts[j])}
              {c.source === "LeadPier" &&
                " · P. Key " +
                  leadPierChannel(p.project, sourceLabels(p.project)[i])?.key}
              {w.values[i] !== c.amounts[j] ? " → " + usd(w.values[i]) : ""}
            </small>
          ))}
        </details>
      ))}
    </section>
  );
}
export function ProjectReports(props: Props) {
  const { projects, through, locked, edit } = props;
  const [selected, select] = useState<Source>();
  const [notice, setNotice] = useState("");
  const list = coverageProjects
    .map((name) => projects.find((p) => p.project === name)!)
    .filter(Boolean);
  return (
    <section className="ops pr-work">
      <header className="pr-heading">
        <div>
          <h3>Project revenue</h3>
          <small>
            {firstDay(through)} – {through} · cumulative USD
          </small>
        </div>
        <span className="pr-tag">
          <PencilLine size={13} /> Manual media spend
        </span>
      </header>
      <div className="pr-projects">
        {list.map((p) => (
          <WorksheetSummary
            key={p.project}
            through={through}
            p={p}
            locked={locked || props.busy}
            edit={edit}
          />
        ))}
      </div>
      {!locked && (
        <>
          <div className="pr-heading">
            <h3>Revenue sources</h3>
            <small>Preview before applying to the monthly draft</small>
          </div>
          <div className="pr-sources">
            {sources.map((s) => {
              const info = detail[s],
                state = lastCheck(s, projects, through);
              return (
                <article key={s} className={selected === s ? "pr-active" : ""}>
                  <header>
                    <b>{s}</b>
                    <span
                      className={
                        "op-pill " +
                        (state === "In worksheet" ? "ready" : "wait")
                      }
                    >
                      {state}
                    </span>
                  </header>
                  <small>{info.title}</small>
                  <div className="op-actions">
                    <button
                      type="button"
                      aria-expanded={selected === s}
                      disabled={props.busy}
                      onClick={() => {
                        select(s === selected ? undefined : s);
                        setNotice("");
                      }}
                    >
                      {fromApi(s) ? (
                        <RefreshCcw size={14} />
                      ) : (
                        <FileSpreadsheet size={14} />
                      )}
                      {selected === s
                        ? "Close"
                        : fromApi(s)
                          ? "Check API"
                          : "Import report"}
                    </button>
                    <a
                      href={
                        s === "LeadPier"
                          ? info.href +
                            "?period=" +
                            firstDay(through) +
                            ":" +
                            through
                          : info.href
                      }
                      className="op-link"
                      target="_blank"
                      rel="noreferrer"
                      aria-label={"Open " + s}
                    >
                      Open <ArrowUpRight size={13} />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
          {notice && (
            <p role="status" className="pr-success">
              {notice}
            </p>
          )}
          {selected && (
            <Connection
              key={selected + through}
              {...props}
              source={selected}
              done={(ps) => {
                props.apply(ps);
                select(undefined);
                setNotice(
                  selected +
                    " applied to the draft. Review the figures and save the draft to keep them.",
                );
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
function Connection({
  source,
  through,
  projects,
  done,
  busy,
}: Props & { source: Source; done: (p: Project[]) => void }) {
  const [report, setReport] = useState<Report>(),
    [confirm, verify] = useState(false),
    [error, fail] = useState(""),
    [waiting, wait] = useState(false);
  const [text, paste] = useState(""),
    [actual, total] = useState("");
  const api = fromApi(source);
  const pier = source === "LeadPier";
  const { admin } = useBook();
  const canPull = admin && !activePreview && (!local || test);
  function reset() {
    setReport(undefined);
    fail("");
    verify(false);
  }
  async function preview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    reset();
    try {
      checkPeriod(through);
      if (source === "MediaAlpha") {
        setReport(mediaReport(text, through));
        return;
      }
      if (source === "Data Grande") {
        setReport(grandeReport(text, through, actual));
        return;
      }
      if (!canPull) throw Error("Reporting access is unavailable here.");
      const form = e.currentTarget;
      if (
        pier &&
        text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] !== leadPierUsersHeader
      )
        throw Error(
          "Use Copy above the Users table, including the P. Key header and total.",
        );
      const payload = pier
        ? { from: firstDay(through), usersTsv: text }
        : test
          ? Object.fromEntries(new FormData(form))
          : {};
      if (!pier) form.reset();
      wait(true);
      const res = await fetch(
        dashboardApiBase + "/project-reports" + (pier ? "/leadpier" : ""),
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            ...(test ? { "X-Finance-Review": "local" } : {}),
          },
          body: JSON.stringify({ source, through, ...payload }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.message || "Report unavailable.");
      if (
        data.source !== source ||
        data.through !== through ||
        data.method !== (pier ? "Report" : "API")
      )
        throw Error("Unexpected report period or source.");
      setReport(data);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  let result: Project[] | undefined,
    lines: Item[] = [],
    warning = "";
  if (report)
    try {
      lines = report.buyers ? buyerLines(report.buyers) : report.lines;
      result = prepareProjects(projects, report, through);
    } catch (e) {
      warning = (e as Error).message;
    }
  const current = (r: Item) =>
    projects.find((p) => p.project === r.project)?.worksheet?.values[
      sourceLabels(r.project).indexOf(r.label)
    ] ?? null;
  return (
    <div className="pr-review">
      <header>
        <h3>
          {source} · {firstDay(through)} – {through}
        </h3>
        <span className="pr-tag">
          {api ? "Reporting API" : "Report import"}
        </span>
      </header>
      <p>{detail[source].help}</p>
      {(api || pier) && !canPull ? (
        <p role="status">
          {local
            ? "Open the local Projects test server to check this source."
            : "An administrator can run the report."}
        </p>
      ) : (
        <form onSubmit={preview} autoComplete="off">
          {api && test && (
            <>
              <small>
                <ShieldCheck size={15} /> One request only. Credentials stay out
                of saved drafts and are cleared from the form on use.
              </small>
              <div className="pr-passwords">
                {(source === "Lead Prosper"
                  ? [["token", "Read-only token"]]
                  : [
                      ["clientId", "QMP client ID"],
                      ["clientSecret", "QMP client secret"],
                      ["reportKey", "QMP report key"],
                    ]
                ).map(([key, label]) => (
                  <label key={key} className="op-field">
                    {label}
                    <input
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      name={key}
                      required
                      maxLength={2048}
                    />
                  </label>
                ))}
              </div>
            </>
          )}
          {!api && (
            <>
              <label className="op-field">
                {pier ? "Paste LeadPier Users table" : "Paste aggregate rows"}
                <textarea
                  required
                  disabled={waiting}
                  value={text}
                  onChange={(e) => {
                    reset();
                    paste(e.target.value);
                  }}
                  rows={4}
                  placeholder={
                    pier
                      ? leadPierUsersHeader + "\n…"
                      : source === "MediaAlpha"
                        ? "Product\tClk Rev\tLead Rev\tRevenue\nAuto\t…\t…\t…\nHome\t…\t…\t…"
                        : "Campaign\tRevenue\nCID0001\t…\nCID0002\t…"
                  }
                />
              </label>
              {!pier && (
                <div className="op-actions">
                  <label className="op-field">
                    CSV or TSV
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      onChange={async (e) => {
                        const file = e.currentTarget.files?.[0];
                        if (!file) return;
                        reset();
                        paste("");
                        if (file.size > 250000) {
                          fail("Select a smaller aggregate report.");
                          return;
                        }
                        try {
                          paste(await file.text());
                        } catch {
                          fail("Unable to read the file.");
                        }
                      }}
                    />
                  </label>
                  {source === "Data Grande" && (
                    <label className="op-field">
                      Actual Revenue · USD
                      <input
                        required
                        inputMode="decimal"
                        value={actual}
                        onChange={(e) => {
                          reset();
                          total(e.target.value);
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
            </>
          )}
          <div className="op-actions">
            <button className="op-primary" disabled={busy || waiting}>
              <Download size={15} />
              {waiting ? "Checking…" : "Preview " + source}
            </button>
          </div>
        </form>
      )}
      {error && (
        <div role="alert" className="ops-banner">
          {error}
        </div>
      )}
      {report && (
        <>
          {report.source === "QuinStreet" && !!report.reconciledZeros?.length && (
            <p role="status">
              <strong>Daily totals checked</strong>
              <small>
                QMP left these amounts blank. Each works out to $0.00 because
                the other component exactly equals the reported daily total.
              </small>
              <small>{report.reconciledZeros.join(" · ")}</small>
            </p>
          )}
          {report.buyers && (
            <>
              <p>
                Campaign leads · Auto{" "}
                {report.counts?.[0]?.toLocaleString("en-US")} · Home{" "}
                {report.counts?.[1]?.toLocaleString("en-US")}
                <small>
                  Check the Direct Post report for the same dates. These counts
                  are separate from buyer revenue.
                </small>
              </p>
              <Grid<Buyer>
                caption="Buyer mapping"
                name="projectBuyer"
                rows={report.buyers}
                id={(r) => r.project + r.id}
                cols={[
                  { label: "Project", value: (r) => r.project },
                  {
                    label: "Buyer",
                    value: (r) => r.name,
                    show: (r) => (
                      <>
                        {r.name}
                        <small>ID {r.id}</small>
                      </>
                    ),
                  },
                  Money<Buyer>("Gross", (r) => r.gross),
                  Money<Buyer>("Returns", (r) => r.returned),
                  {
                    label: "Worksheet",
                    value: (r) => r.destination,
                    show: (r) => (
                      <select
                        aria-label={"Map " + r.project + " " + r.name}
                        disabled={externalBuyer(r.name)}
                        value={r.destination}
                        onChange={(e) => {
                          verify(false);
                          setReport({
                            ...report,
                            buyers: report.buyers!.map((x) =>
                              x === r
                                ? { ...r, destination: e.target.value }
                                : x,
                            ),
                          });
                        }}
                      >
                        {buyerDestinations.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    ),
                  },
                ]}
              />
              <small>
                Excluded buyers contribute nothing here. Review shared traffic
                and AWL returns against the final statement.
              </small>
            </>
          )}
          {report.campaigns && (
            <p>{report.campaigns} campaigns · actual revenue only</p>
          )}
          {pier && (
            <div className="pr-heading">
              <b>{lines.length} of 4 channels matched</b>
              {lines.length < 4 && (
                <small role="status">
                  No row · unchanged —{" "}
                  {leadPierChannels
                    .filter(
                      (c) =>
                        !lines.some(
                          (l) => l.project === c.project && l.label === c.label,
                        ),
                    )
                    .map(
                      (c) =>
                        c.project +
                        " " +
                        c.label.replace("LeadPier ", "") +
                        " (" +
                        c.key +
                        ")",
                    )
                    .join(", ")}
                </small>
              )}
            </div>
          )}
          {!!lines.length && (
            <Grid<Item>
              name="projectDifferences"
              caption="Revenue changes"
              rows={lines}
              id={(r) => r.project + r.label}
              cols={[
                { label: "Project", value: (r) => r.project },
                {
                  label: "Source",
                  value: (r) =>
                    pier
                      ? (leadPierChannel(r.project, r.label)?.user ?? r.label)
                      : r.label,
                  show: (r) => {
                    const channel = pier
                      ? leadPierChannel(r.project, r.label)
                      : null;
                    return channel ? (
                      <>
                        {channel.user}
                        <small>P. Key {channel.key}</small>
                      </>
                    ) : (
                      r.label
                    );
                  },
                },
                Money<Item>("Current", current),
                Money<Item>("New USD", (r) => r.amount),
              ]}
            />
          )}
          {warning && (
            <div role="alert" className="ops-banner">
              {warning}
            </div>
          )}
          {result && (
            <div className="pr-confirm">
              <label>
                <input
                  type="checkbox"
                  checked={confirm}
                  onChange={(e) => verify(e.target.checked)}
                />{" "}
                I verified the period,{" "}
                {pier
                  ? "Amin’s unfiltered Users table, missing channels,"
                  : source === "Data Grande"
                    ? "all active and paused campaigns, review status,"
                    : source === "Lead Prosper"
                      ? "Direct Post counts, buyer mapping,"
                      : "accounts,"}{" "}
                and amounts to replace.
              </label>
              <button
                type="button"
                className="op-primary"
                disabled={!confirm || busy}
                onClick={() => {
                  if (confirm && result) done(result);
                }}
              >
                Apply revenue to draft
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
