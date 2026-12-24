import { ConvexError, v } from "convex/values";
import { isAmount } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { binInUse } from "./lib/openReferences";

export const createBin = orgMutation({
  args: {
    warehouseId: v.id("warehouses"),
    code: v.string(),
    zone: v.optional(v.string()),
    capacity: v.optional(v.number()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const wh = await ctx.getOrgDoc("warehouses", args.warehouseId, "Warehouse");
    ctx.requireWarehouse(args.warehouseId, "write");
    const code = args.code.trim();
    if (!code || code.length > 50) {
      throw new ConvexError("Bin code must be 1–50 characters");
    }
    if (args.capacity !== undefined && (!isAmount(args.capacity) || args.capacity <= 0)) {
      throw new ConvexError("Bin capacity must be greater than 0");
    }
    const sameCode = await ctx.db
      .query("storageBins")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.warehouseId))
      .collect();
    if (sameCode.some((b) => b.code.toLowerCase() === code.toLowerCase())) {
      throw new ConvexError(`Bin ${code} already exists in this warehouse`);
    }
    const now = Date.now();
    const id = await ctx.db.insert("storageBins", {
      warehouseId: args.warehouseId,
      code,
      zone: args.zone?.trim() || undefined,
      capacity: args.capacity,
      organizationId: wh.organizationId,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_BIN",
      entityType: "storageBin",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: wh.organizationId,
      details: { warehouseId: args.warehouseId, code, zone: args.zone },
    });
    return id;
  },
});

export const listBinsByWarehouse = orgQuery({
  args: { warehouseId: v.id("warehouses") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("warehouses", args.warehouseId, "Warehouse");
    ctx.requireWarehouse(args.warehouseId, "read");
    return await ctx.db
      .query("storageBins")
      .withIndex("by_warehouse", (q) => q.eq("warehouseId", args.warehouseId))
      .collect();
  },
});

export const listBins = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const bins = await ctx.db
      .query("storageBins")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return bins.filter((b) => ctx.canAccessWarehouse(b.warehouseId, "read"));
  },
});

export const deleteBin = orgMutation({
  args: { id: v.id("storageBins") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("storageBins", args.id, "Storage bin");
    ctx.requireWarehouse(doc.warehouseId, "write");
    const holding = await ctx.db.query("allocations").withIndex("by_bin", (q) => q.eq("binId", args.id)).first();
    if (holding) throw new ConvexError(`Cannot delete bin ${doc.code}: it still holds stock. Move or deallocate it first.`);
    const inUse = await binInUse(ctx, doc.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete bin ${doc.code}: ${inUse}.`);
    const lots = await ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", doc.organizationId)).collect();
    for (const l of lots) if (l.binId === args.id) await ctx.db.patch(l._id, { binId: undefined });
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_BIN",
      entityType: "storageBin",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { code: doc.code },
    });
    return args.id;
  },
});
