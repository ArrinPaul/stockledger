import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import { getReservedQuantity } from "./lib/reserved";
import { isAmount, tidy } from "./lib/amount";
import { daysLeft, orgToday } from "./lib/expiry";
import { namesOf } from "./lib/reportRead";
import { openAndRecent } from "./lib/openAndRecent";
import type { Doc, Id } from "./_generated/dataModel";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery, type OrgMutationCtx } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { checkWarehouseAlert, logAudit } from "./lib/activity";
import { applyItemQuantityChange } from "./lib/stockLedger";
import { consumeAllocations, mergeSlices } from "./lib/allocationStock";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";


/**
 * Allocations of an item in a warehouse that may be sold today: not past their expiry, and not
 * in a lot that is on QA hold, recalled or expired. When `lotId` is given only that lot counts,
 * and a lot that cannot be shipped is an error, not a silent skip.
 */
async function shippableAllocations(
  ctx: QueryCtx,
  warehouseId: Id<"warehouses">,
  itemId: Id<"items">,
  lotId: Id<"lots"> | undefined
): Promise<Doc<"allocations">[]> {
  if (lotId) {
    const lot = await ctx.db.get(lotId);
    if (!lot) throw new ConvexError("Lot not found");
    if (lot.status !== "ACTIVE") {
      throw new ConvexError(`Lot ${lot.lotNumber} cannot be shipped: status is ${lot.status}`);
    }
  }
  const all = await ctx.db
    .query("allocations")
    .withIndex("by_item", (q) => q.eq("itemId", itemId))
    .collect();
  const warehouse = await ctx.db.get(warehouseId);
  const today = warehouse ? await orgToday(ctx, warehouse.organizationId) : Date.now();
  const lots = new Map<Id<"lots">, Doc<"lots"> | null>();
  const result: Doc<"allocations">[] = [];
  for (const a of all) {
    if (a.warehouseId !== warehouseId) continue;
    if (lotId && a.lotId !== lotId) continue;
    if (a.expiresAt !== undefined && daysLeft(a.expiresAt, today) < 0) continue;
    if (a.lotId) {
      if (!lots.has(a.lotId)) lots.set(a.lotId, await ctx.db.get(a.lotId));
      const lot = lots.get(a.lotId);
      if (!lot || lot.status !== "ACTIVE") continue;
      if (lot.expiresAt !== undefined && daysLeft(lot.expiresAt, today) < 0) continue;
    }
    result.push(a);
  }
  return result;
}

/** The order stock leaves in: the bin the line names, then FEFO (expiring soonest), then FIFO. */
function shipFirst(allocations: Doc<"allocations">[], binId: Id<"storageBins"> | undefined) {
  return [...allocations].sort(
    (a, b) =>
      (binId ? Number(b.binId === binId) - Number(a.binId === binId) : 0) ||
      (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) ||
      a.createdAt - b.createdAt
  );
}

/** The lines of an order, after checking that this person may work in every warehouse they touch. */
async function linesToChange(ctx: OrgMutationCtx, order: Doc<"salesOrders">) {
  const lines = await ctx.db
    .query("salesOrderLines")
    .withIndex("by_order", (q) => q.eq("salesOrderId", order._id))
    .collect();
  for (const line of lines) ctx.requireWarehouse(line.warehouseId, "write"); // first, so a refusal tells nothing about the order
  return lines;
}

export const listSalesOrders = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    // shortcut: the newest 1,500, because each order costs one read of its lines; page the list on the server before anyone has more open orders
    const orders = (await openAndRecent(ctx, "salesOrders", args.organizationId, ["DRAFT", "RESERVED", "PICKED"])).slice(0, 1500);
    const [itemNames, warehouseNames, bins] = await Promise.all([
      namesOf(ctx, args.organizationId, "items"),
      namesOf(ctx, args.organizationId, "warehouses"),
      ctx.db.query("storageBins").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect(),
    ]);
    const binCodes = new Map<string, string>(bins.map((b): [string, string] => [b._id, b.code]));

    const rows = await Promise.all(
      orders.map(async (order) => {
        const allLines = await ctx.db
          .query("salesOrderLines")
          .withIndex("by_order", (q) => q.eq("salesOrderId", order._id))
          .collect();
        const lines = allLines.filter((l) => ctx.canAccessWarehouse(l.warehouseId, "read"));
        const enrichedLines = lines.map((l) => ({
          ...l,
          itemName: itemNames.get(l.itemId) ?? "Unknown",
          warehouseName: warehouseNames.get(l.warehouseId) ?? "Unknown",
          binCode: l.binId && binCodes.get(l.binId),
        }));
        return { ...order, lines: enrichedLines, hiddenLines: allLines.length - lines.length };
      })
    );
    // A restricted user sees the orders that touch a warehouse they may read, and is told when lines are left out.
    return rows.filter((o) => o.lines.length > 0 || o.hiddenLines === 0);
  },
});

