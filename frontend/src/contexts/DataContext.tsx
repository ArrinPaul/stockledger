/**
 * DataContext.tsx — Compatibility wrapper around ConvexDataContext
 * 
 * This module provides a null-safe interface for all pages that import useData.
 * It wraps the Convex-backed data context with:
 * - Default empty arrays instead of undefined
 * - Error-returning wrappers for delete/allocate mutations
 * - Consistent API for all consuming pages
 */
import { useCallback, useMemo } from "react";
import { useData as useConvexData } from "./ConvexDataContext";
import { getFriendlyErrorMessage } from "../utils/errors";
import type {
  Warehouse, Item, Resource, ItemResource,
  Allocation, Suggestion, ItemStatus, ResourceType, CustomFieldValue,
} from "../types";

// Re-export the warehouse recommendation type
export type { WarehouseRecommendation } from "./ConvexDataContext";

export function useData() {
  const ctx = useConvexData();

  // Null-safe data arrays
  const warehouses: Warehouse[] = useMemo(() => ctx.warehouses ?? [], [ctx.warehouses]);
  const items: Item[] = useMemo(() => ctx.items ?? [], [ctx.items]);
  const resources: Resource[] = useMemo(() => ctx.resources ?? [], [ctx.resources]);
  const itemResources: ItemResource[] = ctx.itemResources ?? [];
  const allocations: Allocation[] = ctx.allocations ?? [];
  const suggestions: Suggestion[] = ctx.suggestions ?? [];

  // Every mutation resolves to null on success or a user-friendly error message.
  // Callers must check the result before showing a success toast.
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<string | null> => {
    try {
      await fn();
      return null;
    } catch (e) {
      return getFriendlyErrorMessage(e);
    }
  }, []);

  const deleteWarehouse = useCallback((id: string, checkOnly?: boolean) => run(() => ctx.deleteWarehouse(id as never, checkOnly)), [ctx, run]);
  const deleteItem = useCallback((id: string, checkOnly?: boolean) => run(() => ctx.deleteItem(id as never, checkOnly)), [ctx, run]);
  const deleteResource = useCallback((id: string, checkOnly?: boolean) => run(() => ctx.deleteResource(id as never, checkOnly)), [ctx, run]);
  const adjustStock = useCallback((id: string, delta: number) => run(() => ctx.adjustStock(id as never, delta)), [ctx, run]);
  const allocate = useCallback(
    (itemId: string, warehouseId: string, quantity: number, opts?: { batchNumber?: string; expiresAt?: number; binId?: string }) =>
      run(() => ctx.allocate(itemId as never, warehouseId as never, quantity, opts as never)),
    [ctx, run]
  );
  const deallocate = useCallback((id: string) => run(() => ctx.deallocate(id as never)), [ctx, run]);

  const createWarehouse = useCallback(
    (data: { name: string; location: string; totalCapacity: number; customFields?: Record<string, CustomFieldValue> }) => run(() => ctx.createWarehouse(data)),
    [ctx, run]
  );
  const updateWarehouse = useCallback(
    (id: string, data: Partial<{ name: string; location: string; totalCapacity: number; customFields?: Record<string, CustomFieldValue> }>) =>
      run(() => ctx.updateWarehouse(id as never, data)),
    [ctx, run]
  );
  const createItem = useCallback((data: { name: string; quantity: number; status?: ItemStatus; sku?: string; category?: string; categoryId?: string; parentItemId?: string; variantAttributes?: Record<string, string>; unit?: string; baseUnitId?: string; purchaseUnitId?: string; salesUnitId?: string; unitCost?: number; customFields?: Record<string, CustomFieldValue> }) => run(() => ctx.createItem(data as never)), [ctx, run]);
  const updateItem = useCallback(
    (id: string, data: Partial<{ name: string; quantity: number; status: ItemStatus; sku: string | null; category: string | null; categoryId: string | null; variantAttributes: Record<string, string> | null; unit: string | null; baseUnitId: string | null; purchaseUnitId: string | null; salesUnitId: string | null; unitCost: number | null; customFields: Record<string, CustomFieldValue> }>) =>
      run(() => ctx.updateItem(id as never, data as never)),
    [ctx, run]
  );
  const createResource = useCallback(
    (data: { name: string; type: ResourceType; stockQuantity: number; unit?: string; unitCost?: number; minStockThreshold?: number; reorderQuantity?: number; supplierId?: string }) =>
      run(() => ctx.createResource(data as never)),
    [ctx, run]
  );
  const updateResource = useCallback(
    (id: string, data: Partial<{ name: string; type: ResourceType; stockQuantity: number; unit: string | null; unitCost: number | null; minStockThreshold: number | null; reorderQuantity: number | null; supplierId: string | null; }>) =>
      run(() => ctx.updateResource(id as never, data as never)),
    [ctx, run]
  );
  const linkResource = useCallback(
    (itemId: string, resourceId: string, requiredQuantity: number) =>
      run(() => ctx.linkResource(itemId as never, resourceId as never, requiredQuantity)),
    [ctx, run]
  );
  const unlinkResource = useCallback(
    (itemId: string, resourceId: string) => run(() => ctx.unlinkResource(itemId as never, resourceId as never)),
    [ctx, run]
  );

  // Null-safe query helpers
  const getWarehouse = useCallback((id: string) => {
    return ctx.getWarehouse ? ctx.getWarehouse(id as never) : warehouses.find(w => w._id === id);
  }, [ctx, warehouses]);

  const getItem = useCallback((id: string) => {
    return ctx.getItem ? ctx.getItem(id as never) : items.find(c => c._id === id);
  }, [ctx, items]);

  const getResource = useCallback((id: string) => {
    return ctx.getResource ? ctx.getResource(id as never) : resources.find(r => r._id === id);
  }, [ctx, resources]);

  const getResourcesForItem = useCallback((itemId: string) => {
    return ctx.getResourcesForItem ? ctx.getResourcesForItem(itemId as never) : [];
  }, [ctx]);

  const getItemsForResource = useCallback((resourceId: string) => {
    return ctx.getItemsForResource ? ctx.getItemsForResource(resourceId as never) : [];
  }, [ctx]);

  const getAllocationsForWarehouse = useCallback((warehouseId: string) => {
    return ctx.getAllocationsForWarehouse ? ctx.getAllocationsForWarehouse(warehouseId as never) : [];
  }, [ctx]);

  const getAllocationsForItem = useCallback((itemId: string) => {
    return ctx.getAllocationsForItem ? ctx.getAllocationsForItem(itemId as never) : [];
  }, [ctx]);

  const recommendWarehouse = useCallback((itemId: string, quantity: number) => {
    return ctx.recommendWarehouse ? ctx.recommendWarehouse(itemId as never, quantity) : [];
  }, [ctx]);

  return {
    // Data arrays (never undefined)
    warehouses,
    items,
    resources,
    itemResources,
    allocations,
    suggestions,
    defaultMinimum: ctx.defaultMinimum,
    
    // Organization
    organizationId: ctx.organizationId,
    organizationName: ctx.organizationName,
    
    // Warehouse operations
    createWarehouse,
    updateWarehouse,
    deleteWarehouse,
    getWarehouse,
    
    // Item operations
    createItem,
    updateItem,
    deleteItem,
    getItem,
    
    // Resource operations
    createResource,
    updateResource,
    deleteResource,
    adjustStock,
    getResource,
    
    // Item-Resource linking
    linkResource,
    unlinkResource,
    getResourcesForItem,
    getItemsForResource,
    
    // Allocation operations
    allocate,
    deallocate,
    getAllocationsForWarehouse,
    getAllocationsForItem,
    
    // AI
    recommendWarehouse,
    
    // Loading state
    isLoading: ctx.isLoading,
  };
}
