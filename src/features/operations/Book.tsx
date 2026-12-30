import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  dashboardApiBase as api,
  activePreview,
} from "@/lib/dashboard-preview";
import { useUrlState } from "@/lib/url-state";
import { Dialog, DialogTitle, DialogContent } from "@/components/ui/dialog";
import { CalendarDatePicker } from "@/components/ui/calendar-period-picker";
import {
  SortableTableHead,
  compareTableValues,
} from "@/components/ui/sortable-table-head";
import {
  keyOf,
  validateEntry,
  type RecordRow,
  type Entry,
} from "../../../shared/financeClose";
import type { DashboardSnapshot } from "../../../shared/types";
import "./operations.css";

type Book = {
  hour?: number;
  rows: RecordRow[];
  ready: boolean;
  admin: boolean;
  dashboard: DashboardSnapshot;
  post: (item: Entry, id?: string, expected?: number) => Promise<RecordRow>;
};
const Context = createContext<Book | null>(null);
export function useBook() {
  return useContext(Context)!;
}
export function useOptionalBook() {
  return useContext(Context);
}
export function FinanceBook({
  children,
  admin,
  dashboard,
  enabled,
}: {
  children: ReactNode;
  admin: boolean;
  dashboard: DashboardSnapshot;
  enabled: boolean;
}) {
  const [rows, set] = useState<RecordRow[]>([]),
    [ready, mark] = useState(false),
    [error, fail] = useState("");
  const [hour, setHour] = useState<number>();
  const gen = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++gen.current;
    const result: RecordRow[] = [];
    try {
      let cursor: string | null = null;
      do {
        const r = await fetch(
          api +
            "/finance-book" +
            (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
          {
            cache: "no-store",
          },
        );
        if (!r.ok) throw Error("Finance records unavailable");
        const page: { hour?: number; rows: RecordRow[]; next: string | null } =
          await r.json();
        if (!Array.isArray(page.rows)) throw Error("Missing entries");
        for (const row of page.rows) validateEntry(row.item);
        if (seq === gen.current) setHour(page.hour);
        result.push(...page.rows);
        cursor = page.next;
      } while (cursor && seq === gen.current);
      if (seq === gen.current) {
        set(result);
        mark(true);
        fail("");
      }
    } catch {
      if (seq === gen.current) {
        fail("Finance records could not be refreshed. Changes are paused.");
        mark(false);
      }
    }
  }, []);
  useEffect(() => {
    if (!enabled) {
      mark(false);
      set([]);
      return;
    }
    void refresh();
    const focus = () => {
      if (!document.hidden) void refresh();
    };
    const poll = window.setInterval(focus, 5 * 60_000);
    window.addEventListener("focus", focus);
    return () => {
      gen.current++;
      window.clearInterval(poll);
      window.removeEventListener("focus", focus);
    };
  }, [enabled, refresh]);
  async function post(
    item: Entry,
    id: string = crypto.randomUUID(),
    expected?: number,
  ) {
    if (!ready || activePreview) throw Error("Finance records are read-only.");
    validateEntry(item);
    const key = keyOf(item, id);
    const r = await fetch(api + "/finance-book", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        item,
        id,
        version: expected ?? rows.find((r) => r.key === key)?.version ?? 0,
      }),
    });
    if (!r.ok)
      throw Error(
        (await r.json().catch(() => null))?.message || "Entry not saved.",
      );
    const entry: RecordRow = await r.json();
    gen.current++;
    set((old) => [...old.filter((r) => r.key !== key), entry]);
    return entry;
  }
  return (
    <Context.Provider
      value={{
        rows,
        hour,
        admin: admin && !activePreview,
        dashboard,
        ready,
        post,
      }}
    >
      {enabled && error && (
        <div role="alert" className="ops-banner">
          {error}
          <button type="button" onClick={refresh}>
            Retry
          </button>
        </div>
      )}
      {children}
    </Context.Provider>
  );
}
export const usd = (n?: number | null) =>
  typeof n === "number" && Number.isFinite(n)
    ? n.toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "—";