export const createSalesOrder = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    orderNumber: v.string(),
    customerName: v.string(),
    customerEmail: v.optional(v.string()),
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
    lines: v.array(
      v.object({
        itemId: v.id("items"),
        warehouseId: v.id("warehouses"),
        binId: v.optional(v.id("storageBins")),
        lotId: v.optional(v.id("lots")),
        quantity: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "salesOrders");
    const orderNumber = args.orderNumber.trim();
    const customerName = args.customerName.trim();
    if (!orderNumber || !customerName) {
      throw new ConvexError("Order number and customer name are required");
    }
    const sameNumber = await ctx.db
      .query("salesOrders")
      .withIndex("by_org_number", (q) => q.eq("organizationId", args.organizationId).eq("orderNumber", orderNumber))
      .first();
    if (sameNumber) throw new ConvexError(`Sales order number ${orderNumber} already exists`);
    if (args.lines.length === 0) {
      throw new ConvexError("Sales order must have at least one line");
    }

    for (const line of args.lines) {
      if (!isAmount(line.quantity) || line.quantity <= 0) {
        throw new ConvexError("Line quantity must be greater than 0");
      }
      const [item, wh] = await Promise.all([
        ctx.db.get(line.itemId),
        ctx.db.get(line.warehouseId),
      ]);
      if (!item || item.organizationId !== args.organizationId) {
        throw new ConvexError("Item not found");
      }
      if (!wh || wh.organizationId !== args.organizationId) {
        throw new ConvexError("Warehouse not found");
      }
      ctx.requireWarehouse(line.warehouseId, "write");
      if (line.binId) {
        const bin = await ctx.db.get(line.binId);
        if (!bin || bin.organizationId !== args.organizationId || bin.warehouseId !== line.warehouseId) {
          throw new ConvexError("Storage bin not found in selected warehouse");
        }
      }
      if (line.lotId) {
        const lot = await ctx.db.get(line.lotId);
        if (!lot || lot.organizationId !== args.organizationId || lot.itemId !== line.itemId) {
          throw new ConvexError("Lot not found for selected item");
        }
      }
    }

    const customFields = await validateCustomFields(ctx, args.organizationId, "salesOrder", args.customFields);
    const now = Date.now();
    const salesOrderId = await ctx.db.insert("salesOrders", {
      organizationId: args.organizationId,
      orderNumber,
      customerName,
      customerEmail: args.customerEmail?.trim() || undefined,
      status: "DRAFT",
      notes: args.notes?.trim() || undefined,
      customFields,
      createdBy: ctx.user._id,
      createdAt: now,
      updatedAt: now,
    });

    for (const line of args.lines) {
      await ctx.db.insert("salesOrderLines", {
        organizationId: args.organizationId,
        salesOrderId,
        itemId: line.itemId,
        warehouseId: line.warehouseId,
        binId: line.binId,
        lotId: line.lotId,
        quantity: line.quantity,
        pickedQuantity: 0,
      });
    }

    await logAudit(ctx, {
      action: "CREATE_SALES_ORDER",
      entityType: "salesOrder",
      entityId: salesOrderId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { orderNumber, customerName, lineCount: args.lines.length },
    });
    return salesOrderId;
  },
});

