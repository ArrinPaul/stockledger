import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isAmount, tidy } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { openAndRecent } from "./lib/openAndRecent";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { checkResourceAlert, clearAlerts, defaultMinimum, logAudit } from "./lib/activity";
import { applyResourceStockChange } from "./lib/stockLedger";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";

const OPEN_PO = ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] as const;

const getResource = async (ctx: QueryCtx, id?: Id<"resources">): Promise<Doc<"resources"> | null> =>
  id ? await ctx.db.get(id) : null;
const getSupplier = async (ctx: QueryCtx, id?: Id<"suppliers">): Promise<Doc<"suppliers"> | null> =>
  id ? await ctx.db.get(id) : null;

export const createPurchaseOrder = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    resourceId: v.id("resources"),
    supplierId: v.optional(v.id("suppliers")),
    quantity: v.number(),
    unitCost: v.optional(v.number()),
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    if (!isAmount(args.quantity) || args.quantity <= 0) {
      throw new ConvexError("Order quantity must be greater than 0");
    }
    if (args.unitCost !== undefined && (!isAmount(args.unitCost) || args.unitCost < 0)) {
      throw new ConvexError("Unit cost cannot be negative");
    }

    const resource = await ctx.db.get(args.resourceId);
    if (!resource || resource.organizationId !== args.organizationId) {
      throw new ConvexError("Resource not found");
    }
    const supplierId = args.supplierId ?? resource.supplierId;
    if (supplierId) {
      const sup = await ctx.db.get(supplierId);
      if (!sup || sup.organizationId !== args.organizationId) {
        throw new ConvexError("Supplier not found");
      }
    }

    const customFields = await validateCustomFields(ctx, args.organizationId, "purchaseOrder", args.customFields);
    const poId = await ctx.db.insert("purchaseOrders", {
      organizationId: args.organizationId,
      resourceId: args.resourceId,
      supplierId,
      quantity: args.quantity,
      receivedQuantity: 0,
      unitCost: args.unitCost ?? resource.unitCost,
      status: "DRAFT",
      notes: args.notes?.trim() || undefined,
      customFields,
      createdBy: ctx.user._id,
      createdAt: Date.now(),
    });

    await logAudit(ctx, {
      action: "CREATE_PURCHASE_ORDER",
      entityType: "purchaseOrder",
      entityId: poId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { resourceId: args.resourceId, quantity: args.quantity },
    });

    return poId;
  },
});

export const markOrdered = orgMutation({
  args: { id: v.id("purchaseOrders") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const po = await ctx.getOrgDoc("purchaseOrders", args.id, "Purchase order");
    if (po.status !== "DRAFT") {
      throw new ConvexError(`Purchase order is already ${po.status.toLowerCase()}`);
    }
    await ctx.db.patch(po._id, { status: "ORDERED", orderedAt: Date.now() });
    await logAudit(ctx, {
      action: "MARK_PO_ORDERED",
      entityType: "purchaseOrder",
      entityId: po._id,
      performedBy: ctx.user._id,
      organizationId: po.organizationId,
      details: { quantity: po.quantity },
    });
    return po._id;
  },
});

