// "Is anything still using this?" checks, used before deleting an item, warehouse, bin or resource,
// so a delete cannot leave an open order or transfer pointing at something that no longer exists.

import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const OPEN_SALES = ["DRAFT", "RESERVED", "PICKED"] as const;
const OPEN_PURCHASE = ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] as const;
const OPEN_WORK = ["PLANNED", "IN_PROGRESS"] as const;
const OPEN_COUNT = ["OPEN", "SUBMITTED"] as const;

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

async function openWorkOrders(ctx: QueryCtx, organizationId: Id<"organizations">) {
  const lists = await Promise.all(
    OPEN_WORK.map((status) =>
      ctx.db.query("workOrders").withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status)).collect()
    )
  );
  return lists.flat();
}

async function openCounts(ctx: QueryCtx, organizationId: Id<"organizations">) {
  const lists = await Promise.all(
    OPEN_COUNT.map((status) =>
      ctx.db.query("cycleCounts").withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status)).collect()
    )
  );
  return lists.flat();
}

async function isBeingCounted(ctx: QueryCtx, organizationId: Id<"organizations">, entityId: string) {
  for (const count of await openCounts(ctx, organizationId)) {
    const lines = await ctx.db.query("cycleCountLines").withIndex("by_cycle_count", (q) => q.eq("cycleCountId", count._id)).collect();
    if (lines.some((l) => l.entityId === entityId)) return true;
  }
  return false;
}

/** Why an item cannot be deleted right now, or null. */
export async function itemInUse(ctx: QueryCtx, organizationId: Id<"organizations">, itemId: Id<"items">) {
  if ((await inTransit(ctx, organizationId)).some((t) => t.itemId === itemId)) return "a transfer of it is in transit";
  if ((await openSalesLines(ctx, organizationId)).some((l) => l.itemId === itemId)) return "it is on an open sales order";
  if ((await openWorkOrders(ctx, organizationId)).some((w) => w.outputItemId === itemId)) return "it is the output of an open work order";
  if (await isBeingCounted(ctx, organizationId, itemId)) return "it is part of a stock count that is not finished";
  // A recall has to be able to name the item, so one with lots stays.
  if (await ctx.db.query("lots").withIndex("by_item", (q) => q.eq("itemId", itemId)).first()) return "it has lots, which a recall may need";
  if (await ctx.db.query("items").withIndex("by_parent_item", (q) => q.eq("parentItemId", itemId)).first()) {
    return "it has variants. Delete those first";
  }
  return null;
}

/** Why a warehouse cannot be deleted right now, or null. */
export async function warehouseInUse(ctx: QueryCtx, organizationId: Id<"organizations">, warehouseId: Id<"warehouses">) {
  if ((await inTransit(ctx, organizationId)).some((t) => t.fromWarehouseId === warehouseId || t.toWarehouseId === warehouseId)) {
    return "a transfer to or from it is in transit";
  }
  if ((await openSalesLines(ctx, organizationId)).some((l) => l.warehouseId === warehouseId)) return "it is on an open sales order";
  if ((await openWorkOrders(ctx, organizationId)).some((w) => w.warehouseId === warehouseId)) return "an open work order puts its output there";
  if ((await openCounts(ctx, organizationId)).some((c) => c.warehouseId === warehouseId)) return "a stock count of it is not finished";
  return null;
}

/** Why a bin cannot be deleted right now, or null. */
export async function binInUse(ctx: QueryCtx, organizationId: Id<"organizations">, binId: Id<"storageBins">) {
  if ((await openSalesLines(ctx, organizationId)).some((l) => l.binId === binId)) return "an open sales order picks from it";
  if ((await inTransit(ctx, organizationId)).some((t) => t.toBinId === binId)) return "a transfer to it is in transit";
  return null;
}

/** Why a unit cannot be deleted right now, or null. */
export async function unitInUse(ctx: QueryCtx, organizationId: Id<"organizations">, unitId: Id<"unitDefinitions">) {
  const items = await ctx.db.query("items").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect();
  const user = items.find((i) => i.baseUnitId === unitId || i.purchaseUnitId === unitId || i.salesUnitId === unitId);
  return user ? `"${user.name}" uses it` : null;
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
  if ((await openWorkOrders(ctx, organizationId)).some((w) => w.consumed?.some((c) => c.resourceId === resourceId))) {
    return "a started work order has taken some of it";
  }
  if (await isBeingCounted(ctx, organizationId, resourceId)) return "it is part of a stock count that is not finished";
  return null;
}
