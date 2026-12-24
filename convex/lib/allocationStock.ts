// Taking stock out of allocations and putting it back, keeping each unit's lot, batch,
// expiry and bin. Shared by transfers, shipments and cycle-count adjustments.

import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { clearAlerts } from "./activity";

export interface StockSlice {
  lotId?: Id<"lots">;
  batchNumber?: string;
  expiresAt?: number;
  binId?: Id<"storageBins">;
  quantity: number;
}

/**
 * Removes `quantity` units from `allocations`, in the order given (the caller sorts, for example
 * oldest first or soonest expiry first, and has already checked there is enough). Fully used
 * allocations are deleted, the last one is reduced. Returns what was removed.
 */
export async function consumeAllocations(
  ctx: MutationCtx,
  allocations: Doc<"allocations">[],
  quantity: number
): Promise<StockSlice[]> {
  const removed: StockSlice[] = [];
  let remaining = quantity;
  for (const alloc of allocations) {
    if (remaining <= 0) break;
    const take = Math.min(alloc.allocatedQuantity, remaining);
    if (take >= alloc.allocatedQuantity) {
      await ctx.db.delete(alloc._id);
      if (alloc.expiresAt) await clearAlerts(ctx, alloc._id);
    } else await ctx.db.patch(alloc._id, { allocatedQuantity: alloc.allocatedQuantity - take });
    removed.push({
      lotId: alloc.lotId,
      batchNumber: alloc.batchNumber,
      expiresAt: alloc.expiresAt,
      binId: alloc.binId,
      quantity: take,
    });
    remaining -= take;
  }
  return removed;
}

/** Joins slices that share lot, batch, expiry and bin, so one lot becomes one allocation. */
export function mergeSlices(slices: StockSlice[]): StockSlice[] {
  const merged = new Map<string, StockSlice>();
  for (const s of slices) {
    const key = [s.lotId ?? "", s.batchNumber ?? "", s.expiresAt ?? "", s.binId ?? ""].join("|");
    const existing = merged.get(key);
    if (existing) existing.quantity += s.quantity;
    else merged.set(key, { ...s });
  }
  return [...merged.values()];
}

/** Creates one allocation per slice. `binId`, when given, replaces each slice's own bin. */
export async function insertAllocationsFromSlices(
  ctx: MutationCtx,
  slices: StockSlice[],
  base: {
    itemId?: Id<"items">;
    warehouseId: Id<"warehouses">;
    organizationId: Id<"organizations">;
    createdBy: Id<"users">;
    now: number;
    binId?: Id<"storageBins">;
  }
) {
  for (const s of slices) {
    await ctx.db.insert("allocations", {
      itemId: base.itemId,
      lotId: s.lotId,
      warehouseId: base.warehouseId,
      allocatedQuantity: s.quantity,
      batchNumber: s.batchNumber,
      expiresAt: s.expiresAt,
      binId: base.binId ?? s.binId,
      createdBy: base.createdBy,
      organizationId: base.organizationId,
      createdAt: base.now,
    });
  }
}
