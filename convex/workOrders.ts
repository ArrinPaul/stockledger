import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { isAmount, tidy } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { openAndRecent } from "./lib/openAndRecent";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { checkResourceAlert, checkWarehouseAlert, logAudit } from "./lib/activity";
import { applyItemQuantityChange, applyResourceStockChange } from "./lib/stockLedger";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";

async function consumeBomComponents(
  ctx: MutationCtx,
  args: {
    outputItemId: Id<"items">;
    quantity: number;
    workOrderId: Id<"workOrders">;
    orderNumber: string;
    performedBy: Id<"users">;
    now: number;
  }
) {
  const bomLinks = await ctx.db
    .query("itemResources")
    .withIndex("by_item", (q) => q.eq("itemId", args.outputItemId))
    .collect();

  const requirements = [];
  const insufficient: string[] = [];
  for (const link of bomLinks) {
    const resource = await ctx.db.get(link.resourceId);
    if (!resource) continue;
    const needed = link.requiredQuantity * args.quantity;
    requirements.push({ resource, needed });
    if (resource.stockQuantity < needed) {
      insufficient.push(`${resource.name}: need ${needed}, have ${resource.stockQuantity}`);
    }
  }
  if (insufficient.length > 0) {
    throw new ConvexError(`Insufficient BOM components: ${insufficient.join("; ")}`);
  }

  for (const { resource, needed } of requirements) {
    await applyResourceStockChange(ctx, {
      resourceId: resource._id,
      delta: -needed,
      type: "OUT",
      reason: `Consumed for work order ${args.orderNumber}`,
      performedBy: args.performedBy,
      referenceType: "workOrder",
      referenceId: args.workOrderId,
      now: args.now,
    });
    await checkResourceAlert(ctx, resource._id);
  }
  return requirements.map(({ resource, needed }) => ({ resourceId: resource._id, quantity: needed }));
}

export const getBomForItem = orgQuery({
  args: { itemId: v.id("items") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("items", args.itemId, "Item");
    const links = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.itemId))
      .collect();

    const components = await Promise.all(
      links.map(async (link) => {
        const res = await ctx.db.get(link.resourceId);
        const stock = res?.stockQuantity ?? 0;
        return {
          linkId: link._id,
          resourceId: link.resourceId,
          resourceName: res?.name ?? "Unknown",
          unit: res?.unit,
          requiredPerUnit: link.requiredQuantity,
          availableStock: stock,
          maxUnits: link.requiredQuantity > 0 ? Math.floor(stock / link.requiredQuantity) : 0,
        };
      })
    );

    const maxProducibleUnits =
      components.length === 0 ? null : Math.min(...components.map((c) => c.maxUnits));
    return { itemId: args.itemId, components, maxProducibleUnits };
  },
});

export const listWorkOrders = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const orders = (await openAndRecent(ctx, "workOrders", args.organizationId, ["PLANNED", "IN_PROGRESS"])).filter(
      (wo) => !wo.warehouseId || ctx.canAccessWarehouse(wo.warehouseId, "read")
    );

    return await Promise.all(
      orders.map(async (wo) => {
        const [item, wh] = await Promise.all([
          ctx.db.get(wo.outputItemId),
          wo.warehouseId ? ctx.db.get(wo.warehouseId) : null,
        ]);
        return {
          ...wo,
          outputItemName: item?.name ?? "Unknown",
          warehouseName: wh?.name,
        };
      })
    );
  },
});

