import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import AnnouncementBanner from "../components/AnnouncementBanner";
import { SkeletonBlock } from "../components/Skeleton";
import ConfirmDialog from "../components/ConfirmDialog";
import { formatCurrency } from "../config/i18n";
import { describeAction } from "../utils/activityText";
import { useNavigate } from "react-router-dom";
import {
  Warehouse, BookOpen, FlaskConical, GitMerge,
  Lightbulb, AlertTriangle, Info, Plus, ArrowUpRight,
  SlidersHorizontal, GripVertical, Trash2, RotateCcw, Save, Columns2, Undo2, Redo2, Pencil,
  LayoutTemplate, Blocks, Palette, Users, FileUp,
} from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { isWidgetAccent, WIDGET_ACCENTS, type WidgetAccent } from "../../../convex/lib/widgetAccents";
import { useTranslation } from "react-i18next";
import { formatDate, formatDay, formatNumber } from "../i18n";
import { api } from "../../../convex/_generated/api";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { FirstRunChecklist, type ChecklistStep } from "../components/FirstRunChecklist";
import { usePermissions } from "../hooks/usePermissions";
import { useDraftHistory } from "../hooks/useDraftHistory";
import AddWidgetPanel from "../components/dashboard/AddWidgetPanel";
import { useModules, WIDGET_MODULE } from "../hooks/useModules";
import { useToast } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/errors";
import { getDomainConfig, getStatusMeta } from "../config/domain";
import {
  WIDGET_CATALOG,
  widgetTitle,
  getDefaultDashboardWidgets,
  type DashboardWidgetInstance,
  type DashboardWidgetType,
} from "../config/dashboardTemplates";
import {
  PageHeader, KPI, Card, CardHeader, CardBody, Button, EmptyState, SkeletonCard,
} from "../components/ui";

const LazyWarehouseChart = lazy(() => import("../components/charts/WarehouseUtilChart"));
const LazyItemPieChart = lazy(() => import("../components/charts/ItemPieChart"));
const LazyResourceStockChart = lazy(() => import("../components/charts/ResourceStockChart"));
const LazyAllocationHistoryChart = lazy(() => import("../components/charts/AllocationHistoryChart"));
const LazyWarehouseHeatmap = lazy(() => import("../components/WarehouseHeatmap"));

const SEV_STYLE: Record<string, { bg: string; border: string; text: string }> = {
  critical: {
    bg: "var(--status-danger-bg)",
    border: "var(--status-danger-border)",
    text: "var(--status-danger-text)",
  },
  warning: {
    bg: "var(--status-warning-bg)",
    border: "var(--status-warning-border)",
    text: "var(--status-warning-text)",
  },
  info: {
    bg: "var(--status-info-bg)",
    border: "var(--status-info-border)",
    text: "var(--status-info-text)",
  },
};

function ChartFallback() {
  const { t } = useTranslation();
  return (
    <SkeletonBlock height={200} label={t("dashboard.loadingChart")} />
  );
}

type EditScopeKey = "org" | "role:ADMIN" | "role:MANAGER" | "role:OPERATOR" | "user";

function parseScopeKey(key: EditScopeKey): { scope: "org" | "role" | "user"; scopeId?: string } {
  if (key === "org") return { scope: "org" };
  if (key === "user") return { scope: "user" };
  return { scope: "role", scopeId: key.split(":")[1] };
}

const SETUP_TILES = [
  { key: "templates", to: "/settings?tab=templates", icon: LayoutTemplate },
  { key: "modules", to: "/settings?tab=modules", icon: Blocks },
  { key: "branding", to: "/settings?tab=branding", icon: Palette },
  { key: "team", to: "/team", icon: Users },
  { key: "importData", to: "/items", icon: FileUp },
] as const;

