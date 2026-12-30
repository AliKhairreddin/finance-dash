import { mediaPaymentMethods, mediaPaymentMethodLabels, resolveMediaPaymentMethod, type MediaPaymentMethod } from "../../../shared/mediaPaymentMethods";
import {
  BadgeDollarSign,
  BriefcaseBusiness,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Database,
  Download,
  HandCoins,
  Link2,
  Layers3,
  List,
  Loader2,
  Rows3,
  WalletCards,
  X
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { WagnerSpendView } from "./WagnerSpendView";
import { MediaSpendDataStatus, MediaSpendSyncSummary } from "./MediaSpendDataStatus";
import { mediaSpendPeriodStatus, mediaSpendReimportAvailability } from "../../../shared/mediaSpendStatus";
import { createPortal } from "react-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  CalendarPeriodPicker,
  calendarDateRangeLabel,
  type CalendarDateRange
} from "@/components/ui/calendar-period-picker";
import { ActiveFilterBar, FilterFieldGroup, FilterPopover, ResponsiveToolbarGroup, ToolbarSearchField } from "@/components/ui/filter-toolbar";
import { InfoPopover } from "@/components/ui/finance-visuals";
import {
  compareTableValues,
  SortableTableHead,
  type TableSortDirection
} from "@/components/ui/sortable-table-head";
import { useUrlDateRangeState, useUrlState } from "@/lib/url-state";
import { FundingProviderBadge } from "@/features/media-funding/MediaFundingView";
import {
  mediaFundingAccountKey,
  mediaFundingBillingTypeLabels,
  mediaFundingDefaultEffectiveFrom,
  mediaFundingTargetKey,
  mediaFundingAssignmentIsActive,
  mediaFundingBusinessManagerKey,
  groupMediaSpendByFundingProvider,
  resolveMediaFundingAssignment,
  type AssignMediaFundingTargetsPayload,
  type MediaSpendAssignmentsResponse,
  type MediaFundingAssignmentTarget,
  type MediaFundingAssignment,
  type MediaFundingBillingType,
  type MediaSpendProvider,
  type MediaFundingProviderSpendGroup
} from "../../../shared/mediaFunding";
import {
  groupMediaSpendByAccount,
  reportedPaymentMethodLabel,
  summarizeMediaSpend,
  validateMediaSpendDateRange,
  type MediaSpendAccountGroup,
  type MediaSpendApiResponse,
  type MediaSpendRow
} from "../../../shared/mediaSpend";
import { financeOperatingDate, shiftFinanceOperatingDate } from "../../../shared/operatingDate";

type AccountSpendSortKey = "agency" | "reportedPaymentMethod" | "billingType" | "paymentMethod" | "account" | "businessManager" | "days" | "platform" | "provider" | "spend" | "workspace";
type DailySpendSortKey = "agency" | "reportedPaymentMethod" | "billingType" | "paymentMethod" | "businessManager" | "date" | "platform" | "provider" | "spend" | "workspace";
type BusinessManagerSortKey = "billingType" | "accounts" | "businessManager" | "platform" | "provider" | "spend" | "workspace";
type ProviderSpendSortKey = "accounts" | "businessManagers" | "days" | "platforms" | "provider" | "spend" | "workspaces";
type MediaSpendViewMode = "accounts" | "businessManagers" | "providers";
type ZeroSpendVisibility = "hide" | "include";

type BusinessManagerSpendGroup = {
  accountCount: number;
  businessManagerId: string;
  businessManagerName?: string;
  currency: string;
  key: string;
  platform: string;
  searchText: string;
  spend: number;
  rows: MediaSpendRow[];
  workspaces: number[];
};

const accountSpendSortKeys: readonly AccountSpendSortKey[] = [
  "agency",
  "reportedPaymentMethod",
  "billingType",
  "paymentMethod",
  "account",
  "businessManager",
  "days",
  "platform",
  "provider",
  "spend",
  "workspace"
];
const dailySpendSortKeys: readonly DailySpendSortKey[] = [
  "agency",
  "reportedPaymentMethod",
  "billingType",
  "paymentMethod",
  "businessManager",
  "date",
  "platform",
  "provider",
  "spend",
  "workspace"
];
const businessManagerSortKeys: readonly BusinessManagerSortKey[] = [
  "billingType",
  "accounts",
  "businessManager",
  "platform",
  "provider",
  "spend",
  "workspace"
];
const providerSpendSortKeys: readonly ProviderSpendSortKey[] = [
  "accounts",
  "businessManagers",
  "days",
  "platforms",
  "provider",
  "spend",
  "workspaces"
];
const mediaSpendViewModes: readonly MediaSpendViewMode[] = ["accounts", "businessManagers", "providers"];
const mediaSpendPageSize = 200;

function defaultMediaSpendRange(): CalendarDateRange {
  const yesterday = shiftFinanceOperatingDate(financeOperatingDate(), -1);
  return { fromDate: yesterday, toDate: yesterday };
}

function money(value: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(`${value}T00:00:00`));
}

function accountSpendSortValue(
  group: MediaSpendAccountGroup,
  sortKey: AccountSpendSortKey
): number | string | undefined {
  if (sortKey === "agency") return group.agencyName;
  if (sortKey === "reportedPaymentMethod") return group.reportedPaymentMethodLabel;
  if (sortKey === "account") return group.accountName ?? group.accountId;
  if (sortKey === "businessManager") return group.businessManagerName ?? group.businessManagerId;
  if (sortKey === "days") return group.dayCount;
  if (sortKey === "platform") return group.platform;
  if (sortKey === "provider") return undefined;
  if (sortKey === "spend") return group.spend;
  return group.workspaces[0];
}

function dailySpendSortValue(row: MediaSpendRow, sortKey: DailySpendSortKey): number | string | undefined {
  if (sortKey === "agency") return row.agencyName;
  if (sortKey === "reportedPaymentMethod") return reportedPaymentMethodLabel(row.reportedPaymentMethod);
  if (sortKey === "businessManager") return row.businessManagerName;
  if (sortKey === "date") return row.date;
  if (sortKey === "platform") return row.platform;
  if (sortKey === "provider") return undefined;
  if (sortKey === "spend") return row.spend;
  return row.workspace;
}

function businessManagerKey(row: Pick<MediaSpendRow, "businessManagerId" | "platform">): string {
  return `${encodeURIComponent(row.platform)}:${encodeURIComponent(row.businessManagerId)}`;
}

function groupBusinessManagers(rows: readonly MediaSpendRow[]): BusinessManagerSpendGroup[] {
  const groups = new Map<string, {
    accountIds: Set<string>;
    businessManagerId: string;
    businessManagerName?: string;
    currency: string;
    key: string;
    platform: string;
    searchTerms: Set<string>;
    spend: number;
    rows: MediaSpendRow[];
    workspaces: Set<number>;
  }>();
  for (const row of rows) {
    const key = businessManagerKey(row);
    const existing = groups.get(key) ?? {
      accountIds: new Set<string>(),
      businessManagerId: row.businessManagerId,
      ...(row.businessManagerName ? { businessManagerName: row.businessManagerName } : {}),
      currency: row.currency,
      key,
      platform: row.platform,
      searchTerms: new Set<string>(),
      spend: 0,
      rows: [],
      workspaces: new Set<number>()
    };
    if (!existing.businessManagerName && row.businessManagerName) {
      existing.businessManagerName = row.businessManagerName;
    }
    existing.accountIds.add(row.accountId);
    existing.searchTerms.add(row.accountId);
    if (row.accountName) existing.searchTerms.add(row.accountName);
    existing.searchTerms.add(row.businessManagerId);
    if (row.businessManagerName) existing.searchTerms.add(row.businessManagerName);
    existing.searchTerms.add(row.platform);
    existing.searchTerms.add(String(row.workspace));
    existing.spend += row.spend;
    existing.rows.push(row);
    existing.workspaces.add(row.workspace);
    groups.set(key, existing);
  }
  return [...groups.values()].map((group) => ({
    accountCount: group.accountIds.size,
    businessManagerId: group.businessManagerId,
    ...(group.businessManagerName ? { businessManagerName: group.businessManagerName } : {}),
    currency: group.currency,
    key: group.key,
    platform: group.platform,
    searchText: [...group.searchTerms].join(" ").toLowerCase(),
    spend: group.spend,
    rows: group.rows,
    workspaces: [...group.workspaces].sort((left, right) => left - right)
  }));
}

function businessManagerSortValue(
  group: BusinessManagerSpendGroup,
  sortKey: BusinessManagerSortKey
): number | string | undefined {
  if (sortKey === "accounts") return group.accountCount;
  if (sortKey === "businessManager") return group.businessManagerName ?? group.businessManagerId;
  if (sortKey === "platform") return group.platform;
  if (sortKey === "provider") return undefined;
  if (sortKey === "spend") return group.spend;
  return group.workspaces[0];
}

function providerSpendSortValue(
  group: MediaFundingProviderSpendGroup,
  sortKey: ProviderSpendSortKey
): number | string | undefined {
  if (sortKey === "accounts") return group.accountCount;
  if (sortKey === "businessManagers") return group.businessManagerCount;
  if (sortKey === "days") return group.dayCount;
  if (sortKey === "platforms") return group.platforms.join(" ");
  if (sortKey === "provider") return (group.provider?.name ?? "Unassigned provider");
  if (sortKey === "spend") return group.spend;
  return group.workspaces.join(" ");
}

