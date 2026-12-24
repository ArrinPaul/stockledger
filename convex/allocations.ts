import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isAmount } from "./lib/amount";
import { dayText, daysLeft, orgToday } from "./lib/expiry";
import { assertNotReserved } from "./lib/reserved";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { toPublicUser } from "./lib/auth";
import { enforceRateLimit } from "./lib/rateLimit";
import { checkResourceAlert, checkWarehouseAlert, clearAlerts, logAudit } from "./lib/activity";
import { applyResourceStockChange, assertBinCapacity } from "./lib/stockLedger";
import { allocatedQuantityForItem } from "./items";

// Legacy rows can lack foreign-key ids, and db.get(undefined) throws.
// Read-only enrichment uses these so one bad row cannot crash a whole list.
const getItem = async (ctx: QueryCtx, id?: Id<"items">): Promise<Doc<"items"> | null> =>
  id ? await ctx.db.get(id) : null;
const getWarehouse = async (ctx: QueryCtx, id?: Id<"warehouses">): Promise<Doc<"warehouses"> | null> =>
  id ? await ctx.db.get(id) : null;
const getUser = async (ctx: QueryCtx, id?: Id<"users">): Promise<Doc<"users"> | null> =>
  id ? await ctx.db.get(id) : null;

async function resolveItem(
  ctx: QueryCtx,
  itemId?: Id<"items">
): Promise<{ name: string; organizationId: Id<"organizations"> } | null> {
  return await getItem(ctx, itemId);
}

