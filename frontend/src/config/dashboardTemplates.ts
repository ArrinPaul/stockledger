import type { IndustryProfile, Role } from "../types";
import i18n from "../i18n";

export type DashboardWidgetType =
  | "kpi_strip"
  | "quick_actions"
  | "warehouse_util_chart"
  | "item_pie_chart"
  | "resource_stock_chart"
  | "allocation_history_chart"
  | "capacity_heatmap"
  | "expiring_lots"
  | "low_stock_watchlist"
  | "open_orders"
  | "activity_feed"
  | "ai_recommendations"
  | "saved_report"
  | "setup_hub";

export interface DashboardWidgetInstance {
  id: string;
  type: DashboardWidgetType;
  x: number;
  y: number;
  w: number; // 1 = half width, 2 = full width
  h: number;
  config?: Record<string, unknown>;
}

export interface WidgetDefinition {
  type: DashboardWidgetType;
  title: string;
  description: string;
  defaultW: 1 | 2;
  defaultH: number;
  requiredRoles: Role[];
  category: "Overview" | "Charts" | "Operations" | "Alerts";
}

const ALL: Role[] = ["ADMIN", "MANAGER", "OPERATOR"];
const MANAGE: Role[] = ["ADMIN", "MANAGER"];

export const WIDGET_CATALOG: WidgetDefinition[] = [
  {
    type: "kpi_strip",
    title: "KPI summary strip",
    description: "Warehouses, tracked items, resource supplies, and total allocations",
    defaultW: 2,
    defaultH: 1,
    requiredRoles: ALL,
    category: "Overview",
  },
  {
    type: "warehouse_util_chart",
    title: "Warehouse utilization",
    description: "Capacity used vs. available across all facilities",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Charts",
  },
  {
    type: "item_pie_chart",
    title: "Item status breakdown",
    description: "Distribution of inventory items by current status",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Charts",
  },
  {
    type: "resource_stock_chart",
    title: "Supply stock levels",
    description: "Current stock quantities across resources and materials",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Charts",
  },
  {
    type: "allocation_history_chart",
    title: "Allocation activity",
    description: "Recent stock allocation volume over time",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Charts",
  },
  {
    type: "capacity_heatmap",
    title: "Capacity heatmap",
    description: "Facility-by-facility utilization heatmap",
    defaultW: 2,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Charts",
  },
  {
    type: "low_stock_watchlist",
    title: "Low-stock watchlist",
    description: "Supplies at or below their minimum reorder threshold",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Alerts",
  },
  {
    type: "expiring_lots",
    title: "Expiring & QA lots",
    description: "Lots approaching expiry or currently on QA hold / recall",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Alerts",
  },
  {
    type: "open_orders",
    title: "Open orders",
    description: "Active sales orders and pending purchase orders",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Operations",
  },
  {
    type: "activity_feed",
    title: "Recent activity feed",
    description: "Latest audit log events across the organization",
    defaultW: 1,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Operations",
  },
  {
    type: "quick_actions",
    title: "Quick actions",
    description: "Shortcuts to allocations, sales orders, cycle counts, and lots",
    defaultW: 2,
    defaultH: 1,
    requiredRoles: ALL,
    category: "Operations",
  },
  {
    type: "ai_recommendations",
    title: "AI recommendations",
    description: "Prioritized capacity, reorder, and risk suggestions",
    defaultW: 2,
    defaultH: 2,
    requiredRoles: ALL,
    category: "Alerts",
  },
  {
    type: "saved_report",
    title: "Valuation & summary report",
    description: "Inventory valuation snapshot (Managers & Admins)",
    defaultW: 2,
    defaultH: 2,
    requiredRoles: MANAGE,
    category: "Overview",
  },
  {
    type: "setup_hub",
    title: "Quick setup",
    description: "One-click shortcuts to templates, modules, branding and team (Admins)",
    defaultW: 2,
    defaultH: 1,
    requiredRoles: ["ADMIN"],
    category: "Overview",
  },
];

const DEFAULT_CORE_WIDGETS: DashboardWidgetInstance[] = [
  { id: "w-kpi", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 },
  { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 1, w: 1, h: 2 },
  { id: "w-pie", type: "item_pie_chart", x: 1, y: 1, w: 1, h: 2 },
  { id: "w-res", type: "resource_stock_chart", x: 0, y: 3, w: 1, h: 2 },
  { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
  { id: "w-ai", type: "ai_recommendations", x: 0, y: 5, w: 2, h: 2 },
];

export const INDUSTRY_DEFAULT_LAYOUTS: Record<IndustryProfile, DashboardWidgetInstance[]> = {
  AGRICULTURE: DEFAULT_CORE_WIDGETS,
  GENERAL: DEFAULT_CORE_WIDGETS,
  RETAIL: [
    { id: "w-kpi", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 },
    { id: "w-orders", type: "open_orders", x: 0, y: 1, w: 1, h: 2 },
    { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
    { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 3, w: 1, h: 2 },
    { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
    { id: "w-ai", type: "ai_recommendations", x: 0, y: 5, w: 2, h: 2 },
  ],
  MANUFACTURING: [
    { id: "w-kpi", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 },
    { id: "w-res", type: "resource_stock_chart", x: 0, y: 1, w: 1, h: 2 },
    { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
    { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 3, w: 1, h: 2 },
    { id: "w-orders", type: "open_orders", x: 1, y: 3, w: 1, h: 2 },
    { id: "w-ai", type: "ai_recommendations", x: 0, y: 5, w: 2, h: 2 },
  ],
  COLD_CHAIN: [
    { id: "w-kpi", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 },
    { id: "w-exp", type: "expiring_lots", x: 0, y: 1, w: 1, h: 2 },
    { id: "w-wh", type: "warehouse_util_chart", x: 1, y: 1, w: 1, h: 2 },
    { id: "w-pie", type: "item_pie_chart", x: 0, y: 3, w: 1, h: 2 },
    { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
    { id: "w-ai", type: "ai_recommendations", x: 0, y: 5, w: 2, h: 2 },
  ],
};

export function getDefaultDashboardWidgets(industry?: IndustryProfile): DashboardWidgetInstance[] {
  return (INDUSTRY_DEFAULT_LAYOUTS[industry ?? "AGRICULTURE"] ?? DEFAULT_CORE_WIDGETS).map((w) => ({
    ...w,
  }));
}

/** Widget name and one-line description in the current language (the catalog text is the English fallback). */
export function widgetTitle(type: string): string {
  const def = WIDGET_CATALOG.find((d) => d.type === type);
  return i18n.t(`dashboard.widgetCatalog.${type}.title`, { defaultValue: def?.title ?? type });
}
export function widgetDescription(type: string): string {
  const def = WIDGET_CATALOG.find((d) => d.type === type);
  return i18n.t(`dashboard.widgetCatalog.${type}.description`, { defaultValue: def?.description ?? "" });
}
