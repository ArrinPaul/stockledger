import { createContext, useContext, useMemo, useCallback, type ReactNode } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import i18n from "../i18n";
import type { Id } from "../../../convex/_generated/dataModel";
import { useOrganization } from "./OrganizationContext";
import type { 
  Warehouse, Item, Resource, Allocation, AuditLog, 
  ItemResource, Suggestion, ItemStatus, ResourceType, CustomFieldValue 
} from "../types";

// Smart warehouse recommendation type
export interface WarehouseRecommendation {
  warehouse: Warehouse;
  remainingCapacity: number;
  utilization: number;
  reason: string;
}

interface DataContextType {
  // Organization
  organizationId: Id<"organizations"> | null;
  organizationName: string | undefined;
  
  // Warehouses
  warehouses: Warehouse[] | undefined;
  createWarehouse: (data: { name: string; location: string; totalCapacity: number; customFields?: Record<string, CustomFieldValue> }) => Promise<void>;
  updateWarehouse: (id: Id<"warehouses">, data: { name?: string; location?: string; totalCapacity?: number; customFields?: Record<string, CustomFieldValue> }) => Promise<void>;
  deleteWarehouse: (id: Id<"warehouses">) => Promise<void>;
  getWarehouse: (id: Id<"warehouses">) => Warehouse | undefined;
  
  // Items / Items
  items: Item[] | undefined;
  createItem: (data: { name: string; quantity: number; status?: ItemStatus; sku?: string; category?: string; categoryId?: Id<"itemCategories">; parentItemId?: Id<"items">; variantAttributes?: Record<string, string>; unit?: string; unitCost?: number; customFields?: Record<string, CustomFieldValue> }) => Promise<void>;
  updateItem: (id: Id<"items">, data: { name?: string; quantity?: number; status?: ItemStatus; sku?: string | null; category?: string | null; categoryId?: Id<"itemCategories"> | null; variantAttributes?: Record<string, string> | null; unit?: string | null; unitCost?: number | null; customFields?: Record<string, CustomFieldValue> }) => Promise<void>;
  deleteItem: (id: Id<"items">) => Promise<void>;
  getItem: (id: Id<"items">) => Item | undefined;
  
  // Resources
  resources: Resource[] | undefined;
  createResource: (data: { name: string; type: ResourceType; stockQuantity: number; unit?: string; unitCost?: number; minStockThreshold?: number; reorderQuantity?: number; supplierId?: Id<"suppliers"> }) => Promise<void>;
  updateResource: (id: Id<"resources">, data: { name?: string; type?: ResourceType; stockQuantity?: number; unit?: string | null; unitCost?: number | null; minStockThreshold?: number | null; reorderQuantity?: number | null; supplierId?: Id<"suppliers"> | null }) => Promise<void>;
  deleteResource: (id: Id<"resources">) => Promise<void>;
  adjustStock: (id: Id<"resources">, delta: number) => Promise<void>;
  getResource: (id: Id<"resources">) => Resource | undefined;
  
  // Item-Resource linking
  itemResources: ItemResource[] | undefined;
  linkResource: (itemId: Id<"items">, resourceId: Id<"resources">, requiredQuantity: number) => Promise<void>;
  unlinkResource: (itemId: Id<"items">, resourceId: Id<"resources">) => Promise<void>;
  getResourcesForItem: (itemId: Id<"items">) => Array<ItemResource & { resource?: Resource }>;
  getItemsForResource: (resourceId: Id<"resources">) => Array<ItemResource & { item?: Item }>;
  
  // Allocations
  allocations: Allocation[] | undefined;
  allocate: (itemId: Id<"items">, warehouseId: Id<"warehouses">, quantity: number, opts?: { batchNumber?: string; expiresAt?: number; binId?: Id<"storageBins"> }) => Promise<void>;
  deallocate: (id: Id<"allocations">) => Promise<void>;
  getAllocationsForWarehouse: (warehouseId: Id<"warehouses">) => Allocation[];
  getAllocationsForItem: (itemId: Id<"items">) => Allocation[];
  