// Allocate item quantity to a warehouse (any member).
// Runs as one transaction: validate -> deduct resources -> fill warehouse ->
// record allocation + usage history -> audit -> alerts.
export const allocateItemToWarehouse = orgMutation({
  args: {
    itemId: v.optional(v.id("items")),
    lotId: v.optional(v.id("lots")),
    warehouseId: v.id("warehouses"),
    quantity: v.number(),
    batchNumber: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    binId: v.optional(v.id("storageBins")),
    organizationId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "allocate");

    if (!args.itemId) {
      throw new ConvexError("Item ID is required");
    }

    // Step 0: Validate quantity
    if (!isAmount(args.quantity) || args.quantity <= 0) {
      throw new ConvexError("Quantity must be greater than 0");
    }

    // Step 1: Validate warehouse exists and belongs to org
    const warehouse = await ctx.db.get(args.warehouseId);
    if (!warehouse || warehouse.organizationId !== args.organizationId) {
      throw new ConvexError("Warehouse not found");
    }
    ctx.requireWarehouse(args.warehouseId, "write");
    if (args.binId) {
      await assertBinCapacity(ctx, {
        binId: args.binId,
        warehouseId: args.warehouseId,
        organizationId: args.organizationId,
        additionalQuantity: args.quantity,
      });
    }

    // Step 2: Check capacity
    const remainingCapacity = warehouse.totalCapacity - warehouse.usedCapacity;
    if (remainingCapacity < args.quantity) {
      throw new ConvexError(`Insufficient warehouse capacity. Available: ${Math.max(0, remainingCapacity)}, Required: ${args.quantity}`);
    }

    // Step 3: Validate item exists and has enough unallocated quantity
    const item = await ctx.db.get(args.itemId);
    if (!item || item.organizationId !== args.organizationId) {
      throw new ConvexError("Item not found");
    }
    const targetName = item.name;
    const unallocated = item.quantity - (await allocatedQuantityForItem(ctx, args.organizationId, args.itemId));
    if (args.quantity > unallocated) {
      throw new ConvexError(
        `Not enough ${targetName} left to allocate. Unallocated: ${unallocated}, Requested: ${args.quantity}`
      );
    }

    // Step 4: Check resource requirements
    const links = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.itemId!))
      .collect();

    const requirements = [];
    const insufficient: string[] = [];
    for (const link of links) {
      const resource = await ctx.db.get(link.resourceId);
      if (!resource) continue;
      const requiredTotal = link.requiredQuantity * args.quantity;
      requirements.push({ link, resource, requiredTotal });
      if (resource.stockQuantity < requiredTotal) {
        insufficient.push(`${resource.name}: need ${requiredTotal}, have ${resource.stockQuantity}`);
      }
    }
    if (insufficient.length > 0) {
      throw new ConvexError(`Insufficient resources: ${insufficient.join("; ")}`);
    }

    let lotBatchNumber = args.batchNumber?.trim() || undefined;
    let lotExpiresAt = args.expiresAt;
    if (args.lotId) {
      const lot = await ctx.db.get(args.lotId);
      if (!lot || lot.organizationId !== args.organizationId) {
        throw new ConvexError("Lot not found");
      }
      if (args.itemId && lot.itemId !== args.itemId) {
        throw new ConvexError("Lot does not belong to selected item");
      }
      if (lot.status !== "ACTIVE") {
        throw new ConvexError(`Cannot allocate lot ${lot.lotNumber}: status is ${lot.status}`);
      }
      if (lot.expiresAt !== undefined && daysLeft(lot.expiresAt, await orgToday(ctx, args.organizationId)) < 0) {
        throw new ConvexError(`Cannot allocate lot ${lot.lotNumber}: it expired on ${dayText(lot.expiresAt)}`);
      }
      const [placed, travelling] = await Promise.all([
        ctx.db.query("allocations").withIndex("by_lot", (q) => q.eq("lotId", lot._id)).collect(),
        ctx.db.query("transfers").withIndex("by_status", (q) => q.eq("organizationId", args.organizationId).eq("status", "IN_TRANSIT")).collect(),
      ]);
      const left =
        lot.quantity -
        placed.reduce((s, a) => s + a.allocatedQuantity, 0) -
        travelling.flatMap((x) => x.slices ?? []).filter((x) => x.lotId === lot._id).reduce((s, x) => s + x.quantity, 0);
      if (args.quantity > left) throw new ConvexError(`Lot ${lot.lotNumber} has only ${left} units left to allocate, not ${args.quantity}`);
      lotBatchNumber = lotBatchNumber ?? lot.lotNumber;
      lotExpiresAt = lotExpiresAt ?? lot.expiresAt;
    }

    const now = Date.now();

    // Step 5: Create allocation record
    const allocationId = await ctx.db.insert("allocations", {
      itemId: args.itemId,
      lotId: args.lotId,
      warehouseId: args.warehouseId,
      allocatedQuantity: args.quantity,
      batchNumber: lotBatchNumber,
      expiresAt: lotExpiresAt,
      binId: args.binId,
      createdBy: ctx.user._id,
      organizationId: args.organizationId,
      createdAt: now,
    });

    // Step 6: Deduct resource stock through the ledger
    for (const { resource, requiredTotal } of requirements) {
      await applyResourceStockChange(ctx, {
        resourceId: resource._id,
        delta: -requiredTotal,
        type: "OUT",
        reason: `Allocated ${args.quantity} of ${targetName} to ${warehouse.name}`,
        performedBy: ctx.user._id,
        referenceType: "allocation",
        referenceId: allocationId,
        warehouseId: args.warehouseId,
        now,
      });
    }

    // Step 7: Increment warehouse used capacity
    await ctx.db.patch(args.warehouseId, {
      usedCapacity: warehouse.usedCapacity + args.quantity,
      updatedAt: now,
    });

    // Step 8: Record exactly what was consumed (used for analytics and for
    // restoring the right amounts on deallocation)
    for (const { resource, requiredTotal } of requirements) {
      await ctx.db.insert("resourceUsageHistory", {
        resourceId: resource._id,
        quantityUsed: requiredTotal,
        allocationId,
        itemId: args.itemId,
        organizationId: args.organizationId,
        timestamp: now,
        forQuantity: args.quantity,
      });
    }

    // Step 9: Audit + alerts + cache
    await logAudit(ctx, {
      action: "ALLOCATION_CREATED",
      entityType: "allocation",
      entityId: allocationId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: {
        itemId: args.itemId,
        item: targetName,
        warehouseId: args.warehouseId,
        warehouse: warehouse.name,
        quantity: args.quantity,
        resourcesUsed: requirements.map((r) => ({ resource: r.resource.name, quantity: r.requiredTotal })),
      },
    });
    await checkWarehouseAlert(ctx, args.warehouseId);
    for (const { resource } of requirements) await checkResourceAlert(ctx, resource._id);

    return allocationId;
  },
});

