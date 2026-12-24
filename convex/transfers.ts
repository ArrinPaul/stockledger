import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isAmount } from "./lib/amount";
import { assertNotReserved } from "./lib/reserved";
import { namesOf } from "./lib/reportRead";
import { openAndRecent } from "./lib/openAndRecent";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { enforceRateLimit } from "./lib/rateLimit";
import { checkWarehouseAlert, logAudit } from "./lib/activity";
import { assertBinCapacity, recordStockMovement } from "./lib/stockLedger";
import { consumeAllocations, insertAllocationsFromSlices, mergeSlices } from "./lib/allocationStock";

const getItem = async (ctx: QueryCtx, id?: Id<"items">): Promise<Doc<"items"> | null> =>
  id ? await ctx.db.get(id) : null;

export const createTransfer = orgMutation({
  args: {
    itemId: v.optional(v.id("items")),
    fromWarehouseId: v.id("warehouses"),
    toWarehouseId: v.id("warehouses"),
    toBinId: v.optional(v.id("storageBins")),
    quantity: v.number(),
    notes: v.optional(v.string()),
    /** The person was told that held or recalled stock is among it, and goes on. */
    confirmed: v.optional(v.boolean()),
    organizationId: v.id("organizations"),
  },
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "allocate");

    if (!args.itemId) {
      throw new ConvexError("Item ID is required");
    }
    if (!isAmount(args.quantity) || args.quantity <= 0) {
      throw new ConvexError("Transfer quantity must be greater than 0");
    }
    if (args.fromWarehouseId === args.toWarehouseId) {
      throw new ConvexError("Source and destination warehouses must be different");
    }

    const [target, fromWh, toWh] = await Promise.all([
      getItem(ctx, args.itemId),
      ctx.db.get(args.fromWarehouseId),
      ctx.db.get(args.toWarehouseId),
    ]);

    if (!target || target.organizationId !== args.organizationId) {
      throw new ConvexError("Item not found");
    }
    if (!fromWh || fromWh.organizationId !== args.organizationId) {
      throw new ConvexError("Source warehouse not found");
    }
    if (!toWh || toWh.organizationId !== args.organizationId) {
      throw new ConvexError("Destination warehouse not found");
    }
    ctx.requireWarehouse(args.fromWarehouseId, "write");
    ctx.requireWarehouse(args.toWarehouseId, "read"); // or the refusals below would describe a warehouse this person may not see

    const toRemaining = toWh.totalCapacity - toWh.usedCapacity;
    if (toRemaining < args.quantity) {
      throw new ConvexError(
        `Insufficient capacity in ${toWh.name}. Available: ${Math.max(0, toRemaining)}, Required: ${args.quantity}`
      );
    }
    if (args.toBinId) {
      await assertBinCapacity(ctx, {
        binId: args.toBinId,
        warehouseId: args.toWarehouseId,
        organizationId: args.organizationId,
        additionalQuantity: args.quantity,
      });
    }

    const sourceAllocations = (
      await ctx.db
        .query("allocations")
        .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.fromWarehouseId))
        .collect()
    )
      .filter((a) => a.itemId === args.itemId)
      .sort((a, b) => a.createdAt - b.createdAt);

    const availableInSource = sourceAllocations.reduce((s, a) => s + a.allocatedQuantity, 0);
    if (availableInSource < args.quantity) {
      throw new ConvexError(
        `Not enough ${target.name} in ${fromWh.name}. Available: ${availableInSource}, Requested: ${args.quantity}`
      );
    }

    await assertNotReserved(ctx, {
      organizationId: args.organizationId,
      itemId: args.itemId,
      warehouseId: args.fromWarehouseId,
      held: availableInSource,
      removing: args.quantity,
    });

    // Deduct from source allocations (oldest first) and remember lot, batch, expiry and bin
    // of what leaves, so the stock keeps its identity at the destination.
    const slices = mergeSlices(await consumeAllocations(ctx, sourceAllocations, args.quantity));
    if (!args.confirmed) {
      const lots = await Promise.all(slices.map((s) => (s.lotId ? ctx.db.get(s.lotId) : null)));
      const held = lots.filter((l) => l && (l.status === "QA_HOLD" || l.status === "RECALLED")).map((l) => l!.lotNumber);
      if (held.length > 0) throw new ConvexError(`CONFIRM: Lot ${held.slice(0, 5).join(", ")} is on hold or recalled. Move it only to keep it apart from other stock.`);
    }

    const now = Date.now();
    await ctx.db.patch(args.fromWarehouseId, {
      usedCapacity: Math.max(0, fromWh.usedCapacity - args.quantity),
      updatedAt: now,
    });

    const transferId = await ctx.db.insert("transfers", {
      organizationId: args.organizationId,
      itemId: args.itemId,
      fromWarehouseId: args.fromWarehouseId,
      toWarehouseId: args.toWarehouseId,
      toBinId: args.toBinId,
      quantity: args.quantity,
      status: "IN_TRANSIT",
      slices,
      notes: args.notes?.trim() || undefined,
      createdBy: ctx.user._id,
      createdAt: now,
    });

    await recordStockMovement(ctx, {
      organizationId: args.organizationId,
      entityType: "item",
      entityId: args.itemId!,
      warehouseId: args.fromWarehouseId,
      type: "TRANSFER_OUT",
      delta: -args.quantity,
      balanceAfter: target.quantity,
      reason: `Transfer out of ${fromWh.name}`,
      referenceType: "transfer",
      referenceId: transferId,
      performedBy: ctx.user._id,
      createdAt: now,
    });

    await logAudit(ctx, {
      action: "CREATE_TRANSFER",
      entityType: "transfer",
      entityId: transferId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: {
        itemId: args.itemId,
        fromWarehouseId: args.fromWarehouseId,
        toWarehouseId: args.toWarehouseId,
        quantity: args.quantity,
      },
    });
    await checkWarehouseAlert(ctx, args.fromWarehouseId);

    return transferId;
  },
});

