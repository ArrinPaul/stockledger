import { useState, useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import {
  LayoutDashboard, Warehouse, Package, PackageOpen,
  ArrowRightLeft, Tags, Hourglass, Receipt, ClipboardCheck, Wrench, Lightbulb, ScrollText, BarChart3,
  Settings as SettingsIcon, Menu, X, LogOut, Sun, Moon, Keyboard,
  PanelLeftClose, PanelLeft, Users, SlidersHorizontal, Globe, ChevronDown,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n, { setAppLocale, type SupportedLocale } from "../i18n";
import { useAuth } from "../auth/authContext";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useData } from "../contexts/ConvexDataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { useTheme } from "../contexts/ThemeContext";
import { useToast } from "../components/Toast";
import { OrganizationSelector } from "../components/OrganizationSelector";
import OfflineBanner from "../components/OfflineBanner";
import NotificationPanel from "../components/ConvexNotificationPanel";
import { BRAND } from "../config/brand";
import { getDomainConfig } from "../config/domain";
import { useGlobalKeyboardShortcuts } from "../hooks/useAccessibility";
import { useStackedTables } from "../hooks/useStackedTables";
import { useFocusTrap } from "../hooks/useFocusTrap";
import {
  SkipNavLink,
  AriaLiveRegions,
  KeyboardShortcutsHelp,
} from "../components/AccessibilityUI";

import BrandMark from "../components/BrandMark";
import { useModules, ROUTE_MODULE } from "../hooks/useModules";
import { useApplyBranding } from "../hooks/useBranding";

const NAV = [
  { to: "/", get label() { return i18n.t("nav.dashboard"); }, icon: LayoutDashboard, section: "Overview" },
  { to: "/warehouses", get label() { return i18n.t("nav.warehouses"); }, icon: Warehouse, section: "Operations" },
  { to: "/items", get label() { return i18n.t("nav.items"); }, icon: Package, section: "Operations" },
  { to: "/resources", get label() { return i18n.t("nav.resources"); }, icon: PackageOpen, section: "Operations" },
  { to: "/allocations", get label() { return i18n.t("nav.allocations"); }, icon: ArrowRightLeft, section: "Operations" },
  { to: "/lots", get label() { return i18n.t("nav.lots"); }, icon: Tags, section: "Operations" },
  { to: "/expiry", get label() { return i18n.t("nav.expiry"); }, icon: Hourglass, section: "Operations" },
  { to: "/sales-orders", get label() { return i18n.t("nav.salesOrders"); }, icon: Receipt, section: "Operations" },
  { to: "/cycle-counts", get label() { return i18n.t("nav.cycleCounts"); }, icon: ClipboardCheck, section: "Operations" },
  { to: "/work-orders", get label() { return i18n.t("nav.workOrders"); }, icon: Wrench, section: "Operations" },
  { to: "/ai-insights", get label() { return i18n.t("nav.aiInsights"); }, icon: Lightbulb, section: "Intelligence" },
  { to: "/audit-log", get label() { return i18n.t("nav.auditLog"); }, icon: ScrollText, section: "Intelligence" },
  { to: "/reports", get label() { return i18n.t("nav.reports"); }, icon: BarChart3, section: "Intelligence" },
  { to: "/team", get label() { return i18n.t("nav.team"); }, icon: Users, section: "Settings" },
  { to: "/settings", get label() { return i18n.t("nav.settings"); }, icon: SettingsIcon, section: "Settings" },
  { to: "/custom-fields", get label() { return i18n.t("nav.customFields"); }, icon: SlidersHorizontal, section: "Settings" },
];

const SECTIONS = ["Overview", "Operations", "Intelligence", "Settings"] as const;
const SECTION_KEYS = {
  Overview: "nav.sectionOverview",
  Operations: "nav.sectionOperations",
  Intelligence: "nav.sectionIntelligence",
  Settings: "nav.sectionSettings",
} as const;

const ROLE_DOT: Record<string, string> = {
  ADMIN: "var(--status-danger-text)",
  MANAGER: "var(--status-info-text)",
  OPERATOR: "var(--accent)",
};

export default function MainLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileNavRef = useRef<HTMLElement>(null);
  useFocusTrap(mobileOpen, mobileNavRef);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { signOut } = useAuth();
  const { organizationName } = useData();
  const { selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { theme, toggleTheme } = useTheme();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const { t, i18n } = useTranslation();
  const mainRef = useRef<HTMLElement>(null);
  useStackedTables(mainRef);
  const currentUser = useQuery(api.auth.getCurrentUser);

  useGlobalKeyboardShortcuts({
    navigate_dashboard: () => navigate("/"),
    navigate_warehouses: () => navigate("/warehouses"),
    navigate_items: () => navigate("/items"),
    navigate_resources: () => navigate("/resources"),
    navigate_allocations: () => navigate("/allocations"),
    navigate_ai_insights: () => navigate("/ai-insights"),
    navigate_audit_log: () => navigate("/audit-log"),
    navigate_reports: () => navigate("/reports"),
    show_shortcuts: () => setShortcutsOpen(true),
    focus_search: () => {
      const box = document.querySelector<HTMLInputElement>("main [data-search-input]");
      box?.focus();
    },
  });

  const pathname = location.pathname;
  useEffect(() => {
    if (mobileOpen) {
      const timer = requestAnimationFrame(() => setMobileOpen(false));
      return () => cancelAnimationFrame(timer);
    }
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handler = () => {
      if (window.innerWidth >= 768) setMobileOpen(false);
    };
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  async function handleLogout() {
    await signOut();
    try {
      localStorage.removeItem("stockwell_current_org");
    } catch {
      /* ignore */
    }
    addToast(t("common.signedOut"), "info");
    navigate("/login");
  }

  const { isEnabled: moduleOn } = useModules();
  const branding = useApplyBranding();
  const navItems = NAV.filter((item) => !ROUTE_MODULE[item.to] || moduleOn(ROUTE_MODULE[item.to])).map((item) => {
    if (item.to === "/") return { ...item, label: t("nav.dashboard") };
    if (item.to === "/warehouses") return { ...item, label: domain.terms.warehouses };
    if (item.to === "/items") return { ...item, label: domain.terms.items };
    if (item.to === "/resources") return { ...item, label: domain.terms.resources };
    if (item.to === "/allocations") return { ...item, label: domain.terms.allocations };
    if (item.to === "/lots") return { ...item, label: t("nav.lots") };
    if (item.to === "/expiry") return { ...item, label: t("nav.expiry") };
    if (item.to === "/sales-orders") return { ...item, label: t("nav.salesOrders") };
    if (item.to === "/cycle-counts") return { ...item, label: t("nav.cycleCounts") };
    if (item.to === "/work-orders") return { ...item, label: t("nav.workOrders") };
    if (item.to === "/ai-insights") return { ...item, label: t("nav.aiInsights") };
    if (item.to === "/audit-log") return { ...item, label: t("nav.auditLog") };
    if (item.to === "/reports") return { ...item, label: t("nav.reports") };
    if (item.to === "/team") return { ...item, label: t("nav.team") };
    if (item.to === "/settings") return { ...item, label: t("nav.settings") };
    if (item.to === "/custom-fields") return { ...item, label: t("nav.customFields") };
    return item;
  });

  const PAGE_TITLES: Record<string, string> = {
    "": "Dashboard",
    account: t("account.title"),
    warehouses: domain.terms.warehouses,
    items: domain.terms.items,
    resources: domain.terms.resources,
    allocations: domain.terms.allocations,
    lots: "Lots & serials",
    expiry: t("nav.expiry"),
    "sales-orders": "Sales orders",
    "cycle-counts": "Cycle counts",
    "work-orders": "Work orders",
    "ai-insights": "Insights",
    "audit-log": "Audit log",
    reports: "Reports",
    team: "Team",
    settings: t("nav.settings"),
  };
  const seg = location.pathname.split("/")[1] ?? "";
  const currentPage = PAGE_TITLES[seg] ?? seg.replace(/-/g, " ");

  useEffect(() => {
    document.title = `${currentPage} — ${BRAND.name}`;
  }, [currentPage]);

  const userName = currentUser?.name || currentUser?.email || "User";
  const userInitial = userName.charAt(0).toUpperCase();
  const userRole = currentUser?.role ?? "—";
  const dotColor = ROLE_DOT[userRole] ?? "var(--text-muted)";

  // Menu groups the person has folded away. The group that holds the open page always stays open.
  const [foldedGroups, setFoldedGroups] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("stockwell_nav_folded") ?? "[]");
      return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  function toggleGroup(section: string) {
    setFoldedGroups((cur) => {
      const next = cur.includes(section) ? cur.filter((s) => s !== section) : [...cur, section];
      try {
        localStorage.setItem("stockwell_nav_folded", JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }

  const sidebarContent = (isDesktop: boolean) => {
    const expanded = isDesktop ? sidebarOpen : true;
    return (
      <>
        {/* Brand */}
        <div className="flex items-center gap-3 px-4 py-3 min-h-[52px]">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{ background: "var(--rail-active-bg)", color: "var(--rail-active-text)" }}
            aria-hidden="true"
          >
            {branding?.logoUrl ? (
              <img src={branding.logoUrl} alt="" className="h-full w-full rounded-lg bg-white object-contain p-0.5" />
            ) : (
              <BrandMark size={17} />
            )}
          </div>
          {expanded && (
            <div className="overflow-hidden min-w-0">
              <p className="font-display font-semibold text-base leading-none truncate" style={{ color: "var(--rail-text)" }}>
                {BRAND.shortName}
              </p>
              <p className="text-[11px] mt-1 truncate" style={{ color: "var(--rail-text-muted)" }}>
                {organizationName || "No organization"}
              </p>
            </div>
          )}
          {!isDesktop && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label={t("nav.closeMenu")}
              className="ml-auto p-1.5 rounded-md md:hidden"
              style={{ color: "var(--rail-text-muted)" }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav aria-label={t("nav.primary")} className="rail-scroll flex-1 px-3 py-2 overflow-y-auto space-y-3 border-t" style={{ borderColor: "var(--rail-border)" }}>
          {SECTIONS.map((section) => {
            const items = navItems.filter((n) => n.section === section);
            if (items.length === 0) return null;
            const holdsCurrentPage = items.some((n) => (n.to === "/" ? location.pathname === "/" : location.pathname.startsWith(n.to)));
            const groupOpen = !expanded || holdsCurrentPage || !foldedGroups.includes(section);
            return (
              <div key={section}>
                {expanded && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(section)}
                    aria-expanded={groupOpen}
                    className="w-full flex items-center justify-between px-3 pb-1.5 text-xs font-medium rounded-md hover:opacity-100"
                    style={{ color: "var(--rail-text-muted)", opacity: 0.85 }}
                  >
                    {t(SECTION_KEYS[section])}
                    <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${groupOpen ? "" : "-rotate-90"}`} />
                  </button>
                )}
                <div className="fold" data-open={groupOpen}><div className="space-y-0.5">
                  {items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={to === "/"}
                      className={({ isActive }) =>
                        `sidebar-nav-item ${isActive ? "active" : ""} ${
                          !expanded ? "justify-center px-0" : ""
                        }`
                      }
                      title={!expanded ? label : undefined}
                    >
                      <Icon size={16} strokeWidth={1.75} className="flex-shrink-0" aria-hidden="true" />
                      {expanded && <span className="truncate">{label}</span>}
                    </NavLink>
                  ))}
                </div>
                </div>
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-2 space-y-1 border-t" style={{ borderColor: "var(--rail-border)" }}>
          {expanded ? (
            <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg" style={{ background: "var(--rail-surface)" }}>
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-semibold"
                style={{ background: "var(--rail-active-bg)", color: "var(--rail-active-text)" }}
                aria-hidden="true"
              >
                {userInitial}
              </div>
              <div className="overflow-hidden flex-1 min-w-0">
                <Link
                  to="/account"
                  title={t("account.link")}
                  className="block text-xs font-medium truncate hover:underline"
                  style={{ color: "var(--rail-text)" }}
                >
                  {userName}
                </Link>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: dotColor }} aria-hidden="true" />
                  <span className="text-[11px] capitalize" style={{ color: "var(--rail-text-muted)" }}>
                    {currentUser?.role ? t(`roles.${currentUser.role}`) : "—"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold"
                style={{ background: "var(--rail-active-bg)", color: "var(--rail-active-text)" }}
                title={userName}
              >
                {userInitial}
              </div>
            </div>
          )}

          <div className={`flex gap-1 ${expanded ? "" : "flex-col items-center"}`}>
            <button
              type="button"
              onClick={() => setAppLocale(i18n.language === "hi" ? "en" : "hi")}
              aria-label={t("common.language")}
              title={(i18n.language as SupportedLocale) === "hi" ? "English" : "हिन्दी"}
              className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors hover:bg-white/10"
              style={{ color: "var(--rail-text-muted)" }}
            >
              <Globe size={15} aria-hidden="true" />
              {expanded && <span>{(i18n.language as SupportedLocale) === "hi" ? "English" : "हिन्दी"}</span>}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
              className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors hover:bg-white/10"
              style={{ color: "var(--rail-text-muted)" }}
            >
              {theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              {expanded && <span>{theme === "dark" ? t("listCommon.light") : t("listCommon.dark")}</span>}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label={t("common.signOut")}
              title={t("common.signOut")}
              className="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-semibold rounded-md transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
              style={{ color: "var(--rail-text-muted)" }}
            >
              <LogOut size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="flex min-h-screen" style={{ background: "var(--bg-primary)" }}>
      <SkipNavLink />
      <AriaLiveRegions />

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center"
          onClick={() => setShortcutsOpen(false)}
        >
          <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
          <div
            className="relative card p-6 max-w-lg w-full mx-4 max-h-[80vh] overflow-y-auto"
            style={{ boxShadow: "var(--shadow-lg)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <KeyboardShortcutsHelp onClose={() => setShortcutsOpen(false)} />
          </div>
        </div>
      )}

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/35 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Mobile sidebar */}
      <aside
        ref={mobileNavRef}
        aria-label={t("nav.mobile")}
        inert={!mobileOpen}
        tabIndex={-1}
        className="fixed inset-y-0 left-0 z-50 w-[248px] flex flex-col transition-transform duration-200 md:hidden"
        style={{
          background: "var(--rail-bg)",
          borderRight: "1px solid var(--rail-border)",
          transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
        }}
      >
        {sidebarContent(false)}
      </aside>

      {/* Desktop sidebar */}
      <aside
        aria-label={t("nav.sidebar")}
        className="hidden md:flex flex-col flex-shrink-0 sticky top-0 h-screen transition-[width] duration-200"
        style={{
          background: "var(--rail-bg)",
          width: sidebarOpen ? "var(--sidebar-width)" : "var(--sidebar-collapsed)",
        }}
      >
        {sidebarContent(true)}
      </aside>

      {/* Main content */}
      <div className="flex flex-col flex-1 min-w-0">
        <header
          className="sticky top-0 flex items-center gap-3 px-4 md:px-6 min-h-[56px] z-10 bg-[var(--bg-primary)]/90 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label={t("nav.openMenu")}
            className="p-2 rounded-md hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)] md:hidden"
          >
            <Menu size={18} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            className="p-2 rounded-md hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)] hidden md:flex items-center justify-center"
            title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          >
            {sidebarOpen ? (
              <PanelLeftClose size={17} aria-hidden="true" />
            ) : (
              <PanelLeft size={17} aria-hidden="true" />
            )}
          </button>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label={t("a11y.keyboardShortcutsLower")}
              className="p-2 rounded-md hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)] hidden md:flex items-center justify-center"
              title={t("a11y.keyboardShortcutsHint")}
            >
              <Keyboard size={16} aria-hidden="true" />
            </button>
            <NotificationPanel />
            <div className="hidden md:block">
              <OrganizationSelector />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="p-2 rounded-md hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)] md:hidden"
            >
              {theme === "dark" ? (
                <Sun size={17} aria-hidden="true" />
              ) : (
                <Moon size={17} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <OfflineBanner />

        <main id="main-content" ref={mainRef} inert={mobileOpen} className="flex-1 px-4 pb-16 pt-4 md:px-10">
          <div className="max-w-[1400px] mx-auto page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