// Deallocate (reverse an allocation) — any member
export const deallocate = orgMutation({
  args: { id: v.id("allocations") },
  handler: async (ctx, args) => {
    const allocation = await ctx.getOrgDoc("allocations", args.id, "Allocation");
    ctx.requireWarehouse(allocation.warehouseId, "write");
    await enforceRateLimit(ctx, ctx.user._id, "deallocate");
    if (allocation.itemId) {
      const here = await ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", allocation.warehouseId)).collect();
      await assertNotReserved(ctx, {
        organizationId: allocation.organizationId,
        itemId: allocation.itemId,
        warehouseId: allocation.warehouseId,
        held: here.filter((a) => a.itemId === allocation.itemId).reduce((s, a) => s + a.allocatedQuantity, 0),
        removing: allocation.allocatedQuantity,
      });
    }
    const now = Date.now();

    // Restore warehouse capacity
    const warehouse = await ctx.db.get(allocation.warehouseId);
    if (warehouse) {
      await ctx.db.patch(allocation.warehouseId, {
        usedCapacity: Math.max(0, warehouse.usedCapacity - allocation.allocatedQuantity),
        updatedAt: now,
      });
    }

    // Restore exactly what this allocation consumed. Allocations created before
    // usage history existed fall back to the item's current requirements.
    const usage = await ctx.db
      .query("resourceUsageHistory")
      .withIndex("by_allocation", (q) => q.eq("allocationId", args.id))
      .collect();

    const restored: { resourceId: string; quantity: number }[] = [];
    if (usage.length > 0) {
      for (const u of usage) {
        // Part of this allocation may have moved on (transfer, shipment). Only the share that is
        // still allocated gets its supplies back.
        const share =
          u.forQuantity && u.forQuantity > allocation.allocatedQuantity
            ? (u.quantityUsed * allocation.allocatedQuantity) / u.forQuantity
            : u.quantityUsed;
        const resource = await ctx.db.get(u.resourceId);
        if (resource) {
          await applyResourceStockChange(ctx, {
            resourceId: u.resourceId,
            delta: share,
            type: "IN",
            reason: "Deallocation stock restore",
            performedBy: ctx.user._id,
            referenceType: "allocation",
            referenceId: args.id,
            warehouseId: allocation.warehouseId,
            now,
          });
          restored.push({ resourceId: u.resourceId, quantity: share });
        }
        await ctx.db.delete(u._id);
      }
    } else {
      const links = allocation.itemId
        ? await ctx.db
            .query("itemResources")
            .withIndex("by_item", (q) => q.eq("itemId", allocation.itemId!))
            .collect()
        : [];
      for (const link of links) {
        const resource = await ctx.db.get(link.resourceId);
        if (!resource) continue;
        const amount = link.requiredQuantity * allocation.allocatedQuantity;
        await applyResourceStockChange(ctx, {
          resourceId: link.resourceId,
          delta: amount,
          type: "IN",
          reason: "Deallocation stock restore",
          performedBy: ctx.user._id,
          referenceType: "allocation",
          referenceId: args.id,
          warehouseId: allocation.warehouseId,
          now,
        });
        restored.push({ resourceId: link.resourceId, quantity: amount });
      }
    }

    await ctx.db.delete(args.id);
    await clearAlerts(ctx, args.id);
    await checkWarehouseAlert(ctx, allocation.warehouseId);
    for (const r of restored) await checkResourceAlert(ctx, r.resourceId as Id<"resources">);

    const target = await resolveItem(ctx, allocation.itemId);
    await logAudit(ctx, {
      action: "ALLOCATION_DELETED",
      entityType: "allocation",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: allocation.organizationId,
      details: {
        itemId: allocation.itemId,
        item: target?.name,
        warehouseId: allocation.warehouseId,
        warehouse: warehouse?.name,
        quantity: allocation.allocatedQuantity,
        resourcesRestored: restored,
      },
    });
    return args.id;
  },
});