export const receiveTransfer = orgMutation({
  args: {
    id: v.id("transfers"),
    toBinId: v.optional(v.id("storageBins")),
  },
  handler: async (ctx, args) => {
    const transfer = await ctx.getOrgDoc("transfers", args.id, "Transfer");
    if (transfer.status !== "IN_TRANSIT") {
      throw new ConvexError(`Transfer is already ${transfer.status.toLowerCase()}`);
    }

    const toWh = await ctx.db.get(transfer.toWarehouseId);
    if (!toWh || toWh.organizationId !== transfer.organizationId) {
      throw new ConvexError("Destination warehouse not found");
    }
    ctx.requireWarehouse(transfer.toWarehouseId, "write");

    const remaining = toWh.totalCapacity - toWh.usedCapacity;
    if (remaining < transfer.quantity) {
      throw new ConvexError(
        `Insufficient capacity in ${toWh.name} to receive transfer. Available: ${Math.max(0, remaining)}, Required: ${transfer.quantity}`
      );
    }

    const targetBinId = args.toBinId ?? transfer.toBinId;
    if (targetBinId) {
      await assertBinCapacity(ctx, {
        binId: targetBinId,
        warehouseId: transfer.toWarehouseId,
        organizationId: transfer.organizationId,
        additionalQuantity: transfer.quantity,
      });
    }

    const now = Date.now();
    await insertAllocationsFromSlices(
      ctx,
      // Transfers made before slices existed have none. Bins belong to a warehouse, so the source
      // bin is dropped here; only the bin chosen for the destination applies.
      (transfer.slices ?? [{ quantity: transfer.quantity }]).map((s) => ({ ...s, binId: undefined })),
      {
        itemId: transfer.itemId,
        warehouseId: transfer.toWarehouseId,
        organizationId: transfer.organizationId,
        createdBy: ctx.user._id,
        now,
        binId: targetBinId,
      }
    );

    await ctx.db.patch(transfer.toWarehouseId, {
      usedCapacity: toWh.usedCapacity + transfer.quantity,
      updatedAt: now,
    });

    await ctx.db.patch(transfer._id, {
      status: "RECEIVED",
      toBinId: targetBinId,
      receivedBy: ctx.user._id,
      completedAt: now,
    });

    const target = await getItem(ctx, transfer.itemId);
    await recordStockMovement(ctx, {
      organizationId: transfer.organizationId,
      entityType: "item",
      entityId: transfer.itemId!,
      warehouseId: transfer.toWarehouseId,
      binId: targetBinId,
      type: "TRANSFER_IN",
      delta: transfer.quantity,
      balanceAfter: target?.quantity ?? 0,
      reason: `Transfer received into ${toWh.name}`,
      referenceType: "transfer",
      referenceId: transfer._id,
      performedBy: ctx.user._id,
      createdAt: now,
    });

    await logAudit(ctx, {
      action: "RECEIVE_TRANSFER",
      entityType: "transfer",
      entityId: transfer._id,
      performedBy: ctx.user._id,
      organizationId: transfer.organizationId,
      details: { toWarehouseId: transfer.toWarehouseId, quantity: transfer.quantity },
    });
    await checkWarehouseAlert(ctx, transfer.toWarehouseId);

    return transfer._id;
  },
});

