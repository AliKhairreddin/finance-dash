import { ProjectReports } from "./ProjectReports";
import { priorSunday } from "../../../shared/projectReports";
import type { ManagementReportDashboard } from "../../../shared/managementReport";
import { spendCommission } from "../../../shared/fundingClose";
import { datedProjectTotals } from "../../../shared/weeklyReview";
import { dashboardApiBase } from "@/lib/dashboard-preview";
import {
  sourceTotals,
  worksheetResult,
  sourceLabels,
  coverageProjects,
  approvedCoverage,
  type Sheet,
} from "../../../shared/projectWorksheet";
import { useState, type ReactNode } from "react";
import { useUrlState } from "@/lib/url-state";
import {
  Field,
  Modal,
  num,
  Tabs,
  useBook,
  usd,
  Grid,
  Money,
  Day,
} from "./Book";
import {
  validDay,
  advance,
  beirutDay,
  coreProjects,
  entries,
  monthResult,
  dollars,
  projectResult,
  sharesFor,
  partners,
  type Month,
  type Project,
} from "../../../shared/financeClose";

const empty = (project: string): Project => ({
  project,
  mode: "pending",
  net: 0,
  fees: 0,
  revenue: 0,
  spend: 0,
  expenses: 0,
  note: "",
});
const monthEnd = (s: string) =>
  new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0))
    .toISOString()
    .slice(0, 10);
