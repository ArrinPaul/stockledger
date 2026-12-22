import { useOrganization } from "../contexts/OrganizationContext";
import { isModuleEnabled, type ModuleId } from "../../../convex/lib/modules";

/** Which dashboard widgets belong to an optional module. Widgets not listed here are always available. */
export const WIDGET_MODULE: Record<string, ModuleId> = {
  expiring_lots: "lots",
  open_orders: "salesOrders",
  ai_recommendations: "aiInsights",
};

/** Which page belongs to which optional module. */
export const ROUTE_MODULE: Record<string, ModuleId> = {
  "/lots": "lots",
  "/expiry": "lots",
  "/sales-orders": "salesOrders",
  "/work-orders": "workOrders",
  "/cycle-counts": "cycleCounts",
  "/ai-insights": "aiInsights",
};

/** Is this optional module switched on for the current organization? Everything is on until an admin chooses otherwise. */
export function useModules() {
  const { selectedOrganization } = useOrganization();
  const enabled = selectedOrganization?.enabledModules;
  return {
    enabled,
    isEnabled: (id: ModuleId) => isModuleEnabled(enabled, id),
  };
}
