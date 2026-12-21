import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { LOW_STOCK_THRESHOLD, checkResourceAlert, logAudit } from "./lib/activity";
import { applyResourceStockChange } from "./lib/stockLedger";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";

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
    if (!Number.isFinite(args.quantity) || args.quantity <= 0) {
      throw new ConvexError("Order quantity must be greater than 0");
    }
    if (args.unitCost !== undefined && (!Number.isFinite(args.unitCost) || args.unitCost < 0)) {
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
    await ctx.db.patch(po._id, { status: "ORDERED" });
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
    const remaining = po.quantity - prevReceived;
    const receiveQty = args.quantity ?? remaining;
    if (!Number.isFinite(receiveQty) || receiveQty <= 0) {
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

    const newReceived = prevReceived + receiveQty;
    const fullyReceived = newReceived >= po.quantity;
    await ctx.db.patch(po._id, {
      receivedQuantity: newReceived,
      status: fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED",
      receivedBy: ctx.user._id,
      completedAt: fullyReceived ? now : undefined,
    });

    if (po.supplierId && po.unitCost !== undefined) {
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
    const pos = await ctx.db
      .query("purchaseOrders")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .collect();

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
          .collect()
      : args.resourceId
        ? await ctx.db
            .query("supplierPriceHistory")
            .withIndex("by_resource", (q) => q.eq("resourceId", args.resourceId!))
            .order("desc")
            .collect()
        : await ctx.db
            .query("supplierPriceHistory")
            .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
            .order("desc")
            .collect();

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
          supplierName: supplier?.name ?? "Unknown Supplier",
          resourceName: resource?.name ?? "Unknown Resource",
        };
      })
    );
  },
});

export const getReorderSuggestions = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const [resources, pos] = await Promise.all([
      ctx.db
        .query("resources")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .collect(),
      ctx.db
        .query("purchaseOrders")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .collect(),
    ]);

    const pendingByResource = new Map<string, number>();
    for (const po of pos) {
      if (po.status === "DRAFT" || po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED") {
        const remaining = Math.max(0, po.quantity - (po.receivedQuantity ?? 0));
        pendingByResource.set(po.resourceId, (pendingByResource.get(po.resourceId) ?? 0) + remaining);
      }
    }

    const suggestions = [];
    for (const res of resources) {
      const threshold = res.minStockThreshold ?? LOW_STOCK_THRESHOLD;
      const pending = pendingByResource.get(res._id) ?? 0;
      const effectiveStock = res.stockQuantity + pending;
      if (effectiveStock >= threshold) continue;

      const suggestedQuantity =
        res.reorderQuantity && res.reorderQuantity > 0
          ? res.reorderQuantity
          : Math.max(1, threshold - effectiveStock);
      const supplier = await getSupplier(ctx, res.supplierId);
      suggestions.push({
        resourceId: res._id,
        resourceName: res.name,
        currentStock: res.stockQuantity,
        pendingOnOrder: pending,
        minStockThreshold: threshold,
        suggestedQuantity,
        supplierId: res.supplierId,
        supplierName: supplier?.name,
        estimatedCost:
          res.unitCost !== undefined ? Math.round(res.unitCost * suggestedQuantity * 100) / 100 : undefined,
      });
    }

    return suggestions;
  },
});
