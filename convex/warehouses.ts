import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { isAmount } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { warehouseInUse } from "./lib/openReferences";
import { enforceRateLimit } from "./lib/rateLimit";
import { checkWarehouseAlert, clearAlerts, describeChanges, logAudit } from "./lib/activity";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";
import { reserve } from "./lib/usageLimits";

function cleanText(value: string, label: string, max: number) {
  const t = value.trim();
  if (!t) throw new ConvexError(`${label} is required`);
  if (t.length > max) throw new ConvexError(`${label} must be at most ${max} characters`);
  return t;
}

// Create a new warehouse (Admin / Manager)
async function assertNameFree(ctx: QueryCtx, organizationId: Id<"organizations">, name: string, except?: Id<"warehouses">) {
  const all = await ctx.db.query("warehouses").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect();
  if (all.some((w) => w._id !== except && w.name.trim().toLowerCase() === name.toLowerCase())) throw new ConvexError(`There is already a warehouse called ${name}`);
}

export const createWarehouse = orgMutation({
  args: {
    name: v.string(),
    location: v.string(),
    totalCapacity: v.number(),
    customFields: v.optional(customFieldValuesValidator),
    organizationId: v.id("organizations"),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_warehouse");
    await reserve(ctx, ctx.orgId, "warehouses");
    if (!isAmount(args.totalCapacity) || args.totalCapacity <= 0) {
      throw new ConvexError("Total capacity must be greater than 0");
    }
    const name = cleanText(args.name, "Warehouse name", 100);
    await assertNameFree(ctx, args.organizationId, name);
    const location = cleanText(args.location, "Location", 200);
    const customFields = await validateCustomFields(ctx, args.organizationId, "warehouse", args.customFields);

    const warehouseId = await ctx.db.insert("warehouses", {
      name,
      location,
      totalCapacity: args.totalCapacity,
      usedCapacity: 0,
      customFields,
      organizationId: args.organizationId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await logAudit(ctx, {
      action: "CREATE_WAREHOUSE", entityType: "warehouse", entityId: warehouseId,
      performedBy: ctx.user._id, organizationId: args.organizationId,
      details: { name, location, totalCapacity: args.totalCapacity },
    });
    return warehouseId;
  },
});

// Get warehouse by ID
export const getWarehouse = orgQuery({
  args: { id: v.id("warehouses") },
  handler: async (ctx, args) => {
    ctx.requireWarehouse(args.id, "read");
    return await ctx.getOrgDoc("warehouses", args.id, "Warehouse");
  },
});

// List warehouses by organization
export const listWarehouses = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const warehouses = await ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return warehouses.filter((w) => !w.deletedAt && ctx.canAccessWarehouse(w._id, "read"));
  },
});

// Update warehouse (Admin / Manager)
export const updateWarehouse = orgMutation({
  args: {
    id: v.id("warehouses"),
    name: v.optional(v.string()),
    location: v.optional(v.string()),
    totalCapacity: v.optional(v.number()),
    customFields: v.optional(customFieldValuesValidator),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    ctx.requireWarehouse(args.id, "write");
    const warehouse = await ctx.getOrgDoc("warehouses", args.id, "Warehouse");

    const updates: {
      name?: string;
      location?: string;
      totalCapacity?: number;
      customFields?: typeof warehouse.customFields;
      updatedAt: number;
    } = {
      updatedAt: Date.now(),
    };
    if (args.customFields !== undefined) {
      updates.customFields = await validateCustomFields(
        ctx,
        warehouse.organizationId,
        "warehouse",
        args.customFields,
        { excludeId: args.id, existingValues: warehouse.customFields }
      );
    }
    if (args.name !== undefined) {
      updates.name = cleanText(args.name, "Warehouse name", 100);
      if (updates.name !== warehouse.name) await assertNameFree(ctx, warehouse.organizationId, updates.name, warehouse._id);
    }
    if (args.location !== undefined) updates.location = cleanText(args.location, "Location", 200);
    if (args.totalCapacity !== undefined) {
      if (!isAmount(args.totalCapacity) || args.totalCapacity <= 0) {
        throw new ConvexError("Total capacity must be greater than 0");
      }
      if (args.totalCapacity < warehouse.usedCapacity) {
        throw new ConvexError(`Total capacity cannot be less than used capacity (${warehouse.usedCapacity})`);
      }
      updates.totalCapacity = args.totalCapacity;
    }

    await ctx.db.patch(args.id, updates);
    await logAudit(ctx, {
      action: "UPDATE_WAREHOUSE", entityType: "warehouse", entityId: args.id,
      performedBy: ctx.user._id, organizationId: warehouse.organizationId,
      details: { name: updates.name ?? warehouse.name, changed: describeChanges(warehouse, updates) },
    });
    await checkWarehouseAlert(ctx, args.id);
    return args.id;
  },
});