// List all allocations (enriched with names)
export const listAllocations = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const allocations = (
      await ctx.db
        .query("allocations")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .collect()
    ).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read"));

    return await Promise.all(
      allocations.map(async (allocation) => {
        const [target, warehouse, user] = await Promise.all([
          resolveItem(ctx, allocation.itemId),
          getWarehouse(ctx, allocation.warehouseId),
          getUser(ctx, allocation.createdBy),
        ]);
        const name = target?.name || "Unknown";
        return {
          ...allocation,
          itemName: name,
          warehouseName: warehouse?.name || "Unknown",
          createdByName: user?.name || "Unknown",
        };
      })
    );
  },
});

// Allocations for a specific warehouse
export const getAllocationsForWarehouse = orgQuery({
  args: { warehouseId: v.id("warehouses") },
  handler: async (ctx, args) => {
    ctx.requireWarehouse(args.warehouseId, "read");
    await ctx.getOrgDoc("warehouses", args.warehouseId, "Warehouse");
    const allocations = await ctx.db
      .query("allocations")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.warehouseId))
      .collect();
    return await Promise.all(
      allocations.map(async (allocation) => {
        const target = await resolveItem(ctx, allocation.itemId);
        const user = await getUser(ctx, allocation.createdBy);
        const name = target?.name || "Unknown";
        return { ...allocation, itemName: name, createdByName: user?.name || "Unknown" };
      })
    );
  },
});

// Allocations for a specific item
export const getAllocationsForItem = orgQuery({
  args: { itemId: v.id("items") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("items", args.itemId, "Item");
    const allocations = (
      await ctx.db
        .query("allocations")
        .withIndex("by_item", (q) => q.eq("itemId", args.itemId))
        .collect()
    ).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read"));
    return await Promise.all(
      allocations.map(async (allocation) => {
        const warehouse = await getWarehouse(ctx, allocation.warehouseId);
        const user = await getUser(ctx, allocation.createdBy);
        return { ...allocation, warehouseName: warehouse?.name || "Unknown", createdByName: user?.name || "Unknown" };
      })
    );
  },
});

// Single allocation with related documents
export const getAllocation = orgQuery({
  args: { id: v.id("allocations") },
  handler: async (ctx, args) => {
    const allocation = await ctx.db.get(args.id);
    if (!allocation) return null;
    if (allocation.organizationId !== ctx.orgId) {
      throw new ConvexError("Access denied: you do not belong to this organization.");
    }
    ctx.requireWarehouse(allocation.warehouseId, "read");
    const [target, warehouse, user] = await Promise.all([
      resolveItem(ctx, allocation.itemId),
      getWarehouse(ctx, allocation.warehouseId),
      getUser(ctx, allocation.createdBy),
    ]);
    return { ...allocation, item: target, warehouse, createdByUser: user && toPublicUser(user) }; // never the raw record: it holds the password hash
  },
});

// Allocation totals
export const getAllocationSummary = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const allocations = (
      await ctx.db
        .query("allocations")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .collect()
    ).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read"));
    return {
      totalAllocations: allocations.length,
      totalQuantityAllocated: allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0),
    };
  },
});
