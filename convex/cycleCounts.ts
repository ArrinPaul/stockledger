import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { isAmount, tidy } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { checkResourceAlert, logAudit } from "./lib/activity";
import { applyItemQuantityChange, applyResourceStockChange } from "./lib/stockLedger";
import { openAndRecent } from "./lib/openAndRecent";
import { consumeAllocations } from "./lib/allocationStock";

export const listCycleCounts = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const counts = (await openAndRecent(ctx, "cycleCounts", args.organizationId, ["OPEN", "SUBMITTED"])).filter((c) =>
      ctx.canAccessWarehouse(c.warehouseId, "read")
    );

    return await Promise.all(
      counts.map(async (c) => {
        const [wh, lines] = await Promise.all([
          ctx.db.get(c.warehouseId),
          ctx.db.query("cycleCountLines").withIndex("by_cycle_count", (q) => q.eq("cycleCountId", c._id)).collect(),
        ]);
        return { ...c, warehouseName: wh?.name ?? "Unknown", lines };
      })
    );
  },
});

export const createCycleCount = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    warehouseId: v.id("warehouses"),
    notes: v.optional(v.string()),
    targets: v.array(
      v.object({
        entityType: v.union(v.literal("item"), v.literal("resource")),
        entityId: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const wh = await ctx.db.get(args.warehouseId);
    if (!wh || wh.organizationId !== args.organizationId) {
      throw new ConvexError("Warehouse not found");
    }
    ctx.requireWarehouse(args.warehouseId, "write");
    if (args.targets.length === 0) {
      throw new ConvexError("Select at least one item or resource to count");
    }

    const whAllocations = await ctx.db
      .query("allocations")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.warehouseId))
      .collect();

    const snapshots: { entityType: "item" | "resource"; entityId: string; expectedQuantity: number }[] = [];
    for (const t of args.targets) {
      if (t.entityType === "item") {
        const item = await ctx.db.get(t.entityId as Id<"items">);
        if (!item || item.organizationId !== args.organizationId) {
          throw new ConvexError("Item not found");
        }
        const expected = whAllocations
          .filter((a) => a.itemId === item._id)
          .reduce((s, a) => s + a.allocatedQuantity, 0);
        snapshots.push({ entityType: "item", entityId: item._id, expectedQuantity: expected });
      } else {
        const res = await ctx.db.get(t.entityId as Id<"resources">);
        if (!res || res.organizationId !== args.organizationId) {
          throw new ConvexError("Resource not found");
        }
        snapshots.push({ entityType: "resource", entityId: res._id, expectedQuantity: res.stockQuantity });
      }
    }

    const now = Date.now();
    const cycleCountId = await ctx.db.insert("cycleCounts", {
      organizationId: args.organizationId,
      warehouseId: args.warehouseId,
      status: "OPEN",
      notes: args.notes?.trim() || undefined,
      createdBy: ctx.user._id,
      createdAt: now,
      updatedAt: now,
    });

    for (const s of snapshots) {
      await ctx.db.insert("cycleCountLines", {
        organizationId: args.organizationId,
        cycleCountId,
        entityType: s.entityType,
        entityId: s.entityId,
        expectedQuantity: s.expectedQuantity,
      });
    }

    await logAudit(ctx, {
      action: "CREATE_CYCLE_COUNT",
      entityType: "cycleCount",
      entityId: cycleCountId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { warehouseId: args.warehouseId, lineCount: snapshots.length },
    });
    return cycleCountId;
  },
});

/**
 * Saves one counted line while the count is still open, so a counter on a phone does not lose work if the screen
 * locks or the connection drops. Submitting still needs every line counted.
 */
