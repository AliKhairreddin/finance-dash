import { useLayoutEffect } from "react";

// Keep the original table semantics, URL sort controls and selection when a wide
// ledger switches to labelled records. Do not copy values or clone form controls.
export function LedgerLayout({ page }: { page: string }) {
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>(".route-stage");
    if (
      !root ||
      ["preview", "amin-preview", "activity-log", "insights"].includes(page)
    )
      return;
    root.dataset.ledger = page;
    let frame = 0;
    function layout() {
      root!.querySelectorAll<HTMLTableElement>("table").forEach((table) => {
        const head = table.tHead?.rows[0];
        if (
          !head ||
          table.tHead!.rows.length !== 1 ||
          head.cells.length < 3 ||
          table.closest(
            ".op-grid-wrap,.op-table-wrap,.op-table,.recharts-wrapper",
          )
        )
          return;
        const labels = Array.from(head.cells, (c) =>
          (
            c.innerText ||
            c.querySelector("button")?.getAttribute("aria-label") ||
            ""
          )
            .replace(/Sort by /i, "")
            .trim(),
        );
        const wrap = table.parentElement;
        if (!wrap) return;
        table.classList.add("review-ledger");
        const cards =
          wrap.clientWidth < 690 ||
          window.innerWidth < 700 ||
          (head.cells.length >= 9 && wrap.clientWidth < (page==="invoices"?820:1010));
        table.classList.toggle("review-records", cards);
        wrap.classList.toggle("review-record-wrap", cards);
        if (!cards) return;
        for (const body of table.tBodies)
          for (const row of body.rows)
            Array.from(row.cells).forEach((cell, i) => {
              const label =
                cell.colSpan > 1 ||
                /^(actions?|select|options|manage)$/i.test(labels[i])
                  ? ""
                  : labels[i] || "";
              if (cell.dataset.caption !== label) cell.dataset.caption = label;
            });
      });
    }
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    };
    layout();
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const observer = new MutationObserver(schedule);
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
    };
  }, [page]);
  return null;
}
