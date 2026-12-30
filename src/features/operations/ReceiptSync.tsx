import { useEffect, useMemo, useState } from "react";
import type { DashboardSnapshot } from "../../../shared/types";
import { dashboardApiBase } from "@/lib/dashboard-preview";
type Stage = {
  id: string;
  status: string;
  bank?: string;
  mapping?: string;
  code?: string;
};
async function call(data: unknown) {
  const r = await fetch(dashboardApiBase + "/merit/receipts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = await r.json();
  if (!r.ok) throw Error(body.message || "Check receipt status.");
  return body;
}
export function ReceiptSync({ dashboard }: { dashboard: DashboardSnapshot }) {
  const all = useMemo(() => {
    const invoices = new Map(
      dashboard.invoices
        .filter(
          (i) =>
            i.externalId &&
            i.documentType === "sales_invoice" &&
            i.status !== "draft",
        )
        .map((i) => [i.id, i]),
    );
    return dashboard.paymentAllocations
      .flatMap((p) => {
        const invoice = invoices.get(p.invoiceId);
        return invoice ? [{ p, invoice }] : [];
      })
      .sort((a, b) => b.p.createdAt.localeCompare(a.p.createdAt));
  }, [dashboard]);
  const [stages, set] = useState<Stage[]>([]),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [version, reload] = useState(0),
    [filter, search] = useState(""),
    [offset, move] = useState(0);
  const filtered = all.filter(({ invoice: i }) =>
    (i.invoiceNumber + " " + i.customerName)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const shown = filtered.slice(offset, offset + 25);
  const key = JSON.stringify(shown.map((x) => x.p.id));
  useEffect(() => {
    let live = true;
    set([]);
    if (key === "[]") return;
    const timer = setTimeout(() => {
      call({ action: "status", ids: JSON.parse(key) })
        .then((data) => {
          if (live) set(data);
        })
        .catch(() => {
          if (live)
            fail("Receipt status unavailable. Check again before posting.");
        });
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, version, all]);
  if (!all.length) return null;
  const outstanding = stages.filter(
    (s) => !["Verified", "Paid in Merit"].includes(s.status),
  ).length;
  async function run(s: Stage, description: string) {
    if (
      s.status === "Ready" &&
      !window.confirm(
        "Record this receipt in Merit?\n" +
          description +
          "\nAccount ending " +
          s.bank +
          "\nNo email will be sent.",
      )
    )
      return;
    lock(true);
    fail("");
    try {
      await call({
        allocationId: s.id,
        action: s.status === "Ready" ? "post" : "verify",
        code: s.code,
        mapping: s.mapping,
      });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
      reload((x) => x + 1);
    }
  }
  return (
    <details className="receipt-sync ops">
      <summary>
        Merit receipts · {all.length}{" "}
        {stages.length > 0 && (
          <span className={"op-pill " + (outstanding ? "wait" : "ready")}>
            {outstanding
              ? outstanding + " to review on this page"
              : "Reconciled on this page"}
          </span>
        )}
      </summary>
      <div className="review-tools">
        <input
          type="search"
          aria-label="Find a Merit receipt"
          placeholder="Invoice or customer"
          value={filter}
          onChange={(e) => {
            search(e.target.value);
            move(0);
          }}
        />
        <button
          disabled={busy}
          onClick={() => {
            fail("");
            reload((n) => n + 1);
          }}
        >
          Check status
        </button>
        {offset > 0 && (
          <button onClick={() => move(offset - 25)}>Previous</button>
        )}
        {filtered.length > offset + 25 && (
          <button onClick={() => move(offset + 25)}>Next</button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {shown.map(({ p, invoice: i }) => {
        const s = stages.find((x) => x.id === p.id);
        const description = [
          i.invoiceNumber,
          i.customerName,
          p.paidAt.slice(0, 10),
          p.source,
          p.accountName,
          p.currency + " " + p.amount.toFixed(2),
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <div key={p.id} className="op-line">
            <span>{description}</span>
            <b>{s?.status || "Checking"}</b>
            {s?.status === "Review setup" && (
              <small>Confirm bank mapping, date, currency and fees.</small>
            )}
            {s && ["Ready", "Verify only"].includes(s.status) && (
              <button disabled={busy} onClick={() => run(s, description)}>
                {s.status === "Ready"
                  ? "Post receipt to Merit"
                  : "Verify in Merit"}
              </button>
            )}
          </div>
        );
      })}
    </details>
  );
}
