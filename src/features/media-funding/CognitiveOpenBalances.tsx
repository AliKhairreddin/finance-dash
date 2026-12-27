import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ToolbarSearchField } from "@/components/ui/filter-toolbar";
import { InfoPopover } from "@/components/ui/finance-visuals";
import { compareTableValues, SortableTableHead, type TableSortDirection } from "@/components/ui/sortable-table-head";
import { useUrlState } from "@/lib/url-state";
import type { CognitiveReport } from "../../../convex/mediaFundingSourceSchema";
import type { MediaFundingApiResponse, MediaFundingProvider } from "../../../shared/mediaFunding";

const columns = {
  account: "Account", balance: "Open balance", spendThrough: "Spend through", topUps: "Top-ups",
  spend: "Provider spend", commission: "Commission", status: "Notes", supplier: "Funding provider",
  lastPayment: "Last dated payment", paid: "Total paid", cardSpend: "Card spend",
  spendCommission: "Spend commission", settlement: "Settlement / adjustment"
};
type Key = keyof typeof columns;
const keys = Object.keys(columns) as Key[];
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function describe(row: CognitiveReport["rows"][number], linked: boolean) {
  const flags = [];
  if (!linked) flags.push("Unlinked");
  if (row.topUps === 0 && row.spend > 0) flags.push("No top-ups recorded");
  if (row.topUps === 0 && row.spend === 0 && row.cardSpend) flags.push("Card spend only");
  if (!row.spendThrough) flags.push("No dated spend");
  if (row.note) flags.push(row.note);
  return flags.join(" · ");
}

export function CognitiveOpenBalances({ report, providers, providerId, search, setSearch, sync, refreshFailed }: {
  report: CognitiveReport;
  sync: MediaFundingApiResponse["cognitiveSync"];
  refreshFailed: boolean;
  providers: MediaFundingProvider[];
  providerId: string;
  search: string;
  setSearch: (value: string) => void;
}) {
  const [sort, setSort] = useUrlState<Key>("openBalanceSort", "account", { allowedValues: keys });
  const checked = sync?.checkedAt ? new Date(sync.checkedAt) : null;
  const lastCheck = checked ? "Checked " + checked.toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
  }) : "First check pending";
  const stale = checked && Date.now() - checked.getTime() > 35 * 60_000;
  const [direction, setDirection] = useUrlState<TableSortDirection>("openBalanceOrder", "asc", { allowedValues: ["asc", "desc"] });
  const extra = keys.slice(keys.indexOf("lastPayment"));
  const [showAll, setShowAll] = useState(() => extra.includes(sort));
  const visible = showAll ? keys : keys.filter(key => !extra.includes(key));
  const suppliers = new Map(providers.map(p => [p.id, p.name]));
  const rows = report.rows.map(row => {
    const supplier = row.providerId && suppliers.get(row.providerId);
    return { ...row, supplier, status: describe(row, !!supplier) };
  }).filter(row => providerId ? row.providerId === providerId :
    [row.account, row.supplier, row.status].some(text => text?.toLowerCase().includes(search.trim().toLowerCase())))
    .sort((a, b) => compareTableValues(a[sort], b[sort], direction) || a.account.localeCompare(b.account));
  function requestSort(key: Key) {
    if (key === sort) return setDirection(d => d === "asc" ? "desc" : "asc");
    setSort(key);
    setDirection("asc");
  }

  return <section className="panel media-funding-panel cognitive-balances" id="cognitive-balances" aria-label="Cognitive open balances">
    <div className="cognitive-toolbar">
      <div className="cognitive-title">
        <strong>Open balances · Cognitive</strong>
        <span>{rows.length} of {report.rows.length}</span>
        <InfoPopover label="Cognitive open balances">
          <p>Google Sheets is checked every 15 minutes. {lastCheck}. Open an account to check its USD balance. Card spend is separate.</p>
          <p>Dates vary by account. These figures are independent of verified openings and live cash flow.</p>
        </InfoPopover>
      </div>
      <span className="cognitive-date">{lastCheck}</span>
      <ToolbarSearchField ariaLabel="Search Cognitive balances" placeholder="Search balances" value={search} onChange={setSearch} />
      <Button className="secondary-button" type="button" aria-expanded={showAll} onClick={() => {
        if (showAll && extra.includes(sort)) requestSort("account");
        setShowAll(!showAll);
      }}>{showAll ? "Less detail" : "More detail"}</Button>
    </div>
    {(refreshFailed || sync?.failed || stale) && <div className="income-callout warning" role="status">
      {refreshFailed ? "Couldn’t reload saved balances." : sync?.failed ? "Sheet refresh failed." : "Sheet check overdue."} Showing previous balances. {lastCheck}.
    </div>}
    {!!sync?.extraTabs && <div className="income-callout warning" role="status">
      Additional tabs awaiting review ({sync.extraTabs})
    </div>}
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Cognitive account details">
      <table className="data-table dense" aria-label="Reported provider open balances">
        <thead><tr>{visible.map(key => <SortableTableHead<Key> key={key} sortKey={key} activeSortKey={sort}
          direction={direction} onSort={requestSort} className={["account", "supplier", "status", "lastPayment", "spendThrough"].includes(key) ? undefined : "amount"}>
          {columns[key]}
        </SortableTableHead>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.sheetId}>{visible.map(key => {
          const value = row[key];
          if (key === "account") return <td key={key}><a target="_blank" rel="noreferrer"
            href={`https://docs.google.com/spreadsheets/d/${report.spreadsheetId}/edit#gid=${row.sheetId}`}>
            {row.account} <ExternalLink size={12} aria-hidden="true" /></a>
            {row.status && <small className="cognitive-mobile-note">{row.status}</small>}</td>;
          if (key === "lastPayment" || key === "spendThrough") return <td key={key}>{row[key] ? dates.format(new Date(row[key])) : "—"}</td>;
          if (key === "status" || key === "supplier") return <td key={key} className="cognitive-note">{value || "—"}</td>;
          return <td key={key} className={`amount ${key === "balance" ? "media-funding-balance" : ""} ${typeof value === "number" && value < 0 ? "negative" : ""}`}>
            {typeof value === "number" ? dollars.format(value) : "—"}</td>;
        })}</tr>)}</tbody>
      </table>
      {!rows.length && <div className="empty-state compact">No matching accounts</div>}
    </div>
  </section>;
}