export const reserveSalesOrder = orgMutation({
  args: { id: v.id("salesOrders") },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "salesOrders");
    const order = await ctx.getOrgDoc("salesOrders", args.id, "Sales order");
    const lines = await linesToChange(ctx, order);
    if (order.status !== "DRAFT") {
      throw new ConvexError(`Cannot reserve order in ${order.status} status`);
    }

    // Lines of this same order that were already counted, so two lines cannot both claim the same stock.
    const claimed: typeof lines = [];
    for (const line of lines) {
      const shippable = await shippableAllocations(ctx, line.warehouseId, line.itemId, line.lotId);
      const allocated = shippable.reduce((sum, a) => sum + a.allocatedQuantity, 0);
      if (line.binId) {
        const inBin = shippable.filter((a) => a.binId === line.binId).reduce((sum, a) => sum + a.allocatedQuantity, 0);
        if (inBin < line.quantity) {
          throw new ConvexError(`The bin chosen for a line holds only ${inBin} of the ${line.quantity} asked for. Choose another bin, or none.`);
        }
      }
      const alreadyReserved = await getReservedQuantity(
        ctx,
        order.organizationId,
        line.itemId,
        line.warehouseId,
        order._id
      );
      const sameOrder = claimed
        .filter(
          (c) =>
            c.itemId === line.itemId &&
            c.warehouseId === line.warehouseId &&
            (!c.lotId || !line.lotId || c.lotId === line.lotId)
        )
        .reduce((sum, c) => sum + c.quantity, 0);
      const available = allocated - alreadyReserved - sameOrder;
      claimed.push(line);
      if (available < line.quantity) {
        const item = await ctx.db.get(line.itemId);
        throw new ConvexError(
          `Insufficient available stock for ${item?.name ?? "item"}. Available: ${available}, Requested: ${line.quantity}`
        );
      }
    }

    for (const line of lines) await ctx.db.patch(line._id, { held: true });
    await ctx.db.patch(order._id, { status: "RESERVED", updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "RESERVE_SALES_ORDER",
      entityType: "salesOrder",
      entityId: order._id,
      performedBy: ctx.user._id,
      organizationId: order.organizationId,
      details: { orderNumber: order.orderNumber },
    });
    return order._id;
  },
});

export const getPickList = orgQuery({
  args: { id: v.id("salesOrders") },
  handler: async (ctx, args) => {
    const order = await ctx.getOrgDoc("salesOrders", args.id, "Sales order");
    const lines = await ctx.db
      .query("salesOrderLines")
      .withIndex("by_order", (q) => q.eq("salesOrderId", order._id))
      .collect();
    for (const line of lines) ctx.requireWarehouse(line.warehouseId, "read"); // a partial pick list would look complete

    const open = order.status !== "SHIPPED" && order.status !== "CANCELLED";
    const pickItems = await Promise.all(
      lines.map(async (l) => {
        // Where the stock is now, in the order it will be taken.
        const places = new Map<string, number>();
        if (open) {
          let need = l.quantity;
          const lotOk = !l.lotId || (await ctx.db.get(l.lotId))?.status === "ACTIVE"; // a held lot has no place to pick from
          for (const a of lotOk ? shipFirst(await shippableAllocations(ctx, l.warehouseId, l.itemId, l.lotId), l.binId) : []) {
            if (need <= 0) break;
            const take = Math.min(need, a.allocatedQuantity);
            need = tidy(need - take);
            const code = a.binId ? (await ctx.db.get(a.binId))?.code : undefined;
            if (code) places.set(code, tidy((places.get(code) ?? 0) + take));
          }
        }
        const [item, wh, bin, lot] = await Promise.all([
          ctx.db.get(l.itemId),
          ctx.db.get(l.warehouseId),
          l.binId ? ctx.db.get(l.binId) : null,
          l.lotId ? ctx.db.get(l.lotId) : null,
        ]);
        return {
          lineId: l._id,
          itemId: l.itemId,
          itemName: item?.name ?? "Unknown",
          sku: item?.sku,
          warehouseId: l.warehouseId,
          warehouseName: wh?.name ?? "Unknown",
          binCode: places.size > 1 ? [...places].map(([code, n]) => `${code}: ${n}`).join(", ") : ([...places.keys()][0] ?? bin?.code ?? null),
          lotNumber: lot?.lotNumber,
          quantity: l.quantity,
          pickedQuantity: l.pickedQuantity,
        };
      })
    );

    return pickItems.sort((a, b) =>
      a.warehouseName.localeCompare(b.warehouseName) || (a.binCode ?? "").localeCompare(b.binCode ?? "")
    );
  },
});