  // Audit Logs
  auditLogs: AuditLog[] | undefined;
  
  // AI Suggestions
  suggestions: Suggestion[];
  recommendWarehouse: (itemId: Id<"items">, quantity: number) => WarehouseRecommendation[];
  
  // Loading states
  isLoading: boolean;
}

const DataContext = createContext<DataContextType | null>(null);

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used within DataProvider");
  return ctx;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { currentOrgId } = useOrganization();

  // Queries
  const warehouses = useQuery(
    api.warehouses.listWarehouses,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as Warehouse[] | undefined;
  
  const items = useQuery(
    api.items.listItems,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as Item[] | undefined;
  
  const resources = useQuery(
    api.resources.listResources,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as Resource[] | undefined;
  
  const itemResources = useQuery(
    api.resources.listItemResources,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as ItemResource[] | undefined;
  
  const allocations = useQuery(
    api.allocations.listAllocations,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as Allocation[] | undefined;
  
  const auditLogs = useQuery(
    api.auditLogs.listAuditLogs,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  ) as AuditLog[] | undefined;

  const currentOrg = useQuery(
    api.organizations.getOrganization,
    currentOrgId ? { id: currentOrgId } : "skip"
  );

  // Mutations
  const createWarehouseMutation = useMutation(api.warehouses.createWarehouse);
  const updateWarehouseMutation = useMutation(api.warehouses.updateWarehouse);
  const deleteWarehouseMutation = useMutation(api.warehouses.deleteWarehouse);
  
  const createItemMutation = useMutation(api.items.createItem);
  const updateItemMutation = useMutation(api.items.updateItem);
  const deleteItemMutation = useMutation(api.items.deleteItem);
  
  const createResourceMutation = useMutation(api.resources.createResource);
  const updateResourceMutation = useMutation(api.resources.updateResource);
  const deleteResourceMutation = useMutation(api.resources.deleteResource);
  const adjustStockMutation = useMutation(api.resources.adjustStock);
  
  const linkResourceMutation = useMutation(api.resources.linkResourceToItem);
  const unlinkResourceMutation = useMutation(api.resources.unlinkResourceFromItem);
  
  const allocateMutation = useMutation(api.allocations.allocateItemToWarehouse);
  const deallocateMutation = useMutation(api.allocations.deallocate);

  // Warehouse operations
  const createWarehouse = useCallback(async (data: { name: string; location: string; totalCapacity: number; customFields?: Record<string, CustomFieldValue> }) => {
    if (!currentOrgId) throw new Error("No organization selected");
    await createWarehouseMutation({
      ...data,
      organizationId: currentOrgId,
    });
  }, [currentOrgId, createWarehouseMutation]);

  const updateWarehouse = useCallback(async (id: Id<"warehouses">, data: { name?: string; location?: string; totalCapacity?: number; customFields?: Record<string, CustomFieldValue> }) => {
    await updateWarehouseMutation({ id, ...data });
  }, [updateWarehouseMutation]);

  const deleteWarehouse = useCallback(async (id: Id<"warehouses">) => {
    await deleteWarehouseMutation({ id });
  }, [deleteWarehouseMutation]);

  const getWarehouse = useCallback((id: Id<"warehouses">) => {
    return warehouses?.find((w) => w._id === id);
  }, [warehouses]);

  // Item operations
  const createItem = useCallback(async (data: { name: string; quantity: number; status?: ItemStatus; sku?: string; category?: string; categoryId?: Id<"itemCategories">; parentItemId?: Id<"items">; variantAttributes?: Record<string, string>; unit?: string; baseUnitId?: Id<"unitDefinitions">; purchaseUnitId?: Id<"unitDefinitions">; salesUnitId?: Id<"unitDefinitions">; unitCost?: number; customFields?: Record<string, CustomFieldValue> }) => {
    if (!currentOrgId) throw new Error("No organization selected");
    await createItemMutation({
      ...data,
      organizationId: currentOrgId,
    });
  }, [currentOrgId, createItemMutation]);

  const updateItem = useCallback(async (id: Id<"items">, data: { name?: string; quantity?: number; status?: ItemStatus; sku?: string | null; category?: string | null; categoryId?: Id<"itemCategories"> | null; variantAttributes?: Record<string, string> | null; unit?: string | null; baseUnitId?: Id<"unitDefinitions"> | null; purchaseUnitId?: Id<"unitDefinitions"> | null; salesUnitId?: Id<"unitDefinitions"> | null; unitCost?: number | null; customFields?: Record<string, CustomFieldValue> }) => {
    await updateItemMutation({ id, ...data });
  }, [updateItemMutation]);

  const deleteItem = useCallback(async (id: Id<"items">) => {
    await deleteItemMutation({ id });
  }, [deleteItemMutation]);

  const getItem = useCallback((id: Id<"items">) => {
    return items?.find((c) => c._id === id);
  }, [items]);

  // Resource operations
  const createResource = useCallback(async (data: { name: string; type: ResourceType; stockQuantity: number; unit?: string; unitCost?: number; minStockThreshold?: number; reorderQuantity?: number; supplierId?: Id<"suppliers"> }) => {
    if (!currentOrgId) throw new Error("No organization selected");
    await createResourceMutation({
      ...data,
      organizationId: currentOrgId,
    });
  }, [currentOrgId, createResourceMutation]);

  const updateResource = useCallback(async (id: Id<"resources">, data: { name?: string; type?: ResourceType; stockQuantity?: number; unit?: string | null; unitCost?: number | null; minStockThreshold?: number | null; reorderQuantity?: number | null; supplierId?: Id<"suppliers"> | null }) => {
    await updateResourceMutation({ id, ...data });
  }, [updateResourceMutation]);

  const deleteResource = useCallback(async (id: Id<"resources">) => {
    await deleteResourceMutation({ id });
  }, [deleteResourceMutation]);

  const adjustStock = useCallback(async (id: Id<"resources">, delta: number) => {
    await adjustStockMutation({ id, delta });
  }, [adjustStockMutation]);

  const getResource = useCallback((id: Id<"resources">) => {
    return resources?.find((r) => r._id === id);
  }, [resources]);

  // Item-Resource linking
  const linkResource = useCallback(async (itemId: Id<"items">, resourceId: Id<"resources">, requiredQuantity: number) => {
    await linkResourceMutation({ itemId, resourceId, requiredQuantity });
  }, [linkResourceMutation]);

  const unlinkResource = useCallback(async (itemId: Id<"items">, resourceId: Id<"resources">) => {
    await unlinkResourceMutation({ itemId, resourceId });
  }, [unlinkResourceMutation]);

  const getResourcesForItem = useCallback((itemId: Id<"items">) => {
    if (!itemResources || !resources) return [];
    return itemResources
      .filter((cr) => cr.itemId === itemId)
      .map((cr) => ({
        ...cr,
        resource: resources.find((r) => r._id === cr.resourceId),
      }));
  }, [itemResources, resources]);

  const getItemsForResource = useCallback((resourceId: Id<"resources">) => {
    if (!itemResources || !items) return [];
    return itemResources
      .filter((cr) => cr.resourceId === resourceId)
      .map((cr) => ({
        ...cr,
        item: items.find((c) => c._id === cr.itemId),
      }));
  }, [itemResources, items]);

  // Allocation operations
  const allocate = useCallback(async (itemId: Id<"items">, warehouseId: Id<"warehouses">, quantity: number, opts?: { batchNumber?: string; expiresAt?: number; binId?: Id<"storageBins"> }) => {
    if (!currentOrgId) throw new Error("No organization selected");
    await allocateMutation({
      itemId,
      warehouseId,
      quantity,
      batchNumber: opts?.batchNumber,
      expiresAt: opts?.expiresAt,
      binId: opts?.binId,
      organizationId: currentOrgId,
    });
  }, [currentOrgId, allocateMutation]);

  const deallocate = useCallback(async (id: Id<"allocations">) => {
    await deallocateMutation({ id });
  }, [deallocateMutation]);

  const getAllocationsForWarehouse = useCallback((warehouseId: Id<"warehouses">) => {
    if (!allocations) return [];
    return allocations.filter((a) => a.warehouseId === warehouseId);
  }, [allocations]);

  const getAllocationsForItem = useCallback((itemId: Id<"items">) => {
    if (!allocations) return [];
    return allocations.filter((a) => a.itemId === itemId);
  }, [allocations]);

  // Smart warehouse recommendation (Phase 4.4)
  const recommendWarehouse = useCallback((_itemId: Id<"items">, quantity: number): WarehouseRecommendation[] => {
    if (!warehouses) return [];
    
    return warehouses
      .map((wh) => {
        const remaining = wh.totalCapacity - wh.usedCapacity;
        const util = wh.totalCapacity > 0 ? Math.round((wh.usedCapacity / wh.totalCapacity) * 100) : 100;
        let reason = "";
        if (remaining >= quantity) {
          if (util < 50) reason = "Low utilization — plenty of room";
          else if (util < 80) reason = "Good balance of space available";
          else reason = "Tight fit but sufficient capacity";
        }
        return { warehouse: wh, remainingCapacity: remaining, utilization: util, reason };
      })
      .filter((r) => r.remainingCapacity >= quantity && r.reason)
      .sort((a, b) => a.utilization - b.utilization)
      .slice(0, 3);
  }, [warehouses]);

  // AI Suggestions — auto-refresh on data changes (Phase 4.6)
  const suggestions: Suggestion[] = useMemo(() => {
    if (!warehouses || !resources || !items || !allocations) return [];
    
    const s: Suggestion[] = [];

    // Warehouse utilization warnings (4.2)
    for (const wh of warehouses) {
      const util = wh.totalCapacity > 0 ? (wh.usedCapacity / wh.totalCapacity) * 100 : 0;
      if (util > 95) {
        s.push({
          type: "OPTIMIZATION",
          title: i18n.t("insights.criticalFull", { name: wh.name }),
          message: i18n.t("insights.criticalFullMsg", { name: wh.name, pct: util.toFixed(1) }),
          severity: "critical",
        });
      } else if (util > 80) {
        s.push({
          type: "OPTIMIZATION",
          title: i18n.t("insights.highUtil", { name: wh.name }),
          message: i18n.t("insights.highUtilMsg", { name: wh.name, pct: util.toFixed(1) }),
          severity: "warning",
        });
      } else if (util < 20 && wh.usedCapacity > 0) {
        s.push({
          type: "OPTIMIZATION",
          title: i18n.t("insights.underUtil", { name: wh.name }),
          message: i18n.t("insights.underUtilMsg", { name: wh.name, pct: util.toFixed(1) }),
          severity: "info",
        });
      }
    }

    // Resource depletion warnings (4.3)
    for (const r of resources) {
      if (r.stockQuantity <= 0) {
        s.push({
          type: "DEPLETION_WARNING",
          title: i18n.t("insights.outOfStock", { name: r.name }),
          message: i18n.t("insights.outOfStockMsg", { name: r.name, type: r.type }),
          severity: "critical",
        });
      } else if (r.stockQuantity < 50) {
        s.push({
          type: "DEPLETION_WARNING",
          title: i18n.t("insights.lowStock", { name: r.name }),
          message: i18n.t("insights.lowStockMsg", { name: r.name, qty: r.stockQuantity }),
          severity: "warning",
        });
      }
    }

    // Redistribution targets (4.2 enhancement)
    const overloaded = warehouses.filter((wh) => wh.totalCapacity > 0 && (wh.usedCapacity / wh.totalCapacity) > 0.9);
    const underutilized = warehouses
      .filter((wh) => wh.totalCapacity > 0 && (wh.usedCapacity / wh.totalCapacity) < 0.5)
      .sort((a, b) => (a.usedCapacity / a.totalCapacity) - (b.usedCapacity / b.totalCapacity));

    if (overloaded.length > 0 && underutilized.length > 0) {
      s.push({
        type: "RECOMMENDATION",
        title: i18n.t("insights.redistribute"),
        message: i18n.t("insights.redistributeMsg", { from: overloaded.map((w) => w.name).join(", "), to: underutilized.slice(0, 2).map((w) => i18n.t("insights.nameFree", { name: w.name, n: (w.totalCapacity - w.usedCapacity).toLocaleString() })).join(", ") }),
        severity: "warning",
        data: { overloaded: overloaded.map((w) => w._id), targets: underutilized.slice(0, 2).map((w) => w._id) },
      });
    }

    // Best warehouses for new allocations
    const bestOptions = warehouses
      .filter((wh) => wh.totalCapacity > 0 && (wh.usedCapacity / wh.totalCapacity) < 0.5)
      .sort((a, b) => (a.usedCapacity / a.totalCapacity) - (b.usedCapacity / b.totalCapacity))
      .slice(0, 3);
    if (bestOptions.length > 0) {
      s.push({
        type: "RECOMMENDATION",
        title: i18n.t("insights.bestTitle"),
        message: i18n.t("insights.bestMsg", { list: bestOptions.map((w) => i18n.t("insights.nameUsed", { name: w.name, pct: Math.round((w.usedCapacity / w.totalCapacity) * 100) })).join(", ") }),
        severity: "info",
      });
    }

    // Demand forecast (4.5)
    for (const item of items) {
      const ca = allocations.filter((a: Allocation) => a.itemId === item._id);
      if (ca.length >= 2) {
        const total = ca.reduce((sum: number, a: Allocation) => sum + a.allocatedQuantity, 0);
        const avgAllocation = total / ca.length;
        const sorted = [...ca].sort((a, b) => a.createdAt - b.createdAt);
        const daySpan = Math.max(1, (sorted[sorted.length - 1].createdAt - sorted[0].createdAt) / 86400000);
        const dailyRate = total / daySpan;
        const forecast30 = Math.round(dailyRate * 30);
        s.push({
          type: "FORECAST",
          title: i18n.t("insights.demand", { name: item.name }),
          message: i18n.t("insights.demandMsg", { avg: avgAllocation.toFixed(0), forecast: forecast30.toLocaleString(), count: ca.length, days: Math.round(daySpan) }),
          severity: "info",
          data: { itemId: item._id, dailyRate, forecast30 },
        });
      }
    }

    return s;
  }, [warehouses, resources, items, allocations]);

  const isLoading =
    warehouses === undefined || items === undefined || resources === undefined || allocations === undefined;

  return (
    <DataContext.Provider
      value={{
        organizationId: currentOrgId,
        organizationName: currentOrg?.name,
        warehouses,
        createWarehouse,
        updateWarehouse,
        deleteWarehouse,
        getWarehouse,
        items,
        createItem,
        updateItem,
        deleteItem,
        getItem,
        resources,
        createResource,
        updateResource,
        deleteResource,
        adjustStock,
        getResource,
        itemResources,
        linkResource,
        unlinkResource,
        getResourcesForItem,
        getItemsForResource,
        allocations,
        allocate,
        deallocate,
        getAllocationsForWarehouse,
        getAllocationsForItem,
        auditLogs,
        suggestions,
        recommendWarehouse,
        isLoading,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}