export const receivePurchaseOrder = orgMutation({
  args: {
    id: v.id("purchaseOrders"),
    quantity: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const po = await ctx.getOrgDoc("purchaseOrders", args.id, "Purchase order");
    if (po.status !== "DRAFT" && po.status !== "ORDERED" && po.status !== "PARTIALLY_RECEIVED") {
      throw new ConvexError(`Purchase order is already ${po.status.toLowerCase()}`);
    }
    const resource = await ctx.db.get(po.resourceId);
    if (!resource || resource.organizationId !== po.organizationId) {
      throw new ConvexError("Resource not found");
    }

    const prevReceived = po.receivedQuantity ?? 0;
    const remaining = tidy(po.quantity - prevReceived);
    const receiveQty = args.quantity ?? remaining;
    if (!isAmount(receiveQty) || receiveQty <= 0) {
      throw new ConvexError("Receive quantity must be greater than 0");
    }
    if (receiveQty > remaining) {
      throw new ConvexError(`Cannot receive ${receiveQty} units: only ${remaining} remaining on PO`);
    }

    const now = Date.now();
    const newStock = await applyResourceStockChange(ctx, {
      resourceId: resource._id,
      delta: receiveQty,
      type: "IN",
      reason: receiveQty < remaining ? "Partial purchase order receipt" : "Purchase order received",
      performedBy: ctx.user._id,
      referenceType: "purchaseOrder",
      referenceId: po._id,
      now,
    });

    const newReceived = tidy(prevReceived + receiveQty);
    const fullyReceived = newReceived >= po.quantity;
    await ctx.db.patch(po._id, {
      receivedQuantity: newReceived,
      status: fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED",
      receivedBy: ctx.user._id,
      completedAt: fullyReceived ? now : undefined,
    });

    if (fullyReceived) await clearAlerts(ctx, po._id);

    // What was just paid is the best known cost.
    if (po.unitCost !== undefined && po.unitCost !== resource.unitCost) {
      await ctx.db.patch(resource._id, { unitCost: po.unitCost });
    }
    if (po.unitCost !== undefined) {
      await ctx.db.insert("supplierPriceHistory", {
        organizationId: po.organizationId,
        supplierId: po.supplierId,
        resourceId: resource._id,
        purchaseOrderId: po._id,
        unitCost: po.unitCost,
        quantity: receiveQty,
        recordedAt: now,
      });
    }

    await logAudit(ctx, {
      action: fullyReceived ? "RECEIVE_PURCHASE_ORDER" : "PARTIAL_RECEIVE_PURCHASE_ORDER",
      entityType: "purchaseOrder",
      entityId: po._id,
      performedBy: ctx.user._id,
      organizationId: po.organizationId,
      details: { resourceId: resource._id, quantity: receiveQty, totalReceived: newReceived, newStock },
    });
    await checkResourceAlert(ctx, resource._id);
    return po._id;
  },
});

export const cancelPurchaseOrder = orgMutation({
  args: { id: v.id("purchaseOrders") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const po = await ctx.getOrgDoc("purchaseOrders", args.id, "Purchase order");
    if (po.status === "RECEIVED" || po.status === "CANCELLED") {
      throw new ConvexError(`Cannot cancel a ${po.status.toLowerCase()} purchase order`);
    }
    await ctx.db.patch(po._id, { status: "CANCELLED", completedAt: Date.now() });
    await clearAlerts(ctx, po._id);
    await logAudit(ctx, {
      action: "CANCEL_PURCHASE_ORDER",
      entityType: "purchaseOrder",
      entityId: po._id,
      performedBy: ctx.user._id,
      organizationId: po.organizationId,
    });
    return po._id;
  },
});

export const listPurchaseOrders = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const pos = await openAndRecent(ctx, "purchaseOrders", args.organizationId, [...OPEN_PO]);

    return await Promise.all(
      pos.map(async (po) => {
        const [resource, supplier] = await Promise.all([
          getResource(ctx, po.resourceId),
          getSupplier(ctx, po.supplierId),
        ]);
        return {
          ...po,
          resourceName: resource?.name ?? "Unknown Resource",
          resourceUnit: resource?.unit,
          supplierName: supplier?.name,
        };
      })
    );
  },
});

const PRICE_HISTORY_ROWS = 200; // newest; every row costs two more reads

export const getSupplierPriceHistory = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    resourceId: v.optional(v.id("resources")),
    supplierId: v.optional(v.id("suppliers")),
  },
  handler: async (ctx, args) => {
    let rows = args.supplierId && args.resourceId
      ? await ctx.db
          .query("supplierPriceHistory")
          .withIndex("by_supplier_resource", (q) =>
            q.eq("supplierId", args.supplierId!).eq("resourceId", args.resourceId!)
          )
          .order("desc")
          .take(PRICE_HISTORY_ROWS)
      : args.resourceId
        ? await ctx.db
            .query("supplierPriceHistory")
            .withIndex("by_resource", (q) => q.eq("resourceId", args.resourceId!))
            .order("desc")
            .take(PRICE_HISTORY_ROWS)
        : await ctx.db
            .query("supplierPriceHistory")
            .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
            .order("desc")
            .take(PRICE_HISTORY_ROWS);

    rows = rows.filter((r) => r.organizationId === args.organizationId);
    if (args.supplierId) rows = rows.filter((r) => r.supplierId === args.supplierId);
    if (args.resourceId) rows = rows.filter((r) => r.resourceId === args.resourceId);

    return await Promise.all(
      rows.map(async (r) => {
        const [supplier, resource] = await Promise.all([
          getSupplier(ctx, r.supplierId),
          getResource(ctx, r.resourceId),
        ]);
        return {
          ...r,
          supplierName: r.supplierId ? (supplier?.name ?? "Unknown Supplier") : undefined,
          resourceName: resource?.name ?? "Unknown Resource",
        };
      })
    );
  },
});

