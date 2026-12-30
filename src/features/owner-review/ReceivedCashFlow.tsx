import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type {
  ReceivedCashFlowReport,
  PartnerUpdateStatus,
} from "../../../shared/partnerUpdates";
import { Button } from "@/components/ui/button";
import { reviewApi } from "./reviewApi";

const reportDate = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const sentDate = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});
const dateLabel = (date: string) =>
  reportDate.format(new Date(date + "T00:00:00Z"));
type ReportPage = { rows: ReceivedCashFlowReport[]; next: string | null };

export function ReceivedCashFlow({
  apiBase,
  preview = false,
  canViewDelivery = false,
}: {
  apiBase: string;
  preview?: boolean;
  canViewDelivery?: boolean;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const [refresh, setRefresh] = useState(0);
  const cursor = cursors.at(-1);
  const params = new URLSearchParams();
  if (preview) params.set("preview", "Amin");
  if (cursor) params.set("cursor", cursor);
  const path = "cash-flow?" + params;
  const [result, setResult] = useState<{
    path: string;
    page?: ReportPage;
    error?: string;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    async function load() {
      if (loading || abort.signal.aborted) return;
      loading = true;
      try {
        const page = await reviewApi<ReportPage>(
          apiBase,
          path,
          undefined,
          abort.signal,
        );
        if (!abort.signal.aborted) setResult({ path, page });
      } catch (e) {
        if (!abort.signal.aborted)
          setResult((old) => ({
            path,
            page: old?.path === path ? old.page : undefined,
            error:
              e instanceof Error
                ? e.message
                : "Could not load Cash Flow reports.",
          }));
      } finally {
        loading = false;
      }
    }
    void load();
    function checkLatest() {
      if (!cursor && document.visibilityState === "visible") void load();
    }
    const timer = window.setInterval(checkLatest, 60_000);
    document.addEventListener("visibilitychange", checkLatest);
    return () => {
      abort.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkLatest);
    };
  }, [apiBase, cursor, path, refresh]);
  const page = result?.path === path ? result.page : undefined;
  const error = result?.path === path && result.error;
  const report = page?.rows.find((row) => row.id === selected) ?? page?.rows[0];
  const imageParams = new URLSearchParams();
  if (preview) imageParams.set("preview", "Amin");
  if (report) imageParams.set("id", report.id);
  const imageUrl = apiBase + "/monthly-review/cash-flow?" + imageParams;

  return (
    <section
      className="panel owner-panel received-cash-flow"
      aria-label="Received Cash Flow reports"
    >
      <header className="owner-heading">
        <h2>Cash Flow reports</h2>
        {report && (
          <label>
            Report
            <select
              value={report.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {page!.rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {dateLabel(row.reportDate)} · Sent{" "}
                  {sentDate.format(new Date(row.sentAt))}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {error && (
        <p role="alert">
          {error}{" "}
          <Button variant="outline" onClick={() => setRefresh((n) => n + 1)}>
            Retry
          </Button>
        </p>
      )}
      {!page && !error && <p role="status">Loading Cash Flow reports…</p>}
      {page && !report && (
        <p>No Cash Flow reports have been shared with you yet.</p>
      )}
      {report && (
        <small>
          Archived · {dateLabel(report.reportDate)} · sent{" "}
          {sentDate.format(new Date(report.sentAt))} · version{" "}
          {report.id.slice(-6)}
          {canViewDelivery && !preview && <> · As sent · <a href="/?page=cash-flow">View current Cash Flow</a></>}
        </small>
      )}
      {canViewDelivery && !preview && report && (
        <DeliveryReceipt key={report.id} apiBase={apiBase} id={report.id} />
      )}
      {report && (
        <ReportImage
          key={imageUrl}
          url={imageUrl}
          date={dateLabel(report.reportDate)}
        />
      )}
      {(cursor || page?.next) && (
        <nav
          className="flex flex-wrap gap-2"
          aria-label="Cash Flow report history"
        >
          {cursor && (
            <Button
              variant="outline"
              onClick={() => {
                setCursors((c) => c.slice(0, -1));
                setSelected("");
              }}
            >
              Newer reports
            </Button>
          )}
          {page?.next && (
            <Button
              variant="outline"
              onClick={() => {
                setCursors((c) => [...c, page.next!]);
                setSelected("");
              }}
            >
              Older reports
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

function ReportImage({ url, date }: { url: string; date: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="grid min-w-0 gap-2">
      <a
        className="owner-link inline-flex items-center gap-1 justify-self-start"
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        Open full-size report <ExternalLink size={15} aria-hidden="true" />
      </a>
      <a
        className="review-link"
        href={url}
        download={"Cash-flow-" + date + ".png"}
      >
        Download archived image
      </a>
      {failed ? (
        <p role="alert">
          The report image could not load.{" "}
          <Button variant="outline" onClick={() => setFailed(false)}>
            Retry image
          </Button>
        </p>
      ) : (
        <img
          className="block h-auto w-full rounded-md border"
          src={url}
          alt={"Cash Flow report for " + date}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

function DeliveryReceipt({ apiBase, id }: { apiBase: string; id: string }) {
  const [status, set] = useState<PartnerUpdateStatus>();
  const [failed, fail] = useState(false);
  const [busy, load] = useState(false);
  async function check() {
    load(true);
    fail(false);
    try {
      const response = await fetch(
        apiBase + "/partner-updates/" + encodeURIComponent(id),
        { cache: "no-store" },
      );
      if (!response.ok) throw Error();
      const job: PartnerUpdateStatus = await response.json();
      if (job.id !== id || job.reportKind !== "cash-flow") throw Error();
      set(job);
    } catch {
      fail(true);
    } finally {
      load(false);
    }
  }
  return (
    <div className="review-tools">
      <button disabled={busy} type="button" onClick={() => void check()}>
        {busy ? "Checking…" : "Check delivery"}
      </button>
      {failed && <span role="alert">Delivery status unavailable</span>}
      {!failed &&
        status?.recipients.map((r) => (
          <span key={r.name}>
            {r.name} · {r.status}{" "}
            {r.sentAt && sentDate.format(new Date(r.sentAt))}
          </span>
        ))}
      <small>Telegram delivery only · read status unavailable</small>
    </div>
  );
}
