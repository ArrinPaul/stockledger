import { ConvexError, v } from "convex/values";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { logAudit } from "./lib/activity";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";

export const lotStatusValidator = v.union(
  v.literal("ACTIVE"),
  v.literal("QA_HOLD"),
  v.literal("RECALLED"),
  v.literal("EXPIRED")
);

export const listLots = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    itemId: v.optional(v.id("items")),
    status: v.optional(lotStatusValidator),
  },
  handler: async (ctx, args) => {
    let lots = args.itemId
      ? await ctx.db
          .query("lots")
          .withIndex("by_item", (q) => q.eq("itemId", args.itemId!))
          .collect()
      : await ctx.db
          .query("lots")
          .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
          .collect();

    lots = lots.filter((l) => l.organizationId === args.organizationId);
    if (args.status) {
      lots = lots.filter((l) => l.status === args.status);
    }
    return lots;
  },
});

export const createLot = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    itemId: v.id("items"),
    lotNumber: v.string(),
    serialNumbers: v.optional(v.array(v.string())),
    quantity: v.number(),
    status: v.optional(lotStatusValidator),
    expiresAt: v.optional(v.number()),
    warehouseId: v.optional(v.id("warehouses")),
    binId: v.optional(v.id("storageBins")),
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "lots");
    const lotNumber = args.lotNumber.trim();
    if (!lotNumber || lotNumber.length > 80) {
      throw new ConvexError("Lot number must be 1–80 characters");
    }
    if (!Number.isFinite(args.quantity) || args.quantity < 0) {
      throw new ConvexError("Lot quantity cannot be negative");
    }
    const item = await ctx.db.get(args.itemId);
    if (!item || item.organizationId !== args.organizationId) {
      throw new ConvexError("Item not found");
    }
    const dup = await ctx.db
      .query("lots")
      .withIndex("by_org_lot", (q) =>
        q.eq("organizationId", args.organizationId).eq("lotNumber", lotNumber)
      )
      .first();
    if (dup) {
      throw new ConvexError(`Lot "${lotNumber}" already exists`);
    }

    if (args.warehouseId) {
      const wh = await ctx.db.get(args.warehouseId);
      if (!wh || wh.organizationId !== args.organizationId) {
        throw new ConvexError("Warehouse not found");
      }
    }
    if (args.binId) {
      const bin = await ctx.db.get(args.binId);
      if (!bin || bin.organizationId !== args.organizationId) {
        throw new ConvexError("Storage bin not found");
      }
    }

    const serialNumbers = args.serialNumbers
      ? Array.from(new Set(args.serialNumbers.map((s) => s.trim()).filter(Boolean)))
      : undefined;
    const customFields = await validateCustomFields(ctx, args.organizationId, "lot", args.customFields);

    const now = Date.now();
    const lotId = await ctx.db.insert("lots", {
      organizationId: args.organizationId,
      itemId: args.itemId,
      lotNumber,
      serialNumbers: serialNumbers && serialNumbers.length > 0 ? serialNumbers : undefined,
      quantity: args.quantity,
      status: args.status ?? "ACTIVE",
      expiresAt: args.expiresAt,
      warehouseId: args.warehouseId,
      binId: args.binId,
      notes: args.notes?.trim() || undefined,
      customFields,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_LOT",
      entityType: "lot",
      entityId: lotId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { itemId: args.itemId, lotNumber, quantity: args.quantity, status: args.status ?? "ACTIVE" },
    });
    return lotId;
  },
});

export const updateLotStatus = orgMutation({
  args: {
    id: v.id("lots"),
    status: lotStatusValidator,
    notes: v.optional(v.string()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "lots");
    const doc = await ctx.getOrgDoc("lots", args.id, "Lot");
    await ctx.db.patch(args.id, {
      status: args.status,
      notes: args.notes !== undefined ? args.notes.trim() || undefined : doc.notes,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, {
      action: "UPDATE_LOT_STATUS",
      entityType: "lot",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { lotNumber: doc.lotNumber, from: doc.status, to: args.status },
    });
    return args.id;
  },
});

/** Trace a lot number or serial number across warehouses, bins, and allocations. */
export const recallLookup = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    lotNumber: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const lotQuery = args.lotNumber?.trim();
    const serialQuery = args.serialNumber?.trim();
    if (!lotQuery && !serialQuery) {
      throw new ConvexError("Provide a lotNumber or serialNumber to search");
    }

    const orgLots = await ctx.db
      .query("lots")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const matchedLots = orgLots.filter((l) => {
      if (lotQuery && l.lotNumber.toLowerCase() === lotQuery.toLowerCase()) return true;
      if (serialQuery && l.serialNumbers?.some((s) => s.toLowerCase() === serialQuery.toLowerCase())) return true;
      return false;
    });

    return await Promise.all(
      matchedLots.map(async (lot) => {
        const [item, allocations] = await Promise.all([
          ctx.db.get(lot.itemId),
          ctx.db.query("allocations").withIndex("by_lot", (q) => q.eq("lotId", lot._id)).collect(),
        ]);
        const locations = await Promise.all(
          allocations.map(async (a) => {
            const [wh, bin] = await Promise.all([
              ctx.db.get(a.warehouseId),
              a.binId ? ctx.db.get(a.binId) : null,
            ]);
            return {
              allocationId: a._id,
              warehouseId: a.warehouseId,
              warehouseName: wh?.name ?? "Unknown",
              binId: a.binId,
              binCode: bin?.code,
              quantity: a.allocatedQuantity,
            };
          })
        );
        return { lot, itemName: item?.name ?? "Unknown", locations };
      })
    );
  },
});
