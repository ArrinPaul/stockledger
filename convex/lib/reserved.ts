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
  const lines = await ctx.db
    .query("salesOrderLines")
    .withIndex("by_held", (q) => q.eq("itemId", itemId).eq("warehouseId", warehouseId).eq("held", true))
    .collect();
  return lines.reduce((sum, l) => (l.organizationId === organizationId && l.salesOrderId !== excludeOrderId ? sum + l.quantity : sum), 0);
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
