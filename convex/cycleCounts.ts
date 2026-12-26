import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { isAmount, tidy } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { checkResourceAlert, checkWarehouseAlert, logAudit } from "./lib/activity";
import { applyItemQuantityChange, applyResourceStockChange } from "./lib/stockLedger";
import { openAndRecent } from "./lib/openAndRecent";
import { consumeAllocations } from "./lib/allocationStock";
import { getReservedQuantity } from "./lib/reserved";
import { groupBy, namesOf } from "./lib/reportRead";

const MAX_LINES = 200; // a person counts this in a day, and approving it stays well inside one transaction

const placeKey = (x: { lotId?: string; batchNumber?: string; binId?: string }) => [x.lotId ?? "", x.batchNumber ?? "", x.binId ?? ""].join("|");

export const listCycleCounts = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const counts = (await openAndRecent(ctx, "cycleCounts", args.organizationId, ["OPEN", "SUBMITTED"])).filter((c) =>
      ctx.canAccessWarehouse(c.warehouseId, "read")
    );

    const names = await namesOf(ctx, args.organizationId, "warehouses");
    return counts.map((c) => ({ ...c, warehouseName: names.get(c.warehouseId) ?? "Unknown" }));
  },
});

/** The lines of one count, with the names a counter needs to find the shelf. */
export const listCountLines = orgQuery({
  args: { id: v.id("cycleCounts") },
  handler: async (ctx, args) => {
    const count = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(count.warehouseId, "read");
    const lines = await ctx.db.query("cycleCountLines").withIndex("by_cycle_count", (q) => q.eq("cycleCountId", count._id)).collect();
    return await Promise.all(
      lines.map(async (line) => {
        const [entity, lot, bin] = await Promise.all([
          ctx.db.get(line.entityId as Id<"items"> | Id<"resources">),
          line.lotId ? ctx.db.get(line.lotId) : null,
          line.binId ? ctx.db.get(line.binId) : null,
        ]);
        return { ...line, name: entity?.name ?? null, lot: lot?.lotNumber ?? line.batchNumber ?? null, bin: bin?.code ?? null };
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

    const snapshots: Pick<Doc<"cycleCountLines">, "entityType" | "entityId" | "expectedQuantity" | "lotId" | "batchNumber" | "binId">[] = [];
    const targets = [...new Map(args.targets.map((t) => [t.entityId, t])).values()]; // each thing once
    for (const t of targets) {
      if (t.entityType === "item") {
        const item = await ctx.db.get(t.entityId as Id<"items">);
        if (!item || item.organizationId !== args.organizationId) {
          throw new ConvexError("Item not found");
        }
        const places = [...groupBy(whAllocations.filter((a) => a.itemId === item._id), placeKey).values()];
        if (places.length === 0) snapshots.push({ entityType: "item", entityId: item._id, expectedQuantity: 0 });
        for (const held of places) {
          snapshots.push({
            entityType: "item",
            entityId: item._id,
            lotId: held[0].lotId,
            batchNumber: held[0].batchNumber,
            binId: held[0].binId,
            expectedQuantity: tidy(held.reduce((s, a) => s + a.allocatedQuantity, 0)),
          });
        }
      } else {
        const res = await ctx.db.get(t.entityId as Id<"resources">);
        if (!res || res.organizationId !== args.organizationId) {
          throw new ConvexError("Resource not found");
        }
        snapshots.push({ entityType: "resource", entityId: res._id, expectedQuantity: res.stockQuantity });
      }
    }

    if (snapshots.length > MAX_LINES) {
      throw new ConvexError(`This count would have ${snapshots.length} lines. Count at most ${MAX_LINES} at a time.`);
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
        ...s,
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
      variance: tidy(args.countedQuantity - line.expectedQuantity),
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
        variance: tidy(entry.countedQuantity - line.expectedQuantity),
        reason: entry.reason?.trim() || undefined,
      });
    }

    await ctx.db.patch(doc._id, { status: "SUBMITTED", submittedBy: ctx.user._id, updatedAt: Date.now() });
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
  args: {
    id: v.id("cycleCounts"),
    /** The reviewer has seen the warnings (see below) and wants to go on. */
    confirmed: v.optional(v.boolean()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "cycleCounts");
    const doc = await ctx.getOrgDoc("cycleCounts", args.id, "Cycle count");
    ctx.requireWarehouse(doc.warehouseId, "write");
    if (doc.status !== "SUBMITTED") {
      throw new ConvexError(`Cannot approve cycle count in ${doc.status} status`);
    }
    if (doc.submittedBy === ctx.user._id) {
      const team = await ctx.db.query("users").withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId)).collect();
      if (team.some((u) => u._id !== ctx.user._id && MANAGE_ROLES.includes(u.role))) {
        throw new ConvexError("You counted this yourself. Another manager or admin has to approve it.");
      }
    }
    const wh = await ctx.db.get(doc.warehouseId);
    if (!wh) throw new ConvexError("Warehouse not found");

    const lines = await ctx.db
      .query("cycleCountLines")
      .withIndex("by_cycle_count", (q) => q.eq("cycleCountId", doc._id))
      .collect();
    const allocations = await ctx.db
      .query("allocations")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", doc.warehouseId))
      .collect();
    const heldByItem = groupBy(allocations, (a) => a.itemId as string | undefined);

    const now = Date.now();
    const warnings: string[] = [];
    let used = wh.usedCapacity;
    const changeByItem = new Map<string, number>();

    for (const line of lines) {
      const variance = line.variance ?? 0;
      const entity = await ctx.db.get(line.entityId as Id<"items"> | Id<"resources">);
      if (!entity) continue; // deleted while it was being counted, so there is nothing left to correct
      if (variance === 0) {
        // Nothing to correct, unless the stock moved meanwhile: then "as expected" may no longer be true
        const current = line.entityType === "item"
          ? tidy((heldByItem.get(line.entityId) ?? []).filter((a) => placeKey(a) === placeKey(line)).reduce((s, a) => s + a.allocatedQuantity, 0))
          : (entity as Doc<"resources">).stockQuantity;
        if (Math.abs(current - line.expectedQuantity) > 1e-9) {
          warnings.push(`${entity.name}: counted ${line.expectedQuantity} as expected, but the app now has ${current}. It stays at ${current}.`);
        }
        continue;
      }
      const counted = line.countedQuantity ?? 0;
      if (counted > 1000 && counted > line.expectedQuantity * 10) {
        warnings.push(`${entity.name}: ${counted} counted, ${line.expectedQuantity} expected.`);
      }
      const reason = line.reason || "Cycle count adjustment";

      if (line.entityType === "item") {
        // The count compared against what this warehouse holds, so the fix has to change what
        // this warehouse holds (its allocations), not only the item's overall total.
        const itemId = line.entityId as Id<"items">;
        const held = (heldByItem.get(itemId) ?? []).filter((a) => placeKey(a) === placeKey(line)).sort((a, b) => a.createdAt - b.createdAt);
        const currentlyHeld = tidy(held.reduce((s, a) => s + a.allocatedQuantity, 0));
        if (Math.abs(currentlyHeld - line.expectedQuantity) > 1e-9) {
          throw new ConvexError(
            `Stock of ${entity.name} in this warehouse changed since this count was started (was ${line.expectedQuantity}, now ${currentlyHeld}). Reject this count and start a new one.`
          );
        }
        const lot = line.lotId ? await ctx.db.get(line.lotId) : null;
        if (variance < 0) {
          await consumeAllocations(ctx, held, -variance);
        } else {
          await ctx.db.insert("allocations", {
            itemId,
            warehouseId: doc.warehouseId,
            lotId: lot?._id,
            batchNumber: line.batchNumber,
            binId: line.binId,
            expiresAt: held[0]?.expiresAt,
            allocatedQuantity: variance,
            createdBy: ctx.user._id,
            organizationId: doc.organizationId,
            createdAt: now,
          });
        }
        if (lot) await ctx.db.patch(lot._id, { quantity: tidy(Math.max(0, lot.quantity + variance)), updatedAt: now });
        used = tidy(Math.max(0, used + variance));
        changeByItem.set(itemId, (changeByItem.get(itemId) ?? 0) + variance);
        await applyItemQuantityChange(ctx, {
          itemId,
          delta: variance,
          type: "ADJUST",
          reason,
          performedBy: ctx.user._id,
          referenceType: "cycleCount",
          referenceId: doc._id,
          warehouseId: doc.warehouseId,
          binId: line.binId,
          now,
        });
      } else {
        const res = entity as Doc<"resources">;
        if (Math.abs(res.stockQuantity - line.expectedQuantity) > 1e-9) {
          throw new ConvexError(
            `Stock of ${res.name} changed since this count was started (was ${line.expectedQuantity}, now ${res.stockQuantity}). Reject this count and start a new one.`
          );
        }
        await applyResourceStockChange(ctx, {
          resourceId: res._id,
          delta: variance,
          type: "ADJUST",
          reason,
          performedBy: ctx.user._id,
          referenceType: "cycleCount",
          referenceId: doc._id,
          warehouseId: doc.warehouseId,
          now,
        });
        await checkResourceAlert(ctx, res._id);
      }
    }

    for (const [itemId, change] of changeByItem) {
      if (change >= 0) continue;
      const left = tidy((heldByItem.get(itemId) ?? []).reduce((s, a) => s + a.allocatedQuantity, 0) + change);
      const reserved = await getReservedQuantity(ctx, doc.organizationId, itemId as Id<"items">, doc.warehouseId);
      if (left < reserved) {
        const item = await ctx.db.get(itemId as Id<"items">);
        warnings.push(`${item?.name ?? "Item"}: ${left} would be left, but ${reserved} are reserved for sales orders.`);
      }
    }
    if (used > wh.totalCapacity && used > wh.usedCapacity) {
      warnings.push(`${wh.name} would hold ${used}, more than its capacity of ${wh.totalCapacity}.`);
    }
    // Throwing undoes everything above, so nothing is changed until the reviewer agrees.
    if (warnings.length > 0 && !args.confirmed) throw new ConvexError(`CONFIRM: ${warnings.slice(0, 5).join(" ")}`);
    if (used !== wh.usedCapacity) {
      await ctx.db.patch(wh._id, { usedCapacity: used, updatedAt: now });
      await checkWarehouseAlert(ctx, wh._id);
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