export const createWorkOrder = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    orderNumber: v.string(),
    outputItemId: v.id("items"),
    targetQuantity: v.number(),
    warehouseId: v.optional(v.id("warehouses")),
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "workOrders");
    const orderNumber = args.orderNumber.trim();
    if (!orderNumber) throw new ConvexError("Work order number is required");
    const sameNumber = await ctx.db
      .query("workOrders")
      .withIndex("by_org_number", (q) => q.eq("organizationId", args.organizationId).eq("orderNumber", orderNumber))
      .first();
    if (sameNumber) throw new ConvexError(`Work order number ${orderNumber} already exists`);
    if (!isAmount(args.targetQuantity) || args.targetQuantity <= 0) {
      throw new ConvexError("Target quantity must be greater than 0");
    }
    const item = await ctx.db.get(args.outputItemId);
    if (!item || item.organizationId !== args.organizationId) {
      throw new ConvexError("Output item not found");
    }
    if (args.warehouseId) {
      const wh = await ctx.db.get(args.warehouseId);
      if (!wh || wh.organizationId !== args.organizationId) {
        throw new ConvexError("Warehouse not found");
      }
      ctx.requireWarehouse(args.warehouseId, "write");
    }

    const customFields = await validateCustomFields(ctx, args.organizationId, "workOrder", args.customFields);
    const now = Date.now();
    const id = await ctx.db.insert("workOrders", {
      organizationId: args.organizationId,
      orderNumber,
      outputItemId: args.outputItemId,
      targetQuantity: args.targetQuantity,
      warehouseId: args.warehouseId,
      status: "PLANNED",
      notes: args.notes?.trim() || undefined,
      customFields,
      createdBy: ctx.user._id,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_WORK_ORDER",
      entityType: "workOrder",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { orderNumber, outputItemId: args.outputItemId, targetQuantity: args.targetQuantity },
    });
    return id;
  },
});

export const startWorkOrder = orgMutation({
  args: { id: v.id("workOrders") },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "workOrders");
    const wo = await ctx.getOrgDoc("workOrders", args.id, "Work order");
    if (wo.warehouseId) ctx.requireWarehouse(wo.warehouseId, "write");
    if (wo.status !== "PLANNED") {
      throw new ConvexError(`Cannot start work order in ${wo.status} status`);
    }
    const now = Date.now();
    const consumed = await consumeBomComponents(ctx, {
      outputItemId: wo.outputItemId,
      quantity: wo.targetQuantity,
      workOrderId: wo._id,
      orderNumber: wo.orderNumber,
      performedBy: ctx.user._id,
      now,
    });
    await ctx.db.patch(wo._id, { status: "IN_PROGRESS", consumed, updatedAt: now });
    await logAudit(ctx, {
      action: "START_WORK_ORDER",
      entityType: "workOrder",
      entityId: wo._id,
      performedBy: ctx.user._id,
      organizationId: wo.organizationId,
      details: { orderNumber: wo.orderNumber },
    });
    return wo._id;
  },
});

