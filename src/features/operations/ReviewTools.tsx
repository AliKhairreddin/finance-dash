import { useMemo, useState } from "react";
import { useOptionalBook, Modal, Field, usd } from "./Book";
import {
  entries,
  beirutDay,
  monday,
  advance,
} from "../../../shared/financeClose";
import { transactionCategoryOptionsForDirection } from "../../../shared/categories";
import type {
  Transaction,
  TransactionCategory,
  TransactionOverrideScope,
  Provider,
} from "../../../shared/types";

export function MondayComparison({ bank }: { bank: number }) {
  const book = useOptionalBook();
  if (!book?.ready || !book.admin) return null;
  const mondayDate = monday(beirutDay());
  const history = entries(book.rows, "treasury");
  const current = history.find((t) => t.date === mondayDate);
  const previous = history.find((t) => t.date === advance(mondayDate, -7));
  const total = (t: typeof current) =>
    t?.accounts.reduce((s, a) => s + a.usd, 0);
  const a = total(current),
    b = total(previous);
  return (
    <div className="review-tools">
      <b>
        Monday ·{" "}
        {current
          ? new Intl.DateTimeFormat("en-GB", {
              timeZone: "Asia/Beirut",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).format(new Date(current.at))
          : "07:00"}{" "}
        Beirut
      </b>
      <span>
        Bank · {mondayDate} · {a === undefined ? "Pending" : usd(a)}
      </span>
      {a !== undefined && b !== undefined ? (
        <span>Week change · {usd(a - b)}</span>
      ) : (
        <span>Prior Monday · {b === undefined ? "Unavailable" : usd(b)}</span>
      )}
      {a !== undefined && Number.isFinite(bank) && (
        <span>Since cut-off · {usd(bank - a)}</span>
      )}
      <a href="/?page=cash-flow">Review close</a>
    </div>
  );
}

type Update = (
  row: Transaction,
  category: string,
  scope: TransactionOverrideScope,
  strict?: boolean,
) => Promise<void>;
export function BulkBankCategory({
  rows,
  categories,
  update,
}: {
  rows: Transaction[];
  categories: TransactionCategory[];
  update: Update;
}) {
  const book = useOptionalBook();
  const [snapshot, show] = useState<Transaction[]>([]),
    [direction, choose] = useState<"in" | "out">("out"),
    [selection, select] = useState<string[]>([]),
    [category, set] = useState(""),
    [busy, lock] = useState(false);
  const allowed = rows.filter(
    (t) => !t.statementOnly && ["posted", "settled"].includes(t.status),
  );
  const eligible = snapshot.filter(
    (t) => t.direction === direction && t.category !== category,
  );
  const selected = eligible.filter((t) => selection.includes(t.id));
  const options = transactionCategoryOptionsForDirection(direction, categories);
  const [summary, notice] = useState("");
  const conflicting = selected.some(
    (t) =>
      !rows.some(
        (r) =>
          r.id === t.id &&
          r.category === t.category &&
          r.amount === t.amount &&
          r.currency === t.currency,
      ),
  );
  if (!book?.admin || (!allowed.length && !snapshot.length && !summary))
    return null;
  return (
    <div className="review-tools">
      <button
        disabled={busy || !allowed.length}
        onClick={() => {
          show(allowed);
          select([]);
          set("");
          choose(allowed.some((t) => t.direction === "out") ? "out" : "in");
          notice("");
        }}
      >
        Categorize several
      </button>
      <small>
        {summary ||
          "Select posted transactions on this page · no merchant rule changes"}
      </small>
      {!!snapshot.length && (
        <Modal
          title="Categorize selected transactions"
          close={() => show([])}
          label={"Apply to " + selected.length}
          disabled={
            busy ||
            conflicting ||
            !selected.length ||
            selected.length > 25 ||
            !category
          }
          save={async () => {
            const completed = new Set<string>();
            lock(true);
            try {
              for (const row of selected) {
                await update(row, category, "transaction", true);
                completed.add(row.id);
              }
              notice(completed.size + " categorized · " + category);
            } catch (e) {
              const msg =
                completed.size +
                " saved. Stopped on the next row. " +
                (e instanceof Error ? e.message : "Check the bank feed.");
              notice(msg);
              throw Error(msg);
            } finally {
              select((s) => s.filter((id) => !completed.has(id)));
              show((s) => s.filter((t) => !completed.has(t.id)));
              lock(false);
            }
          }}
        >
          <Field
            label="Direction"
            disabled={busy}
            options={["out", "in"]}
            value={direction}
            set={(v) => {
              choose(v === "in" ? "in" : "out");
              set("");
              select([]);
            }}
          />
          <Field
            label="New category"
            disabled={busy}
            options={["", ...options]}
            value={category}
            set={(v) => {
              select([]);
              set(v);
            }}
          />
          {category && (
            <>
              <div className="op-line wide">
                <button
                  type="button"
                  disabled={busy || !eligible.length}
                  onClick={() => select(eligible.slice(0, 25).map((r) => r.id))}
                >
                  Select {Math.min(25, eligible.length)}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => select([])}
                >
                  Clear
                </button>
                <small>Up to 25 · {selected.length} selected</small>
              </div>
              {eligible.map((t) => (
                <label key={t.id} className="op-line wide">
                  <input
                    type="checkbox"
                    disabled={
                      busy ||
                      (!selection.includes(t.id) && selected.length >= 25)
                    }
                    checked={selection.includes(t.id)}
                    onChange={() =>
                      select((a) =>
                        a.includes(t.id)
                          ? a.filter((id) => id !== t.id)
                          : [...a, t.id],
                      )
                    }
                  />
                  <span>
                    {t.date} · {t.counterparty || t.description}
                    <br />
                    {t.currency} {t.amount.toLocaleString("en-US")} ·{" "}
                    {t.category || "Unclassified"} → {category}
                  </span>
                </label>
              ))}
              {conflicting && (
                <small className="wide review-warning">
                  Selection changed. Reopen to check the latest entries.
                </small>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

export function companyKey(name: string) {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\b(llc|inc|ltd|limited|corp)\b/g, "")
    .replace(/\s/g, "");
}
export function useSimilarCompanies(providers: Provider[]) {
  return useMemo(() => {
    const lookup = new Map<string, Set<Provider>>();
    for (const provider of providers)
      for (const term of [provider.name, ...provider.aliases]) {
        const k = companyKey(term);
        if (k.length < 3) continue;
        if (!lookup.has(k)) lookup.set(k, new Set());
        lookup.get(k)!.add(provider);
      }
    return (provider: Provider) =>
      [
        ...new Set(
          [provider.name, ...provider.aliases].flatMap((a) =>
            Array.from(lookup.get(companyKey(a)) ?? []),
          ),
        ),
      ].filter((p) => p.id !== provider.id);
  }, [providers]);
}
export function SimilarCompanies({ companies }: { companies: Provider[] }) {
  const book = useOptionalBook();
  if (!companies.length || !book) return null;
  return (
    <details className="review-warning">
      <summary>Shared name or alias · check {companies.length} links</summary>
      {companies.map((p) => {
        const docs = book.dashboard.invoices.filter(
          (i) => i.providerId === p.id,
        );
        const paid = book.dashboard.paymentAllocations.filter((a) =>
          docs.some((d) => d.id === a.invoiceId),
        );
        return (
          <div key={p.id}>
            <b>{p.name}</b> · {p.type} · {docs.length} invoices · {paid.length}{" "}
            payment links ·{" "}
            <a
              href={
                "/?page=contracts&contractCompany=" + encodeURIComponent(p.id)
              }
            >
              Review contracts
            </a>
          </div>
        );
      })}
      <small>
        No records merged. Confirm the legal entity before changing aliases.
      </small>
    </details>
  );
}
