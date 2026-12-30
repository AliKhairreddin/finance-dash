import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Activity, Banknote, BookOpen, Building2, ChartNoAxesColumn, ChevronDown, CircleDollarSign,
  FileClock, FileSignature, FileText, Files, HandCoins, Home, Inbox, Landmark, Loader2, LogOut,
  Moon, PieChart, ReceiptText, RefreshCw, Search, Settings, Sun, TrendingUp, UserRound, Users, WalletCards, X,
  type LucideIcon
} from "lucide-react";
import { dashboardPageAllowed } from "../../shared/dashboardAccess";
import { dashboardPageLabels, type DashboardPage } from "../../shared/dashboardActivity";
import type { DashboardSession } from "../../shared/types";
import { activePreview } from "@/lib/dashboard-preview";
import { Button } from "@/components/ui/button";
import { UrlStateLink } from "@/components/ui/url-state-link";
import "./dashboard-sidebar.css";

type ThemeMode = "light" | "dark";
type PageLink = { id: DashboardPage; icon: LucideIcon; label?: string };

const sections: { title: string; pages: PageLink[] }[] = [
  { title: "", pages: [
    { id: "overview", icon: Home },
    { id: "analytics", icon: PieChart },
    { id: "media-spend", icon: ChartNoAxesColumn },
    { id: "banks", icon: Landmark }
  ] },
  { title: "Accounting", pages: [
    { id: "revenue", icon: CircleDollarSign },
    { id: "redtrack", icon: TrendingUp },
    { id: "invoices", icon: FileText },
    { id: "expenses", label:"Expenses & docs", icon: ReceiptText },
    { id: "top-ups", icon: HandCoins },
    { id: "documents", icon: Files }
  ] },
  { title: "Cash Flow", pages: [
    { id: "cash-flow", label:"Cash Flow", icon: WalletCards },
    { id: "cash-flow-received", label: "Received reports", icon: Inbox },
    { id: "cash-flow-invoices", icon: FileClock },
    { id: "media-funding", label:"Open Balance", icon: Banknote }
  ] },
  { title: "Operations", pages: [
    { id: "management", icon: BookOpen },
    { id: "distribution", label:"Partner Balance", icon: Users }
  ] },
  { title: "Workspace", pages: [
    { id: "providers", icon: Building2 },
    { id: "contracts", icon: FileSignature },
    { id: "preview", icon: UserRound },
    { id: "activity-log", icon: Activity },
    { id: "settings", icon: Settings }
  ] }
];

function SidebarActions({
  id,
  open,
  themeMode,
  onToggleOpen,
  onToggleTheme,
  onSync,
  isSyncing,
  mobile = false,
  canSync = true
}: {
  canSync?: boolean;
  id: string;
  open: boolean;
  themeMode: ThemeMode;
  onToggleOpen: () => void;
  onToggleTheme: () => void;
  onSync: () => Promise<void>;
  isSyncing: boolean;
  mobile?: boolean;
}) {
  const nextTheme = themeMode === "dark" ? "light" : "dark";
  const menuId = `${id}-menu`;
  return (
    <div className={`sidebar-actions-group ${mobile ? "mobile-sidebar-actions" : ""}`}>
      <Button
        aria-controls={menuId}
        aria-expanded={open}
        className="sidebar-actions-trigger"
        data-testid={`${id}-trigger`}
        onClick={onToggleOpen}
        type="button"
      >
        <UserRound aria-hidden="true" size={16} />
        <span>Account</span>
        <ChevronDown aria-hidden="true" className={open ? "open" : ""} size={15} />
      </Button>
      {open && (
        <div className="sidebar-actions-list" data-testid={`${id}-menu`} id={menuId}>
          <Button
            aria-label={`Switch to ${nextTheme} mode`}
            className="sidebar-action-item"
            onClick={onToggleTheme}
            title={`Switch to ${nextTheme} mode`}
            type="button"
          >
            {themeMode === "dark" ? <Sun aria-hidden="true" size={15} /> : <Moon aria-hidden="true" size={15} />}
            <span>{nextTheme === "dark" ? "Dark mode" : "Light mode"}</span>
          </Button>
          {canSync && <Button
            aria-label="Refresh and sync dashboard data"
            className="sidebar-action-item"
            disabled={isSyncing}
            onClick={() => void onSync()}
            title="Import current bank activity and refresh dashboard data"
            type="button"
          >
            {isSyncing ? <Loader2 aria-hidden="true" className="spin" size={15} /> : <RefreshCw aria-hidden="true" size={15} />}
            <span>{isSyncing ? "Syncing" : "Sync data"}</span>
          </Button>}
          {!activePreview && <a className="sidebar-action-item sidebar-logout-action" href="/logout">
            <LogOut aria-hidden="true" size={15} />
            <span>Log out</span>
          </a>}
        </div>
      )}
    </div>
  );
}

