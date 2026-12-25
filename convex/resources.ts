import { ConvexError, v } from "convex/values";
import { isAmount } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { resourceInUse } from "./lib/openReferences";
import { enforceRateLimit } from "./lib/rateLimit";
import { checkResourceAlert, clearAlerts, defaultMinimum, describeChanges, logAudit } from "./lib/activity";
import { applyResourceStockChange, recordStockMovement } from "./lib/stockLedger";
import { resourceTypeValidator as typeValidator } from "./lib/domain";
import { reserve } from "./lib/usageLimits";

function cleanName(name: string) {
  const t = name.trim();
  if (!t) throw new ConvexError("Resource name is required");
  if (t.length > 100) throw new ConvexError("Resource name must be at most 100 characters");
  return t;
}

function checkStock(n: number) {
  if (!isAmount(n) || n < 0) throw new ConvexError("Stock quantity cannot be negative");
}

// Create a new resource (Admin / Manager)
export const createResource = orgMutation({
  args: {
    name: v.string(),
    type: typeValidator,
    stockQuantity: v.number(),
    unit: v.optional(v.string()),
    unitCost: v.optional(v.number()),
    minStockThreshold: v.optional(v.number()),
    reorderQuantity: v.optional(v.number()),
    supplierId: v.optional(v.id("suppliers")),
    organizationId: v.id("organizations"),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_resource");
    await reserve(ctx, ctx.orgId, "resources");
    checkStock(args.stockQuantity);
    if (args.unitCost !== undefined && (!isAmount(args.unitCost) || args.unitCost < 0)) {
      throw new ConvexError("Unit cost cannot be negative");
    }
    if (args.minStockThreshold !== undefined && (!isAmount(args.minStockThreshold) || args.minStockThreshold < 0)) {
      throw new ConvexError("Minimum stock threshold cannot be negative");
    }
    if (args.reorderQuantity !== undefined && (!isAmount(args.reorderQuantity) || args.reorderQuantity < 0)) {
      throw new ConvexError("Reorder quantity cannot be negative");
    }
    if (args.supplierId) {
      const sup = await ctx.db.get(args.supplierId);
      if (!sup || sup.organizationId !== args.organizationId) {
        throw new ConvexError("Supplier not found");
      }
    }
    const name = cleanName(args.name);
    const now = Date.now();
    const resourceId = await ctx.db.insert("resources", {
      name,
      type: args.type,
      stockQuantity: args.stockQuantity,
      unit: args.unit?.trim() || undefined,
      unitCost: args.unitCost,
      minStockThreshold: args.minStockThreshold,
      reorderQuantity: args.reorderQuantity,
      supplierId: args.supplierId,
      organizationId: args.organizationId,
      createdAt: now,
      updatedAt: now,
    });
    if (args.stockQuantity > 0) {
      await recordStockMovement(ctx, {
        organizationId: args.organizationId,
        entityType: "resource",
        entityId: resourceId,
        type: "IN",
        delta: args.stockQuantity,
        balanceAfter: args.stockQuantity,
        reason: "Initial resource stock",
        referenceType: "resource",
        referenceId: resourceId,
        performedBy: ctx.user._id,
        createdAt: now,
      });
    }
    await logAudit(ctx, {
      action: "CREATE_RESOURCE", entityType: "resource", entityId: resourceId,
      performedBy: ctx.user._id, organizationId: args.organizationId,
      details: { name, type: args.type, stockQuantity: args.stockQuantity },
    });
    await checkResourceAlert(ctx, resourceId);
    return resourceId;
  },
});

// Get resource by ID
export const getResource = orgQuery({
  args: { id: v.id("resources") },
  handler: async (ctx, args) => {
    return await ctx.getOrgDoc("resources", args.id, "Resource");
  },
});

// List resources by organization
export const listResources = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    type: v.optional(typeValidator),
  },
  handler: async (ctx, args) => {
    let resources = await ctx.db
      .query("resources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    if (args.type) {
      resources = resources.filter((resource) => resource.type === args.type);
    }
    return resources;
  },
});

