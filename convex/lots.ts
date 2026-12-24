import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { isAmount } from "./lib/amount";
import { daysLeft, orgToday } from "./lib/expiry";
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
    return lots.filter((l) => !l.warehouseId || ctx.canAccessWarehouse(l.warehouseId, "read"));
  },
});

const EXPIRY_READ_LIMIT = 5000;

/**
 * First-expired-first-out view: stock with an expiry date, soonest first, each marked with how urgent it is.
 * Lots, and stock put away with a date but no lot. `useFirst` flags, per item, the one to pick next: the soonest
 * that is free to use and has not expired. Held and recalled lots are listed too, with their status.
 */
export const listByExpiry = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const today = await orgToday(ctx, ctx.orgId);
    const [allLots, allocations] = await Promise.all([
      ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).order("desc").take(EXPIRY_READ_LIMIT + 1),
      ctx.db.query("allocations").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).order("desc").take(EXPIRY_READ_LIMIT + 1),
    ]);
    const lots = allLots
      .slice(0, EXPIRY_READ_LIMIT)
      .filter((l) => l.status !== "EXPIRED" && l.quantity > 0 && (!l.warehouseId || ctx.canAccessWarehouse(l.warehouseId, "read")));
    const loose = allocations
      .slice(0, EXPIRY_READ_LIMIT)
      .filter((a) => !a.lotId && a.itemId && a.expiresAt !== undefined && ctx.canAccessWarehouse(a.warehouseId, "read"));

    const dated = [
      ...lots.map((l) => ({ key: l._id as string, lotNumber: l.lotNumber, itemId: l.itemId, warehouseId: l.warehouseId, quantity: l.quantity, expiresAt: l.expiresAt, status: l.status })),
      ...loose.map((a) => ({ key: a._id as string, lotNumber: a.batchNumber ?? "—", itemId: a.itemId!, warehouseId: a.warehouseId as Id<"warehouses"> | undefined, quantity: a.allocatedQuantity, expiresAt: a.expiresAt, status: "ACTIVE" as const })),
    ].filter((r) => r.expiresAt !== undefined).sort((a, b) => a.expiresAt! - b.expiresAt!);

    const names = new Map<string, string>();
    const places = new Map<string, string>();
    const firstForItem = new Set<string>();
    type Band = "expired" | "week" | "month" | "later";
    const rows: ((typeof dated)[number] & { expiresAt: number; itemName: string; warehouseName: string | null; daysLeft: number; band: Band; useFirst: boolean })[] = [];
    for (const r of dated) {
      if (!names.has(r.itemId)) names.set(r.itemId, (await ctx.db.get(r.itemId))?.name ?? "Unknown item");
      if (r.warehouseId && !places.has(r.warehouseId)) places.set(r.warehouseId, (await ctx.db.get(r.warehouseId))?.name ?? "");
      const left = daysLeft(r.expiresAt!, today);
      const band: Band = left < 0 ? "expired" : left <= 7 ? "week" : left <= 30 ? "month" : "later";
      const useFirst = band !== "expired" && r.status === "ACTIVE" && !firstForItem.has(r.itemId);
      if (useFirst) firstForItem.add(r.itemId);
      rows.push({
        ...r,
        expiresAt: r.expiresAt!,
        itemName: names.get(r.itemId)!,
        warehouseName: r.warehouseId ? places.get(r.warehouseId) || null : null,
        daysLeft: left,
        band,
        useFirst,
      });
    }
    const count = (b: Band) => rows.filter((r) => r.band === b).length;
    return {
      rows,
      counts: {
        expired: count("expired"),
        week: count("week"),
        month: count("month"),
        later: count("later"),
        noExpiry: lots.filter((l) => l.expiresAt === undefined).length,
      },
      truncated: allLots.length > EXPIRY_READ_LIMIT || allocations.length > EXPIRY_READ_LIMIT,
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
    const serialNumbers: string[] = [];
    const seen = new Set<string>();
    for (const raw of args.serialNumbers ?? []) {
      const serial = raw.trim();
      if (serial.length > 100) throw new ConvexError("A serial number may be at most 100 characters.");
      if (!serial || seen.has(serial.toLowerCase())) continue;
      seen.add(serial.toLowerCase());
      serialNumbers.push(serial);
    }
    if (serialNumbers.length > args.quantity) {
      throw new ConvexError(`There are ${serialNumbers.length} serial numbers but only ${args.quantity} units in the lot.`);
    }
    if ((args.notes?.length ?? 0) > 2000) throw new ConvexError("Notes may be at most 2,000 characters.");
    // Capitals do not make a different lot or serial: a recall would find both.
    const others = await ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect();
    if (others.some((l) => l.lotNumber.toLowerCase() === lotNumber.toLowerCase())) throw new ConvexError(`Lot "${lotNumber}" already exists`);
    const taken = others.flatMap((l) => l.serialNumbers ?? []).find((s) => seen.has(s.toLowerCase()));
    if (taken) throw new ConvexError(`Serial number "${taken}" is already on another lot.`);

    if (args.warehouseId) {
      const wh = await ctx.db.get(args.warehouseId);
      if (!wh || wh.organizationId !== args.organizationId) {
        throw new ConvexError("Warehouse not found");
      }
      ctx.requireWarehouse(args.warehouseId, "write");
    }
    if (args.binId) {
      const bin = await ctx.db.get(args.binId);
      if (!bin || bin.organizationId !== args.organizationId || bin.warehouseId !== args.warehouseId) {
        throw new ConvexError("Storage bin not found in the selected warehouse");
      }
    }
    const customFields = await validateCustomFields(ctx, args.organizationId, "lot", args.customFields);

    const now = Date.now();
    const lotId = await ctx.db.insert("lots", {
      organizationId: args.organizationId,
      itemId: args.itemId,
      lotNumber,
      serialNumbers: serialNumbers.length > 0 ? serialNumbers : undefined,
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
      details: { itemId: args.itemId, warehouseId: args.warehouseId, lotNumber, quantity: args.quantity, status: args.status ?? "ACTIVE" },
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
    if (doc.warehouseId) ctx.requireWarehouse(doc.warehouseId, "write");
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
      details: { warehouseId: doc.warehouseId, lotNumber: doc.lotNumber, from: doc.status, to: args.status },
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

    const travelling = await ctx.db
      .query("transfers")
      .withIndex("by_status", (q) => q.eq("organizationId", args.organizationId).eq("status", "IN_TRANSIT"))
      .collect();

    return await Promise.all(
      matchedLots.map(async (lot) => {
        const [item, allocations, shipments] = await Promise.all([
          ctx.db.get(lot.itemId),
          ctx.db.query("allocations").withIndex("by_lot", (q) => q.eq("lotId", lot._id)).collect(),
          ctx.db.query("lotShipments").withIndex("by_lot", (q) => q.eq("lotId", lot._id)).collect(),
        ]);
        const can = (id: Id<"warehouses">) => ctx.canAccessWarehouse(id, "read");
        const nameOf = async (id: Id<"warehouses">) => (await ctx.db.get(id))?.name ?? "Unknown";
        const moving = travelling
          .map((x) => ({ ...x, quantity: (x.slices ?? []).filter((p) => p.lotId === lot._id).reduce((n, p) => n + p.quantity, 0) }))
          .filter((x) => x.quantity > 0);
        const inTransit = await Promise.all(
          moving
            .filter((x) => can(x.fromWarehouseId) && can(x.toWarehouseId))
            .map(async (x) => ({ transferId: x._id, from: await nameOf(x.fromWarehouseId), to: await nameOf(x.toWarehouseId), quantity: x.quantity }))
        );
        const shipped = await Promise.all(
          shipments
            .filter((x) => can(x.warehouseId))
            .map(async (x) => {
              const order = await ctx.db.get(x.salesOrderId);
              return { id: x._id, orderNumber: order?.orderNumber ?? "Unknown", customerName: order?.customerName ?? "Unknown", quantity: x.quantity, shippedAt: x.shippedAt };
            })
        );
        const placeHidden = lot.warehouseId !== undefined && !can(lot.warehouseId);
        const bin = lot.binId && !placeHidden ? await ctx.db.get(lot.binId) : null;
        const recordedAt = lot.warehouseId && !placeHidden ? `${await nameOf(lot.warehouseId)}${bin ? ` (${bin.code})` : ""}` : null;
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
        return {
          lot: placeHidden ? { ...lot, warehouseId: undefined, binId: undefined } : lot,
          itemName: item?.name ?? "Unknown",
          locations,
          inTransit,
          shipped,
          recordedAt,
          hiddenLocations: allocations.length - readable.length + (moving.length - inTransit.length) + (shipments.length - shipped.length),
        };
      })
    );
  },
});