export function DashboardSidebar({
  directory,
  activeTab,
  role,
  username,
  incomeAutomationUnreadCount,
  topUpPendingCount,
  themeMode,
  onToggleTheme,
  onSync,
  isSyncing
}: {
  directory?:import("../../shared/types").DashboardSnapshot;
  activeTab: DashboardPage;
  role: DashboardSession["role"];
  username: string;
  incomeAutomationUnreadCount: number;
  topUpPendingCount: number | null;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
  onSync: () => Promise<void>;
  isSyncing: boolean;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const navRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const mobileButton = useRef<HTMLButtonElement>(null);
  const current = sections.flatMap(s => s.pages).find(page => page.id === activeTab);
  const CurrentIcon = current?.icon;
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches=(name:string)=>terms.every(t=>name.toLowerCase().includes(t));
  const results=directory&&query.trim().length>1?[
    ...directory.providers.filter(p=>matches([p.name,...p.aliases].join(" "))).slice(0,4).map(p=>({label:p.name,url:"providers&companyQuery="+encodeURIComponent(p.name),type:"Company"})),
    ...directory.invoices.filter(i=>matches(i.customerName+" "+i.invoiceNumber)).slice(0,4).map(i=>({label:i.invoiceNumber+" · "+i.customerName,url:"invoices&invoiceTab=all&invoiceQuery="+encodeURIComponent(i.invoiceNumber)+"&invoiceFocus="+encodeURIComponent(i.id),type:"Invoice"})),
    ...directory.cashFlowSnapshots.filter(s=>matches(s.asOfDate)).slice(0,3).map(s=>({label:s.asOfDate,url:"cash-flow&cashFlowSnapshot="+encodeURIComponent(s.id),type:"Cash Flow"})),
    {label:query,url:"top-ups&topUpSearch="+encodeURIComponent(query.replace(/^#/,"")),type:"Search top-ups"}
  ]:[];
  const groups = sections.map(({ title, pages }) => ({
    title,
    pages: pages.filter(({ id, label }) => {
      if (!dashboardPageAllowed(role, id, username)) return false;
      if(!query.trim() && (id==="cash-flow-received"||id==="documents"&&dashboardPageAllowed(role,"expenses",username)))return false;
      const keywords:Partial<Record<DashboardPage,string>>={banks:"categorize transactions payments card transfers",distribution:"salaries distributions paid payable",management:"monthly close profit reports",expenses:"documents supplier inbox payables","media-funding":"provider funds agencies cognitive wagner","cash-flow":"position history weekly","cash-flow-invoices":"receivables collections unpaid",providers:"aliases companies",revenue:"weekly earnings"};
      const text = [title, label, dashboardPageLabels[id], id,keywords[id]].join(" ").toLowerCase();
      return terms.every(term => text.includes(term));
    })
  })).filter(group => group.pages.length);

  function closeMenus() {
    setMobileMenuOpen(false);
    setActionsMenuOpen(false);
    setSearching(false);
    setQuery("");
  }

  function openSearch() {
    setActionsMenuOpen(false);
    setSearching(true);
  }

  useEffect(() => {
    function handleShortcut(event: globalThis.KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k"
        || event.altKey || event.shiftKey || event.defaultPrevented || !searchButton.current?.offsetWidth
        || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      event.preventDefault();
      openSearch();
      searchRef.current?.select();
    }
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen && !actionsMenuOpen && !searching) return;
    function dismiss(event: Event) {
      if (!sidebarRef.current?.contains(event.target as Node)) closeMenus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [actionsMenuOpen, mobileMenuOpen, searching]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    if (searching) {
      nav.scrollTop = 0;
      return;
    }
    const active = nav.querySelector("a[aria-current]");
    if (!active) return;
    const item = active.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    if (item.bottom > bounds.bottom) nav.scrollTop += item.bottom - bounds.bottom;
    if (item.top < bounds.top) nav.scrollTop -= bounds.top - item.top;
  }, [activeTab, searching, query]);

  function handleKeys(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      const trigger = actionsMenuOpen
        ? event.currentTarget.querySelector<HTMLButtonElement>(mobileButton.current?.offsetWidth
            ? ".mobile-sidebar-actions .sidebar-actions-trigger" : ".sidebar-footer .sidebar-actions-trigger")
        : mobileMenuOpen ? mobileButton.current : searchButton.current;
      if (actionsMenuOpen || mobileMenuOpen || searching) {
        event.preventDefault();
        closeMenus();
        requestAnimationFrame(() => trigger?.focus());
      }
      return;
    }
    if (!searching || event.nativeEvent.isComposing) return;
    const links = Array.from(navRef.current?.querySelectorAll("a") ?? []);
    if (event.key === "Enter" && event.target === searchRef.current) {
      event.preventDefault();
      links[0]?.click();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const index = links.indexOf(event.target as HTMLAnchorElement);
      const next = index + (event.key === "ArrowDown" ? 1 : -1);
      (links[next] ?? searchRef.current)?.focus();
    }
  }

  function focusContent() {
    closeMenus();
    requestAnimationFrame(() => {
      document.getElementById("dashboard-content")?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }

  function navigation(mobile: boolean) {
    return groups.map(({ title, pages }) => (
      <Fragment key={title}>
        {title && <div className={mobile ? "mobile-nav-group-label" : "sidebar-section-label"}>
          {title}{title === "Operations" && <span className="sidebar-beta-badge">Beta</span>}
        </div>}
        {pages.map(({ id, icon: Icon, label = dashboardPageLabels[id] }) => {
          const count = id === "revenue" ? incomeAutomationUnreadCount : id === "top-ups" ? topUpPendingCount ?? 0 : 0;
          const description = id === "top-ups" ? "requests awaiting action" : `unread automation ${count === 1 ? "update" : "updates"}`;
          return <UrlStateLink key={id} stateKey="page" value={id} defaultValue="overview"
            aria-current={id === activeTab ? "page" : undefined}
            aria-label={count ? `${label}, ${count} ${description}` : label}
            className={`${id === activeTab ? "active" : ""} ${count ? "has-meta" : ""}`}
            onNavigate={focusContent}>
            <Icon aria-hidden="true" size={16} />
            <span>{label}</span>
            {count > 0 && <span aria-hidden="true" className="sidebar-notification-badge">{count > 99 ? "99+" : count}</span>}
          </UrlStateLink>;
        })}
      </Fragment>
    ));
  }

  const account = {
    canSync: !activePreview && role !== "top-up-reviewer",
    isSyncing, onSync, themeMode, onToggleTheme, open: actionsMenuOpen,
    onToggleOpen() {
      setActionsMenuOpen(!actionsMenuOpen);
      setMobileMenuOpen(false);
      setSearching(false);
      setQuery("");
    }
  };

  return (
    <aside className="sidebar" aria-label="Finance dashboard navigation" ref={sidebarRef} onKeyDown={handleKeys}>
      <a href="#dashboard-content" className="skip-navigation" onClick={e => { e.preventDefault(); focusContent(); }}>Skip to content</a>
      <div className="mobile-command-bar">
        <div className="mobile-nav-shell">
          <Button ref={mobileButton} aria-controls="mobile-navigation-menu" aria-expanded={mobileMenuOpen}
            className="mobile-nav-trigger" data-testid="mobile-nav-trigger" type="button"
            onClick={() => { closeMenus(); setMobileMenuOpen(!mobileMenuOpen); }}>
            <span className="mobile-nav-current">{CurrentIcon && <CurrentIcon size={17} />}<span>{current?.label ?? dashboardPageLabels[activeTab]}</span></span>
            <ChevronDown className={mobileMenuOpen ? "open" : ""} size={18} />
          </Button>
          {mobileMenuOpen && <nav className="mobile-nav-menu" data-testid="mobile-nav-menu" id="mobile-navigation-menu" aria-label="Pages">
            {navigation(true)}
          </nav>}
        </div>
        <SidebarActions {...account} mobile id="mobile-account-actions" />
      </div>
      <div className="sidebar-brand">
        {searching ? <input ref={searchRef} autoFocus type="text" aria-label="Find a page" placeholder={directory?"Find anything":"Find a page"}
          value={query} onChange={e => setQuery(e.target.value)} /> : <><Banknote size={19} /><strong>Finance</strong></>}
        <Button ref={searchButton} variant="ghost" size="icon-sm" aria-label={searching ? "Close page search" : "Find a page"}
          aria-keyshortcuts="Control+k Meta+k" title={searching ? "Close (Esc)" : "Find a page (⌘K / Ctrl+K)"}
          onClick={searching ? closeMenus : openSearch}>
          {searching ? <X /> : <Search />}
        </Button>
      </div>
      <nav className="sidebar-nav" aria-label="Pages" ref={navRef}>
        {navigation(false)}
        {results.map(r=><a key={r.url} href={"/?page="+r.url} className="search-match"><small>{r.type}</small><span>{r.label}</span></a>)}{!groups.length&&!results.length&& <p role="status">No matching pages</p>}
      </nav>
      <div className="sidebar-footer">
        <SidebarActions {...account} id="desktop-account-actions" />
      </div>
    </aside>
  );
}