// Update resource (Admin / Manager)
// null clears a field; leaving it out keeps it.
export const updateResource = orgMutation({
  args: {
    id: v.id("resources"),
    name: v.optional(v.string()),
    type: v.optional(typeValidator),
    stockQuantity: v.optional(v.number()),
    unit: v.optional(v.union(v.string(), v.null())),
    unitCost: v.optional(v.union(v.number(), v.null())),
    minStockThreshold: v.optional(v.union(v.number(), v.null())),
    reorderQuantity: v.optional(v.union(v.number(), v.null())),
    supplierId: v.optional(v.union(v.id("suppliers"), v.null())),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const resource = await ctx.getOrgDoc("resources", args.id, "Resource");
    const updates: {
      name?: string;
      type?: typeof resource.type;
      unit?: string;
      unitCost?: number;
      minStockThreshold?: number;
      reorderQuantity?: number;
      supplierId?: typeof resource.supplierId;
      updatedAt: number;
    } = { updatedAt: Date.now() };

    if (args.name !== undefined) updates.name = cleanName(args.name);
    if (args.type !== undefined) updates.type = args.type;
    if (args.unit !== undefined) updates.unit = args.unit?.trim() || undefined;
    if (args.unitCost !== undefined) {
      if (args.unitCost !== null && (!isAmount(args.unitCost) || args.unitCost < 0)) {
        throw new ConvexError("Unit cost cannot be negative");
      }
      updates.unitCost = args.unitCost ?? undefined;
    }
    if (args.supplierId !== undefined) {
      const sup = args.supplierId && (await ctx.db.get(args.supplierId));
      if (args.supplierId && (!sup || sup.organizationId !== resource.organizationId)) {
        throw new ConvexError("Supplier not found");
      }
      updates.supplierId = args.supplierId ?? undefined;
    }
    if (args.minStockThreshold !== undefined) {
      if (args.minStockThreshold !== null && (!isAmount(args.minStockThreshold) || args.minStockThreshold < 0)) {
        throw new ConvexError("Minimum stock threshold cannot be negative");
      }
      updates.minStockThreshold = args.minStockThreshold ?? undefined;
    }
    if (args.reorderQuantity !== undefined) {
      if (args.reorderQuantity !== null && (!isAmount(args.reorderQuantity) || args.reorderQuantity < 0)) {
        throw new ConvexError("Reorder quantity cannot be negative");
      }
      updates.reorderQuantity = args.reorderQuantity ?? undefined;
    }
    if (args.stockQuantity !== undefined) {
      checkStock(args.stockQuantity);
      const delta = args.stockQuantity - resource.stockQuantity;
      if (delta !== 0) {
        await applyResourceStockChange(ctx, {
          resourceId: args.id,
          delta,
          type: "ADJUST",
          reason: "Stock corrected in the edit form",
          performedBy: ctx.user._id,
          referenceType: "resource",
          referenceId: args.id,
          now: updates.updatedAt,
        });
      }
    }

    await ctx.db.patch(args.id, updates);
    await logAudit(ctx, {
      action: "UPDATE_RESOURCE", entityType: "resource", entityId: args.id,
      performedBy: ctx.user._id, organizationId: resource.organizationId,
      details: {
        name: updates.name ?? resource.name,
        changed: describeChanges(resource, args.stockQuantity === undefined ? updates : { ...updates, stockQuantity: args.stockQuantity }),
      },
    });
    await checkResourceAlert(ctx, args.id);
    return args.id;
  },
});

// Adjust stock by a delta (any member — restocking / manual usage)
export const adjustStock = orgMutation({
  args: {
    id: v.id("resources"),
    delta: v.number(),
  },
  handler: async (ctx, args) => {
    const resource = await ctx.getOrgDoc("resources", args.id, "Resource");
    if (!isAmount(args.delta) || args.delta === 0) {
      throw new ConvexError("Adjustment must be a non-zero number");
    }
    const newStock = await applyResourceStockChange(ctx, {
      resourceId: args.id,
      delta: args.delta,
      type: "ADJUST",
      reason: args.delta > 0 ? "Manual restock" : "Manual stock deduction",
      performedBy: ctx.user._id,
      referenceType: "resource",
      referenceId: args.id,
    });
    await logAudit(ctx, {
      action: args.delta > 0 ? "RESTOCK_RESOURCE" : "DEDUCT_RESOURCE", entityType: "resource", entityId: args.id,
      performedBy: ctx.user._id, organizationId: resource.organizationId,
      details: { delta: args.delta, from: resource.stockQuantity, to: newStock },
    });
    await checkResourceAlert(ctx, args.id);
    return args.id;
  },
});