export const cancelTransfer = orgMutation({
  args: { id: v.id("transfers") },
  handler: async (ctx, args) => {
    const transfer = await ctx.getOrgDoc("transfers", args.id, "Transfer");
    ctx.requireWarehouse(transfer.fromWarehouseId, "write"); // cancelling puts the stock back there
    if (transfer.status !== "IN_TRANSIT") {
      throw new ConvexError(`Transfer is already ${transfer.status.toLowerCase()}`);
    }

    const fromWh = await ctx.db.get(transfer.fromWarehouseId);
    if (!fromWh || fromWh.organizationId !== transfer.organizationId) {
      throw new ConvexError("Source warehouse not found");
    }

    // No capacity check: the goods are coming back whether or not they fit, and the capacity alert says so when they do not.
    const now = Date.now();
    for (const slice of transfer.slices ?? [{ quantity: transfer.quantity }]) {
      // The bin may have been filled or deleted meanwhile. The stock still comes back, just without a bin.
      let binId = "binId" in slice ? slice.binId : undefined;
      if (binId) {
        try {
          await assertBinCapacity(ctx, {
            binId,
            warehouseId: transfer.fromWarehouseId,
            organizationId: transfer.organizationId,
            additionalQuantity: slice.quantity,
          });
        } catch {
          binId = undefined;
        }
      }
      await insertAllocationsFromSlices(ctx, [{ ...slice, binId }], {
        itemId: transfer.itemId,
        warehouseId: transfer.fromWarehouseId,
        organizationId: transfer.organizationId,
        createdBy: ctx.user._id,
        now,
      });
    }

    await ctx.db.patch(transfer.fromWarehouseId, {
      usedCapacity: fromWh.usedCapacity + transfer.quantity,
      updatedAt: now,
    });

    await ctx.db.patch(transfer._id, {
      status: "CANCELLED",
      completedAt: now,
    });

    const target = await getItem(ctx, transfer.itemId);
    await recordStockMovement(ctx, {
      organizationId: transfer.organizationId,
      entityType: "item",
      entityId: transfer.itemId!,
      warehouseId: transfer.fromWarehouseId,
      type: "TRANSFER_IN",
      delta: transfer.quantity,
      balanceAfter: target?.quantity ?? 0,
      reason: `Transfer cancelled, returned to ${fromWh.name}`,
      referenceType: "transfer",
      referenceId: transfer._id,
      performedBy: ctx.user._id,
      createdAt: now,
    });

    await logAudit(ctx, {
      action: "CANCEL_TRANSFER",
      entityType: "transfer",
      entityId: transfer._id,
      performedBy: ctx.user._id,
      organizationId: transfer.organizationId,
      details: { fromWarehouseId: transfer.fromWarehouseId, quantity: transfer.quantity },
    });
    await checkWarehouseAlert(ctx, transfer.fromWarehouseId);

    return transfer._id;
  },
});

export const listTransfers = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const transfers = await openAndRecent(ctx, "transfers", args.organizationId, ["IN_TRANSIT"]);

    // A restricted user sees only transfers that touch a warehouse they may read.
    const visible = transfers.filter(
      (t) => ctx.canAccessWarehouse(t.fromWarehouseId, "read") || ctx.canAccessWarehouse(t.toWarehouseId, "read")
    );
    const [items, warehouses, people, bins] = await Promise.all([
      namesOf(ctx, args.organizationId, "items"),
      namesOf(ctx, args.organizationId, "warehouses"),
      namesOf(ctx, args.organizationId, "users"),
      ctx.db.query("storageBins").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect(),
    ]);
    const nameOf = (id: Id<"warehouses">) => (ctx.canAccessWarehouse(id, "read") ? (warehouses.get(id) ?? "Unknown Warehouse") : "Another warehouse");
    return visible.map((t) => ({
      ...t,
      itemName: (t.itemId && items.get(t.itemId)) ?? "Unknown Item",
      fromWarehouseName: nameOf(t.fromWarehouseId),
      toWarehouseName: nameOf(t.toWarehouseId),
      toBinCode: bins.find((b) => b._id === t.toBinId && ctx.canAccessWarehouse(b.warehouseId, "read"))?.code,
      createdByName: people.get(t.createdBy) ?? "Former member",
      canReceive: ctx.canAccessWarehouse(t.toWarehouseId, "write"),
      canCancel: ctx.canAccessWarehouse(t.fromWarehouseId, "write"),
    }));
  },
});
