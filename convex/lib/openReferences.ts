// "Is anything still using this?" checks, used before deleting an item, warehouse, bin or resource,
// so a delete cannot leave an open order or transfer pointing at something that no longer exists.

import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const OPEN_SALES = ["DRAFT", "RESERVED", "PICKED"] as const;
const OPEN_PURCHASE = ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] as const;
const OPEN_WORK = ["PLANNED", "IN_PROGRESS"] as const;

async function openSalesOrderIds(ctx: QueryCtx, organizationId: Id<"organizations">) {
  const ids = new Set<Id<"salesOrders">>();
  for (const status of OPEN_SALES) {
    const orders = await ctx.db
      .query("salesOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status))
      .collect();
    for (const o of orders) ids.add(o._id);
  }
  return ids;
}

async function openSalesLines(ctx: QueryCtx, organizationId: Id<"organizations">) {
  const open = await openSalesOrderIds(ctx, organizationId);
  const lines = [];
  for (const salesOrderId of open) {
    lines.push(...(await ctx.db.query("salesOrderLines").withIndex("by_order", (q) => q.eq("salesOrderId", salesOrderId)).collect()));
  }
  return lines;
}

async function inTransit(ctx: QueryCtx, organizationId: Id<"organizations">) {
  return await ctx.db
    .query("transfers")
    .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", "IN_TRANSIT"))
    .collect();
}

/** Why an item cannot be deleted right now, or null. */
export async function itemInUse(ctx: QueryCtx, organizationId: Id<"organizations">, itemId: Id<"items">) {
  if ((await inTransit(ctx, organizationId)).some((t) => t.itemId === itemId)) return "a transfer of it is in transit";
  if ((await openSalesLines(ctx, organizationId)).some((l) => l.itemId === itemId)) return "it is on an open sales order";
  for (const status of OPEN_WORK) {
    const orders = await ctx.db
      .query("workOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status))
      .collect();
    if (orders.some((w) => w.outputItemId === itemId)) return "it is the output of an open work order";
  }
  return null;
}

/** Why a warehouse cannot be deleted right now, or null. */
export async function warehouseInUse(ctx: QueryCtx, organizationId: Id<"organizations">, warehouseId: Id<"warehouses">) {
  if ((await inTransit(ctx, organizationId)).some((t) => t.fromWarehouseId === warehouseId || t.toWarehouseId === warehouseId)) {
    return "a transfer to or from it is in transit";
  }
  if ((await openSalesLines(ctx, organizationId)).some((l) => l.warehouseId === warehouseId)) return "it is on an open sales order";
  return null;
}

/** Why a supplier cannot be deleted right now, or null. */
export async function supplierInUse(ctx: QueryCtx, organizationId: Id<"organizations">, supplierId: Id<"suppliers">) {
  for (const status of OPEN_PURCHASE) {
    const orders = await ctx.db
      .query("purchaseOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status))
      .collect();
    if (orders.some((p) => p.supplierId === supplierId)) return "it is on an open purchase order";
  }
  return null;
}

/** Why a resource cannot be deleted right now, or null. */
export async function resourceInUse(ctx: QueryCtx, organizationId: Id<"organizations">, resourceId: Id<"resources">) {
  for (const status of OPEN_PURCHASE) {
    const orders = await ctx.db
      .query("purchaseOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status))
      .collect();
    if (orders.some((p) => p.resourceId === resourceId)) return "it is on an open purchase order";
  }
  return null;
}