export function Day({
  value,
  onChange,
  label = "Date",
  max,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  max?: string;
}) {
  return (
    <div className="op-field">
      <span>{label}</span>
      <CalendarDatePicker
        value={value}
        onChange={onChange}
        ariaLabel={label}
        max={max}
      />
    </div>
  );
}
export function Field({
  label,
  value,
  set,
  type = "text",
  required = true,
  options,
  disabled = false,
  step = "0.01",
  placeholder,
}: {
  label: string;
  value: string | number;
  set: (v: string) => void;
  type?: string;
  required?: boolean;
  options?: readonly string[];
  disabled?: boolean;
  step?: string;
  placeholder?: string;
}) {
  return (
    <label className="op-field">
      <span>{label}</span>
      {options ? (
        <select
          disabled={disabled}
          value={value}
          onChange={(e) => set(e.target.value)}
          required={required}
        >
          {options.map((s) => (
            <option key={s} value={s}>
              {s || "Choose…"}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          step={type === "number" ? step : undefined}
          value={typeof value === "number" && isNaN(value) ? "" : value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  );
}
export const num = (s: string) => (s.trim() ? Number(s) : NaN);
export function Modal({
  title,
  children,
  close,
  save,
  label = "Save",
  disabled = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  save?: () => Promise<unknown>;
  label?: string;
  disabled?: boolean;
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!save || busy || disabled) return;
    set(true);
    fail("");
    try {
      await save();
      close();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Not saved");
    } finally {
      set(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) close();
      }}
    >
      <DialogContent className="ops op-dialog" aria-describedby={undefined}>
        <DialogTitle>{title}</DialogTitle>
        <form onSubmit={submit}>
          <div className="op-grid">{children}</div>
          {error && (
            <p role="alert" className="ops-banner">
              {error}
            </p>
          )}
          <footer>
            <button disabled={busy} type="button" onClick={close}>
              {save ? "Cancel" : "Close"}
            </button>
            {save && (
              <button
                className="op-primary"
                type="submit"
                disabled={disabled || busy}
              >
                {busy ? "Saving…" : label}
              </button>
            )}
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
type Column<T> = {
  label: string;
  value: (r: T) => number | string | null;
  show?: (r: T) => ReactNode;
};
export function Grid<T>({
  name,
  caption,
  rows,
  id,
  cols,
  actions,
  empty = "No entries for this period.",
}: {
  name: string;
  caption: string;
  rows: T[];
  id: (r: T) => string;
  cols: Column<T>[];
  actions?: (r: T) => ReactNode;
  empty?: string;
}) {
  const [sort, choose] = useUrlState(name + "Sort", ""),
    [dir, order] = useUrlState<"asc" | "desc">(name + "Dir", "asc", {
      allowedValues: ["asc", "desc"],
    });
  const c = cols.find((k) => k.label === sort);
  const sorted = c
    ? [...rows].sort((a, b) => compareTableValues(c.value(a), c.value(b), dir))
    : rows;
  return (
    <div className="op-table">
      <table aria-label={caption}>
        <thead>
          <tr>
            {cols.map((k) => (
              <SortableTableHead
                className={
                  rows.some((r) => typeof k.value(r) === "number")
                    ? "numeric"
                    : undefined
                }
                key={k.label}
                activeSortKey={sort}
                direction={dir}
                sortKey={k.label}
                onSort={(v) => {
                  order(v === sort && dir === "asc" ? "desc" : "asc");
                  choose(v);
                }}
              >
                {k.label}
              </SortableTableHead>
            ))}
            {actions && <th>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={id(r)}>
              {cols.map((k) => (
                <td
                  key={k.label}
                  data-col={k.label}
                  className={typeof k.value(r) === "number" ? "op-number" : ""}
                >
                  {k.show ? k.show(r) : (k.value(r) ?? "—")}
                </td>
              ))}
              {actions && <td data-col="Actions">{actions(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="op-empty">{empty}</p>}
    </div>
  );
}
export function Tabs<T extends string>({
  items,
  active,
  set,
}: {
  items: readonly T[];
  active: T;
  set: (v: T) => void;
}) {
  return (
    <div className="op-tabs">
      {items.map((s) => (
        <button
          type="button"
          key={s}
          aria-pressed={active === s}
          onClick={() => set(s)}
        >
          {s}
        </button>
      ))}
    </div>
  );
}
export function Money<T>(
  label: string,
  value: (x: T) => number | null,
): Column<T> {
  return {
    label,
    value,
    show: (x: T) => (
      <span className={(value(x) ?? 0) < 0 ? "op-loss" : ""}>
        {usd(value(x))}
      </span>
    ),
  };
}
