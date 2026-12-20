import { ConvexError, v } from "convex/values";
import { MANAGE_ROLES, toPublicUser } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";

export const softDeleteItem = orgMutation({
  args: { id: v.id("items") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("items", args.id, "Item");
    const alloc = await ctx.db
      .query("allocations")
      .withIndex("by_item", (q) => q.eq("itemId", args.id))
      .first();
    if (alloc) {
      throw new ConvexError(`Cannot soft-delete "${doc.name}": active allocations exist`);
    }
    const now = Date.now();
    await ctx.db.patch(args.id, { deletedAt: now, updatedAt: now });
    await logAudit(ctx, {
      action: "SOFT_DELETE_ITEM",
      entityType: "item",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name },
    });
    return args.id;
  },
});

export const restoreItem = orgMutation({
  args: { id: v.id("items") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("items", args.id, "Item");
    await ctx.db.patch(args.id, { deletedAt: undefined, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "RESTORE_ITEM",
      entityType: "item",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name },
    });
    return args.id;
  },
});

/** GDPR-style full organization data export (Admin only). */
export const exportOrganizationData = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    const byOrg = <
      T extends
        | "users"
        | "warehouses"
        | "storageBins"
        | "items"
        | "resources"
        | "allocations"
        | "stockMovements"
        | "transfers"
        | "purchaseOrders"
        | "salesOrders"
        | "cycleCounts"
        | "workOrders"
        | "lots"
        | "suppliers"
        | "alerts"
        | "auditLogs"
    >(
      table: T
    ) =>
      ctx.db
        .query(table)
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId as never))
        .collect();

    const [
      users,
      warehouses,
      storageBins,
      items,
      resources,
      allocations,
      stockMovements,
      transfers,
      purchaseOrders,
      salesOrders,
      cycleCounts,
      workOrders,
      lots,
      suppliers,
      alerts,
      auditLogs,
    ] = await Promise.all([
      byOrg("users"),
      byOrg("warehouses"),
      byOrg("storageBins"),
      byOrg("items"),
      byOrg("resources"),
      byOrg("allocations"),
      byOrg("stockMovements"),
      byOrg("transfers"),
      byOrg("purchaseOrders"),
      byOrg("salesOrders"),
      byOrg("cycleCounts"),
      byOrg("workOrders"),
      byOrg("lots"),
      byOrg("suppliers"),
      byOrg("alerts"),
      byOrg("auditLogs"),
    ]);

    return {
      exportedAt: Date.now(),
      organization: org,
      users: users.map(toPublicUser), // never export credential fields
      warehouses,
      storageBins,
      items,
      resources,
      allocations,
      stockMovements,
      transfers,
      purchaseOrders,
      salesOrders,
      cycleCounts,
      workOrders,
      lots,
      suppliers,
      alerts,
      auditLogs,
    };
  },
});

/** Purge expired alerts & notification deliveries older than `retentionDays`. */
export const purgeOrgExpiredRecords = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    retentionDays: v.number(),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.retentionDays) || args.retentionDays < 1) {
      throw new ConvexError("Retention days must be at least 1");
    }
    const cutoff = Date.now() - args.retentionDays * 86400_000;
    // Oldest first, one batch per call, so a large backlog cannot exceed one transaction. The result
    // says whether more is left; call again until `more` is false.
    const BATCH = 1000;
    const [alerts, deliveries] = await Promise.all([
      ctx.db.query("alerts").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).order("asc").take(BATCH),
      ctx.db.query("notificationDeliveries").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).order("asc").take(BATCH),
    ]);

    let deleted = 0;
    for (const a of alerts) {
      if (a.createdAt < cutoff) {
        await ctx.db.delete(a._id);
        deleted++;
      }
    }
    for (const d of deliveries) {
      if (d.createdAt < cutoff) {
        await ctx.db.delete(d._id);
        deleted++;
      }
    }
    const more =
      (alerts.length === BATCH && alerts[alerts.length - 1].createdAt < cutoff) ||
      (deliveries.length === BATCH && deliveries[deliveries.length - 1].createdAt < cutoff);
    return { deleted, more };
  },
});