export const pickSalesOrder = orgMutation({
  args: { id: v.id("salesOrders") },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "salesOrders");
    const order = await ctx.getOrgDoc("salesOrders", args.id, "Sales order");
    const lines = await linesToChange(ctx, order);
    if (order.status !== "RESERVED") {
      throw new ConvexError(`Cannot pick order in ${order.status} status`);
    }
    for (const line of lines) {
      // A lot may have expired or been recalled since the order was reserved. Say so before somebody picks it.
      const fit = (await shippableAllocations(ctx, line.warehouseId, line.itemId, line.lotId)).reduce((s, a) => s + a.allocatedQuantity, 0);
      if (fit < line.quantity) {
        throw new ConvexError(
          `Only ${fit} of ${line.quantity} units can still be shipped: the rest has expired, is on hold or was recalled. Cancel the order or allocate other stock.`
        );
      }
      await ctx.db.patch(line._id, { pickedQuantity: line.quantity });
    }
    await ctx.db.patch(order._id, { status: "PICKED", updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "PICK_SALES_ORDER",
      entityType: "salesOrder",
      entityId: order._id,
      performedBy: ctx.user._id,
      organizationId: order.organizationId,
      details: { orderNumber: order.orderNumber },
    });
    return order._id;
  },
});

export const shipSalesOrder = orgMutation({
  args: { id: v.id("salesOrders") },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "salesOrders");
    const order = await ctx.getOrgDoc("salesOrders", args.id, "Sales order");
    const lines = await linesToChange(ctx, order);
    if (order.status !== "RESERVED" && order.status !== "PICKED") {
      throw new ConvexError(`Cannot ship order in ${order.status} status`);
    }

    const now = Date.now();
    const touchedWarehouses = new Set<Id<"warehouses">>();

    for (const line of lines) {
      const allocs = shipFirst(await shippableAllocations(ctx, line.warehouseId, line.itemId, line.lotId), line.binId);
      await ctx.db.patch(line._id, { held: false });

      const available = allocs.reduce((s, a) => s + a.allocatedQuantity, 0);
      if (available < line.quantity) {
        throw new ConvexError(
          `Insufficient shippable stock: only ${available} of ${line.quantity} units can still be shipped. The rest has expired, is on hold or was recalled. Cancel the order or allocate other stock.`
        );
      }

      for (const part of mergeSlices((await consumeAllocations(ctx, allocs, line.quantity)).map((x) => ({ lotId: x.lotId, quantity: x.quantity })))) {
        if (!part.lotId) continue;
        const lot = await ctx.db.get(part.lotId);
        if (lot) await ctx.db.patch(lot._id, { quantity: tidy(Math.max(0, lot.quantity - part.quantity)), updatedAt: now });
        await ctx.db.insert("lotShipments", {
          organizationId: order.organizationId,
          lotId: part.lotId,
          salesOrderId: order._id,
          warehouseId: line.warehouseId,
          quantity: part.quantity,
          shippedAt: now,
        });
      }

      const wh = await ctx.db.get(line.warehouseId);
      if (wh) {
        await ctx.db.patch(line.warehouseId, {
          usedCapacity: Math.max(0, wh.usedCapacity - line.quantity),
          updatedAt: now,
        });
        touchedWarehouses.add(line.warehouseId);
      }

      await applyItemQuantityChange(ctx, {
        itemId: line.itemId,
        delta: -line.quantity,
        type: "OUT",
        reason: `Shipped sales order ${order.orderNumber}`,
        performedBy: ctx.user._id,
        referenceType: "salesOrder",
        referenceId: order._id,
        warehouseId: line.warehouseId,
        binId: line.binId,
        now,
      });
    }

    await ctx.db.patch(order._id, {
      status: "SHIPPED",
      shippedBy: ctx.user._id,
      shippedAt: now,
      updatedAt: now,
    });

    for (const whId of touchedWarehouses) {
      await checkWarehouseAlert(ctx, whId);
    }
    await logAudit(ctx, {
      action: "SHIP_SALES_ORDER",
      entityType: "salesOrder",
      entityId: order._id,
      performedBy: ctx.user._id,
      organizationId: order.organizationId,
      details: { orderNumber: order.orderNumber },
    });
    return order._id;
  },
});

export const cancelSalesOrder = orgMutation({
  args: { id: v.id("salesOrders") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "salesOrders");
    const order = await ctx.getOrgDoc("salesOrders", args.id, "Sales order");
    const lines = await linesToChange(ctx, order);
    if (order.status === "SHIPPED" || order.status === "CANCELLED") {
      throw new ConvexError(`Cannot cancel order in ${order.status} status`);
    }
    for (const line of lines) if (line.held) await ctx.db.patch(line._id, { held: false });
    await ctx.db.patch(order._id, { status: "CANCELLED", updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "CANCEL_SALES_ORDER",
      entityType: "salesOrder",
      entityId: order._id,
      performedBy: ctx.user._id,
      organizationId: order.organizationId,
      details: { orderNumber: order.orderNumber },
    });
    return order._id;
  },
});