export const saveCountLine = orgMutation({
  args: {
    id: v.id("cycleCounts"),
    lineId: v.id("cycleCountLines"),
    countedQuantity: v.number(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const doc = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(doc.warehouseId, "write");
    if (doc.status !== "OPEN") throw new ConvexError(`Cycle count is already ${doc.status.toLowerCase()}`);
    if (!isAmount(args.countedQuantity) || args.countedQuantity < 0) {
      throw new ConvexError("Counted quantity cannot be negative");
    }
    const line = await ctx.db.get(args.lineId);
    if (!line || line.cycleCountId !== doc._id || line.organizationId !== ctx.orgId) {
      throw new ConvexError("Cycle count line not found");
    }
    await ctx.db.patch(line._id, {
      countedQuantity: args.countedQuantity,
      variance: args.countedQuantity - line.expectedQuantity,
      reason: args.reason?.trim() || undefined,
    });
    await ctx.db.patch(doc._id, { updatedAt: Date.now() });
    return line._id;
  },
});

export const submitCycleCount = orgMutation({
  args: {
    id: v.id("cycleCounts"),
    counts: v.array(
      v.object({
        lineId: v.id("cycleCountLines"),
        countedQuantity: v.number(),
        reason: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const doc = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(doc.warehouseId, "write");
    if (doc.status !== "OPEN") {
      throw new ConvexError(`Cycle count is already ${doc.status.toLowerCase()}`);
    }

    const lines = await ctx.db
      .query("cycleCountLines")
      .withIndex("by_cycle_count", (q) => q.eq("cycleCountId", doc._id))
      .collect();
    const countMap = new Map(args.counts.map((c) => [c.lineId, c]));

    for (const line of lines) {
      const entry = countMap.get(line._id);
      if (!entry) {
        throw new ConvexError("Every cycle count line must have a counted quantity");
      }
      if (!isAmount(entry.countedQuantity) || entry.countedQuantity < 0) {
        throw new ConvexError("Counted quantity cannot be negative");
      }
      await ctx.db.patch(line._id, {
        countedQuantity: entry.countedQuantity,
        variance: entry.countedQuantity - line.expectedQuantity,
        reason: entry.reason?.trim() || undefined,
      });
    }

    await ctx.db.patch(doc._id, { status: "SUBMITTED", updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "SUBMIT_CYCLE_COUNT",
      entityType: "cycleCount",
      entityId: doc._id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
    });
    return doc._id;
  },
});

export const approveCycleCount = orgMutation({
  args: { id: v.id("cycleCounts") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const doc = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(doc.warehouseId, "write");
    if (doc.status !== "SUBMITTED") {
      throw new ConvexError(`Cannot approve cycle count in ${doc.status} status`);
    }

    const lines = await ctx.db
      .query("cycleCountLines")
      .withIndex("by_cycle_count", (q) => q.eq("cycleCountId", doc._id))
      .collect();

    const now = Date.now();
    for (const line of lines) {
      const variance = line.variance ?? 0;
      if (variance === 0) continue;

      if (line.entityType === "item") {
        // The count compared against what this warehouse holds, so the fix has to change what
        // this warehouse holds (its allocations), not only the item's overall total.
        const itemId = line.entityId as Id<"items">;
        const held = (
          await ctx.db
            .query("allocations")
            .withIndex("by_warehouse", (q) => q.eq("warehouseId", doc.warehouseId))
            .collect()
        )
          .filter((a) => a.itemId === itemId)
          .sort((a, b) => a.createdAt - b.createdAt);
        const currentlyHeld = held.reduce((s, a) => s + a.allocatedQuantity, 0);
        if (Math.abs(currentlyHeld - line.expectedQuantity) > 1e-9) {
          const item = await ctx.db.get(itemId);
          throw new ConvexError(
            `Stock of ${item?.name ?? "an item"} in this warehouse changed since this count was started (was ${line.expectedQuantity}, now ${currentlyHeld}). Reject this count and start a new one.`
          );
        }
        if (variance < 0) {
          for (const part of await consumeAllocations(ctx, held, -variance)) {
            const lot = part.lotId && (await ctx.db.get(part.lotId));
            if (lot) await ctx.db.patch(lot._id, { quantity: tidy(Math.max(0, lot.quantity - part.quantity)), updatedAt: now });
          }
        } else {
          await ctx.db.insert("allocations", {
            itemId,
            warehouseId: doc.warehouseId,
            allocatedQuantity: variance,
            createdBy: ctx.user._id,
            organizationId: doc.organizationId,
            createdAt: now,
          });
        }
        const wh = await ctx.db.get(doc.warehouseId);
        if (wh) {
          await ctx.db.patch(wh._id, { usedCapacity: Math.max(0, wh.usedCapacity + variance), updatedAt: now });
        }
        await applyItemQuantityChange(ctx, {
          itemId: line.entityId as Id<"items">,
          delta: variance,
          type: "ADJUST",
          reason: line.reason || "Cycle count adjustment",
          performedBy: ctx.user._id,
          referenceType: "cycleCount",
          referenceId: doc._id,
          warehouseId: doc.warehouseId,
          now,
        });
      } else {
        const res = await ctx.db.get(line.entityId as Id<"resources">);
        if (res && Math.abs(res.stockQuantity - line.expectedQuantity) > 1e-9) {
          throw new ConvexError(
            `Stock of ${res.name} changed since this count was started (was ${line.expectedQuantity}, now ${res.stockQuantity}). Reject this count and start a new one.`
          );
        }
        await applyResourceStockChange(ctx, {
          resourceId: line.entityId as Id<"resources">,
          delta: variance,
          type: "ADJUST",
          reason: line.reason || "Cycle count adjustment",
          performedBy: ctx.user._id,
          referenceType: "cycleCount",
          referenceId: doc._id,
          warehouseId: doc.warehouseId,
          now,
        });
        await checkResourceAlert(ctx, line.entityId as Id<"resources">);
      }
    }

    await ctx.db.patch(doc._id, {
      status: "APPROVED",
      reviewedBy: ctx.user._id,
      reviewedAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "APPROVE_CYCLE_COUNT",
      entityType: "cycleCount",
      entityId: doc._id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
    });
    return doc._id;
  },
});

export const rejectCycleCount = orgMutation({
  args: { id: v.id("cycleCounts") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const doc = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(doc.warehouseId, "write");
    if (doc.status !== "SUBMITTED" && doc.status !== "OPEN") {
      throw new ConvexError(`Cannot reject cycle count in ${doc.status} status`);
    }
    const now = Date.now();
    await ctx.db.patch(doc._id, {
      status: "REJECTED",
      reviewedBy: ctx.user._id,
      reviewedAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "REJECT_CYCLE_COUNT",
      entityType: "cycleCount",
      entityId: doc._id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
    });
    return doc._id;
  },
});
