import { useEffect, useMemo, useState } from "react";
import { Activity, ChevronLeft, ChevronRight, Clock3, LayoutDashboard, LogIn, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterPopover } from "@/components/ui/filter-toolbar";
import "./activityLog.css";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { CalendarPeriodPicker, calendarDateRangeLabel, type CalendarDateRange } from "@/components/ui/calendar-period-picker";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SortableTableHead, compareTableValues, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { isIsoDate, useUrlState } from "@/lib/url-state";
import {
  activityDayMs, activityKindLabels, activityRetentionDays, dashboardPageLabels, validActivityDays, type ActivityReportPage, type DashboardEvent
} from "../../../shared/dashboardActivity";

const pageTitle = dashboardPageLabels["activity-log"];

// The first production Worker with dashboard activity tracking went live at this instant.
const trackingStarted = Date.parse("2026-12-02T21:48:04.174Z");
const trackingStartLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", dateStyle: "medium", timeStyle: "short", hourCycle: "h23"
}).format(trackingStarted) + " UTC";

const columns = { at: "Time (UTC)", username: "User", kind: "Event", detail: "Activity", result: "Result" } as const;
type SortKey = keyof typeof columns;
const keys = Object.keys(columns) as SortKey[];
const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const timestamp = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", dateStyle: "medium", timeStyle: "medium" });
function outcome(event: DashboardEvent) {
  if (!event.status) return "";
  if (event.status === 202) return "Accepted";
  return event.status >= 200 && event.status < 300 ? "Successful" : "Failed (" + event.status + ")";
}

async function loadPeriod(url: string, signal: AbortSignal) {
  const events: DashboardEvent[] = [];
  let first: ActivityReportPage | undefined, cursor: string | null = null;
  do {
    const response = await fetch(url + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), { signal });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.message ?? "Could not load activity.");
    const page: ActivityReportPage = await response.json();
    if(!Array.isArray(page?.events)||!Array.isArray(page?.users)||!Array.isArray(page?.usage))throw Error("Activity data is incomplete. Refresh to try again.");
    first ??= page;
    events.push(...page.events);
    cursor = page.cursor;
  } while (cursor);
  return { events, usage: first.usage, users: [...new Set([...first.users, ...events.map(e => e.username), ...first.usage.map(u => u.username)])].sort() };
}