// Delete warehouse (Admin / Manager). Blocked while allocations exist.
/** With checkOnly nothing is deleted: it only says whether it could be, before the page hides the row. */
export const deleteWarehouse = orgMutation({
  args: { id: v.id("warehouses"), checkOnly: v.optional(v.boolean()) },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    ctx.requireWarehouse(args.id, "write");
    const warehouse = await ctx.getOrgDoc("warehouses", args.id, "Warehouse");
    if (!args.checkOnly) await enforceRateLimit(ctx, ctx.user._id, "delete_warehouse");
    const allocation = await ctx.db
      .query("allocations")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.id))
      .first();
    if (allocation) {
      throw new ConvexError(`Cannot delete "${warehouse.name}": it still has allocations. Deallocate them first.`);
    }

    const inUse = await warehouseInUse(ctx, warehouse.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete "${warehouse.name}": ${inUse}.`);
    if (args.checkOnly) return args.id;

    const bins = await ctx.db.query("storageBins").withIndex("by_warehouse", (q) => q.eq("warehouseId", args.id)).collect();
    for (const b of bins) await ctx.db.delete(b._id);
    const lots = await ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", warehouse.organizationId)).collect();
    for (const l of lots) if (l.warehouseId === args.id) await ctx.db.patch(l._id, { warehouseId: undefined, binId: undefined });
    await ctx.db.delete(args.id);
    await clearAlerts(ctx, args.id);
    // A person's last limit stays: without any, every warehouse would open to them.
    const access = await ctx.db.query("warehousePermissions").withIndex("by_organization", (q) => q.eq("organizationId", warehouse.organizationId)).collect();
    for (const p of access) {
      if (p.warehouseId === args.id && access.some((o) => o.userId === p.userId && o.warehouseId !== args.id)) await ctx.db.delete(p._id);
    }
    await logAudit(ctx, {
      action: "DELETE_WAREHOUSE", entityType: "warehouse", entityId: args.id,
      performedBy: ctx.user._id, organizationId: warehouse.organizationId, details: { name: warehouse.name },
    });
    return args.id;
  },
});

// Get warehouse utilization percentage
export const getWarehouseUtilization = orgQuery({
  args: { id: v.id("warehouses") },
  handler: async (ctx, args) => {
    ctx.requireWarehouse(args.id, "read");
    const warehouse = await ctx.getOrgDoc("warehouses", args.id, "Warehouse");
    return {
      warehouseId: args.id,
      name: warehouse.name,
      usedCapacity: warehouse.usedCapacity,
      totalCapacity: warehouse.totalCapacity,
      utilization: warehouse.totalCapacity > 0 ? (warehouse.usedCapacity / warehouse.totalCapacity) * 100 : 0,
    };
  },
});

// Get all warehouses utilization by organization
export const getOrganizationWarehouseUtilization = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const warehouses = await ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return warehouses
      .filter((warehouse) => ctx.canAccessWarehouse(warehouse._id, "read"))
      .map((warehouse) => ({
      warehouseId: warehouse._id,
      name: warehouse.name,
      usedCapacity: warehouse.usedCapacity,
      totalCapacity: warehouse.totalCapacity,
      utilization: warehouse.totalCapacity > 0 ? (warehouse.usedCapacity / warehouse.totalCapacity) * 100 : 0,
    }));
  },
});

async function reconcileSingleWarehouse(
  ctx: MutationCtx,
  warehouse: Doc<"warehouses">,
  now: number,
  performedBy?: Id<"users">
) {
  const allocations = await ctx.db
    .query("allocations")
    .withIndex("by_warehouse", (q) => q.eq("warehouseId", warehouse._id))
    .collect();
  const actualUsed = allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
  const corrected = actualUsed !== warehouse.usedCapacity;
  if (corrected) {
    await ctx.db.patch(warehouse._id, {
      usedCapacity: actualUsed,
      updatedAt: now,
    });
    if (performedBy) {
      await logAudit(ctx, {
        action: "RECONCILE_WAREHOUSE_CAPACITY",
        entityType: "warehouse",
        entityId: warehouse._id,
        performedBy,
        organizationId: warehouse.organizationId,
        details: { previousUsed: warehouse.usedCapacity, reconciledUsed: actualUsed },
      });
    }
  }
  return {
    warehouseId: warehouse._id,
    previousUsed: warehouse.usedCapacity,
    reconciledUsed: actualUsed,
    corrected,
  };
}

/** Reconcile stored warehouse usedCapacity against actual allocations for an org (Admin only). */
export const reconcileOrgCapacity = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const warehouses = await ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    const now = Date.now();
    const results = [];
    for (const wh of warehouses) {
      results.push(await reconcileSingleWarehouse(ctx, wh, now, ctx.user._id));
    }
    if (results.some((r) => r.corrected)) {
    }
    return results;
  },
});

/** Scheduled internal job to reconcile warehouse usedCapacity across all organizations. */
// Ten warehouses per run, then the job schedules itself for the next ten. One run over every warehouse of every
// organization would stop working once the table is large (a mutation may read about 16,000 documents).
const RECONCILE_BATCH = 10;

export const reconcileWarehouseCapacity = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ checked: number; corrected: number }> => {
    const page = await ctx.db.query("warehouses").paginate({ numItems: RECONCILE_BATCH, cursor: args.cursor ?? null });
    const warehouses = page.page;
    const now = Date.now();
    let corrected = 0;
    for (const wh of warehouses) {
      const res = await reconcileSingleWarehouse(ctx, wh, now);
      if (res.corrected) {
        corrected++;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.warehouses.reconcileWarehouseCapacity, { cursor: page.continueCursor });
    }
    return { checked: warehouses.length, corrected };
  },
});