async function apiErrorMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  return body?.message || fallback;
}

import {monday as weekStart,beirutDay,advance} from "../../../shared/financeClose";
function mediaSpendPreset(value: string): CalendarDateRange {
  const yesterday = shiftFinanceOperatingDate(financeOperatingDate(), -1);
  if(value==="lastWeek"){const m=weekStart(beirutDay());return {fromDate:advance(m,-7),toDate:advance(m,-1)}}
  if (value === "yesterday") return { fromDate: yesterday, toDate: yesterday };
  if (value === "last7") {
    return { fromDate: shiftFinanceOperatingDate(yesterday, -6), toDate: yesterday };
  }
  if (value === "last30") {
    return { fromDate: shiftFinanceOperatingDate(yesterday, -29), toDate: yesterday };
  }
  if (value === "monthToDate") {
    return { fromDate: `${yesterday.slice(0, 8)}01`, toDate: yesterday };
  }
  throw new Error("Unknown media spend date preset");
}

export function MediaSpendView(props: { apiBase: string; onOpenProviderBalances?: () => void }) {
  const [team, setTeam] = useUrlState<"cognitive" | "wagner">("mediaTeam", "cognitive", { allowedValues: ["cognitive", "wagner"] });
  const teamPicker = <NativeSelect className="media-team-picker" aria-label="Media spend team" value={team} onValueChange={value => setTeam(value as typeof team)}>
    <NativeSelectOption value="cognitive">Cognitive</NativeSelectOption>
    <NativeSelectOption value="wagner">Wagner</NativeSelectOption>
  </NativeSelect>;
  return team === "wagner" ? <WagnerSpendView apiBase={props.apiBase} teamPicker={teamPicker} />
    : <CognitiveSpendView {...props} teamPicker={teamPicker} />;
}