const value = (p: Project) => (p.mode === "pending" ? null : projectResult(p));
function Editor({
  project,
  save,
  close,
  date,
  projects,
}: {
  project: Project;
  save: (p: Project) => void;
  close: () => void;
  date: string;
  projects: Project[];
}) {
  const [p, set] = useState(project),
    { rows } = useBook();
  const [sheet, change] = useState<Sheet | undefined>(() => {
    const current = project.worksheet;
    if (!current) return;
    const labels = sourceLabels(project.project);
    if (labels.length !== current.values.length)
      return {
        ...current,
        checked: false,
        values: labels.map((_, i) => current.values[i] ?? 0),
      };
    let t;
    try {
      t = sourceTotals(project.project, current.values);
    } catch {
      return { ...current, checked: false };
    }
    return Object.entries(t).some(([k, v]) => project[k as keyof Project] !== v)
      ? { ...current, checked: false }
      : current;
  });
  let preview: ReturnType<typeof worksheetResult> | undefined;
  let issue = "";
  if (sheet && p.mode === "detail")
    try {
      preview = worksheetResult(p.project, sheet.values);
    } catch (e) {
      issue = (e as Error).message;
    }
  const [msg, report] = useState("");
  const first = date.slice(0, 7) + "-01";
  const spendReview = datedProjectTotals(
    first,
    date,
    entries(rows, "week")
      .filter((w) => w.team === p.project)
      .map((w) => ({
        from: w.date,
        to: advance(w.date, 6),
        amount: w.lines.reduce((t, l) => t + l.spend, 0),
      })),
  );
  const boundary = spendReview.boundary.map((w) => ({ date: w.from }));
  const costs = entries(rows, "expense").filter(
    (e) => e.project === p.project && e.date.slice(0, 7) === date.slice(0, 7),
  );
  const inside = (start: string) =>
    start >= date.slice(0, 7) + "-01" && advance(start, 6) <= date;
  const boundaryIncome = entries(rows, "earning").filter(
    (e) =>
      e.date <= date &&
      advance(e.date, 6) >= first &&
      !inside(e.date) &&
      (e.team === p.project ||
        e.partner.toLowerCase() === p.project.toLowerCase()),
  );
  for (const e of boundaryIncome)
    if (!boundary.some((w) => w.date === e.date))
      boundary.push({ date: e.date });
  const earnings = entries(rows, "earning").filter(
    (e) =>
      inside(e.date) &&
      (e.partner.toLowerCase() === p.project.toLowerCase() ||
        (["Cognitive", "Wagner"].includes(p.project) &&
          e.team === p.project &&
          !["ACP", "HCP", "DATA GRANDE"].includes(e.partner.toUpperCase()))),
  );
  const periods = entries(rows, "week").filter(
    (w) => w.team === p.project && inside(w.date),
  );
  const spend = spendReview.value;
  const revenue = dollars(earnings.reduce((s, e) => s + e.leads + e.clicks, 0));
  const fees = dollars(
    earnings.reduce((s, e) => s + e.fee, 0) +
      periods.reduce(
        (s, w) =>
          s +
          w.lines.reduce(
            (t, l) => t + spendCommission(rows, w.team, l, w.date),
            0,
          ),
        0,
      ),
  );
  const amount = dollars(costs.reduce((s, e) => s + e.usd, 0));
  const detail = [
    ["revenue", "Revenue"],
    ["spend", "Media spend"],
    ["fees", "Commission & fees"],
    ["expenses", "Operating costs"],
  ] as const;
  return (
    <Modal
      title={project.project || "New project"}
      label="Apply to draft"
      close={close}
      disabled={p.mode === "pending" || !!issue}
      save={async () => {
        if (
          !project.project &&
          projects.some(
            (r) => r.project.toLowerCase() === p.project.trim().toLowerCase(),
          )
        )
          throw Error("Project already exists.");
        if (sheet && p.mode === "detail") {
          if (
            !validDay(sheet.through) ||
            sheet.through < first ||
            sheet.through > date
          )
            throw Error("Choose a date in this month.");
          save({
            ...p,
            ...sourceTotals(p.project, sheet.values),
            worksheet: sheet,
          });
        } else {
          const { worksheet, ...next } = p;
          save({ ...next, project: p.project.trim() });
        }
      }}
    >
      {!project.project && (
        <Field
          label="Project"
          value={p.project}
          set={(project) => set({ ...p, project })}
        />
      )}
      <label className="op-field">
        <span>Source</span>
        <select
          value={p.mode}
          onChange={(e) =>
            set({ ...p, mode: e.target.value as Project["mode"] })
          }
        >
          <option disabled value="pending">
            Choose…
          </option>
          <option value="net">Final team result</option>
          <option value="detail">Revenue less costs</option>
          <option value="inactive">No activity</option>
        </select>
      </label>
      {p.mode === "net" && (
        <Field
          label="Net after costs · USD"
          type="number"
          value={p.net}
          set={(v) => set({ ...p, net: num(v) })}
        />
      )}
      {p.mode === "net" && (
        <small className="wide">
          Includes payroll, bonuses and expenses. Coded costs will stay
          separate.
        </small>
      )}
      {p.mode === "detail" && coverageProjects.includes(p.project) && (
        <div className="wide op-box">
          <div className="review-tools">
            <b>
              {p.project === "ACP"
                ? "Auto"
                : p.project === "HCP"
                  ? "Home"
                  : "Data Grande"}{" "}
              · {first}
            </b>
            <button
              type="button"
              onClick={() =>
                change(
                  sheet
                    ? undefined
                    : {
                        through: date,
                        values: sourceLabels(p.project).map(() => 0),
                        checked: false,
                      },
                )
              }
            >
              {sheet ? "Use manual totals" : "Build from sources"}
            </button>
          </div>
          {sheet && (
            <>
              <Day
                label="Cumulative through"
                max={date}
                value={sheet.through}
                onChange={(through) =>
                  change({ ...sheet, through, checked: false })
                }
              />
              <small>
                {p.project === "Data Grande"
                  ? "Include paused campaigns. Exclude Postback."
                  : "Enter gross buyer amounts including shared traffic. Half of shared revenue is deducted once. Enter other costs excluding automatic charges."}
              </small>
              {sheet.checks?.map((c) => (
                <small key={c.source}>
                  {c.source} · {c.method} through {c.through}
                  {c.through !== date
                    ? " · update before month-end approval"
                    : ""}
                </small>
              ))}
              <div className="review-sheet">
                {sourceLabels(p.project).map((label, i) => (
                  <Field
                    key={label}
                    label={
                      label === "Operating costs" && p.project === "ACP"
                        ? "Other costs · exclude $3,500 fixed"
                        : label
                    }
                    type="number"
                    value={sheet.values[i]}
                    set={(v) =>
                      change({
                        ...sheet,
                        checked: false,
                        values: sheet.values.map((n, j) =>
                          i === j ? num(v) : n,
                        ),
                      })
                    }
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  try {
                    set({ ...p, ...sourceTotals(p.project, sheet.values) });
                    report("");
                  } catch (e) {
                    report((e as Error).message);
                  }
                }}
              >
                Preview totals
              </button>
              {(issue || msg) && <span role="alert">{issue || msg}</span>}
              {preview && (
                <div className="worksheet-summary">
                  {Object.entries({
                    "Gross buyer revenue": preview.buyers,
                    "Returns & duplicate revenue": -(
                      preview.returns + preview.duplicate
                    ),
                    "Partner share": -preview.share,
                    "Adjusted revenue": preview.totals.revenue,
                    "Advertising incl. net fees": -(
                      preview.totals.spend + preview.agency
                    ),
                    "Gross profit": preview.gross,
                    ...(p.project !== "Data Grande"
                      ? { "Kushay commission": -preview.commission }
                      : {}),
                    ...(p.project === "ACP"
                      ? { "Monthly fixed costs": -preview.fixed }
                      : {}),
                    "Other costs": preview.fixed - preview.totals.expenses,
                    "Net result": preview.net,
                  }).map(([key, v]) => (
                    <div key={key} className="op-line">
                      {key}
                      <b>{usd(v || 0)}</b>
                    </div>
                  ))}
                  {p.project === "ACP" && (
                    <details>
                      <summary>Fixed cost breakdown</summary>Kushay $2,000 ·
                      Deepanshu $1,100 · Ali Canada $200 · Ali Lebanon $200
                    </details>
                  )}
                </div>
              )}
              {costs.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    change({
                      ...sheet,
                      checked: false,
                      values: sheet.values.map((x, i) =>
                        sourceLabels(p.project)[i] === "Operating costs"
                          ? amount
                          : x,
                      ),
                    })
                  }
                >
                  Replace other costs with coded bank total · {usd(amount)}
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={sheet.checked}
                  onChange={(e) =>
                    change({ ...sheet, checked: e.target.checked })
                  }
                />{" "}
                Sources, returns, overlaps and zero amounts verified
              </label>
            </>
          )}
        </div>
      )}
      {p.mode === "detail" &&
        !sheet &&
        detail.map(([k, l]) => (
          <Field
            key={k}
            label={l + " · USD"}
            type="number"
            value={p[k]}
            set={(v) => set({ ...p, [k]: num(v) })}
          />
        ))}
      {p.mode === "detail" &&
        boundary.map((w) => (
          <small className="wide review-warning" key={w.date}>
            Cross-month week · include only {w.date < first ? first : w.date}{" "}
            through {advance(w.date, 6) > date ? date : advance(w.date, 6)} from
            daily reports. Excluded from weekly totals.
          </small>
        ))}
      {p.mode === "detail" &&
        !sheet &&
        (earnings.length > 0 || periods.length > 0) && (
          <div className="wide op-box">
            <h3>Full weeks inside this month</h3>
            <small>
              {earnings.length} account rows · {periods.length} archived spend
              weeks. Review boundary days and missing sources separately.
            </small>
            <div className="op-actions">
              {!!earnings.length && (
                <button type="button" onClick={() => set({ ...p, revenue })}>
                  Use revenue {usd(revenue)}
                </button>
              )}
              {!!periods.length && !coverageProjects.includes(p.project) && (
                <button type="button" onClick={() => set({ ...p, spend })}>
                  Use spend {usd(spend)}
                </button>
              )}
              <button type="button" onClick={() => set({ ...p, fees })}>
                Use recorded fees {usd(fees)}
              </button>
            </div>
          </div>
        )}
      {costs.length > 0 && !sheet && p.mode === "detail" && (
        <div className="wide">
          <button type="button" onClick={() => set({ ...p, expenses: amount })}>
            Use {costs.length} coded bank costs · {usd(amount)}
          </button>
        </div>
      )}
      <div className="wide">
        {sheet && p.project !== "Data Grande" && (
          <small>
            Confirm the campaign split and any expenses already included before
            approval.
          </small>
        )}
        <Field
          label="Source or note"
          value={p.note}
          required={false}
          set={(note) => set({ ...p, note })}
        />
      </div>
      <div className="op-line wide">
        {sheet && p.mode === "detail"
          ? "Net after all costs"
          : "Project result"}{" "}
        <b>{issue ? "—" : usd(preview ? preview.net : value(p))}</b>
      </div>
    </Modal>
  );
}
export function CloseWorkspace({ children }: { children: ReactNode }) {
  const [view, select] = useUrlState(
    "closeView",
    new URLSearchParams(location.search).has("managementPeriod")
      ? "Workbooks"
      : "Monthly close",
  );
  const [chosen, setDate] = useUrlState("closeDay", "", { isValid: validDay });
  const date =
    chosen ||
    (view === "Projects"
      ? priorSunday()
      : advance(beirutDay().slice(0, 7) + "-01", -1));
  const [dirty, mark] = useState(false);
  return (
    <section className="ops">
      <div className="op-head">
        <h2>Management</h2>
        <Tabs
          items={["Monthly close", "Projects", "Workbooks"]}
          active={view}
          set={(v) => {
            if (dirty || view === "Projects") setDate(date);
            select(v);
          }}
        />
      </div>
      <div hidden={view === "Workbooks"}>
        <Close
          key={monthEnd(date)}
          reportDay={view === "Projects" ? date : undefined}
          date={monthEnd(date)}
          mark={mark}
          dirty={dirty}
        >
          <Day
            value={view === "Projects" ? date : monthEnd(date)}
            label={view === "Projects" ? "Cumulative through" : "Month ending"}
            max={view === "Projects" ? advance(beirutDay(), -1) : undefined}
            onChange={(d) => {
              if (monthEnd(d) === monthEnd(date)) {
                setDate(d);
                return;
              }
              if (!dirty || confirm("Discard unsaved changes to this month?")) {
                setDate(view === "Projects" ? d : monthEnd(d));
                mark(false);
              }
            }}
          />
          {dirty && <span className="op-pill wait">Unsaved</span>}
        </Close>
      </div>
      {view === "Workbooks" && children}
    </section>
  );
}
function Close({
  reportDay,
  date,
  mark,
  dirty,
  children,
}: {
  children: ReactNode;
  date: string;
  reportDay?: string;
  mark: (b: boolean) => void;
  dirty: boolean;
}) {
  const { ready, rows, admin, post } = useBook(),
    [local, set] = useState<{ m: Month; version: number }>(),
    [edit, open] = useState<Project>(),
    [review, ask] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const saved = rows.find(
    (r) => r.item.kind === "month" && r.item.date === date,
  );
  const rules = entries(rows, "rule");
  const initial: Month = {
    kind: "month",
    date,
    status: "draft",
    salaryEUR: date >= "2027" ? 8000 : 10000,
    rate: NaN,
    cpPct: 25,
    note: "",
    projects: [
      ...new Set([
        ...coreProjects,
        ...rules.filter((r) => r.date <= date).map((r) => r.project),
      ]),
    ].map(empty),
    splits: [],
  };
  const m = local?.m ?? (saved?.item.kind === "month" ? saved.item : initial);
  const [report, setReport] = useState<ManagementReportDashboard>();
  const [loading, loadingReport] = useState(false);
  async function importPreview() {
    loadingReport(true);
    fail("");
    try {
      const res = await fetch(dashboardApiBase + "/management-report");
      if (!res.ok) throw Error("Workbook unavailable");
      const data = (await res.json()).dashboard as ManagementReportDashboard;
      if (!data?.businessUnits || data.status === "invalid")
        throw Error("No validated workbook available");
      setReport(data);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      loadingReport(false);
    }
  }
  const names: Record<string, string> = {
    "vb-cp": "Cognitive",
    "vb-wag": "Wagner",
    "vb-acp": "ACP",
    "vb-hcp": "HCP",
    "vb-dg": "Data Grande",
    "vb-rest": "Other",
  };
  const preview =
    report?.businessUnits.flatMap((u) =>
      u.monthly
        .filter(
          (v) =>
            v.period === date &&
            Number.isFinite(v.netProfit) &&
            names[u.sourceSheet] &&
            report.metadata.asOf >= date,
        )
        .map((v) => ({
          ...v,
          project: names[u.sourceSheet],
          sheet: u.sourceSheet,
        })),
    ) ?? [];
  const locked = m.status === "approved";
  const splits = locked
    ? m.splits
    : m.projects.map((p) => ({
        project: p.project,
        shares: sharesFor(p.project, date, rules),
      }));
  const update = (patch: Partial<Month>) => {
    set({
      m: { ...m, ...patch },
      version: local?.version ?? saved?.version ?? 0,
    });
    mark(true);
  };
  const refreshRequired = (p: Project) => {
    if (!p.worksheet || locked) return false;
    try {
      return Object.entries(sourceTotals(p.project, p.worksheet.values)).some(
        ([k, v]) => p[k as keyof Project] !== v,
      );
    } catch {
      return true;
    }
  };
  const missing = m.projects.filter(
    (p, i) =>
      !!(
        p.worksheet &&
        (refreshRequired(p) ||
          p.worksheet.checks?.some((c) => c.through !== date) ||
          !p.worksheet.checked ||
          p.worksheet.through !== date ||
          !p.note.trim())
      ) ||
      p.mode === "pending" ||
      (!splits[i]?.shares.length && projectResult(p) !== 0),
  );
  const cp = m.projects.find((p) => p.project === "Cognitive");
  const loss = !!cp && cp.mode !== "pending" && projectResult(cp) < 0;
  const inactive = cp?.mode === "inactive";
  const canReview =
    (locked || ((!loss || m.negativeCP) && (!inactive || m.inactiveSalary))) &&
    !missing.length &&
    m.rate > 0 &&
    m.cpPct >= 0 &&
    m.cpPct <= 100 &&
    m.salaryEUR >= 0;
  const result = canReview ? monthResult({ ...m, splits }) : null;
  async function submit(status: Month["status"]) {
    wait(true);
    fail("");
    try {
      await post(
        {
          ...m,
          rate: status === "draft" && Number.isNaN(m.rate) ? 0 : m.rate,
          status,
          splits,
        },
        undefined,
        local?.version ?? saved?.version ?? 0,
      );
      mark(false);
      set(undefined);
    } finally {
      wait(false);
    }
  }
  const costs = entries(rows, "expense").filter(
    (e) => e.date.slice(0, 7) === date.slice(0, 7),
  );
  if (!ready) return <p>Waiting for finance records…</p>;
  return (
    <div className="ops">
      <div className="op-head close-head">
        {children}
        <span className={"op-pill " + (locked ? "ready" : "wait")}>
          {locked
            ? "Approved · " + saved?.by
            : missing.length
              ? reportDay
                ? "Project draft"
                : missing.length + " to review"
              : "Draft"}
        </span>
        {!locked && (
          <div className="op-actions">
            {!reportDay && (
              <>
                <button onClick={() => open(empty(""))}>Add project</button>
                <button disabled={loading} onClick={importPreview}>
                  {loading ? "Checking…" : "Preview workbook"}
                </button>
              </>
            )}
            <button
              disabled={busy || !dirty}
              onClick={() => submit("draft").catch((e) => fail(e.message))}
            >
              Save draft
            </button>
            {admin && !reportDay && (
              <button
                className="op-primary"
                disabled={!result || busy || date >= beirutDay()}
                onClick={() => ask(true)}
              >
                Review & approve
              </button>
            )}
          </div>
        )}
        {locked && <button onClick={() => window.print()}>Print report</button>}
      </div>
      {error && (
        <div role="alert" className="ops-banner">
          {error}
        </div>
      )}
      {reportDay ? (
        <ProjectReports
          through={reportDay}
          locked={locked}
          busy={busy}
          projects={m.projects}
          apply={(projects) => update({ projects })}
          edit={(p) =>
            open(
              p.mode !== "pending"
                ? p
                : {
                    ...p,
                    mode: "detail",
                    worksheet: {
                      values: sourceLabels(p.project).map(() => 0),
                      through: reportDay,
                      checked: false,
                    },
                  },
            )
          }
        />
      ) : (
        <>
          <div className="op-stats">
            <div className="op-highlight">
              Available for distribution<strong>{usd(result?.profit)}</strong>
            </div>
            <div>
              CP operations<strong>{usd(result?.cpCost)}</strong>
            </div>
            <div>
              Three salaries
              <strong>{usd(result ? 3 * result.salary : null)}</strong>
            </div>
          </div>
          <Grid
            name="close"
            caption="Project results"
            rows={m.projects}
            id={(r) => r.project}
            cols={[
              {
                label: "Project",
                value: (r) => r.project,
                show: (r) => (
                  <>
                    <b>{r.project}</b>
                    <small>{r.note}</small>
                  </>
                ),
              },
              {
                label: "Source",
                value: (r) => r.mode,
                show: (r) => (
                  <span
                    className={
                      "op-pill " + (missing.includes(r) ? "wait" : "ready")
                    }
                  >
                    {missing.includes(r) && r.mode !== "pending"
                      ? r.worksheet &&
                        (refreshRequired(r) ||
                          r.worksheet.checks?.some((c) => c.through !== date) ||
                          !r.worksheet.checked ||
                          r.worksheet.through !== date ||
                          !r.note.trim())
                        ? "Verify sources, date & note"
                        : "Set allocation"
                      : {
                          pending: "Pending",
                          inactive: "No activity",
                          net: "Team net",
                          detail: "Detailed",
                        }[r.mode]}
                  </span>
                ),
              },
              Money<Project>("Revenue", (r) =>
                r.mode === "detail" ? r.revenue : null,
              ),
              Money<Project>("Spend", (r) =>
                r.mode === "detail" ? r.spend : null,
              ),
              Money<Project>("Fees", (r) =>
                r.mode === "detail" ? r.fees : null,
              ),
              Money<Project>("Expenses", (r) =>
                r.mode === "detail" ? r.expenses : null,
              ),
              Money<Project>("Result", value),
              Money<Project>(
                "Distributable",
                (r) =>
                  result?.detail.find((x) => x.project === r.project)?.net ??
                  null,
              ),
            ]}
            actions={
              locked
                ? undefined
                : (r) => (
                    <button onClick={() => open(r)}>
                      {r.mode === "pending" ? "Enter" : "Edit"}
                    </button>
                  )
            }
          />
          {m.projects.some((p) => p.note || p.worksheet) && (
            <details className="op-box">
              <summary>Sources & calculations</summary>
              {m.projects
                .filter((p) => p.note || p.worksheet)
                .map((p) => (
                  <details key={p.project}>
                    <summary>
                      {p.project} · {p.note || "Source reference missing"} ·{" "}
                      {p.worksheet?.through || date}
                    </summary>
                    {p.worksheet &&
                      sourceLabels(p.project)
                        .slice(0, p.worksheet.values.length)
                        .map((k, i) => (
                          <div className="op-line" key={k}>
                            {k}
                            <b>{usd(p.worksheet!.values[i])}</b>
                          </div>
                        ))}
                    <strong>
                      {p.mode === "net"
                        ? "Final result"
                        : p.mode === "detail"
                          ? [p.revenue, p.spend, p.fees, p.expenses]
                              .map((x) => usd(x))
                              .join(" − ")
                          : p.mode}{" "}
                      = {usd(value(p))}
                    </strong>
                  </details>
                ))}
            </details>
          )}
          <div className="op-grid">
            {loss && (
              <Field
                label="CP on negative result"
                disabled={locked}
                options={["", "signed", "zero"]}
                value={m.negativeCP ?? ""}
                set={(s) =>
                  update({
                    negativeCP: (s || undefined) as Month["negativeCP"],
                  })
                }
              />
            )}
            {inactive && (
              <Field
                label="West salaries while CP inactive"
                disabled={locked}
                options={["", "include", "skip"]}
                value={m.inactiveSalary ?? ""}
                set={(s) =>
                  update({
                    inactiveSalary: (s || undefined) as Month["inactiveSalary"],
                  })
                }
              />
            )}
            <Field
              label="CP operations · %"
              type="number"
              value={m.cpPct}
              set={(v) => update({ cpPct: num(v) })}
              disabled={locked}
            />
            <Field
              label="Monthly salary each · EUR"
              type="number"
              value={m.salaryEUR}
              set={(v) => update({ salaryEUR: num(v) })}
              disabled={locked}
            />
            <Field
              label="Month FX · USD per EUR"
              type="number"
              step="any"
              value={m.rate || ""}
              set={(v) => update({ rate: num(v) })}
              disabled={locked}
            />
            <Field
              label="Month note"
              required={false}
              value={m.note}
              set={(note) => update({ note })}
              disabled={locked}
            />
          </div>
          {!locked && report && (
            <details className="op-box" open>
              <summary>
                {report.metadata.sourceLabel} · through {report.metadata.asOf} ·{" "}
                {report.status}
              </summary>
              <Grid
                name="workbookPreview"
                caption="Exact period · use final net once"
                rows={preview}
                empty="No complete matching month in this workbook."
                id={(r) => r.sheet}
                cols={[
                  { label: "Project", value: (r) => r.project },
                  { label: "Month", value: (r) => r.period },
                  Money<(typeof preview)[number]>("Revenue", (r) => r.revenue),
                  Money<(typeof preview)[number]>(
                    "Marketing",
                    (r) => r.marketingSpend,
                  ),
                  Money<(typeof preview)[number]>(
                    "Operations",
                    (r) => r.operatingSpend,
                  ),
                  Money<(typeof preview)[number]>(
                    "Final net",
                    (r) => r.netProfit,
                  ),
                ]}
                actions={(r) => (
                  <button
                    disabled={
                      preview.filter((x) => x.project === r.project).length !==
                        1 ||
                      m.projects.find((p) => p.project === r.project)?.mode !==
                        "pending"
                    }
                    onClick={() =>
                      open({
                        ...empty(r.project),
                        mode: "net",
                        net: dollars(r.netProfit),
                        note:
                          report.metadata.importId +
                          " · " +
                          r.sheet +
                          " · " +
                          r.period +
                          " · costs included",
                      })
                    }
                  >
                    Review net
                  </button>
                )}
              />
            </details>
          )}
          {costs.length > 0 && (
            <details>
              <summary>Coded bank expenses · {costs.length}</summary>
              <Grid
                name="closeCosts"
                caption="Assigned operating costs"
                rows={costs}
                id={(r) => r.transactionId}
                cols={[
                  { label: "Date", value: (r) => r.date },
                  { label: "Company", value: (r) => r.entity },
                  { label: "Project", value: (r) => r.project },
                  { label: "Category", value: (r) => r.category },
                  Money<(typeof costs)[number]>("Cost", (r) => r.usd),
                ]}
              />
            </details>
          )}
          {result && (
            <>
              <h3>Partner report · {date.slice(0, 7)}</h3>
              <Grid
                name="closeDue"
                caption="Monthly entitlement"
                rows={result.payable}
                id={(r) => r.who}
                cols={[
                  { label: "Partner", value: (r) => r.who },
                  Money<(typeof result.payable)[number]>(
                    "CP / salary",
                    (r) => r.fixed,
                  ),
                  Money<(typeof result.payable)[number]>(
                    "Distribution",
                    (r) => r.distribution,
                  ),
                  Money<(typeof result.payable)[number]>(
                    "Payable",
                    (r) => r.total,
                  ),
                ]}
              />
            </>
          )}
        </>
      )}
      {edit && (
        <Editor
          project={edit}
          projects={m.projects}
          save={(p) =>
            update({
              projects: edit.project
                ? m.projects.map((x) => (x.project === edit.project ? p : x))
                : [...m.projects, p],
            })
          }
          date={date}
          close={() => open(undefined)}
        />
      )}
      {review && result && (
        <Modal
          title={"Approve " + date.slice(0, 7)}
          close={() => ask(false)}
          label="Approve & lock"
          save={() => submit("approved")}
        >
          <p className="wide">
            This locks the project amounts, FX and partner shares and publishes
            the month to Analytics.
          </p>
          {result.payable.map((r) => (
            <div key={r.who} className="op-line wide">
              <b>{r.who}</b>
              {usd(r.total)}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
export function MonthlyAnalytics() {
  const { rows, ready } = useBook();
  const approved = entries(rows, "month")
    .filter((m) => m.status === "approved")
    .sort((a, b) => b.date.localeCompare(a.date));
  const [year, setYear] = useUrlState("reportYear", ""),
    [period, set] = useUrlState("reportPeriod", "YTD");
  const years = [...new Set(approved.map((m) => m.date.slice(0, 4)))],
    y = year || years[0];
  const coverage = approvedCoverage(
    y || "",
    period,
    approved.map((m) => m.date),
  );
  const months = approved
    .filter(
      (m) =>
        m.date.startsWith(y) &&
        coverage.included.includes(+m.date.slice(5, 7)) &&
        (period === "YTD" ||
          period === "Q" + Math.ceil(+m.date.slice(5, 7) / 3) ||
          period === m.date.slice(5, 7)),
    )
    .map((m) => ({ month: m.date.slice(0, 7), ...monthResult(m) }));
  // Only immutable worksheet inputs from approved projects, never current weekly records.
  const sourceRows = months.flatMap((m) =>
    m.detail.flatMap((p) => {
      if (!p.worksheet || p.mode !== "detail") return [];
      const names = sourceLabels(p.project),
        cut = names.indexOf("Meta");
      return p.worksheet.values.flatMap((amount, i) => {
        const label = names[i];
        if (!label || !amount) return [];
        const section =
          i >= cut && i < cut + 5
            ? "Platform"
            : i < cut && !/^(Matched|Confirmed|Minerva|YAN)/.test(label)
              ? "Buyer"
              : "";
        return section
          ? [{ section, month: m.month, project: p.project, label, amount }]
          : [];
      });
    }),
  );
  const biggest = Math.max(1, ...months.map((m) => Math.abs(m.profit)));
  const sum = dollars(months.reduce((s, r) => s + r.profit, 0));
  const data = months
    .flatMap((m) => m.detail.map((p) => ({ ...p, month: m.month })))
    .filter((p) => p.mode !== "inactive");
  return (
    <div className="ops">
      <div className="op-head">
        <h2>Analytics</h2>
        {!!coverage.missing.length && (
          <a href="/?page=management" className="review-warning">
            Incomplete · missing{" "}
            {coverage.missing
              .map((n) => y + "-" + String(n).padStart(2, "0"))
              .join(", ")}{" "}
            · totals stop at the first gap ↗
          </a>
        )}
        {years.length > 0 && (
          <div className="op-actions">
            <Field label="Year" value={y} options={years} set={setYear} />
            <Field
              label="Period"
              options={[
                "YTD",
                "Q1",
                "Q2",
                "Q3",
                "Q4",
                ...Array.from({ length: 12 }, (_, i) =>
                  String(i + 1).padStart(2, "0"),
                ),
              ]}
              value={period}
              set={set}
            />
          </div>
        )}
      </div>
      {!ready ? (
        <p>Loading approved months…</p>
      ) : !months.length ? (
        <p>
          No approved month in this period. Review monthly closes in Management.
        </p>
      ) : (
        <>
          <div className="op-stats">
            <div className="op-highlight">
              Distributable profit<strong>{usd(sum)}</strong>
            </div>
            <div>
              Approved months<strong>{months.length}</strong>
              <small>Through {months[0].month}</small>
            </div>
            <div>
              CP operations & salaries
              <strong>
                {usd(months.reduce((s, r) => s + r.cpCost + 3 * r.salary, 0))}
              </strong>
            </div>
          </div>
          <section className="op-box">
            <h3>Distributable profit by month</h3>
            {[...months].reverse().map((m) => (
              <div key={m.month} className="trend-row">
                <a href={"/?page=management&closeDay=" + m.month + "-01"}>
                  {m.month}
                </a>
                <div className="track">
                  <span
                    className={"fill" + (m.profit < 0 ? " loss" : "")}
                    style={{
                      width: (Math.abs(m.profit) / biggest) * 50 + "%",
                      [m.profit < 0 ? "right" : "left"]: "50%",
                    }}
                  />
                </div>
                <strong className={m.profit < 0 ? "op-loss" : ""}>
                  {usd(m.profit)}
                </strong>
              </div>
            ))}
          </section>
          <Grid
            name="monthly"
            caption="Approved months"
            rows={months}
            id={(r) => r.month}
            cols={[
              { label: "Month", value: (r) => r.month },
              Money<(typeof months)[number]>("Revenue", (r) =>
                r.detail.some((p) => p.mode === "net")
                  ? null
                  : dollars(
                      r.detail.reduce(
                        (s, p) => s + (p.mode === "detail" ? p.revenue : 0),
                        0,
                      ),
                    ),
              ),
              Money<(typeof months)[number]>("Costs", (r) =>
                r.detail.some((p) => p.mode === "net")
                  ? null
                  : dollars(
                      r.detail.reduce(
                        (s, p) =>
                          s +
                          (p.mode === "detail"
                            ? p.spend + p.fees + p.expenses
                            : 0),
                        0,
                      ),
                    ),
              ),
              Money<(typeof months)[number]>("Team result", (r) =>
                dollars(r.detail.reduce((s, p) => s + p.result, 0)),
              ),
              Money<(typeof months)[number]>("CP operations", (r) => r.cpCost),
              Money<(typeof months)[number]>("Salaries", (r) => 3 * r.salary),
              Money<(typeof months)[number]>("Distributable", (r) => r.profit),
            ]}
          />
          {data.some((r) => r.mode === "net") && (
            <small>
              Net-only submissions are included in results. Combined revenue and
              costs are unavailable for those months.
            </small>
          )}
          {!!sourceRows.length && (
            <details className="op-box">
              <summary>
                Approved buyer & platform detail · {sourceRows.length}
              </summary>
              <Grid
                name="approvedSources"
                caption="Gross sources before partner shares, returns and fees"
                rows={sourceRows}
                id={(r) => [r.month, r.project, r.label].join("/")}
                cols={[
                  { label: "Month", value: (r) => r.month },
                  { label: "Project", value: (r) => r.project },
                  { label: "Type", value: (r) => r.section },
                  { label: "Source", value: (r) => r.label },
                  Money<(typeof sourceRows)[number]>("USD", (r) => r.amount),
                ]}
              />
            </details>
          )}
          <Grid
            name="monthlyProjects"
            caption="Approved project detail"
            rows={data}
            id={(r) => r.month + r.project}
            cols={[
              { label: "Month", value: (r) => r.month },
              { label: "Project", value: (r) => r.project },
              Money<(typeof data)[number]>("Revenue", (r) =>
                r.mode === "detail" ? r.revenue : null,
              ),
              Money<(typeof data)[number]>("Costs", (r) =>
                r.mode === "detail" ? r.spend + r.fees + r.expenses : null,
              ),
              Money<(typeof data)[number]>("Team result", (r) => r.result),
              Money<(typeof data)[number]>("Distributable", (r) => r.net),
              {
                label: "Margin",
                value: (r) =>
                  r.mode === "detail" && r.revenue
                    ? Math.round((r.result / r.revenue) * 1000) / 10
                    : null,
                show: (r) =>
                  r.mode === "detail" && r.revenue
                    ? ((r.result / r.revenue) * 100).toFixed(1) + "%"
                    : "—",
              },
            ]}
          />
        </>
      )}
    </div>
  );
}
