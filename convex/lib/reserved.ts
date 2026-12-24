import { ConvexError } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/** Units of an item in a warehouse promised to orders that are reserved or picked. */
export async function getReservedQuantity(
  ctx: QueryCtx,
  organizationId: Id<"organizations">,
  itemId: Id<"items">,
  warehouseId: Id<"warehouses">,
  excludeOrderId?: Id<"salesOrders">
) {
  const [reservedOrders, pickedOrders] = await Promise.all([
    ctx.db
      .query("salesOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", "RESERVED"))
      .collect(),
    ctx.db
      .query("salesOrders")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", "PICKED"))
      .collect(),
  ]);
  // Read the lines of the open orders only. Reading every line the organization ever had would get
  // slower with each order shipped.
  const activeOrderIds = [...reservedOrders, ...pickedOrders]
    .filter((o) => o._id !== excludeOrderId)
    .map((o) => o._id);
  let total = 0;
  for (const salesOrderId of activeOrderIds) {
    const lines = await ctx.db
      .query("salesOrderLines")
      .withIndex("by_order", (q) => q.eq("salesOrderId", salesOrderId))
      .collect();
    for (const l of lines) {
      if (l.itemId === itemId && l.warehouseId === warehouseId) total += l.quantity;
    }
  }
  return total;
}

/** Refuses to take stock out of a warehouse when open orders count on it. */
export async function assertNotReserved(
  ctx: QueryCtx,
  args: { organizationId: Id<"organizations">; itemId: Id<"items">; warehouseId: Id<"warehouses">; held: number; removing: number }
) {
  const reserved = await getReservedQuantity(ctx, args.organizationId, args.itemId, args.warehouseId);
  if (reserved > 0 && args.held - args.removing < reserved) {
    throw new ConvexError(`${reserved} of the ${args.held} units here are reserved for open sales orders. Ship or cancel those orders first.`);
  }
}