function CognitiveSpendView({
  apiBase,
  onOpenProviderBalances,
  teamPicker
}: {
  apiBase: string;
  onOpenProviderBalances?: () => void;
  teamPicker: ReactNode;
}) {
  const defaultRange = useMemo(defaultMediaSpendRange, []);
  const [dateRange, setDateRange] = useUrlDateRangeState("mediaFrom", "mediaTo", defaultRange);
  const [accountSortKey, setAccountSortKey] = useUrlState<AccountSpendSortKey>("mediaSort", "spend", {
    allowedValues: accountSpendSortKeys
  });
  const [accountSortDirection, setAccountSortDirection] = useUrlState<TableSortDirection>("mediaOrder", "desc", {
    allowedValues: ["asc", "desc"]
  });
  const [dailySortKey, setDailySortKey] = useUrlState<DailySpendSortKey>("mediaDailySort", "date", {
    allowedValues: dailySpendSortKeys
  });
  const [dailySortDirection, setDailySortDirection] = useUrlState<TableSortDirection>("mediaDailyOrder", "desc", {
    allowedValues: ["asc", "desc"]
  });
  const [businessManagerSortKey, setBusinessManagerSortKey] = useUrlState<BusinessManagerSortKey>("mediaBmSort", "spend", {
    allowedValues: businessManagerSortKeys
  });
  const [businessManagerSortDirection, setBusinessManagerSortDirection] = useUrlState<TableSortDirection>("mediaBmOrder", "desc", {
    allowedValues: ["asc", "desc"]
  });
  const [providerSortKey, setProviderSortKey] = useUrlState<ProviderSpendSortKey>("mediaProviderSort", "spend", {
    allowedValues: providerSpendSortKeys
  });
  const [providerSortDirection, setProviderSortDirection] = useUrlState<TableSortDirection>("mediaProviderOrder", "desc", {
    allowedValues: ["asc", "desc"]
  });
  const [viewMode, setViewMode] = useUrlState<MediaSpendViewMode>("mediaView", "accounts", {
    allowedValues: mediaSpendViewModes
  });
  const [selectedBusinessManagerKey, setSelectedBusinessManagerKey] = useUrlState("mediaBm", "", {
    isValid: (value) => value.length <= 500
  });
  const [selectedProviderId, setSelectedProviderId] = useUrlState("mediaProvider", "", {
    isValid: (value) => value.length <= 200
  });
  const [selectedPlatform, setSelectedPlatform] = useUrlState("mediaPlatform", "", {
    isValid: (value) => value.length <= 80
  });
  const [selectedAccountKey, setSelectedAccountKey] = useUrlState("mediaAccount", "", {
    isValid: (value) => value.length <= 500
  });
  const [zeroSpendVisibility, setZeroSpendVisibility] = useUrlState<ZeroSpendVisibility>("mediaZeros", "hide", {
    allowedValues: ["hide", "include"]
  });
  const [data, setData] = useState<MediaSpendApiResponse | null>(null);
  const [funding, setFunding] = useState<MediaSpendAssignmentsResponse | null>(null);
  const [search, setSearch] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(new Set());
  const [reportedMethodFilter, setReportedMethodFilter] = useUrlState("mediaReportedMethod", "", {
    isValid: (value) => value.length <= 100
  });
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useUrlState<MediaPaymentMethod | "">("mediaPayment", "", { allowedValues: ["", ...mediaPaymentMethods] });
  const [billingFilter, setBillingFilter] = useUrlState<MediaFundingBillingType | "needs_choice" | "">("mediaBilling", "", { allowedValues: ["", "card", "credit_line", "needs_choice"] });
  const [assignmentDialogOpen, setAssignmentDialogOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadData(signal?: AbortSignal): Promise<void> {
    const query = new URLSearchParams(dateRange);
    const [spendResponse, fundingResponse] = await Promise.all([
      fetch(`${apiBase}/media-spend?${query.toString()}`, { signal }),
      fetch(`${apiBase}/media-spend/assignments`, { signal })
    ]);
    if (!spendResponse.ok) throw new Error(await apiErrorMessage(spendResponse, "Media spend could not be loaded"));
    if (!fundingResponse.ok) throw new Error(await apiErrorMessage(fundingResponse, "Funding assignments could not be loaded"));
    setData((await spendResponse.json()) as MediaSpendApiResponse);
    setFunding((await fundingResponse.json()) as MediaSpendAssignmentsResponse);
  }

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setData(null);
    setError(null);
    void loadData(controller.signal)
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setError(loadError instanceof Error ? loadError.message : "Media spend could not be loaded");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [dateRange.fromDate, dateRange.toDate]);

  const canIncludeZeroSpend = dateRange.fromDate === dateRange.toDate;
  const includeZeroSpend = canIncludeZeroSpend && zeroSpendVisibility === "include";
  const providersById = useMemo(
    () => new Map((funding?.providers ?? []).map((provider) => [provider.id, provider])),
    [funding?.providers]
  );
  const spendRows = useMemo(() => includeZeroSpend
    ? (data?.rows ?? [])
    : (data?.rows ?? []).filter((row) => row.spend !== 0), [data?.rows, includeZeroSpend]);
  const reportedMethodOptions = useMemo(() => {
    const methods = new Set((data?.rows ?? []).map((row) => reportedPaymentMethodLabel(row.reportedPaymentMethod)));
    if (reportedMethodFilter) methods.add(reportedMethodFilter);
    return [...methods].sort((left, right) => left.localeCompare(right));
  }, [data?.rows, reportedMethodFilter]);
  const platformOptions = useMemo(() => {
    const platforms = new Set((data?.rows ?? []).map((row) => row.platform));
    if (selectedPlatform) platforms.add(selectedPlatform);
    return [...platforms].sort((left, right) => left.localeCompare(right));
  }, [data?.rows, selectedPlatform]);
  const allAccountGroups = useMemo(() => groupMediaSpendByAccount(data?.rows ?? []), [data?.rows]);
  const allBusinessManagerGroups = useMemo(() => groupBusinessManagers(data?.rows ?? []), [data?.rows]);
  const selectedBusinessManager = useMemo(
    () => allBusinessManagerGroups.find((group) => group.key === selectedBusinessManagerKey),
    [allBusinessManagerGroups, selectedBusinessManagerKey]
  );
  const selectedProvider = providersById.get(selectedProviderId);
  const selectedAccount = useMemo(
    () => allAccountGroups.find((group) => group.key === selectedAccountKey),
    [allAccountGroups, selectedAccountKey]
  );

  function rowFunding(row: MediaSpendRow): {
    assignment: ReturnType<typeof resolveMediaFundingAssignment>;
    provider?: MediaSpendProvider;
  } {
    const assignment = resolveMediaFundingAssignment(funding?.assignments ?? [], row);
    return { assignment, provider: assignment ? providersById.get(assignment.providerId) : undefined };
  }

  function accountFunding(group: MediaSpendAccountGroup): {
    assignment: ReturnType<typeof resolveMediaFundingAssignment>;
    provider?: MediaSpendProvider;
  } {
    const latestRow = group.rows.reduce((latest, row) => row.date > latest.date ? row : latest);
    const assignment = resolveMediaFundingAssignment(funding?.assignments ?? [], latestRow);
    return { assignment, provider: assignment ? providersById.get(assignment.providerId) : undefined };
  }

  function businessManagerFunding(group: BusinessManagerSpendGroup): {
    childAssignments: number;
    provider?: MediaSpendProvider;
  } {
    const date = group.rows[0]?.date ?? dateRange.toDate;
    const businessManagerKey = mediaFundingBusinessManagerKey(group.platform, group.businessManagerId);
    const direct = (funding?.assignments ?? []).find((assignment) =>
      assignment.scope === "business_manager"
      && assignment.businessManagerKey === businessManagerKey
      && mediaFundingAssignmentIsActive(assignment, date)
    );
    if (direct) return { childAssignments: 0, provider: providersById.get(direct.providerId) };
    const accountIds = new Set(group.rows.map((row) => row.accountId));
    const children = (funding?.assignments ?? []).filter((assignment) =>
      assignment.scope === "ad_account"
      && assignment.businessManagerKey === businessManagerKey
      && Boolean(assignment.accountId && accountIds.has(assignment.accountId))
      && mediaFundingAssignmentIsActive(assignment, date)
    );
    return { childAssignments: children.length };
  }

  function billingTypeLabel(rows: readonly MediaSpendRow[]): string {
    const labels = new Set(rows.map((row) => {
      const type = rowFunding(row).assignment?.billingType;
      return type ? mediaFundingBillingTypeLabels[type] : "Not set";
    }));
    return labels.size === 1 ? [...labels][0] : "Mixed";
  }

  function paymentMethodForRow(row: MediaSpendRow): MediaPaymentMethod {
    const payment = resolveMediaPaymentMethod(funding?.paymentMethods ?? [], row);
    return payment?.method === "provider_funded" && payment.providerId !== rowFunding(row).provider?.id ? "needs_review" : payment?.method ?? "needs_review";
  }
  function paymentLabel(rows: readonly MediaSpendRow[]): string {
    const methods = new Set(rows.map((row) => mediaPaymentMethodLabels[paymentMethodForRow(row)]));
    return methods.size === 1 ? [...methods][0] : "Mixed methods";
  }
  function paymentCell(rows: readonly MediaSpendRow[]) {
    const records = new Map(rows.map((row) => { const item = resolveMediaPaymentMethod(funding?.paymentMethods ?? [], row); return [item?.id, item]; }));
    const details = [...records.values()].filter((item) => item !== undefined);
    return <span className="media-funding-provider-cell">{paymentLabel(rows)}{details.length > 0 && <InfoPopover label="Payment method history">{details.map((item) => <p key={item.id}>{mediaPaymentMethodLabels[item.method]} · {dateLabel(item.effectiveFrom)}–{item.effectiveTo ? dateLabel(item.effectiveTo) : "Current"}{item.reference ? ` · ${item.reference}` : ""}</p>)}</InfoPopover>}</span>;
  }
  const scopedSpendRows = useMemo(() => spendRows.filter((row) => {
    const assigned = billingFilter || selectedProviderId ? rowFunding(row) : undefined;
    return (
      (!selectedAccountKey || mediaFundingAccountKey(row.platform, row.accountId) === selectedAccountKey)
      && (!selectedPlatform || row.platform === selectedPlatform)
      && (!selectedBusinessManagerKey || businessManagerKey(row) === selectedBusinessManagerKey)
      && (!reportedMethodFilter || reportedPaymentMethodLabel(row.reportedPaymentMethod) === reportedMethodFilter)
      && (!paymentFilter || paymentMethodForRow(row) === paymentFilter)
      && (!billingFilter || (billingFilter === "needs_choice"
        ? Boolean(assigned?.assignment && !assigned.assignment.billingType)
        : assigned?.assignment?.billingType === billingFilter))
      && (!selectedProviderId || (assigned?.provider?.id ?? "unassigned") === selectedProviderId)
    );
  }), [funding?.paymentMethods, paymentFilter, reportedMethodFilter, billingFilter, funding?.assignments, providersById, selectedAccountKey, selectedBusinessManagerKey, selectedPlatform, selectedProviderId, spendRows]);
  const businessManagerGroups = useMemo(() => groupBusinessManagers(scopedSpendRows), [scopedSpendRows]);
  const providerSpendGroups = useMemo(() => groupMediaSpendByFundingProvider(
    scopedSpendRows,
    funding?.assignments ?? [],
    funding?.providers ?? []
  ), [funding?.assignments, funding?.providers, scopedSpendRows]);
  const visibleAccountGroups = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const groups = groupMediaSpendByAccount(scopedSpendRows);
    const filtered = normalizedSearch
      ? groups.filter((group) =>
          group.searchText.includes(normalizedSearch)
          || accountFunding(group).provider?.name.toLowerCase().includes(normalizedSearch)
        )
      : groups;
    return filtered.sort((left, right) =>
      compareTableValues(
        accountSortKey === "billingType" ? billingTypeLabel(left.rows) : accountSortKey === "paymentMethod" ? paymentLabel(left.rows) : accountSortKey === "provider"
          ? accountFunding(left).provider?.name
          : accountSpendSortValue(left, accountSortKey),
        accountSortKey === "billingType" ? billingTypeLabel(right.rows) : accountSortKey === "paymentMethod" ? paymentLabel(right.rows) : accountSortKey === "provider"
          ? accountFunding(right).provider?.name
          : accountSpendSortValue(right, accountSortKey),
        accountSortDirection
      )
      || left.key.localeCompare(right.key)
    );
  }, [accountSortDirection, accountSortKey, funding?.paymentMethods, dateRange.toDate, funding?.assignments, providersById, scopedSpendRows, search]);
  const visibleDailyRows = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const filtered = normalizedSearch
      ? scopedSpendRows.filter((row) => [
          row.accountId,
          row.accountName,
          row.agencyName,
          row.agencyId?.toString(),
          reportedPaymentMethodLabel(row.reportedPaymentMethod),
          row.businessManagerId,
          row.businessManagerName,
          row.date,
          row.platform,
          rowFunding(row).provider?.name,
          String(row.workspace)
        ].some((value) => value?.toLowerCase().includes(normalizedSearch)))
      : [...scopedSpendRows];
    return filtered.sort((left, right) =>
      compareTableValues(
        dailySortKey === "billingType" ? billingTypeLabel([left]) : dailySortKey === "paymentMethod" ? paymentLabel([left]) : dailySortKey === "provider" ? rowFunding(left).provider?.name : dailySpendSortValue(left, dailySortKey),
        dailySortKey === "billingType" ? billingTypeLabel([right]) : dailySortKey === "paymentMethod" ? paymentLabel([right]) : dailySortKey === "provider" ? rowFunding(right).provider?.name : dailySpendSortValue(right, dailySortKey),
        dailySortDirection
      ) || left.key.localeCompare(right.key)
    );
  }, [dailySortDirection, dailySortKey, funding?.paymentMethods, funding?.assignments, providersById, scopedSpendRows, search]);
  const visibleBusinessManagers = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const filtered = normalizedSearch
      ? businessManagerGroups.filter((group) =>
          group.searchText.includes(normalizedSearch)
          || businessManagerFunding(group).provider?.name.toLowerCase().includes(normalizedSearch)
        )
      : [...businessManagerGroups];
    return filtered.sort((left, right) =>
      compareTableValues(
        businessManagerSortKey === "billingType" ? billingTypeLabel(left.rows) : businessManagerSortKey === "provider"
          ? businessManagerFunding(left).provider?.name
          : businessManagerSortValue(left, businessManagerSortKey),
        businessManagerSortKey === "billingType" ? billingTypeLabel(right.rows) : businessManagerSortKey === "provider"
          ? businessManagerFunding(right).provider?.name
          : businessManagerSortValue(right, businessManagerSortKey),
        businessManagerSortDirection
      ) || left.key.localeCompare(right.key)
    );
  }, [businessManagerGroups, businessManagerSortDirection, businessManagerSortKey, funding?.assignments, providersById, search]);
  const visibleProviders = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const filtered = normalizedSearch
      ? providerSpendGroups.filter((group) => group.searchText.includes(normalizedSearch))
      : [...providerSpendGroups];
    return filtered.sort((left, right) =>
      compareTableValues(
        providerSpendSortValue(left, providerSortKey),
        providerSpendSortValue(right, providerSortKey),
        providerSortDirection
      ) || (left.provider?.name ?? "Unassigned provider").localeCompare(right.provider?.name ?? "Unassigned provider")
    );
  }, [providerSortDirection, providerSortKey, providerSpendGroups, search]);
  const showingAccountDetail = viewMode === "accounts" && Boolean(selectedAccountKey);
  const visibleSpendRows = useMemo(() => {
    if (viewMode === "providers") return visibleProviders.flatMap((group) => group.rows);
    if (viewMode === "businessManagers") return visibleBusinessManagers.flatMap((group) => group.rows);
    return showingAccountDetail ? visibleDailyRows : visibleAccountGroups.flatMap((group) => group.rows);
  }, [showingAccountDetail, viewMode, visibleAccountGroups, visibleBusinessManagers, visibleDailyRows, visibleProviders]);
  const visibleSummary = useMemo(() => summarizeMediaSpend(visibleSpendRows), [visibleSpendRows]);
  const activitySummary = useMemo(
    () => summarizeMediaSpend(visibleSpendRows.filter((row) => row.spend !== 0)),
    [visibleSpendRows]
  );
  const visibleRowCount = viewMode === "accounts"
    ? showingAccountDetail ? visibleDailyRows.length : visibleAccountGroups.length
    : viewMode === "businessManagers"
      ? visibleBusinessManagers.length
      : visibleProviders.length;
  const pageCount = Math.max(1, Math.ceil(visibleRowCount / mediaSpendPageSize));
  const pageAccountGroups = visibleAccountGroups.slice(page * mediaSpendPageSize, (page + 1) * mediaSpendPageSize);
  const pageDailyRows = visibleDailyRows.slice(page * mediaSpendPageSize, (page + 1) * mediaSpendPageSize);
  const pageBusinessManagers = visibleBusinessManagers.slice(page * mediaSpendPageSize, (page + 1) * mediaSpendPageSize);
  const pageProviders = visibleProviders.slice(page * mediaSpendPageSize, (page + 1) * mediaSpendPageSize);
  const selectableAccountGroups = pageAccountGroups;
  const selectableBusinessManagers = pageBusinessManagers.filter((group) => businessManagerFunding(group).childAssignments === 0);
  const pageSelectableKeys = viewMode === "accounts" && !showingAccountDetail
    ? selectableAccountGroups.map((group) => `ad_account:${mediaFundingAccountKey(group.platform, group.accountId)}`)
    : viewMode === "businessManagers"
      ? selectableBusinessManagers.map((group) => `business_manager:${mediaFundingBusinessManagerKey(group.platform, group.businessManagerId)}`)
      : [];
  const allPageSelected = pageSelectableKeys.length > 0 && pageSelectableKeys.every((key) => selectedTargets.has(key));
  const selectedAssignmentTargets = useMemo(() => {
    const targets = new Map<string, MediaFundingAssignmentTarget>();
    for (const group of visibleAccountGroups) {
      const key = `ad_account:${mediaFundingAccountKey(group.platform, group.accountId)}`;
      if (!selectedTargets.has(key)) continue;
      targets.set(key, {
        scope: "ad_account",
        platform: group.platform,
        businessManagerId: group.businessManagerId,
        ...(group.businessManagerName ? { businessManagerName: group.businessManagerName } : {}),
        accountId: group.accountId,
        ...(group.accountName ? { accountName: group.accountName } : {})
      });
    }
    for (const group of visibleBusinessManagers) {
      const key = `business_manager:${mediaFundingBusinessManagerKey(group.platform, group.businessManagerId)}`;
      if (!selectedTargets.has(key)) continue;
      targets.set(key, {
        scope: "business_manager",
        platform: group.platform,
        businessManagerId: group.businessManagerId,
        ...(group.businessManagerName ? { businessManagerName: group.businessManagerName } : {})
      });
    }
    return [...targets.values()];
  }, [selectedTargets, visibleAccountGroups, visibleBusinessManagers]);

  useEffect(() => {
    setPage(0);
  }, [
    accountSortDirection,
    reportedMethodFilter,
    paymentFilter,
    billingFilter,
    accountSortKey,
    businessManagerSortDirection,
    businessManagerSortKey,
    dailySortDirection,
    dailySortKey,
    dateRange.fromDate,
    dateRange.toDate,
    includeZeroSpend,
    providerSortDirection,
    providerSortKey,
    search,
    selectedAccountKey,
    selectedBusinessManagerKey,
    selectedPlatform,
    selectedProviderId,
    viewMode
  ]);

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  useEffect(() => {
    setSelectedTargets(new Set());
  }, [dateRange.fromDate, dateRange.toDate, selectedAccountKey, selectedBusinessManagerKey, selectedPlatform, selectedProviderId, viewMode]);

  function requestAccountSort(nextSortKey: AccountSpendSortKey): void {
    if (nextSortKey === accountSortKey) {
      setAccountSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setAccountSortKey(nextSortKey);
    setAccountSortDirection(nextSortKey === "spend" || nextSortKey === "days" ? "desc" : "asc");
  }

  function requestDailySort(nextSortKey: DailySpendSortKey): void {
    if (nextSortKey === dailySortKey) {
      setDailySortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setDailySortKey(nextSortKey);
    setDailySortDirection(nextSortKey === "date" || nextSortKey === "spend" ? "desc" : "asc");
  }

  function requestBusinessManagerSort(nextSortKey: BusinessManagerSortKey): void {
    if (nextSortKey === businessManagerSortKey) {
      setBusinessManagerSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setBusinessManagerSortKey(nextSortKey);
    setBusinessManagerSortDirection(nextSortKey === "businessManager" || nextSortKey === "platform" || nextSortKey === "workspace" ? "asc" : "desc");
  }

  function requestProviderSort(nextSortKey: ProviderSpendSortKey): void {
    if (nextSortKey === providerSortKey) {
      setProviderSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setProviderSortKey(nextSortKey);
    setProviderSortDirection(nextSortKey === "provider" || nextSortKey === "platforms" || nextSortKey === "workspaces" ? "asc" : "desc");
  }

  function changeViewMode(nextViewMode: MediaSpendViewMode): void {
    setViewMode(nextViewMode);
    setSelectedAccountKey("");
  }

  function openBusinessManager(group: BusinessManagerSpendGroup): void {
    setSearch("");
    setSelectedAccountKey("");
    setSelectedBusinessManagerKey(group.key);
    setViewMode("accounts");
  }

  function openProvider(group: MediaFundingProviderSpendGroup): void {
    setSearch("");
    setSelectedAccountKey("");
    setSelectedProviderId(group.key);
    setViewMode("accounts");
  }

  function openAccount(group: MediaSpendAccountGroup): void {
    setSearch("");
    setSelectedAccountKey(group.key);
  }

  function toggleTarget(targetKey: string, checked: boolean): void {
    setSelectedTargets((current) => {
      const next = new Set(current);
      if (checked) next.add(targetKey);
      else next.delete(targetKey);
      return next;
    });
  }

  function togglePageSelection(checked: boolean): void {
    setSelectedTargets((current) => {
      const next = new Set(current);
      for (const key of pageSelectableKeys) {
        if (checked) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  function exportTable(): void {
    let headers: string[];
    let rows: (string | number | undefined)[][];
    if (viewMode === "providers") {
      headers = ["Provider", "Platforms", "Workspaces", "BMs", "Ad accounts", "Reported days", "Spend", "Currency"];
      rows = visibleProviders.map((group) => [group.provider?.name ?? "Unassigned provider", group.platforms.join(", "), group.workspaces.join(", "), group.businessManagerCount, group.accountCount, group.dayCount, group.spend.toFixed(2), group.currency]);
    } else if (viewMode === "businessManagers") {
      headers = ["Business manager", "BM ID", "Platform", "Workspaces", "Ad accounts", "Account provider", "Billing type", "Spend", "Currency"];
      rows = visibleBusinessManagers.map((group) => {
        const state = businessManagerFunding(group);
        return [group.businessManagerName, group.businessManagerId, group.platform, group.workspaces.join(", "), group.accountCount, state.provider?.name ?? (state.childAssignments ? `${state.childAssignments} account assignments` : "Unassigned"), billingTypeLabel(group.rows), group.spend.toFixed(2), group.currency];
      });
    } else if (showingAccountDetail) {
      headers = ["Date", "Platform", "Workspace", "Business manager", "BM ID", "Ad account", "Account ID", "Agency", "Agency ID", "LemonMax method", "Account provider", "Billing type", "Payment method", "Spend", "Currency"];
      rows = visibleDailyRows.map((row) => [row.date, row.platform, row.workspace, row.businessManagerName, row.businessManagerId, row.accountName, row.accountId, row.agencyName, row.agencyId, reportedPaymentMethodLabel(row.reportedPaymentMethod), rowFunding(row).provider?.name ?? "Unassigned", billingTypeLabel([row]), paymentLabel([row]), row.spend.toFixed(2), row.currency]);
    } else {
      headers = ["Platform", "Workspaces", "Business manager", "BM ID", "Ad account", "Account ID", "Agency", "Agency ID", "LemonMax method", "Account provider", "Billing type", "Payment method", "Reported days", "Spend", "Currency"];
      rows = visibleAccountGroups.map((group) => [group.platform, group.workspaces.join(", "), group.businessManagerName, group.businessManagerId, group.accountName, group.accountId, group.agencyName, group.agencyId, group.reportedPaymentMethodLabel, accountFunding(group).provider?.name ?? "Unassigned", billingTypeLabel(group.rows), paymentLabel(group.rows), group.dayCount, group.spend.toFixed(2), group.currency]);
    }
    const csv = [headers, ...rows].map((row) => row.map((value) => {
      const text = String(value ?? "");
      const safe = /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `media-spend-${showingAccountDetail ? "daily" : viewMode}-${dateRange.fromDate}-to-${dateRange.toDate}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function syncSelectedPeriod(): Promise<void> {
    if (!data || isSyncing || isLoading) return;
    const { fromDate, toDate, disabledReason } = mediaSpendReimportAvailability(data, Date.now());
    if (disabledReason) return;
    setIsSyncing(true);
    setError(null);
    try {
      const response = await fetch(`${apiBase}/media-spend/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromDate, toDate })
      });
      if (!response.ok) throw new Error(await apiErrorMessage(response, "LemonMax import did not complete"));
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "LemonMax import did not complete");
    } finally {
      try {
        await loadData();
      } catch (loadError) {
        setError((current) => current ?? (loadError instanceof Error ? loadError.message : "Saved spend could not be loaded"));
      }
      setIsSyncing(false);
    }
  }

  const sync = data?.sync;
  const selectedPeriodCovered = data ? mediaSpendPeriodStatus(data).complete : false;
  const hasSavedDays = data !== null && data.summary.days > 0;

  const mediaResultLabel = viewMode === "accounts"
    ? showingAccountDetail
      ? `${visibleDailyRows.length.toLocaleString()} daily rows shown for ${selectedAccount?.accountName ?? selectedAccount?.accountId ?? "the selected ad account"}`
      : `${visibleAccountGroups.length.toLocaleString()} ad accounts shown`
    : viewMode === "businessManagers"
      ? `${visibleBusinessManagers.length.toLocaleString()} business managers shown`
      : `${visibleProviders.length.toLocaleString()} providers shown`;

  return (
    <section className="media-spend-page">
      <header className="media-spend-page-header">
        <div>
          <div className="media-spend-eyebrow">
            <span>Analytics</span>
            <Badge variant="outline">Provisional</Badge>
            <Badge variant="outline">Saved data</Badge>
          </div>
          <div className="media-spend-title-row">
            <h2>Actual media spend</h2>
            <InfoPopover label="actual media spend">
              <span>Daily ad delivery reported by LemonMax. It is intentionally excluded from official cash spend, management reporting, profit, and cash-flow calculations.</span>
              <span>Funding-provider assignments feed the separate Provider balances ledger without changing official accounting.</span>
            </InfoPopover>
          </div>
          <MediaSpendSyncSummary data={data} isLoading={isLoading} />
        </div>
        <div className="media-spend-header-actions">
          {teamPicker}
          <CalendarPeriodPicker
            ariaLabel="Choose media spend period"
            dateRange={dateRange}
            disabled={isLoading || isSyncing}
            isLoading={isLoading}
            onApply={(nextRange) => {
              try {
                validateMediaSpendDateRange(nextRange.fromDate, nextRange.toDate);
                setError(null);
                setDateRange(nextRange);
              } catch (rangeError) {
                setError(rangeError instanceof Error ? rangeError.message : "Media spend date range is invalid");
              }
            }}
            onSelectPreset={(value) => setDateRange(mediaSpendPreset(value))}
            presetAriaLabel="Media spend period preset"
            presetOptions={[
              { value: "yesterday", label: "Yesterday" },
              { value:"lastWeek",label:"Last week · Mon–Sun" },{ value: "last7", label: "Last 7 days" },
              { value: "last30", label: "Last 30 days" },
              { value: "monthToDate", label: "Month to date" }
            ]}
            triggerLabel={calendarDateRangeLabel(dateRange)}
          />
        </div>
      </header>

      {error && (
        <div className="income-callout warning media-spend-alert" role="alert">
          <CircleAlert size={17} />
          <span>{error}</span>
        </div>
      )}

      <div className="media-spend-summary" aria-label="Media spend summary">
        <article className="media-spend-summary-card total">
          <span className="media-spend-summary-icon"><BadgeDollarSign size={17} /></span>
          <div><span>Reported spend</span><strong>{hasSavedDays ? money(visibleSummary.totalSpend, data.currency) : "—"}</strong></div>
        </article>
        <article className="media-spend-summary-card">
          <span className="media-spend-summary-icon"><WalletCards size={17} /></span>
          <div><span>Active accounts</span><strong>{hasSavedDays ? activitySummary.accounts.toLocaleString() : "—"}</strong></div>
        </article>
        <article className="media-spend-summary-card">
          <span className="media-spend-summary-icon"><BriefcaseBusiness size={17} /></span>
          <div><span>Active BMs</span><strong>{hasSavedDays ? activitySummary.businessManagers.toLocaleString() : "—"}</strong></div>
        </article>
        <article className="media-spend-summary-card">
          <span className="media-spend-summary-icon"><Rows3 size={17} /></span>
          <div><span>Reported days</span><strong>{data ? visibleSummary.days : "—"}</strong></div>
        </article>
      </div>

      <section className="panel media-spend-panel">
        <div className="media-spend-toolbar">
          <div className="media-spend-status-and-views">
            {data&&Date.parse(dateRange.toDate)-Date.parse(dateRange.fromDate)===518400000&&<div className="coverage-days" aria-label="Daily spend coverage">{Array.from({length:7},(_,i)=>advance(dateRange.fromDate,i)).map(day=><span key={day} title={day} className={data.missingDates.includes(day)?"waiting":""}>{day.slice(5)} {data.missingDates.includes(day)?"Pending":"✓"}</span>)}</div>}
        <MediaSpendDataStatus data={data} isLoading={isLoading} isSyncing={isSyncing} onReimport={() => void syncSelectedPeriod()} />
            <div className="segmented-control bank-activity-view-toggle media-spend-view-toggle" aria-label="Media spend view">
              <button
                aria-label="Ad accounts"
                aria-pressed={viewMode === "accounts"}
                className={viewMode === "accounts" ? "active" : ""}
                onClick={() => changeViewMode("accounts")}
                title="Ad accounts"
                type="button"
              >
                <List aria-hidden="true" size={14} />
                <span>Ad accounts</span>
              </button>
              <button
                aria-label="Business manager view"
                aria-pressed={viewMode === "businessManagers"}
                className={viewMode === "businessManagers" ? "active" : ""}
                onClick={() => changeViewMode("businessManagers")}
                title="Business manager view"
                type="button"
              >
                <Layers3 aria-hidden="true" size={14} />
                <span>BM view</span>
              </button>
              <button
                aria-label="Provider view"
                aria-pressed={viewMode === "providers"}
                className={viewMode === "providers" ? "active" : ""}
                onClick={() => changeViewMode("providers")}
                title="Provider view"
                type="button"
              >
                <HandCoins aria-hidden="true" size={14} />
                <span>Provider view</span>
              </button>
            </div>
          </div>
          <div className="media-spend-toolbar-controls">
            <ToolbarSearchField
              ariaLabel="Search media spend"
              onChange={setSearch}
              placeholder={viewMode === "accounts"
                ? showingAccountDetail ? "Search daily rows" : "Search BM, account, platform"
                : viewMode === "businessManagers"
                  ? "Search BM or ad account"
                  : "Search provider, account, BM"}
              value={search}
            />
            <FilterPopover activeCount={Number(canIncludeZeroSpend && includeZeroSpend) + Number(Boolean(selectedAccountKey)) + Number(Boolean(selectedPlatform)) + Number(Boolean(selectedProviderId)) + Number(Boolean(selectedBusinessManagerKey)) + Number(Boolean(paymentFilter)) + Number(Boolean(billingFilter)) + Number(Boolean(reportedMethodFilter))} title="Filter media spend">
              {canIncludeZeroSpend && (
                <Button
                  aria-pressed={includeZeroSpend}
                  className="secondary-button media-spend-zero-toggle"
                  onClick={() => setZeroSpendVisibility(includeZeroSpend ? "hide" : "include")}
                  type="button"
                >
                  {includeZeroSpend ? "Hide $0" : "Include $0"}
                </Button>
              )}
              <FilterFieldGroup title="Accounts">
                <label>Platform
                  <NativeSelect aria-label="Filter media spend by platform" value={selectedPlatform} onValueChange={setSelectedPlatform}>
                    <NativeSelectOption value="">All platforms</NativeSelectOption>
                    {platformOptions.map((platform) => <NativeSelectOption key={platform} value={platform}>{platform}</NativeSelectOption>)}
                  </NativeSelect>
                </label>
                <label>Provider
                  <NativeSelect aria-label="Filter media spend by provider" searchable value={selectedProviderId} onValueChange={setSelectedProviderId}>
                    <NativeSelectOption value="">All providers</NativeSelectOption>
                    <NativeSelectOption value="unassigned">Unassigned provider</NativeSelectOption>
                    {[...(funding?.providers ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map((provider) => <NativeSelectOption key={provider.id} value={provider.id}>{provider.name}</NativeSelectOption>)}
                  </NativeSelect>
                </label>
                <label>Business manager
                  <NativeSelect aria-label="Filter media spend by business manager" searchable value={selectedBusinessManagerKey} onValueChange={setSelectedBusinessManagerKey}>
                    <NativeSelectOption value="">All business managers</NativeSelectOption>
                    {[...allBusinessManagerGroups].sort((a, b) => (a.businessManagerName ?? a.businessManagerId).localeCompare(b.businessManagerName ?? b.businessManagerId)).map((group) => <NativeSelectOption key={group.key} value={group.key}>{group.businessManagerName ?? group.businessManagerId} · {group.businessManagerId}</NativeSelectOption>)}
                  </NativeSelect>
                </label>
                <label>LemonMax method
                  <NativeSelect aria-label="Filter by LemonMax method" value={reportedMethodFilter} onValueChange={setReportedMethodFilter}>
                    <NativeSelectOption value="">All reported methods</NativeSelectOption>
                    {reportedMethodOptions.map((method) => <NativeSelectOption key={method} value={method}>{method}</NativeSelectOption>)}
                  </NativeSelect>
                </label>
                <label>Billing type
                  <NativeSelect aria-label="Filter media spend by billing type" value={billingFilter} onValueChange={(value) => setBillingFilter(value as typeof billingFilter)}>
                    <NativeSelectOption value="">All billing types</NativeSelectOption>
                    <NativeSelectOption value="needs_choice">Needs billing choice</NativeSelectOption>
                    <NativeSelectOption value="card">Card</NativeSelectOption>
                    <NativeSelectOption value="credit_line">Credit line</NativeSelectOption>
                  </NativeSelect>
                </label>
                <label>Payment method
                  <NativeSelect aria-label="Filter media spend by payment method" value={paymentFilter} onValueChange={(value) => setPaymentFilter(value as MediaPaymentMethod | "")}>
                    <NativeSelectOption value="">All payment methods</NativeSelectOption>
                    {mediaPaymentMethods.map((method) => <NativeSelectOption key={method} value={method}>{mediaPaymentMethodLabels[method]}</NativeSelectOption>)}
                  </NativeSelect>
                </label>
              </FilterFieldGroup>
              <ActiveFilterBar
                filters={[
                  ...(selectedPlatform ? [{ key: "platform", label: `Platform: ${selectedPlatform}`, onRemove: () => setSelectedPlatform("") }] : []),
                  ...(reportedMethodFilter ? [{ key: "reportedPaymentMethod", label: `LemonMax: ${reportedMethodFilter}`, onRemove: () => setReportedMethodFilter("") }] : []),
                  ...(billingFilter ? [{ key: "billingType", label: `Billing: ${billingFilter === "needs_choice" ? "Needs billing choice" : mediaFundingBillingTypeLabels[billingFilter]}`, onRemove: () => setBillingFilter("") }] : []),
                  ...(paymentFilter ? [{ key: "paymentMethod", label: `Payment: ${mediaPaymentMethodLabels[paymentFilter]}`, onRemove: () => setPaymentFilter("") }] : []),            ...(selectedAccountKey ? [{
                    key: "account",
                    label: `Ad account: ${selectedAccount?.accountName ?? selectedAccount?.accountId ?? "Selected"}`,
                    onRemove: () => setSelectedAccountKey("")
                  }] : []),
                  ...(selectedBusinessManagerKey ? [{
                    key: "businessManager",
                    label: `BM: ${selectedBusinessManager?.businessManagerName ?? selectedBusinessManager?.businessManagerId ?? "Selected"}`,
                    onRemove: () => setSelectedBusinessManagerKey("")
                  }] : []),
                  ...(selectedProviderId ? [{
                    key: "provider",
                    label: `Provider: ${selectedProvider?.name ?? (selectedProviderId === "unassigned" ? "Unassigned provider" : "Selected")}`,
                    onRemove: () => setSelectedProviderId("")
                  }] : [])
                ]}
                onClearAll={() => {
                  setSelectedPlatform("");
                  setPaymentFilter("");
                  setReportedMethodFilter("");
                  setBillingFilter("");
                  setSelectedAccountKey("");
                  setSelectedBusinessManagerKey("");
                  setSelectedProviderId("");
                }}
              />
            </FilterPopover>
            <Button className="icon-button" aria-label="Export media spend CSV" title={`Export all ${visibleRowCount} filtered rows`} disabled={isLoading || visibleRowCount === 0} onClick={exportTable} type="button"><Download size={15} /></Button>
            {selectedAssignmentTargets.length > 0 && (
              <ResponsiveToolbarGroup label="Selected media spend actions" activeCount={selectedAssignmentTargets.length} compactBelow={1780}>
                <span><strong>{selectedAssignmentTargets.length.toLocaleString()}</strong> {viewMode === "accounts" ? "ad accounts" : "business managers"} selected</span>
                {viewMode === "accounts" && <Button className="secondary-button" onClick={() => setPaymentDialogOpen(true)} type="button">Set payment method</Button>}
                <Button className="secondary-button" onClick={() => setSelectedTargets(new Set())} type="button">Clear</Button>
                {(funding?.providers.length ?? 0) > 0 ? (
                  <Button className="primary-button" disabled={selectedAssignmentTargets.some((target) => target.scope === "ad_account" && funding?.assignments.some((a) => a.scope === "business_manager" && a.platform === target.platform && a.businessManagerId === target.businessManagerId && mediaFundingAssignmentIsActive(a, dateRange.toDate)))} onClick={() => setAssignmentDialogOpen(true)} type="button"><Link2 size={15} /> Assign provider</Button>
                ) : onOpenProviderBalances ? (
                  <Button className="primary-button" onClick={onOpenProviderBalances} type="button"><Link2 size={15} /> Add a provider first</Button>
                ) : <span role="status">Ask an administrator to add a provider first.</span>}
              </ResponsiveToolbarGroup>
            )}
          </div>
        </div>

        <span className="screen-reader-only" role="status">{mediaResultLabel}</span>

        {isLoading && !data ? (
          <div className="media-spend-loading"><Loader2 className="spin" size={22} /><span>Loading media spend</span></div>
        ) : !data && error ? (
          <div className="empty-state"><CircleAlert size={22} /><strong>Saved media spend could not be loaded</strong></div>
        ) : visibleRowCount === 0 ? (
          <div className="empty-state">
            <Database size={22} />
            <strong>{search
                ? `No matching ${showingAccountDetail ? "daily rows" : viewMode === "accounts" ? "ad accounts" : viewMode === "businessManagers" ? "business managers" : "providers"}`
              : showingAccountDetail
                ? "No daily spend for this ad account in the selected period"
              : selectedBusinessManagerKey
                ? "No ad accounts match this business manager"
              : selectedProviderId
                ? "No ad accounts match this provider"
              : viewMode === "providers" && (data?.rows.length ?? 0) > 0
                ? "No provider-assigned media spend in this period"
                : sync?.coveredFrom && sync.coveredThrough && !selectedPeriodCovered
                  ? "No stored LemonMax history for this period"
                  : "No media spend in this period"}</strong>
          </div>
        ) : viewMode === "accounts" && showingAccountDetail ? (
          <div className="table-wrap media-spend-table-wrap">
            <table className="data-table dense media-spend-table media-spend-daily-table">
              <thead>
                <tr>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="date">Date</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="platform">Platform</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="workspace">Workspace</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="businessManager">Business manager</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} description="Reported by LemonMax for this account and date. A dash means no agency was supplied. Funding assignments are managed separately." direction={dailySortDirection} onSort={requestDailySort} sortKey="agency">Agency</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} description="Payment method reported by LemonMax for this account-day." direction={dailySortDirection} onSort={requestDailySort} sortKey="reportedPaymentMethod">LemonMax method</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="provider">Account provider</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="billingType">Billing type</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} direction={dailySortDirection} onSort={requestDailySort} sortKey="paymentMethod">Payment method</SortableTableHead>
                  <SortableTableHead activeSortKey={dailySortKey} className="amount" direction={dailySortDirection} onSort={requestDailySort} sortKey="spend">Daily spend</SortableTableHead>
                </tr>
              </thead>
              <tbody>
                {pageDailyRows.map((row) => {
                  const fundingState = rowFunding(row);
                  const inherited = fundingState.assignment?.scope === "business_manager";
                  return (
                    <tr className={fundingState.provider ? "media-funding-assigned-row" : ""} key={row.key}>
                      <td>{dateLabel(row.date)}</td>
                      <td><span className="source-pill media-spend-platform">{row.platform}</span></td>
                      <td>{row.workspace}</td>
                      <td><strong>{row.businessManagerName ?? "—"}</strong><small>{row.businessManagerId}</small></td>
                      <td>{row.agencyName ?? "—"}</td>
                      <td>{reportedPaymentMethodLabel(row.reportedPaymentMethod)}</td>
                      <td>{fundingState.provider ? <span className="media-funding-provider-cell"><FundingProviderBadge provider={fundingState.provider} />{inherited && <small>via BM</small>}</span> : <span className="media-funding-unassigned">Unassigned</span>}</td>
                      <td>{billingTypeLabel([row])}</td>
                      <td>{paymentCell([row])}</td>
                      <td className="amount media-spend-amount">{money(row.spend, row.currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : viewMode === "accounts" ? (
          <div className="table-wrap media-spend-table-wrap">
            <table className="data-table dense media-spend-table media-spend-account-table">
              <thead>
                <tr>
                  <th className="media-funding-select-cell"><Checkbox aria-label="Select visible ad accounts" checked={allPageSelected} disabled={pageSelectableKeys.length === 0} onCheckedChange={(checked) => togglePageSelection(checked === true)} /></th>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="platform">Platform</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="workspace">Workspaces</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="businessManager">Business manager</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="account">Ad account</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} description="Reported by LemonMax for the account's latest date in this period. A dash means no agency was supplied. Funding assignments are managed separately." direction={accountSortDirection} onSort={requestAccountSort} sortKey="agency">Agency</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} description="Payment method reported by LemonMax for this account. Open the daily rows to see changes across the selected period." direction={accountSortDirection} onSort={requestAccountSort} sortKey="reportedPaymentMethod">LemonMax method</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="provider">Account provider</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="billingType">Billing type</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} direction={accountSortDirection} onSort={requestAccountSort} sortKey="paymentMethod">Payment method</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} className="amount" direction={accountSortDirection} onSort={requestAccountSort} sortKey="days">Reported days</SortableTableHead>
                  <SortableTableHead activeSortKey={accountSortKey} className="amount" direction={accountSortDirection} onSort={requestAccountSort} sortKey="spend">Spend</SortableTableHead>
                </tr>
              </thead>
              <tbody>
                {pageAccountGroups.map((group) => {
                  const fundingState = accountFunding(group);
                  const targetKey = `ad_account:${mediaFundingAccountKey(group.platform, group.accountId)}`;
                  const inherited = fundingState.assignment?.scope === "business_manager";
                  return (
                  <tr
                    className={`media-spend-account-row${fundingState.provider ? " media-funding-assigned-row" : ""}`}
                    key={group.key}
                    onClick={() => openAccount(group)}
                    title="View daily spend"
                  >
                    <td className="media-funding-select-cell" onClick={(event) => event.stopPropagation()} title={inherited ? "Assigned through the business manager" : undefined}><Checkbox aria-label={`Select ${group.accountName ?? group.accountId}`} checked={selectedTargets.has(targetKey)} onCheckedChange={(checked) => toggleTarget(targetKey, checked === true)} /></td>
                    <td><span className="source-pill media-spend-platform">{group.platform}</span></td>
                    <td>{group.workspaces.join(", ")}</td>
                    <td><strong>{group.businessManagerName ?? "—"}</strong><small>{group.businessManagerId}</small></td>
                    <td className="counterparty-cell">
                      <button className="bank-group-drilldown" onClick={(event) => { event.stopPropagation(); openAccount(group); }} type="button">
                        <span><strong>{group.accountName ?? "—"}</strong><small>{group.accountId}</small></span>
                        <ChevronRight aria-hidden="true" size={15} />
                      </button>
                    </td>
                    <td>{group.agencyName ?? "—"}</td>
                    <td>{group.reportedPaymentMethodLabel}</td>
                    <td>{fundingState.provider ? <span className="media-funding-provider-cell"><FundingProviderBadge provider={fundingState.provider} />{inherited && <small>via BM</small>}</span> : <span className="media-funding-unassigned">Unassigned</span>}</td>
                    <td>{billingTypeLabel(group.rows)}</td>
                    <td>{paymentCell(group.rows)}</td>
                    <td className="amount">{group.dayCount.toLocaleString()}</td>
                    <td className="amount media-spend-amount">{money(group.spend, group.currency)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : viewMode === "businessManagers" ? (
          <div className="table-wrap media-spend-table-wrap">
            <table className="data-table dense media-spend-business-manager-table">
              <thead>
                <tr>
                  <th className="media-funding-select-cell"><Checkbox aria-label="Select visible business managers" checked={allPageSelected} disabled={pageSelectableKeys.length === 0} onCheckedChange={(checked) => togglePageSelection(checked === true)} /></th>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="businessManager">Business manager</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="platform">Platform</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="workspace">Workspace</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="accounts">Ad accounts</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="provider">Account provider</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="billingType">Billing type</SortableTableHead>
                  <SortableTableHead activeSortKey={businessManagerSortKey} className="amount" direction={businessManagerSortDirection} onSort={requestBusinessManagerSort} sortKey="spend">Spend</SortableTableHead>
                </tr>
              </thead>
              <tbody>
                {pageBusinessManagers.map((group) => {
                  const fundingState = businessManagerFunding(group);
                  const targetKey = `business_manager:${mediaFundingBusinessManagerKey(group.platform, group.businessManagerId)}`;
                  const hasChildren = fundingState.childAssignments > 0;
                  return (
                  <tr className={fundingState.provider || hasChildren ? "media-funding-assigned-row" : ""} key={group.key}>
                    <td className="media-funding-select-cell" title={hasChildren ? "Remove account-level assignments before assigning this whole BM" : undefined}><Checkbox aria-label={`Select ${group.businessManagerName ?? group.businessManagerId}`} checked={selectedTargets.has(targetKey)} disabled={hasChildren} onCheckedChange={(checked) => toggleTarget(targetKey, checked === true)} /></td>
                    <td className="counterparty-cell">
                      <button className="bank-group-drilldown" onClick={() => openBusinessManager(group)} type="button">
                        <span><strong>{group.businessManagerName ?? "—"}</strong><small>{group.businessManagerId}</small></span>
                        <ChevronRight aria-hidden="true" size={15} />
                      </button>
                    </td>
                    <td><span className="source-pill media-spend-platform">{group.platform}</span></td>
                    <td>{group.workspaces.join(", ")}</td>
                    <td>{group.accountCount.toLocaleString()}</td>
                    <td>{fundingState.provider ? <FundingProviderBadge provider={fundingState.provider} /> : hasChildren ? <span className="source-pill warning">{fundingState.childAssignments} account assignment{fundingState.childAssignments === 1 ? "" : "s"}</span> : <span className="media-funding-unassigned">Unassigned</span>}</td>
                    <td>{billingTypeLabel(group.rows)}</td>
                    <td className="amount media-spend-amount">{money(group.spend, group.currency)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-wrap media-spend-table-wrap">
            <table className="data-table dense media-spend-provider-table">
              <thead>
                <tr>
                  <SortableTableHead activeSortKey={providerSortKey} direction={providerSortDirection} onSort={requestProviderSort} sortKey="provider">Provider</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} direction={providerSortDirection} onSort={requestProviderSort} sortKey="platforms">Platforms</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} direction={providerSortDirection} onSort={requestProviderSort} sortKey="workspaces">Workspaces</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} className="amount" direction={providerSortDirection} onSort={requestProviderSort} sortKey="businessManagers">BMs</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} className="amount" direction={providerSortDirection} onSort={requestProviderSort} sortKey="accounts">Ad accounts</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} className="amount" direction={providerSortDirection} onSort={requestProviderSort} sortKey="days">Reported days</SortableTableHead>
                  <SortableTableHead activeSortKey={providerSortKey} className="amount" direction={providerSortDirection} onSort={requestProviderSort} sortKey="spend">Spend</SortableTableHead>
                </tr>
              </thead>
              <tbody>
                {pageProviders.map((group) => (
                  <tr key={group.key}>
                    <td className="counterparty-cell">
                      <button className="bank-group-drilldown" onClick={() => openProvider(group)} type="button">
                        <span>{group.provider ? <FundingProviderBadge provider={group.provider} /> : <strong>Unassigned provider</strong>}<small>View ad accounts</small></span>
                        <ChevronRight aria-hidden="true" size={15} />
                      </button>
                    </td>
                    <td>{group.platforms.map((platform) => <span className="source-pill media-spend-platform" key={platform}>{platform}</span>)}</td>
                    <td>{group.workspaces.join(", ")}</td>
                    <td className="amount">{group.businessManagerCount.toLocaleString()}</td>
                    <td className="amount">{group.accountCount.toLocaleString()}</td>
                    <td className="amount">{group.dayCount.toLocaleString()}</td>
                    <td className="amount media-spend-amount">{money(group.spend, group.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer className="media-spend-table-footer">
          <span>{viewMode === "accounts"
            ? showingAccountDetail
              ? `${visibleDailyRows.length.toLocaleString()} daily rows · ${new Set(visibleDailyRows.map((row) => row.date)).size.toLocaleString()} reported days · ${money(visibleDailyRows.reduce((total, row) => total + row.spend, 0), data?.currency ?? "USD")}`
              : `${visibleAccountGroups.length.toLocaleString()} shown · ${activitySummary.accounts.toLocaleString()} active · ${(data?.summary.accounts ?? 0).toLocaleString()} total ad accounts`
            : viewMode === "businessManagers"
              ? `${visibleBusinessManagers.length.toLocaleString()} shown · ${activitySummary.businessManagers.toLocaleString()} active · ${(data?.summary.businessManagers ?? 0).toLocaleString()} total BMs`
              : `${visibleProviders.length.toLocaleString()} shown · ${providerSpendGroups.length.toLocaleString()} groups · ${providerSpendGroups.reduce((total, group) => total + group.rows.length, 0).toLocaleString()} account-day rows · ${money(visibleProviders.reduce((total, group) => total + group.spend, 0), data?.currency ?? "USD")} shown / ${money(providerSpendGroups.reduce((total, group) => total + group.spend, 0), data?.currency ?? "USD")} total`} · {visibleSummary.platforms} platform{visibleSummary.platforms === 1 ? "" : "s"}</span>
          <div className="media-spend-pagination">
            <span>Page {page + 1} of {pageCount}</span>
            <Button className="icon-button" aria-label="Previous media spend page" disabled={page === 0} onClick={() => setPage((current) => current - 1)} type="button">
              <ChevronLeft size={15} />
            </Button>
            <Button className="icon-button" aria-label="Next media spend page" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">
              <ChevronRight size={15} />
            </Button>
          </div>
        </footer>
      </section>
      {paymentDialogOpen && <MediaPaymentMethodDialog apiBase={apiBase} effectiveFrom={dateRange.fromDate} targets={selectedAssignmentTargets.filter((target) => target.scope === "ad_account")} onClose={() => setPaymentDialogOpen(false)} onSaved={async () => { setPaymentDialogOpen(false); setSelectedTargets(new Set()); await loadData(); }} />}
      {assignmentDialogOpen && funding && (
        <MediaFundingAssignmentDialog
          apiBase={apiBase}
          effectiveFrom={mediaFundingDefaultEffectiveFrom}
          providers={funding.providers}
          assignments={funding.assignments}
          targets={selectedAssignmentTargets}
          onClose={() => setAssignmentDialogOpen(false)}
          onOpenProviderBalances={onOpenProviderBalances}
          onSaved={async () => {
            setAssignmentDialogOpen(false);
            setSelectedTargets(new Set());
            await loadData();
          }}
        />
      )}
    </section>
  );
}

function MediaFundingAssignmentDialog({
  apiBase,
  effectiveFrom: initialEffectiveFrom,
  providers,
  assignments,
  targets,
  onClose,
  onOpenProviderBalances,
  onSaved
}: {
  apiBase: string;
  effectiveFrom: string;
  providers: MediaSpendProvider[];
  assignments: MediaFundingAssignment[];
  targets: MediaFundingAssignmentTarget[];
  onClose: () => void;
  onOpenProviderBalances?: () => void;
  onSaved: () => Promise<void>;
}) {
  const [providerId, setProviderId] = useState(() => {
    const currentProviders = new Set(targets.map((target) => assignments.find((assignment) =>
      assignment.targetKey === mediaFundingTargetKey(target) && mediaFundingAssignmentIsActive(assignment, initialEffectiveFrom)
    )?.providerId));
    const [currentProvider] = currentProviders;
    return currentProviders.size === 1 && currentProvider ? currentProvider : providers[0]?.id ?? "";
  });
  const [effectiveFrom, setEffectiveFrom] = useState(initialEffectiveFrom);
  const [billingTypes, setBillingTypes] = useState<Record<string, MediaFundingBillingType | "">>({});
  const [sortKey, setSortKey] = useUrlState<"target" | "billingType">("mediaAssignmentSort", "target", { allowedValues: ["target", "billingType"] });
  const [sortDirection, setSortDirection] = useUrlState<TableSortDirection>("mediaAssignmentDirection", "asc", { allowedValues: ["asc", "desc"] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const targetType = targets[0]?.scope === "business_manager" ? "business managers" : "ad accounts";
  const selections = targets.map((target) => {
    const key = mediaFundingTargetKey(target);
    const existing = assignments.find((assignment) => assignment.targetKey === key && mediaFundingAssignmentIsActive(assignment, effectiveFrom));
    return { target, key, billingType: billingTypes[key] ?? existing?.billingType ?? "" };
  });
  const missingTypes = selections.filter((item) => !item.billingType).length;
  const cardCount = selections.filter((item) => item.billingType === "card").length;
  const creditLineCount = selections.filter((item) => item.billingType === "credit_line").length;
  const targetLabel = (target: MediaFundingAssignmentTarget) => target.scope === "ad_account"
    ? target.accountName ?? target.accountId ?? "Ad account"
    : target.businessManagerName ?? target.businessManagerId;
  const sortedSelections = [...selections].sort((left, right) => compareTableValues(
    sortKey === "billingType" ? left.billingType && mediaFundingBillingTypeLabels[left.billingType] : targetLabel(left.target),
    sortKey === "billingType" ? right.billingType && mediaFundingBillingTypeLabels[right.billingType] : targetLabel(right.target),
    sortDirection
  ) || left.key.localeCompare(right.key));

  function requestSort(key: "target" | "billingType") {
    setSortDirection(sortKey === key && sortDirection === "asc" ? "desc" : "asc");
    setSortKey(key);
  }

  function applyBillingType(type: MediaFundingBillingType) {
    setBillingTypes(Object.fromEntries(selections.map(({ key }) => [key, type])));
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!providerId || targets.length === 0 || !effectiveFrom || missingTypes > 0) return;
    setSubmitting(true);
    setError(null);
    const payload: AssignMediaFundingTargetsPayload = {
      providerId,
      effectiveFrom,
      targets: selections.map(({ target, billingType }) => ({ ...target, billingType: billingType as MediaFundingBillingType }))
    };
    try {
      const response = await fetch(`${apiBase}/media-funding/assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error(await apiErrorMessage(response, "Funding assignment failed"));
      await onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Funding assignment failed");
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <form className="modal media-funding-modal media-funding-assignment-modal" role="dialog" aria-modal="true" aria-labelledby="media-funding-assignment-title" onSubmit={(event) => void submit(event)}>
        <div className="modal-header">
          <div><p className="eyebrow">Media spend</p><h2 id="media-funding-assignment-title">Assign account provider</h2></div>
          <Button aria-label="Close" className="icon-button" disabled={submitting} onClick={onClose} type="button"><X size={18} /></Button>
        </div>
        {error && <div className="inline-error">{error}</div>}
        <div className="media-funding-assignment-summary"><strong>{targets.length.toLocaleString()}</strong><span>{targetType} selected</span></div>
        {providers.length === 0 ? (
          <div className="empty-state compact"><strong>{onOpenProviderBalances ? "Add a funding provider before assigning inventory" : "Ask an administrator to add a provider first."}</strong>{onOpenProviderBalances && <Button className="primary-button" onClick={onOpenProviderBalances} type="button">Open provider balances</Button>}</div>
        ) : (
          <>
            <label>Account provider<NativeSelect searchable disabled={submitting} value={providerId} onValueChange={setProviderId}>{providers.map((provider) => <NativeSelectOption key={provider.id} value={provider.id}>{provider.name}</NativeSelectOption>)}</NativeSelect></label>
            <label>Effective from<Input type="date" disabled={submitting} value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} required /></label>
            <div className="media-funding-billing-toolbar">
              <span>Billing type <InfoPopover label="assignment billing types">Choose how each selected account is billed. Credit-line spend reduces the provider balance; card spend does not. Changing an assignment closes its previous history the day before the effective date. A business manager's choice applies to all its accounts; select individual ad accounts instead when they use different types.</InfoPopover></span>
              {targets.length > 1 && <div className="media-funding-billing-actions">
                <Button className="secondary-button" disabled={submitting} onClick={() => applyBillingType("card")} type="button">All card</Button>
                <Button className="secondary-button" disabled={submitting} onClick={() => applyBillingType("credit_line")} type="button">All credit line</Button>
              </div>}
            </div>
            <div className="table-wrap media-funding-billing-table-wrap">
              <table className="data-table dense media-funding-billing-table">
                <thead><tr>
                  <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="target">{targets[0]?.scope === "business_manager" ? "Business manager" : "Ad account"}</SortableTableHead>
                  <SortableTableHead activeSortKey={sortKey} direction={sortDirection} onSort={requestSort} sortKey="billingType">Billing type</SortableTableHead>
                </tr></thead>
                <tbody>{sortedSelections.map(({ target, key, billingType }) => <tr key={key}>
                  <td><strong>{targetLabel(target)}</strong><small>{target.platform} · {target.scope === "ad_account" ? target.accountId : target.businessManagerId}</small></td>
                  <td><div className="media-funding-billing-options" role="group" aria-label={`Billing type for ${targetLabel(target)}`}>
                    {(["card", "credit_line"] as const).map((type) => <label key={type} className="media-funding-billing-option">
                      <Checkbox aria-label={`${mediaFundingBillingTypeLabels[type]} for ${targetLabel(target)}`} checked={billingType === type} disabled={submitting} onCheckedChange={(checked) => setBillingTypes((current) => ({ ...current, [key]: checked ? type : "" }))} />
                      {mediaFundingBillingTypeLabels[type]}
                    </label>)}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>
            <div className="media-funding-billing-counts" role="status">{cardCount} card · {creditLineCount} credit line{missingTypes > 0 ? ` · ${missingTypes} need a choice` : ""}</div>
          </>
        )}
        <div className="modal-actions"><Button className="secondary-button" disabled={submitting} onClick={onClose} type="button">Cancel</Button><Button className="primary-button" disabled={submitting || !providerId || targets.length === 0 || !effectiveFrom || missingTypes > 0} type="submit">{submitting ? <Loader2 className="spin" size={15} /> : <Link2 size={15} />} Assign provider</Button></div>
      </form>
    </div>,
    document.body
  );
}

function MediaPaymentMethodDialog({ apiBase, effectiveFrom: initialDate, targets, onClose, onSaved }: { apiBase: string; effectiveFrom: string; targets: MediaFundingAssignmentTarget[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [method, setMethod] = useState<MediaPaymentMethod>("needs_review");
  const [effectiveFrom, setEffectiveFrom] = useState(initialDate);
  const [reference, setReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); setSubmitting(true); setError(null);
    try {
      const response = await fetch(`${apiBase}/media-funding/payment-methods`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targets: targets.map(({ platform, accountId }) => ({ platform, accountId })), method, effectiveFrom, reference: reference.trim() || undefined }) });
      if (!response.ok) throw new Error(await apiErrorMessage(response, "Payment method could not be saved"));
      await onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Payment method could not be saved"); setSubmitting(false); }
  }
  return createPortal(<div className="modal-backdrop" role="presentation"><form className="modal media-funding-modal" role="dialog" aria-modal="true" aria-labelledby="media-payment-title" onSubmit={(event) => void submit(event)}>
    <div className="modal-header"><h2 id="media-payment-title">Set payment method</h2><Button aria-label="Close" className="icon-button" onClick={onClose} type="button"><X size={18} /></Button></div>
    {error && <div className="inline-error">{error}</div>}
    <div className="media-funding-assignment-summary"><strong>{targets.length}</strong><span>ad accounts selected</span></div>
    <label>Payment method<NativeSelect value={method} onValueChange={(value) => setMethod(value as MediaPaymentMethod)}>{mediaPaymentMethods.map((value) => <NativeSelectOption key={value} value={value}>{mediaPaymentMethodLabels[value]}</NativeSelectOption>)}</NativeSelect></label>
    <label>Effective from<Input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} required /></label>
    <label>Card last four or credit-line reference (optional)<Input value={reference} maxLength={500} onChange={(event) => setReference(event.target.value)} /></label>
    <div className="modal-actions"><Button className="secondary-button" onClick={onClose} type="button" disabled={submitting}>Cancel</Button><Button className="primary-button" type="submit" disabled={submitting || !targets.length || !effectiveFrom}>{submitting ? <Loader2 className="spin" size={15} /> : null} Save payment method</Button></div>
  </form></div>, document.body);
}