export default function DashboardPage() {
  const { warehouses, items, resources, allocations, suggestions, defaultMinimum, isLoading } = useData();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const navigate = useNavigate();
  const { canManage, role } = usePermissions();
  const { t, i18n } = useTranslation();
  const { addToast } = useToast();
  const saveLayout = useMutation(api.dashboardLayouts.saveDashboardLayout);
  const resetLayout = useMutation(api.dashboardLayouts.resetDashboardLayout);

  const [editMode, setEditMode] = useState(false);
  const [editScopeKey, setEditScopeKey] = useState<EditScopeKey>("org");
  const parsedScope = parseScopeKey(editScopeKey);

  const effectiveLayout = useQuery(
    api.dashboardLayouts.getDashboardLayout,
    currentOrgId
      ? editMode
        ? { organizationId: currentOrgId, scope: parsedScope.scope, scopeId: parsedScope.scopeId }
        : { organizationId: currentOrgId }
      : "skip"
  );

  const defaultWidgets = useMemo(
    () => getDefaultDashboardWidgets(selectedOrganization?.industry),
    [selectedOrganization?.industry]
  );

  const {
    draft: draftWidgets,
    set: setDraftWidgets,
    mark: markDraft,
    undo: undoDraft,
    redo: redoDraft,
    reset: resetDraft,
    canUndo,
    canRedo,
  } = useDraftHistory<DashboardWidgetInstance[]>();
  const [showAdd, setShowAdd] = useState(false);
  const [titleEditId, setTitleEditId] = useState<string | null>(null);
  const [colourEditId, setColourEditId] = useState<string | null>(null);
  const [previewRole, setPreviewRole] = useState<"" | "ADMIN" | "MANAGER" | "OPERATOR">("");
  const [discardTo, setDiscardTo] = useState<"done" | EditScopeKey | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);

  const serverWidgets: DashboardWidgetInstance[] = useMemo(() => {
    if (effectiveLayout?.widgets) {
      return [...effectiveLayout.widgets]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((w) => ({
          id: w.id,
          type: w.type as DashboardWidgetType,
          x: w.x,
          y: w.y,
          w: w.w,
          h: w.h,
          config: w.config as Record<string, unknown> | undefined,
        }));
    }
    return defaultWidgets;
  }, [effectiveLayout, defaultWidgets]);

  const activeWidgets: DashboardWidgetInstance[] = useMemo(
    () => (editMode && draftWidgets ? draftWidgets : serverWidgets),
    [editMode, draftWidgets, serverWidgets]
  );

  // Conditional widget queries
  const { isEnabled: moduleOn } = useModules();
  const widgetOn = (type: string) => !WIDGET_MODULE[type] || moduleOn(WIDGET_MODULE[type]);
  // While editing, every widget stays in the list so positions match the draft; otherwise hide the ones whose module is off.
  const displayWidgets = editMode ? activeWidgets : activeWidgets.filter((w) => widgetOn(w.type));
  const hasLotsWidget = activeWidgets.some((w) => w.type === "expiring_lots");
  const hasOrdersWidget = activeWidgets.some((w) => w.type === "open_orders");
  const hasActivityWidget = activeWidgets.some((w) => w.type === "activity_feed");
  const hasReportWidget = activeWidgets.some((w) => w.type === "saved_report") && canManage;

  const lots = useQuery(
    api.lots.listLots,
    currentOrgId && hasLotsWidget ? { organizationId: currentOrgId } : "skip"
  );
  const salesOrders = useQuery(
    api.salesOrders.listSalesOrders,
    currentOrgId && hasOrdersWidget ? { organizationId: currentOrgId } : "skip"
  );
  const purchaseOrders = useQuery(
    api.purchaseOrders.listPurchaseOrders,
    currentOrgId && hasOrdersWidget ? { organizationId: currentOrgId } : "skip"
  );
  const recentActivity = useQuery(
    api.auditLogs.getRecentActivity,
    currentOrgId && hasActivityWidget ? { organizationId: currentOrgId, limit: 6 } : "skip"
  );
  const valuationReport = useQuery(
    api.reports.getValuationReport,
    currentOrgId && hasReportWidget ? { organizationId: currentOrgId } : "skip"
  );


  const checklistKey = `sl_checklist_dismissed_${currentOrgId ?? ""}`;
  const [checklistDismissed, setChecklistDismissed] = useState(() => {
    try { return localStorage.getItem(checklistKey) === "1"; } catch { return false; }
  });
  function dismissChecklist() {
    setChecklistDismissed(true);
    try { localStorage.setItem(checklistKey, "1"); } catch { /* storage unavailable */ }
  }
  const checklistSteps: ChecklistStep[] = [
    { id: "warehouse", label: t("checklist.warehouse"), hint: t("checklist.warehouseHint"), to: "/warehouses", done: warehouses.length > 0 },
    { id: "item", label: t("checklist.item"), hint: t("checklist.itemHint"), to: "/items", done: items.length > 0 },
    { id: "resource", label: t("checklist.resource"), hint: t("checklist.resourceHint"), to: "/resources", done: resources.length > 0 },
    { id: "allocation", label: t("checklist.allocation"), hint: t("checklist.allocationHint"), to: "/allocations", done: allocations.length > 0 },
  ];
  const showChecklist = !isLoading && canManage && !checklistDismissed && checklistSteps.some((s) => !s.done);


  async function handleSaveLayout() {
    if (!currentOrgId) return;
    if (!draftWidgets) {
      addToast(t("dashboard.nothingToSave"), "info");
      return;
    }
    setSavingLayout(true);
    try {
      const normalized = draftWidgets.map((w, idx) => ({
        id: w.id,
        type: w.type,
        x: w.w === 2 ? 0 : idx % 2,
        y: idx,
        w: w.w,
        h: w.h,
        config: w.config,
      }));
      await saveLayout({
        organizationId: currentOrgId,
        scope: parsedScope.scope,
        scopeId: parsedScope.scopeId,
        templateId: selectedOrganization?.industry ?? "GENERAL",
        widgets: normalized,
      });
      addToast(t("dashboard.dashboardLayoutSaved"), "success");
      setEditMode(false);
    } catch (e) {
      addToast(getFriendlyErrorMessage(e), "error");
    } finally {
      setSavingLayout(false);
    }
  }

  /** Leave edit mode, or switch to another layout. Unsaved changes are asked about first. */
  function leaveDraft(to: "done" | EditScopeKey, confirmed = false) {
    if (draftWidgets && !confirmed) {
      setDiscardTo(to);
      return;
    }
    setDiscardTo(null);
    resetDraft();
    if (to === "done") setEditMode(false);
    else setEditScopeKey(to);
  }

  function startEditing() {
    // open the layout this person is looking at: a role or personal layout wins over the shared one
    const scope = effectiveLayout?.scope;
    setEditScopeKey(scope === "user" ? "user" : scope === "role" ? (`role:${effectiveLayout!.scopeId}` as EditScopeKey) : "org");
    resetDraft();
    setEditMode(true);
  }

  async function handleResetLayout() {
    if (!currentOrgId) return;
    setSavingLayout(true);
    try {
      await resetLayout({
        organizationId: currentOrgId,
        scope: parsedScope.scope,
        scopeId: parsedScope.scopeId,
      });
      addToast(t("dashboard.dashboardResetToDefault"), "info");
      setEditMode(false);
    } catch (e) {
      addToast(getFriendlyErrorMessage(e), "error");
    } finally {
      setSavingLayout(false);
    }
  }

  function addWidget(type: DashboardWidgetType) {
    const def = WIDGET_CATALOG.find((d) => d.type === type);
    if (!def) return;
    setDraftWidgets((prev) => {
      const list = prev ?? serverWidgets;
      return [
        ...list,
        {
          id: `w-${type}-${Date.now()}`,
          type,
          x: 0,
          y: list.length,
          w: def.defaultW,
          h: def.defaultH,
        },
      ];
    });
  }

  function moveWidget(idx: number, dir: -1 | 1) {
    setDraftWidgets((prev) => {
      const list = [...(prev ?? serverWidgets)];
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= list.length) return list;
      const [item] = list.splice(idx, 1);
      list.splice(nextIdx, 0, item);
      return list;
    });
  }

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const activeWidgetsRef = useRef<DashboardWidgetInstance[]>(activeWidgets);
  useEffect(() => { activeWidgetsRef.current = activeWidgets; });

  /** Move the widget with this id so it sits at `toIdx`. */
  function moveWidgetTo(id: string, toIdx: number) {
    setDraftWidgets((prev) => {
      const list = [...(prev ?? serverWidgets)];
      const from = list.findIndex((w) => w.id === id);
      if (from < 0 || from === toIdx || toIdx < 0 || toIdx >= list.length) return list;
      const [item] = list.splice(from, 1);
      list.splice(toIdx, 0, item);
      return list;
    }, { track: false });
  }

  // While dragging, follow the pointer on the whole window. The grip itself is moved in the
  // DOM when rows swap, which would end element-level pointer capture.
  useEffect(() => {
    if (!draggingId) return;
    const id = draggingId;
    const onMove = (e: PointerEvent) => {
      // near the top or bottom edge, scroll so a long dashboard can be reached
      if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 16);
      else if (e.clientY < 80) window.scrollBy(0, -16);
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-widget-id]");
      const overId = row?.dataset.widgetId;
      if (!overId || overId === id) return;
      const target = activeWidgetsRef.current.findIndex((w) => w.id === overId);
      if (target >= 0) moveWidgetTo(id, target);
    };
    const stop = () => setDraggingId(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    // moveWidgetTo only reads refs and state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingId]);

  function handleGripKey(e: React.KeyboardEvent, idx: number) {
    const dir = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    moveWidget(idx, dir);
  }

  function toggleWidth(idx: number) {
    setDraftWidgets((prev) =>
      (prev ?? serverWidgets).map((w, i) => (i === idx ? { ...w, w: w.w === 2 ? 1 : 2 } : w))
    );
  }

  function setWidgetAccent(idx: number, accent: WidgetAccent | null) {
    setDraftWidgets((prev) =>
      (prev ?? serverWidgets).map((w, i) => {
        if (i !== idx) return w;
        const { accent: _old, ...rest } = (w.config ?? {}) as Record<string, unknown>;
        void _old;
        const config = accent ? { ...rest, accent } : rest;
        return { ...w, config: Object.keys(config).length ? config : undefined };
      })
    );
  }

  function setWidgetTitle(idx: number, title: string) {
    setDraftWidgets((prev) =>
      (prev ?? serverWidgets).map((w, i) => {
        if (i !== idx) return w;
        const { title: _old, ...rest } = (w.config ?? {}) as Record<string, unknown>;
        void _old;
        const config = title.trim() ? { ...rest, title: title.slice(0, 60) } : rest;
        return { ...w, config: Object.keys(config).length ? config : undefined };
      }),
      { track: false } // opening the title box already made one undo step
    );
  }

  // Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) while editing, unless the person is typing in a field
  useEffect(() => {
    if (!editMode) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undoDraft(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redoDraft(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editMode, undoDraft, redoDraft]);

  function removeWidget(idx: number) {
    setDraftWidgets((prev) => (prev ?? serverWidgets).filter((_, i) => i !== idx));
  }

  const totalCapacity = warehouses.reduce((s, w) => s + w.totalCapacity, 0);
  const usedCapacity = warehouses.reduce((s, w) => s + w.usedCapacity, 0);
  const avgUtil = totalCapacity > 0 ? Math.round((usedCapacity / totalCapacity) * 100) : 0;

  const warehouseUtilData = warehouses.map((w) => ({
    name: w.name,
    used: w.usedCapacity,
    free: Math.max(0, w.totalCapacity - w.usedCapacity),
    pct: w.totalCapacity > 0 ? Math.round((w.usedCapacity / w.totalCapacity) * 100) : 0,
  }));

  const itemStatusData = Object.entries(
    items.reduce<Record<string, number>>((acc, c) => {
      acc[c.status] = (acc[c.status] ?? 0) + 1;
      return acc;
    }, {})
  ).map(([code, value]) => ({
    code,
    name: domain.statuses.find((s) => s.value === code)?.label ?? getStatusMeta(code as Parameters<typeof getStatusMeta>[0], selectedOrganization?.industry).label,
    value,
  }));

  const resourceData = resources.map((r) => ({
    name: r.name,
    stock: r.stockQuantity,
    low: r.stockQuantity < (r.minStockThreshold ?? defaultMinimum),
  }));

  const allocationHistoryData = (() => {
    const sorted = [...allocations].sort((a, b) => a.createdAt - b.createdAt);
    const dayMap = new Map<string, number>();
    sorted.forEach((a) => {
      const dateStr = formatDate(a.createdAt);
      dayMap.set(dateStr, (dayMap.get(dateStr) ?? 0) + (a.allocatedQuantity ?? 0));
    });
    let cumulative = 0;
    return Array.from(dayMap.entries()).map(([date, qty]) => {
      cumulative += qty;
      return { date, daily: qty, cumulative };
    });
  })();

  const recentAllocations = [...allocations].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  const topSuggestions = suggestions.slice(0, 5);
  const criticalPct = selectedOrganization?.capacityCriticalPct ?? 95;
  const fullBays = warehouses.filter((w) => w.totalCapacity > 0 && (w.usedCapacity / w.totalCapacity) * 100 >= criticalPct).length;
  const lowStockResources = resources.filter((r) => r.stockQuantity < (r.minStockThreshold ?? defaultMinimum));

  const previewRoleName = {
    ADMIN: t("dashboard.previewRoles.ADMIN"),
    MANAGER: t("dashboard.previewRoles.MANAGER"),
    OPERATOR: t("dashboard.previewRoles.OPERATOR"),
  };
  // "Preview as": in edit mode, widgets the chosen role may not see are dimmed and tagged
  const hiddenForPreview = (type: string) =>
    previewRole !== "" && !(WIDGET_CATALOG.find((d) => d.type === type)?.requiredRoles ?? []).includes(previewRole);

  const permittedCatalog = WIDGET_CATALOG.filter((d) =>
    (role ? d.requiredRoles.includes(role) : true) && widgetOn(d.type)
  );

  const money = (n = 0) => formatCurrency(n, { currency: selectedOrganization?.currency, locale: i18n.language });

  function renderWidget(w: DashboardWidgetInstance) {
    switch (w.type) {
      case "kpi_strip":
        return isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KPI
              label={t("dashboard.totalOf", { name: domain.terms.warehouses.toLowerCase() })}
              value={warehouses.length}
              meta={fullBays > 0 ? t("dashboard.fullBays", { count: fullBays, pct: avgUtil }) : totalCapacity > 0 ? t("listCommon.overallUtilization", { pct: avgUtil }) : t("listCommon.noCapacity")}
              metaTone={fullBays > 0 ? "danger" : undefined}
              icon={<Warehouse size={18} />}
            />
            <KPI
              label={t("dashboard.totalOf", { name: domain.terms.items.toLowerCase() })}
              value={items.length}
              meta={t("listCommon.storedCount", { count: items.filter((c) => c.status === "STORED").length })}
              icon={<BookOpen size={18} />}
            />
            <KPI
              label={domain.terms.resources}
              value={resources.length}
              meta={t("listCommon.lowStockCount", { count: lowStockResources.length })}
              metaTone={lowStockResources.length > 0 ? "warning" : undefined}
              icon={<FlaskConical size={18} />}
            />
            <KPI
              label={t("dashboard.activeOf", { name: domain.terms.allocations.toLowerCase() })}
              value={allocations.length}
              meta={t("listCommon.unitsStored", { n: usedCapacity.toLocaleString() })}
              icon={<GitMerge size={18} />}
            />
          </div>
        );

      case "setup_hub":
        return (
          <Card className="p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t("dashboard.setupHub.title")}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t("dashboard.setupHub.subtitle")}</p>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
              {SETUP_TILES.map((tile) => (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => navigate(tile.to)}
                  className="group flex flex-col items-start gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                >
                  <tile.icon size={16} className="text-[var(--accent-text)]" aria-hidden="true" />
                  <span className="text-sm font-medium text-[var(--text-primary)]">{t(`dashboard.setupHub.${tile.key}`)}</span>
                  <span className="text-xs text-[var(--text-muted)]">{t(`dashboard.setupHub.${tile.key}Hint`)}</span>
                </button>
              ))}
            </div>
          </Card>
        );
      case "quick_actions":
        return (
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              {t("dashboard.quickActions")}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigate("/allocations")}>
                {t("dashboard.newAllocation")}
              </Button>
              {moduleOn("salesOrders") && (
                <Button variant="secondary" size="sm" onClick={() => navigate("/sales-orders")}>
                  {t("dashboard.salesOrders")}
                </Button>
              )}
              {moduleOn("cycleCounts") && (
                <Button variant="secondary" size="sm" onClick={() => navigate("/cycle-counts")}>
                  {t("dashboard.cycleCounts")}
                </Button>
              )}
              {moduleOn("lots") && (
                <Button variant="secondary" size="sm" onClick={() => navigate("/lots")}>
                  {t("dashboard.lotsRecall")}
                </Button>
              )}
            </div>
          </Card>
        );

      case "warehouse_util_chart":
        return (
          <Card>
            <CardHeader title={t("dashboard.warehouseUtilization")} description={t("pageText.utilizationSubtitle")} />
            <CardBody>
              <Suspense fallback={<ChartFallback />}>
                <LazyWarehouseChart data={warehouseUtilData} />
              </Suspense>
            </CardBody>
          </Card>
        );

      case "item_pie_chart":
        return (
          <Card>
            <CardHeader title={t("dashboard.statusOf", { name: domain.terms.item })} description={t("pageText.statusSubtitle")} />
            <CardBody>
              <Suspense fallback={<ChartFallback />}>
                <LazyItemPieChart data={itemStatusData} />
              </Suspense>
            </CardBody>
          </Card>
        );

      case "resource_stock_chart":
        return (
          <Card>
            <CardHeader title={t("dashboard.resourceStockLevels")} description={t("pageText.stockSubtitle")} />
            <CardBody>
              <Suspense fallback={<ChartFallback />}>
                <LazyResourceStockChart data={resourceData} />
              </Suspense>
            </CardBody>
          </Card>
        );

      case "allocation_history_chart":
        return (
          <Card>
            <CardHeader title={t("itemDetail.allocationHistory")} description={t("pageText.allocationSubtitle")} />
            <CardBody>
              <Suspense fallback={<ChartFallback />}>
                <LazyAllocationHistoryChart data={allocationHistoryData} />
              </Suspense>
            </CardBody>
          </Card>
        );

      case "capacity_heatmap":
        return (
          <Card>
            <CardHeader title={t("dashboard.facilityCapacityHeatmap")} description={t("pageText.heatmapSubtitle")} />
            <CardBody>
              <Suspense fallback={<ChartFallback />}>
                <LazyWarehouseHeatmap onWarehouseClick={() => navigate("/warehouses")} />
              </Suspense>
            </CardBody>
          </Card>
        );

      case "low_stock_watchlist":
        return (
          <Card>
            <CardHeader
              title={t("dashboard.lowStockWatchlist")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate("/resources")}>
                  {t("common.viewAll")} <ArrowUpRight size={13} aria-hidden="true" />
                </Button>
              }
            />
            <CardBody className="p-0">
              {lowStockResources.length === 0 ? (
                <p className="p-5 text-xs text-[var(--text-muted)]">{t("dashboard.allSuppliesAreAboveReorder")}</p>
              ) : (
                <ul className="divide-y divide-[var(--border-light)]">
                  {lowStockResources.slice(0, 6).map((r) => (
                    <li key={r._id} className="px-5 py-3 flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">{r.name}</span>
                      <span className="font-mono tabular-nums text-[var(--status-danger-text)]">
                        {r.stockQuantity.toLocaleString()} {r.unit ?? t("dashboard.unitsWord")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        );

      case "expiring_lots":
        return (
          <Card>
            <CardHeader
              title={t("dashboard.expiringQaLots")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate("/lots")}>
                  {t("common.viewAll")} <ArrowUpRight size={13} aria-hidden="true" />
                </Button>
              }
            />
            <CardBody className="p-0">
              {!lots || lots.length === 0 ? (
                <p className="p-5 text-xs text-[var(--text-muted)]">{t("dashboard.noLotsTrackedYet")}</p>
              ) : (
                <ul className="divide-y divide-[var(--border-light)]">
                  {lots
                    .filter((l) => l.quantity > 0 && (l.status !== "ACTIVE" || l.expiresAt !== undefined))
                    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
                    .slice(0, 6)
                    .map((l) => (
                      <li key={l._id} className="px-5 py-3 flex items-center justify-between text-xs">
                        <span className="font-mono font-medium text-[var(--text-primary)]">{l.lotNumber}</span>
                        <span className="text-[var(--text-secondary)]">
                          {l.status !== "ACTIVE" ? `${t(`lots.status_${l.status}`)} ` : ""}
                          {l.expiresAt ? `${t("allocations.exp")} ${formatDay(l.expiresAt)}` : ""}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </CardBody>
          </Card>
        );

      case "open_orders":
        return (
          <Card>
            <CardHeader
              title={t("dashboard.openOrders")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate("/sales-orders")}>
                  {t("dashboard.orders")} <ArrowUpRight size={13} aria-hidden="true" />
                </Button>
              }
            />
            <CardBody className="p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">{t("dashboard.openSalesOrders")}</span>
                <span className="font-mono font-semibold tabular-nums">
                  {(salesOrders ?? []).filter((o) => o.status !== "SHIPPED" && o.status !== "CANCELLED").length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">{t("dashboard.pendingPurchaseOrders")}</span>
                <span className="font-mono font-semibold tabular-nums">
                  {(purchaseOrders ?? []).filter((o) => o.status !== "RECEIVED" && o.status !== "CANCELLED").length}
                </span>
              </div>
            </CardBody>
          </Card>
        );

      case "activity_feed":
        return (
          <Card>
            <CardHeader
              title={t("dashboard.recentActivity")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate("/audit-log")}>
                  {t("dashboard.auditLog")} <ArrowUpRight size={13} aria-hidden="true" />
                </Button>
              }
            />
            <CardBody className="p-0">
              {!recentActivity || recentActivity.length === 0 ? (
                <p className="p-5 text-xs text-[var(--text-muted)]">{t("dashboard.noRecentActivity")}</p>
              ) : (
                <ul className="divide-y divide-[var(--border-light)]">
                  {recentActivity.map((log) => (
                    <li key={log._id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">{describeAction(log.action)}</span>
                      <span className="font-mono text-[var(--text-muted)]">
                        {formatDate(log.timestamp)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        );

      case "saved_report":
        return (
          <Card>
            <CardHeader
              title={t("dashboard.inventoryValuationSnapshot")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate("/reports")}>
                  {t("nav.reports")} <ArrowUpRight size={13} aria-hidden="true" />
                </Button>
              }
            />
            <CardBody className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <p className="text-[var(--text-muted)]">{t("dashboard.method")}</p>
                <p className="font-mono font-semibold mt-1">{valuationReport?.method ?? "—"}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">{t("dashboard.itemsValue")}</p>
                <p className="font-mono font-semibold tabular-nums mt-1">
                  {money(valuationReport?.totalItemsValue)}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">{t("dashboard.totalValuation")}</p>
                <p className="font-mono font-semibold tabular-nums mt-1">
                  {money(valuationReport?.totalInventoryValue)}
                </p>
              </div>
            </CardBody>
          </Card>
        );

      case "ai_recommendations":
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader
                title={t("dashboard.recentAllocations")}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => navigate("/allocations")}>
                    {t("common.viewAll")}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Button>
                }
              />
              <CardBody className="p-0">
                {isLoading && recentAllocations.length === 0 ? (
                  <SkeletonBlock height={160} label={t("dashboard.loadingAllocations")} />
                ) : recentAllocations.length === 0 ? (
                  <div className="p-5">
                    <EmptyState
                      icon={<GitMerge size={20} />}
                      title={t("allocations.noAllocationsYet")}
                      description={t("pageText.dashboardAllocationsEmpty")}
                      action={
                        <Button variant="secondary" size="sm" onClick={() => navigate("/allocations")}>
                          {t("dashboard.createAllocation")}
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-light)]">
                    {recentAllocations.map((al) => (
                      <li key={al._id}>
                        <button
                          type="button"
                          onClick={() => navigate(`/allocations/${al._id}`)}
                          className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-[var(--surface-hover)] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                              {al.itemName ?? "—"} → {al.warehouseName ?? "—"}
                            </p>
                            <p className="text-xs font-mono text-[var(--text-muted)] mt-0.5">
                              {formatDate(al.createdAt)}
                            </p>
                          </div>
                          <span className="text-xs font-mono font-semibold tabular-nums text-[var(--text-primary)] flex-shrink-0">
                            {t("listCommon.units", { n: formatNumber(al.allocatedQuantity ?? 0) })}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title={t("dashboard.operationalInsights")}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => navigate("/ai-insights")}>
                    {t("common.viewAll")}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Button>
                }
              />
              <CardBody>
                {isLoading && topSuggestions.length === 0 ? (
                  <SkeletonBlock height={160} label={t("dashboard.loadingInsights")} />
                ) : topSuggestions.length === 0 ? (
                  <EmptyState
                    icon={<Lightbulb size={20} />}
                    title={t("dashboard.noInsightsAvailable")}
                    description={t("pageText.dashboardInsightsEmpty")}
                  />
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {topSuggestions.map((s, i) => {
                      const sev = SEV_STYLE[s.severity] ?? SEV_STYLE.info;
                      const Icon = s.severity === "info" ? Info : AlertTriangle;
                      return (
                        <div
                          key={i}
                          className="py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex items-start gap-2.5">
                            <Icon
                              size={15}
                              className="mt-0.5 flex-shrink-0"
                              style={{ color: sev.text }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--text-primary)]">
                                <span className="sr-only">{t(`dashboard.severity_${s.severity}`)}: </span>
                                {s.title}
                              </p>
                              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                                {s.message}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        );
    }
  }

  return (
    <div className="space-y-6">
      <AnnouncementBanner />
      <PageHeader
        title={t("dashboard.title")}
        description={t("dashboard.overview", { warehouses: domain.terms.warehouses.toLowerCase(), items: domain.terms.items.toLowerCase(), resources: domain.terms.resources.toLowerCase() })}
        actions={
          <>
            {canManage && (
              <Button
                variant={editMode ? "primary" : "secondary"}
                onClick={() => (editMode ? leaveDraft("done") : startEditing())}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
                {editMode ? t("dashboard.doneEditing") : t("dashboard.customize")}
              </Button>
            )}
            {canManage && (
              <Button variant="secondary" onClick={() => navigate("/warehouses")}>
                <Plus size={15} aria-hidden="true" />
                {t("dashboard.newWarehouse")}
              </Button>
            )}
            <Button variant="primary" onClick={() => navigate("/allocations")}>
              <Plus size={15} aria-hidden="true" />
              {t("dashboard.newAllocation")}
            </Button>
          </>
        }
      />

      {editMode && canManage && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                {t("dashboard.editingScope")}
                <select
                  aria-label={t("dashboard.layoutScope")}
                  value={editScopeKey}
                  onChange={(e) => leaveDraft(e.target.value as EditScopeKey)}
                  className="input text-xs ml-2 w-48 py-1"
                >
                  <option value="org">{t("dashboard.organizationDefault")}</option>
                  {role === "ADMIN" && <option value="role:ADMIN">{t("dashboard.roleAdmin")}</option>}
                  <option value="role:MANAGER">{t("dashboard.roleManager")}</option>
                  <option value="role:OPERATOR">{t("dashboard.roleOperator")}</option>
                  <option value="user">{t("dashboard.myPersonalLayout")}</option>
                </select>
              </label>

              <Button variant="secondary" size="sm" onClick={() => setShowAdd((v) => !v)} aria-expanded={showAdd}>
                <Plus size={13} aria-hidden="true" /> {t("dashboard.addWidget")}
              </Button>
              <Button variant="ghost" size="sm" onClick={undoDraft} disabled={!canUndo} aria-label={t("dashboard.undo")} title={t("dashboard.undo")}>
                <Undo2 size={14} aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="sm" onClick={redoDraft} disabled={!canRedo} aria-label={t("dashboard.redo")} title={t("dashboard.redo")}>
                <Redo2 size={14} aria-hidden="true" />
              </Button>
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                {t("dashboard.previewAs")}
                <select
                  value={previewRole}
                  onChange={(e) => setPreviewRole(e.target.value as typeof previewRole)}
                  className="input text-xs ml-2 w-32 py-1"
                >
                  <option value="">{t("dashboard.previewMe")}</option>
                  <option value="ADMIN">{previewRoleName.ADMIN}</option>
                  <option value="MANAGER">{previewRoleName.MANAGER}</option>
                  <option value="OPERATOR">{previewRoleName.OPERATOR}</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleResetLayout} loading={savingLayout}>
                <RotateCcw size={13} aria-hidden="true" /> {t("dashboard.resetDefault")}
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveLayout} loading={savingLayout}>
                <Save size={13} aria-hidden="true" /> {t("dashboard.saveLayout")}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {editMode && canManage && showAdd && (
        <AddWidgetPanel
          onClose={() => setShowAdd(false)}
          catalog={permittedCatalog}
          onAdd={(def) => {
            if ((draftWidgets ?? serverWidgets).length >= 30) return addToast(t("dashboard.tooManyWidgets"), "error");
            addWidget(def.type);
            addToast(t("dashboard.widgetAdded", { name: widgetTitle(def.type) }), "success");
          }}
        />
      )}

      {showChecklist && (
        <FirstRunChecklist
          steps={checklistSteps}
          onDismiss={dismissChecklist}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-6 gap-6">
        {displayWidgets.map((w, idx) => {
          // Full-width widgets span the row; half-width ones pair up as wide + narrow, alternating.
          const narrowBefore = displayWidgets.slice(0, idx).filter((x) => x.w !== 2).length;
          const span = w.w === 2 ? "lg:col-span-6" : narrowBefore % 4 === 0 || narrowBefore % 4 === 3 ? "lg:col-span-4" : "lg:col-span-2";
          return (
          <div
            key={w.id}
            data-widget-id={w.id}
            className={`stagger-in ${span} ${draggingId === w.id ? "opacity-60 ring-2 ring-[var(--highlight)] rounded-xl" : ""} ${editMode && hiddenForPreview(w.type) ? "opacity-40" : ""}`}
            style={{ "--i": idx, ...(isWidgetAccent(w.config?.accent) ? { "--chart-1": WIDGET_ACCENTS[w.config.accent], "--accent": WIDGET_ACCENTS[w.config.accent] } : {}) } as React.CSSProperties}
          >
            {editMode && (
              <div className="mb-1.5 flex items-center justify-between px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface-subtle)] text-xs">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                  <button
                    type="button"
                    aria-label={t("dashboard.dragHandle", { name: widgetTitle(w.type) })}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      markDraft(); // the whole drag becomes one undo step
                      setDraggingId(w.id);
                    }}
                    onKeyDown={(e) => handleGripKey(e, idx)}
                    style={{ touchAction: "none" }}
                    className={`rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] ${draggingId === w.id ? "cursor-grabbing" : "cursor-grab"}`}
                  >
                    <GripVertical size={14} aria-hidden="true" />
                  </button>
                  {widgetTitle(w.type)}
                  {hiddenForPreview(w.type) && (
                    <span className="rounded bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-warning-text)]">
                      {t("dashboard.hiddenFor", { role: previewRole ? previewRoleName[previewRole] : "" })}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (titleEditId !== w.id) markDraft();
                      setTitleEditId((cur) => (cur === w.id ? null : w.id));
                    }}
                    title={t("dashboard.customTitle")}
                    aria-label={t("dashboard.customTitle")}
                    aria-expanded={titleEditId === w.id}
                    className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setColourEditId((cur) => (cur === w.id ? null : w.id))}
                    title={t("dashboard.widgetColour")}
                    aria-label={t("dashboard.widgetColour")}
                    aria-expanded={colourEditId === w.id}
                    className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]"
                  >
                    <Palette size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleWidth(idx)}
                    title={t("dashboard.toggleWidth1Or2")}
                    aria-label={t("dashboard.toggleWidth1Or2")}
                    className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]"
                  >
                    <Columns2 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeWidget(idx)}
                    title={t("dashboard.removeWidget")}
                    aria-label={t("dashboard.removeWidget")}
                    className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--status-danger-text)]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            )}
            {editMode && colourEditId === w.id && (
              <div role="group" aria-label={t("dashboard.widgetColour")} className="mb-1.5 flex flex-wrap items-center gap-2 rounded border border-[var(--border)] px-2 py-1.5">
                <button type="button" onClick={() => setWidgetAccent(idx, null)} aria-pressed={!isWidgetAccent(w.config?.accent)} className={`rounded-full border px-2 py-0.5 text-[11px] ${!isWidgetAccent(w.config?.accent) ? "border-[var(--text-primary)] text-[var(--text-primary)]" : "border-[var(--border)] text-[var(--text-secondary)]"}`}>
                  {t("dashboard.colourDefault")}
                </button>
                {(Object.keys(WIDGET_ACCENTS) as WidgetAccent[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setWidgetAccent(idx, id)}
                    aria-label={t(`dashboard.colours.${id}`)}
                    aria-pressed={w.config?.accent === id}
                    title={t(`dashboard.colours.${id}`)}
                    className={`h-6 w-6 rounded-full border-2 ${w.config?.accent === id ? "border-[var(--text-primary)]" : "border-transparent"}`}
                    style={{ background: WIDGET_ACCENTS[id] }}
                  />
                ))}
              </div>
            )}
            {editMode && titleEditId === w.id && (
              <input
                type="text"
                autoFocus
                maxLength={60}
                value={typeof w.config?.title === "string" ? w.config.title : ""}
                onChange={(e) => setWidgetTitle(idx, e.target.value)}
                placeholder={t("dashboard.customTitlePlaceholder")}
                aria-label={t("dashboard.customTitle")}
                className="input text-xs w-full mb-1.5"
              />
            )}
            {typeof w.config?.title === "string" && w.config.title && (
              <h2 className="mb-2 font-display text-lg text-[var(--text-primary)]">{w.config.title}</h2>
            )}
            {renderWidget(w)}
          </div>
          );
        })}
      </div>
      <ConfirmDialog
        open={discardTo !== null}
        onClose={() => setDiscardTo(null)}
        onConfirm={() => discardTo && leaveDraft(discardTo, true)}
        title={t("dashboard.discardTitle")}
        message={t("dashboard.discardMessage")}
        confirmLabel={t("dashboard.discardConfirm")}
      />
    </div>
  );
}