// Delete resource (Admin / Manager). Blocked while linked to items.
/** With checkOnly nothing is deleted: it only says whether it could be, before the page hides the row. */
export const deleteResource = orgMutation({
  args: { id: v.id("resources"), checkOnly: v.optional(v.boolean()) },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const resource = await ctx.getOrgDoc("resources", args.id, "Resource");
    if (!args.checkOnly) await enforceRateLimit(ctx, ctx.user._id, "delete_resource");
    const itemLink = await ctx.db
      .query("itemResources")
      .withIndex("by_resource", (q) => q.eq("resourceId", args.id))
      .first();
    if (itemLink) {
      throw new ConvexError(`Cannot delete "${resource.name}": it is linked to items. Unlink it first.`);
    }

    const inUse = await resourceInUse(ctx, resource.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete "${resource.name}": ${inUse}.`);
    if (args.checkOnly) return args.id;

    await ctx.db.delete(args.id);
    await clearAlerts(ctx, args.id);
    await logAudit(ctx, {
      action: "DELETE_RESOURCE", entityType: "resource", entityId: args.id,
      performedBy: ctx.user._id, organizationId: resource.organizationId, details: { name: resource.name },
    });
    return args.id;
  },
});

// Get resource stock summary
export const getResourceStockSummary = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const resources = await ctx.db
      .query("resources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    const minimum = await defaultMinimum(ctx, args.organizationId);
    return {
      totalResources: resources.length,
      fertilizers: resources.filter((r) => r.type === "FERTILIZER").length,
      pesticides: resources.filter((r) => r.type === "PESTICIDE").length,
      lowStock: resources.filter((r) => r.stockQuantity < (r.minStockThreshold ?? minimum)).length,
    };
  },
});

// List all item-resource links for an organization
export const listItemResources = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    // One read for the whole organization. One per item passes Convex's limit of 4,096 at about 4,000 items,
    // and every page loads this.
    return await ctx.db
      .query("itemResources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

// Link resource to item (Admin / Manager). Re-linking updates the quantity.
export const linkResourceToItem = orgMutation({
  args: {
    itemId: v.id("items"),
    resourceId: v.id("resources"),
    requiredQuantity: v.number(),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    if (!isAmount(args.requiredQuantity) || args.requiredQuantity <= 0) {
      throw new ConvexError("Required quantity must be greater than 0");
    }
    const item = await ctx.getOrgDoc("items", args.itemId, "Item");
    const resource = await ctx.db.get(args.resourceId);
    if (!resource || resource.organizationId !== item.organizationId) {
      throw new ConvexError("Resource not found");
    }

    const existing = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.itemId))
      .collect();
    const alreadyLinked = existing.find((link) => link.resourceId === args.resourceId);

    let linkId = alreadyLinked?._id;
    if (alreadyLinked) {
      await ctx.db.patch(alreadyLinked._id, { requiredQuantity: args.requiredQuantity, organizationId: item.organizationId });
    } else {
      linkId = await ctx.db.insert("itemResources", {
        organizationId: item.organizationId,
        itemId: args.itemId,
        resourceId: args.resourceId,
        requiredQuantity: args.requiredQuantity,
        createdAt: Date.now(),
      });
    }
    await logAudit(ctx, {
      action: "LINK_RESOURCE",
      entityType: "item",
      entityId: args.itemId,
      performedBy: ctx.user._id,
      organizationId: item.organizationId,
      details: { item: item.name, resource: resource.name, requiredQuantity: args.requiredQuantity },
    });
    return linkId!;
  },
});

// Unlink resource from item (Admin / Manager)
export const unlinkResourceFromItem = orgMutation({
  args: {
    itemId: v.id("items"),
    resourceId: v.id("resources"),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const item = await ctx.getOrgDoc("items", args.itemId, "Item");
    const links = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.itemId))
      .collect();
    const link = links.find((l) => l.resourceId === args.resourceId);
    if (link) {
      await ctx.db.delete(link._id);
      const resource = await ctx.db.get(args.resourceId);
      await logAudit(ctx, {
        action: "UNLINK_RESOURCE",
        entityType: "item",
        entityId: args.itemId,
        performedBy: ctx.user._id,
        organizationId: item.organizationId,
        details: { item: item.name, resource: resource?.name },
      });
    }
    return args.itemId;
  },
});

// Get resources for an item
export const getResourcesForItem = orgQuery({
  args: { itemId: v.id("items") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("items", args.itemId, "Item");
    const links = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.itemId))
      .collect();
    return await Promise.all(
      links.map(async (link) => ({
        ...(await ctx.db.get(link.resourceId)),
        requiredQuantity: link.requiredQuantity,
        linkId: link._id,
      }))
    );
  },
});

// Get items using a resource
export const getItemsForResource = orgQuery({
  args: { resourceId: v.id("resources") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("resources", args.resourceId, "Resource");
    const links = await ctx.db
      .query("itemResources")
      .withIndex("by_resource", (q) => q.eq("resourceId", args.resourceId))
      .collect();
    return await Promise.all(
      links.map(async (link) => ({
        ...(await ctx.db.get(link.itemId)),
        requiredQuantity: link.requiredQuantity,
        linkId: link._id,
      }))
    );
  },
});