export function ActivityLog({ apiBase }: { apiBase: string }) {
  const today = utcDate(Date.now());
  const [selectedEnd, setEnd] = useUrlState("activityEnd", "", { isValid: isIsoDate });
  const end = selectedEnd || today;
  const [days, setDays] = useUrlState("activityDays", "7", { isValid: validActivityDays });
  const [user, setUser] = useUrlState("activityUser", "");
  const [sort, setSort] = useUrlState<SortKey>("activitySort", "at", { allowedValues: keys });
  const [direction, setDirection] = useUrlState<TableSortDirection>("activityOrder", "desc", { allowedValues: ["asc", "desc"] });
  const [page, setPage] = useState(0), [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ url: string; data: Awaited<ReturnType<typeof loadPeriod>> } | null>(null);
  const [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const url = apiBase + "/activity-log?" + new URLSearchParams({ end, days });
  const data = result?.url === url ? result.data : null;
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    loadPeriod(url, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ url, data });
    }).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Could not load activity.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, revision]);
  const rows = useMemo(() => {
    const value = (e: DashboardEvent) => sort === "kind" ? activityKindLabels[e.kind] : sort === "result" ? outcome(e) : e[sort];
    return (data?.events ?? []).filter(row => !user || row.username === user)
      .sort((a, b) => compareTableValues(value(a), value(b), direction) || b.at - a.at);
  }, [data, user, sort, direction]);
  const count = (kind: DashboardEvent["kind"]) => rows.filter(row => row.kind === kind).length;
  const activeMinutes = data?.usage.reduce((sum, u) => sum + (!user || u.username === user ? u.minutes : 0), 0);
  const lastActive = data?.usage.reduce((latest, u) => !user || u.username === user ? Math.max(latest, u.lastActiveAt) : latest, 0);
  const pageSize = 50, pageCount = Math.ceil(rows.length / pageSize), current = Math.min(page, Math.max(0, pageCount - 1));
  const users = data?.users ?? [];
  const minDate = utcDate(Date.parse(today) - (activityRetentionDays - 1) * activityDayMs);
  const start = utcDate(Date.parse(end) - (Number(days) - 1) * activityDayMs);
  const range = { fromDate: start, toDate: end };
  function applyRange({ fromDate, toDate }: CalendarDateRange) {
    setEnd(toDate);
    setDays(String((Date.parse(toDate) - Date.parse(fromDate)) / activityDayMs + 1));
    setPage(0);
  }

  const periodEndExclusive = Date.parse(end) + activityDayMs;
  const beforeTracking = periodEndExclusive <= trackingStarted;
  const includesTrackingStart = !beforeTracking && Date.parse(start) < trackingStarted;

  const filters = <>
    <NativeSelect aria-label="Activity user" value={user} onValueChange={value => { setUser(value); setPage(0); }}>
      <NativeSelectOption value="">All users</NativeSelectOption>
      {[...new Set(user ? [...users, user] : users)].map(name => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
    </NativeSelect>
  </>;

  return <section className="media-spend-page activity-page">
    <header className="activity-header">
      <div className="media-spend-title-row activity-title">
        <h2>{pageTitle}</h2>
        <InfoPopover align="start" label="dashboard activity">
          <span>Detailed tracking began {trackingStartLabel}. Earlier entries are sign-ins verified from Cloudflare logs. Records are kept for {activityRetentionDays} days.</span>
          <span>A visit, focus, or interaction in a visible, focused tab counts once per user per UTC minute. Actions show the outcome of each dashboard request.</span>
        </InfoPopover>
        {data && (rows.length > 0 || !beforeTracking) && <span className="activity-event-count">{rows.length.toLocaleString()} {rows.length === 1 ? "event" : "events"}</span>}
      </div>
      <div className="activity-header-actions">
        <div className="activity-inline-filters">{filters}</div>
        <div className="activity-compact-filters">
          <FilterPopover label="Activity filters" iconOnly activeCount={Number(!!user)}>
            {filters}
          </FilterPopover>
        </div>
        <CalendarPeriodPicker ariaLabel="Activity date range (UTC)" min={minDate} max={today} dateRange={range}
          triggerLabel={calendarDateRangeLabel(range)} onApply={applyRange}
          presetAriaLabel="Activity period presets" presetOptions={[{ value: "1", label: "Single day" }, { value: "7", label: "7 days ending", minEndDate: utcDate(Date.parse(minDate) + 6 * activityDayMs) }]}
          onSelectPreset={(length, toDate) => applyRange({
            fromDate: utcDate(Date.parse(toDate) - (Number(length) - 1) * activityDayMs), toDate
          })} />
        <Button className="icon-button" aria-label={`Refresh ${pageTitle}`} disabled={loading} onClick={() => setRevision(v => v + 1)}><RefreshCw size={15} className={loading ? "spin" : ""} /></Button>
      </div>
    </header>
    {error && <div className="integration-alert" role="alert">{error} {data && "Showing the last loaded activity."}</div>}
    {data && includesTrackingStart && <p className="activity-coverage">Detailed tracking began {trackingStartLabel}.</p>}
    <div className="media-spend-summary">
      {[
        { label: "Sign-ins", value: count("login"), Icon: LogIn }, { label: "Active minutes", value: activeMinutes, Icon: Clock3 },
        { label: "Page visits", value: count("view"), Icon: LayoutDashboard }, { label: "Actions", value: count("action"), Icon: Activity }
      ].map(({ label, value, Icon }) => <article className="media-spend-summary-card" key={label}><span className="media-spend-summary-icon"><Icon size={18} aria-hidden="true" /></span><div><span>{label}</span><strong>{data && (value || !beforeTracking) ? value?.toLocaleString() : "—"}</strong>{label === "Active minutes" && !!lastActive && <small>Last active {new Date(lastActive).toLocaleString(undefined, { timeZone: "UTC", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} UTC</small>}</div></article>)}
    </div>
    <section className="panel media-spend-panel" aria-label="Activity history">
      {!data ? <div className="empty-state" role="status">{error ? "Activity history is unavailable." : "Loading activity history…"}</div>
        : beforeTracking && !rows.length ? <div className="empty-state"><Activity size={22} /><strong>No verified sign-ins for this period.</strong><span>Detailed tracking began {trackingStartLabel}.</span></div>
        : !rows.length ? <div className="empty-state"><Activity size={22} /><strong>No activity recorded{user ? " for " + user : ""} in this period.</strong></div>
        : <><div className="table-wrap"><table className="data-table dense"><thead><tr>
          {keys.map(key => <SortableTableHead key={key} activeSortKey={sort} sortKey={key} direction={direction} onSort={key => {
            setDirection(sort === key && direction === "asc" ? "desc" : "asc"); setSort(key); setPage(0);
          }}>{columns[key]}</SortableTableHead>)}
        </tr></thead><tbody>{rows.slice(current * pageSize, (current + 1) * pageSize).map(row =>
          <tr key={row.id}><td><time dateTime={new Date(row.at).toISOString()}>{timestamp.format(row.at)}</time></td>
            <td><strong>{row.username}</strong></td><td>{activityKindLabels[row.kind]}</td><td>{row.detail}</td>
            <td className={row.status && row.status >= 400 ? "danger-text" : undefined}>{outcome(row) || "—"}</td></tr>
        )}</tbody></table></div>
        <footer className="media-spend-table-footer justify-end"><div className="media-spend-pagination">
          <span>Page {current + 1} of {pageCount}</span>
          <Button className="icon-button" aria-label="Previous activity page" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft size={15} /></Button>
          <Button className="icon-button" aria-label="Next activity page" disabled={current + 1 >= pageCount} onClick={() => setPage(current + 1)}><ChevronRight size={15} /></Button>
        </div></footer></>}
    </section>
  </section>;
}
