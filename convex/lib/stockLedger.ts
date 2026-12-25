import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { tidy } from "./amount";
import type { Id } from "../_generated/dataModel";

export type MovementType = "IN" | "OUT" | "TRANSFER_OUT" | "TRANSFER_IN" | "ADJUST";
export type LedgerEntityType = "crop" | "item" | "resource";

export interface RecordMovementArgs {
  organizationId: Id<"organizations">;
  entityType: LedgerEntityType;
  entityId: string;
  warehouseId?: Id<"warehouses">;
  binId?: Id<"storageBins">;
  type: MovementType;
  delta: number;
  balanceAfter: number;
  reason: string;
  referenceType?: string;
  referenceId?: string;
  performedBy: Id<"users">;
  createdAt?: number;
}

/** Append an immutable movement entry to the stock ledger. */
export async function recordStockMovement(ctx: MutationCtx, args: RecordMovementArgs) {
  return await ctx.db.insert("stockMovements", {
    organizationId: args.organizationId,
    entityType: args.entityType,
    entityId: args.entityId,
    warehouseId: args.warehouseId,
    binId: args.binId,
    type: args.type,
    delta: args.delta,
    balanceAfter: args.balanceAfter,
    reason: args.reason,
    referenceType: args.referenceType,
    referenceId: args.referenceId,
    performedBy: args.performedBy,
    createdAt: args.createdAt ?? Date.now(),
  });
}

/**
 * Apply a stock delta to a resource and record the corresponding ledger entry
 * in the same transaction. Rejects negative resulting stock.
 */
export async function applyResourceStockChange(
  ctx: MutationCtx,
  args: {
    resourceId: Id<"resources">;
    delta: number;
    type: MovementType;
    reason: string;
    performedBy: Id<"users">;
    referenceType?: string;
    referenceId?: string;
    warehouseId?: Id<"warehouses">;
    now?: number;
  }
) {
  const resource = await ctx.db.get(args.resourceId);
  if (!resource) {
    throw new ConvexError("Resource not found");
  }
  const newStock = tidy(resource.stockQuantity + args.delta);
  if (!Number.isFinite(newStock) || newStock < 0) {
    throw new ConvexError(`Insufficient stock: only ${resource.stockQuantity} available`);
  }
  const now = args.now ?? Date.now();
  await ctx.db.patch(resource._id, { stockQuantity: newStock, updatedAt: now });
  await recordStockMovement(ctx, {
    organizationId: resource.organizationId,
    entityType: "resource",
    entityId: resource._id,
    warehouseId: args.warehouseId,
    type: args.type,
    delta: args.delta,
    balanceAfter: newStock,
    reason: args.reason,
    referenceType: args.referenceType,
    referenceId: args.referenceId,
    performedBy: args.performedBy,
    createdAt: now,
  });
  return newStock;
}

/**
 * Apply a quantity delta to an inventory item and record the ledger entry
 * in the same transaction. Rejects negative resulting quantity.
 */
export async function applyItemQuantityChange(
  ctx: MutationCtx,
  args: {
    itemId: Id<"items">;
    delta: number;
    type: MovementType;
    reason: string;
    performedBy: Id<"users">;
    referenceType?: string;
    referenceId?: string;
    warehouseId?: Id<"warehouses">;
    binId?: Id<"storageBins">;
    now?: number;
  }
) {
  const item = await ctx.db.get(args.itemId);
  if (!item) {
    throw new ConvexError("Item not found");
  }
  const newQuantity = tidy(item.quantity + args.delta);
  if (!Number.isFinite(newQuantity) || newQuantity < 0) {
    throw new ConvexError("Quantity cannot be negative");
  }
  const now = args.now ?? Date.now();
  await ctx.db.patch(item._id, { quantity: newQuantity, updatedAt: now });
  await recordStockMovement(ctx, {
    organizationId: item.organizationId,
    entityType: "item",
    entityId: item._id,
    warehouseId: args.warehouseId,
    binId: args.binId,
    type: args.type,
    delta: args.delta,
    balanceAfter: newQuantity,
    reason: args.reason,
    referenceType: args.referenceType,
    referenceId: args.referenceId,
    performedBy: args.performedBy,
    createdAt: now,
  });
  return newQuantity;
}

/** Compute currently allocated quantity inside a storage bin. */
export async function getBinUsedCapacity(ctx: QueryCtx, binId: Id<"storageBins">) {
  const allocations = await ctx.db
    .query("allocations")
    .withIndex("by_bin", (q) => q.eq("binId", binId))
    .collect();
  return allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
}

/**
 * Validate that a bin belongs to the warehouse/org and has sufficient remaining
 * capacity (when bin.capacity is configured) for `additionalQuantity`.
 */
export async function assertBinCapacity(
  ctx: QueryCtx,
  args: {
    binId: Id<"storageBins">;
    warehouseId: Id<"warehouses">;
    organizationId: Id<"organizations">;
    additionalQuantity: number;
  }
) {
  const bin = await ctx.db.get(args.binId);
  if (!bin || bin.organizationId !== args.organizationId || bin.warehouseId !== args.warehouseId) {
    throw new ConvexError("Storage bin not found in selected warehouse");
  }
  if (bin.capacity !== undefined) {
    const used = await getBinUsedCapacity(ctx, args.binId);
    const remaining = bin.capacity - used;
    if (remaining < args.additionalQuantity) {
      throw new ConvexError(
        `Insufficient capacity in bin ${bin.code}. Available: ${Math.max(0, remaining)}, Required: ${args.additionalQuantity}`
      );
    }
  }
  return bin;
}