/** What is below its minimum, counting stock already on order. Shared so the list and the bulk button agree. */
async function reorderSuggestions(ctx: QueryCtx, organizationId: Id<"organizations">) {
  const [resources, pos] = await Promise.all([
    ctx.db.query("resources").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    Promise.all(
      OPEN_PO.map((status) =>
        ctx.db.query("purchaseOrders").withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status)).collect()
      )
    ).then((r) => r.flat()),
  ]);

  const pendingByResource = new Map<string, number>();
  const openOrderFor = new Set<string>();
  for (const po of pos) {
    const remaining = Math.max(0, po.quantity - (po.receivedQuantity ?? 0));
    pendingByResource.set(po.resourceId, (pendingByResource.get(po.resourceId) ?? 0) + remaining);
    openOrderFor.add(po.resourceId);
  }

  const minimum = await defaultMinimum(ctx, organizationId);
  const suggestions = [];
  for (const res of resources) {
    const threshold = res.minStockThreshold ?? minimum;
    const pending = pendingByResource.get(res._id) ?? 0;
    const effectiveStock = res.stockQuantity + pending;
    if (effectiveStock >= threshold) continue;

    const suggestedQuantity =
      res.reorderQuantity && res.reorderQuantity > 0 ? res.reorderQuantity : Math.max(1, threshold - effectiveStock);
    const supplier = await getSupplier(ctx, res.supplierId);
    suggestions.push({
      resourceId: res._id,
      resourceName: res.name,
      currentStock: res.stockQuantity,
      pendingOnOrder: pending,
      hasOpenOrder: openOrderFor.has(res._id),
      minStockThreshold: threshold,
      suggestedQuantity,
      supplierId: res.supplierId,
      supplierName: supplier?.name,
      unitCost: res.unitCost,
      estimatedCost: res.unitCost !== undefined ? Math.round(res.unitCost * suggestedQuantity * 100) / 100 : undefined,
    });
  }
  return suggestions;
}

export const getReorderSuggestions = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => reorderSuggestions(ctx, args.organizationId),
});

const BULK_DRAFT_LIMIT = 100;

/**
 * One click: a draft purchase order for every resource that is below its minimum and has no open order yet.
 * Resources that already have an open order are left alone, so pressing it twice does not double up.
 * A purchase order covers one resource, so the result is summarised per supplier for the person to review.
 */
export const createReorderDrafts = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const all = await reorderSuggestions(ctx, args.organizationId);
    const todo = all.filter((s) => !s.hasOpenOrder);
    const batch = todo.slice(0, BULK_DRAFT_LIMIT);
    const now = Date.now();
    const bySupplier = new Map<string, { supplierId: Id<"suppliers"> | null; supplierName: string | null; count: number }>();
    for (const s of batch) {
      await ctx.db.insert("purchaseOrders", {
        organizationId: args.organizationId,
        resourceId: s.resourceId,
        supplierId: s.supplierId,
        quantity: s.suggestedQuantity,
        receivedQuantity: 0,
        unitCost: s.unitCost,
        status: "DRAFT",
        notes: "Drafted from low stock",
        createdBy: ctx.user._id,
        createdAt: now,
      });
      const key = s.supplierId ?? "none";
      const row = bySupplier.get(key) ?? { supplierId: s.supplierId ?? null, supplierName: s.supplierName ?? null, count: 0 };
      row.count++;
      bySupplier.set(key, row);
    }
    if (batch.length > 0) {
      await logAudit(ctx, {
        action: "CREATE_PURCHASE_ORDER",
        entityType: "purchaseOrder",
        entityId: "bulk",
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { drafted: batch.length, skippedHasOpenOrder: all.length - todo.length, stillTodo: todo.length - batch.length },
      });
    }
    return { created: batch.length, remaining: todo.length - batch.length, bySupplier: [...bySupplier.values()] };
  },
});