export const completeWorkOrder = orgMutation({
  args: {
    id: v.id("workOrders"),
    producedQuantity: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "workOrders");
    const wo = await ctx.getOrgDoc("workOrders", args.id, "Work order");
    if (wo.warehouseId) ctx.requireWarehouse(wo.warehouseId, "write");
    if (wo.status !== "PLANNED" && wo.status !== "IN_PROGRESS") {
      throw new ConvexError(`Cannot complete work order in ${wo.status} status`);
    }
    const producedQty = args.producedQuantity ?? wo.targetQuantity;
    if (!isAmount(producedQty) || producedQty <= 0) {
      throw new ConvexError("Produced quantity must be greater than 0");
    }

    const now = Date.now();
    if (wo.status === "PLANNED") {
      await consumeBomComponents(ctx, {
        outputItemId: wo.outputItemId,
        quantity: producedQty,
        workOrderId: wo._id,
        orderNumber: wo.orderNumber,
        performedBy: ctx.user._id,
        now,
      });
    } else if (producedQty !== wo.targetQuantity) {
      // The parts for the planned amount were taken at the start. Settle the difference, by the recipe of that day.
      const ratio = producedQty / wo.targetQuantity - 1;
      for (const c of wo.consumed ?? []) {
        if (!(await ctx.db.get(c.resourceId))) continue;
        await applyResourceStockChange(ctx, {
          resourceId: c.resourceId,
          delta: tidy(-c.quantity * ratio),
          type: ratio > 0 ? "OUT" : "IN",
          reason: ratio > 0 ? `Extra parts for work order ${wo.orderNumber}` : `Parts not needed by work order ${wo.orderNumber}`,
          performedBy: ctx.user._id,
          referenceType: "workOrder",
          referenceId: wo._id,
          now,
        });
        await checkResourceAlert(ctx, c.resourceId);
      }
    }

    await applyItemQuantityChange(ctx, {
      itemId: wo.outputItemId,
      delta: producedQty,
      type: "IN",
      reason: `Produced by work order ${wo.orderNumber}`,
      performedBy: ctx.user._id,
      referenceType: "workOrder",
      referenceId: wo._id,
      warehouseId: wo.warehouseId,
      now,
    });

    if (wo.warehouseId) {
      const wh = await ctx.db.get(wo.warehouseId);
      if (!wh || wh.organizationId !== wo.organizationId) {
        throw new ConvexError("Warehouse not found");
      }
      const remaining = wh.totalCapacity - wh.usedCapacity;
      if (remaining < producedQty) {
        throw new ConvexError(
          `Insufficient warehouse capacity for finished goods. Available: ${remaining}, Required: ${producedQty}`
        );
      }
      await ctx.db.insert("allocations", {
        itemId: wo.outputItemId,
        warehouseId: wo.warehouseId,
        allocatedQuantity: producedQty,
        createdBy: ctx.user._id,
        organizationId: wo.organizationId,
        createdAt: now,
      });
      await ctx.db.patch(wo.warehouseId, {
        usedCapacity: wh.usedCapacity + producedQty,
        updatedAt: now,
      });
      await checkWarehouseAlert(ctx, wo.warehouseId);
    }

    await ctx.db.patch(wo._id, {
      status: "COMPLETED",
      producedQuantity: producedQty,
      completedBy: ctx.user._id,
      completedAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "COMPLETE_WORK_ORDER",
      entityType: "workOrder",
      entityId: wo._id,
      performedBy: ctx.user._id,
      organizationId: wo.organizationId,
      details: { orderNumber: wo.orderNumber, producedQuantity: producedQty },
    });
    return wo._id;
  },
});

export const cancelWorkOrder = orgMutation({
  args: { id: v.id("workOrders") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "workOrders");
    const wo = await ctx.getOrgDoc("workOrders", args.id, "Work order");
    if (wo.warehouseId) ctx.requireWarehouse(wo.warehouseId, "write");
    if (wo.status === "COMPLETED" || wo.status === "CANCELLED") {
      throw new ConvexError(`Cannot cancel work order in ${wo.status} status`);
    }
    const now = Date.now();
    if (wo.status === "IN_PROGRESS") {
      // Return exactly what was taken at start. Orders started before this was recorded fall back
      // to the current recipe.
      const bomLinks = wo.consumed
        ? wo.consumed.map((c) => ({ resourceId: c.resourceId, amount: c.quantity }))
        : (
            await ctx.db
              .query("itemResources")
              .withIndex("by_item", (q) => q.eq("itemId", wo.outputItemId))
              .collect()
          ).map((link) => ({ resourceId: link.resourceId, amount: link.requiredQuantity * wo.targetQuantity }));
      for (const link of bomLinks) {
        if (!(await ctx.db.get(link.resourceId))) continue; // deleted since, so there is nowhere to put it back
        await applyResourceStockChange(ctx, {
          resourceId: link.resourceId,
          delta: link.amount,
          type: "IN",
          reason: `Returned from cancelled work order ${wo.orderNumber}`,
          performedBy: ctx.user._id,
          referenceType: "workOrder",
          referenceId: wo._id,
          now,
        });
      }
    }
    await ctx.db.patch(wo._id, { status: "CANCELLED", updatedAt: now });
    await logAudit(ctx, {
      action: "CANCEL_WORK_ORDER",
      entityType: "workOrder",
      entityId: wo._id,
      performedBy: ctx.user._id,
      organizationId: wo.organizationId,
      details: { orderNumber: wo.orderNumber },
    });
    return wo._id;
  },
});
