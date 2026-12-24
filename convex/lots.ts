import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { isAmount } from "./lib/amount";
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

const DAY_MS = 86_400_000;
const EXPIRY_READ_LIMIT = 2000;

/**
 * First-expired-first-out view: active lots that have stock and an expiry date, soonest first, each marked
 * with how urgent it is. `useFirst` flags, per item, the lot to pick next: the soonest one that has not expired.
 */
export const listByExpiry = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const now = Date.now();
    const lots = (
      await ctx.db
        .query("lots")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .take(EXPIRY_READ_LIMIT)
    ).filter((l) => l.status === "ACTIVE" && l.quantity > 0);

    const dated = lots.filter((l) => l.expiresAt !== undefined).sort((a, b) => a.expiresAt! - b.expiresAt!);
    const names = new Map<string, string>();
    const places = new Map<string, string>();
    const firstForItem = new Set<string>();
    type Band = "expired" | "week" | "month" | "later";
    const rows: {
      lotId: Id<"lots">; lotNumber: string; itemId: Id<"items">; itemName: string; warehouseName: string | null;
      quantity: number; expiresAt: number; daysLeft: number; band: Band; useFirst: boolean;
    }[] = [];
    for (const l of dated) {
      if (!names.has(l.itemId)) names.set(l.itemId, (await ctx.db.get(l.itemId))?.name ?? "Unknown item");
      if (l.warehouseId && !places.has(l.warehouseId)) places.set(l.warehouseId, (await ctx.db.get(l.warehouseId))?.name ?? "");
      const daysLeft = Math.ceil((l.expiresAt! - now) / DAY_MS);
      const band: Band = l.expiresAt! <= now ? "expired" : daysLeft <= 7 ? "week" : daysLeft <= 30 ? "month" : "later";
      const useFirst = band !== "expired" && !firstForItem.has(l.itemId);
      if (useFirst) firstForItem.add(l.itemId);
      rows.push({
        lotId: l._id,
        lotNumber: l.lotNumber,
        itemId: l.itemId,
        itemName: names.get(l.itemId)!,
        warehouseName: l.warehouseId ? places.get(l.warehouseId) || null : null,
        quantity: l.quantity,
        expiresAt: l.expiresAt!,
        daysLeft,
        band,
        useFirst,
      });
    }
    const count = (b: Band) => rows.filter((r) => r.band === b).length;
    return {
      rows,
      counts: { expired: count("expired"), week: count("week"), month: count("month"), later: count("later"), noExpiry: lots.length - dated.length },
    };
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
    if (!isAmount(args.quantity) || args.quantity < 0) {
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
        const readable = allocations.filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read"));
        const locations = await Promise.all(
          readable.map(async (a) => {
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
        // A recall must not look complete when part of it is out of this person's sight, so say how much is.
        return { lot, itemName: item?.name ?? "Unknown", locations, hiddenLocations: allocations.length - readable.length };
      })
    );
  },
});
