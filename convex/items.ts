import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { isAmount } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { itemInUse } from "./lib/openReferences";
import { enforceRateLimit } from "./lib/rateLimit";
import { describeChanges, logAudit } from "./lib/activity";
import { itemStatusValidator as statusValidator } from "./lib/domain";
import { applyItemQuantityChange, recordStockMovement } from "./lib/stockLedger";
import { customFieldValuesValidator, validateItemCustomFields } from "./customFields";
import { reserve } from "./lib/usageLimits";

/** Units already spoken for: held in warehouses, plus those travelling between two of them. */
export async function allocatedQuantityForItem(ctx: QueryCtx, organizationId: Id<"organizations">, itemId: Id<"items">) {
  const [allocations, travelling] = await Promise.all([
    ctx.db.query("allocations").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    ctx.db
      .query("transfers")
      .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", "IN_TRANSIT"))
      .collect(),
  ]);
  return (
    allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0) +
    travelling.filter((t) => t.itemId === itemId).reduce((sum, t) => sum + t.quantity, 0)
  );
}

function cleanName(name: string) {
  const t = name.trim();
  if (!t) throw new ConvexError("Item name is required");
  if (t.length > 100) throw new ConvexError("Item name must be at most 100 characters");
  return t;
}

/** Two items with one SKU cannot be told apart in imports, orders or on a label. */
async function assertSkuFree(ctx: QueryCtx, organizationId: Id<"organizations">, sku: string | undefined, except?: Id<"items">) {
  if (!sku) return;
  // shortcut: exact spelling only, because the index cannot ignore capitals; imports compare without them
  const holders = await ctx.db.query("items").withIndex("by_sku", (q) => q.eq("organizationId", organizationId).eq("sku", sku)).take(2);
  const other = holders.find((i) => i._id !== except);
  if (other) throw new ConvexError(`SKU ${sku} is already used by ${other.name}`);
}

async function resolveItemRefs(
  ctx: QueryCtx,
  organizationId: Id<"organizations">,
  refs: {
    categoryId?: Id<"itemCategories">;
    parentItemId?: Id<"items">;
    baseUnitId?: Id<"unitDefinitions">;
    purchaseUnitId?: Id<"unitDefinitions">;
    salesUnitId?: Id<"unitDefinitions">;
  }
) {
  let categoryName: string | undefined;
  if (refs.categoryId) {
    const cat = await ctx.db.get(refs.categoryId);
    if (!cat || cat.organizationId !== organizationId) {
      throw new ConvexError("Category not found");
    }
    categoryName = cat.name;
  }
  if (refs.parentItemId) {
    const parent = await ctx.db.get(refs.parentItemId);
    if (!parent || parent.organizationId !== organizationId) {
      throw new ConvexError("Parent item not found");
    }
  }
  let baseUnitSymbol: string | undefined;
  for (const [label, unitId] of [
    ["Base unit", refs.baseUnitId],
    ["Purchase unit", refs.purchaseUnitId],
    ["Sales unit", refs.salesUnitId],
  ] as const) {
    if (!unitId) continue;
    const unitDoc = await ctx.db.get(unitId);
    if (!unitDoc || unitDoc.organizationId !== organizationId) {
      throw new ConvexError(`${label} not found`);
    }
    if (label === "Base unit") baseUnitSymbol = unitDoc.symbol;
  }
  return { categoryName, baseUnitSymbol };
}

/** Create a new inventory item (Admin / Manager). */
export const createItem = orgMutation({
  args: {
    name: v.string(),
    quantity: v.number(),
    status: v.optional(statusValidator),
    sku: v.optional(v.string()),
    category: v.optional(v.string()),
    categoryId: v.optional(v.id("itemCategories")),
    parentItemId: v.optional(v.id("items")),
    variantAttributes: v.optional(v.record(v.string(), v.string())),
    unit: v.optional(v.string()),
    baseUnitId: v.optional(v.id("unitDefinitions")),
    purchaseUnitId: v.optional(v.id("unitDefinitions")),
    salesUnitId: v.optional(v.id("unitDefinitions")),
    unitCost: v.optional(v.number()),
    customFields: v.optional(customFieldValuesValidator),
    organizationId: v.id("organizations"),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_item");
    await reserve(ctx, ctx.orgId, "items");
    if (!isAmount(args.quantity) || args.quantity < 0) {
      throw new ConvexError("Quantity cannot be negative");
    }
    if (args.unitCost !== undefined && (!isAmount(args.unitCost) || args.unitCost < 0)) {
      throw new ConvexError("Unit cost cannot be negative");
    }
    const name = cleanName(args.name);
    await assertSkuFree(ctx, args.organizationId, args.sku?.trim());
    const { categoryName, baseUnitSymbol } = await resolveItemRefs(ctx, args.organizationId, {
      categoryId: args.categoryId,
      parentItemId: args.parentItemId,
      baseUnitId: args.baseUnitId,
      purchaseUnitId: args.purchaseUnitId,
      salesUnitId: args.salesUnitId,
    });
    const category = args.category?.trim() || categoryName || undefined;
    const customFields = await validateItemCustomFields(ctx, args.organizationId, category, args.customFields);
    const now = Date.now();
    const itemId = await ctx.db.insert("items", {
      name,
      sku: args.sku?.trim() || undefined,
      category,
      categoryId: args.categoryId,
      parentItemId: args.parentItemId,
      variantAttributes: args.variantAttributes,
      unit: args.unit?.trim() || baseUnitSymbol || undefined,
      baseUnitId: args.baseUnitId,
      purchaseUnitId: args.purchaseUnitId,
      salesUnitId: args.salesUnitId,
      unitCost: args.unitCost,
      quantity: args.quantity,
      status: args.status ?? ((await ctx.db.get(args.organizationId))?.industry === "AGRICULTURE" ? "PLANTED" : "STORED"),
      customFields,
      organizationId: args.organizationId,
      createdAt: now,
      updatedAt: now,
    });
    if (args.quantity > 0) {
      await recordStockMovement(ctx, {
        organizationId: args.organizationId,
        entityType: "item",
        entityId: itemId,
        type: "IN",
        delta: args.quantity,
        balanceAfter: args.quantity,
        reason: "Initial item quantity",
        referenceType: "item",
        referenceId: itemId,
        performedBy: ctx.user._id,
        createdAt: now,
      });
    }
    await logAudit(ctx, {
      action: "CREATE_ITEM",
      entityType: "item",
      entityId: itemId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { name, quantity: args.quantity },
    });
    return itemId;
  },
});

/** Get item by ID. */
export const getItem = orgQuery({
  args: { id: v.id("items") },
  handler: async (ctx, args) => {
    return await ctx.getOrgDoc("items", args.id, "Item");
  },
});

/** List items by organization. */
export const listItems = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    status: v.optional(statusValidator),
  },
  handler: async (ctx, args) => {
    let items = await ctx.db
      .query("items")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    items = items.filter((item) => !item.deletedAt);
    if (args.status) {
      items = items.filter((item) => item.status === args.status);
    }
    return items;
  },
});

/** Update item. Name/quantity need Admin/Manager; status-only change is open to Operators. */
// null clears a field; leaving it out keeps it.
export const updateItem = orgMutation({
  args: {
    id: v.id("items"),
    name: v.optional(v.string()),
    quantity: v.optional(v.number()),
    status: v.optional(statusValidator),
    sku: v.optional(v.union(v.string(), v.null())),
    category: v.optional(v.union(v.string(), v.null())),
    categoryId: v.optional(v.union(v.id("itemCategories"), v.null())),
    variantAttributes: v.optional(v.union(v.record(v.string(), v.string()), v.null())),
    unit: v.optional(v.union(v.string(), v.null())),
    baseUnitId: v.optional(v.union(v.id("unitDefinitions"), v.null())),
    purchaseUnitId: v.optional(v.union(v.id("unitDefinitions"), v.null())),
    salesUnitId: v.optional(v.union(v.id("unitDefinitions"), v.null())),
    unitCost: v.optional(v.union(v.number(), v.null())),
    customFields: v.optional(customFieldValuesValidator),
  },
  handler: async (ctx, args) => {
    const statusOnly =
      args.name === undefined &&
      args.quantity === undefined &&
      args.sku === undefined &&
      args.category === undefined &&
      args.categoryId === undefined &&
      args.variantAttributes === undefined &&
      args.unit === undefined &&
      args.baseUnitId === undefined &&
      args.purchaseUnitId === undefined &&
      args.salesUnitId === undefined &&
      args.unitCost === undefined &&
      args.customFields === undefined;
    if (!statusOnly && !MANAGE_ROLES.includes(ctx.role)) {
      throw new ConvexError(
        `Permission denied: this action needs one of [${MANAGE_ROLES.join(", ")}], your role is ${ctx.role}.`
      );
    }
    const item = await ctx.getOrgDoc("items", args.id, "Item");

    const { categoryName, baseUnitSymbol } = await resolveItemRefs(ctx, item.organizationId, {
      categoryId: args.categoryId ?? undefined,
      baseUnitId: args.baseUnitId ?? undefined,
      purchaseUnitId: args.purchaseUnitId ?? undefined,
      salesUnitId: args.salesUnitId ?? undefined,
    });

    const updates: {
      name?: string;
      status?: typeof item.status;
      sku?: string;
      category?: string;
      categoryId?: Id<"itemCategories">;
      variantAttributes?: Record<string, string>;
      unit?: string;
      baseUnitId?: Id<"unitDefinitions">;
      purchaseUnitId?: Id<"unitDefinitions">;
      salesUnitId?: Id<"unitDefinitions">;
      unitCost?: number;
      customFields?: typeof item.customFields;
      updatedAt: number;
    } = {
      updatedAt: Date.now(),
    };
    if (args.name !== undefined) updates.name = cleanName(args.name);
    if (args.status !== undefined) updates.status = args.status;
    if (args.sku !== undefined) {
      updates.sku = args.sku?.trim() || undefined;
      if (updates.sku !== item.sku) await assertSkuFree(ctx, item.organizationId, updates.sku, item._id);
    }
    if (args.categoryId !== undefined) {
      updates.categoryId = args.categoryId ?? undefined;
      if (args.category === undefined && categoryName) updates.category = categoryName;
    }
    if (args.category !== undefined) updates.category = args.category?.trim() || undefined;
    if (args.variantAttributes !== undefined) updates.variantAttributes = args.variantAttributes ?? undefined;
    if (args.baseUnitId !== undefined) {
      updates.baseUnitId = args.baseUnitId ?? undefined;
      if (args.unit === undefined && baseUnitSymbol) updates.unit = baseUnitSymbol;
    }
    if (args.purchaseUnitId !== undefined) updates.purchaseUnitId = args.purchaseUnitId ?? undefined;
    if (args.salesUnitId !== undefined) updates.salesUnitId = args.salesUnitId ?? undefined;
    if (args.unit !== undefined) updates.unit = args.unit?.trim() || undefined;
    if (args.unitCost !== undefined) {
      if (args.unitCost !== null && (!isAmount(args.unitCost) || args.unitCost < 0)) {
        throw new ConvexError("Unit cost cannot be negative");
      }
      updates.unitCost = args.unitCost ?? undefined;
    }
    if (args.customFields !== undefined || args.category !== undefined) {
      const nextCategory = args.category !== undefined ? updates.category : item.category;
      const nextCustomFields = args.customFields !== undefined ? args.customFields : item.customFields;
      updates.customFields = await validateItemCustomFields(ctx, item.organizationId, nextCategory, nextCustomFields, {
        excludeId: args.id,
        existingValues: item.customFields,
      });
    }
    if (args.quantity !== undefined) {
      if (!isAmount(args.quantity) || args.quantity < 0) {
        throw new ConvexError("Quantity cannot be negative");
      }
      const allocated = await allocatedQuantityForItem(ctx, item.organizationId, args.id);
      if (args.quantity < allocated) {
        throw new ConvexError(`Quantity cannot be less than what is already allocated (${allocated})`);
      }
      const delta = args.quantity - item.quantity;
      if (delta !== 0) {
        await applyItemQuantityChange(ctx, {
          itemId: args.id,
          delta,
          type: "ADJUST",
          reason: "Item quantity updated",
          performedBy: ctx.user._id,
          referenceType: "item",
          referenceId: args.id,
          now: updates.updatedAt,
        });
      }
    }

    await ctx.db.patch(args.id, updates);
    await logAudit(ctx, {
      action: statusOnly ? "UPDATE_ITEM_STATUS" : "UPDATE_ITEM",
      entityType: "item",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: item.organizationId,
      details: {
        name: updates.name ?? item.name,
        changed: describeChanges(item, args.quantity === undefined ? updates : { ...updates, quantity: args.quantity }),
        status: updates.status,
        previousStatus: item.status,
      },
    });
    return args.id;
  },
});

/** Update item status (any member). */
export const updateItemStatus = orgMutation({
  args: { id: v.id("items"), status: statusValidator },
  handler: async (ctx, args) => {
    const item = await ctx.getOrgDoc("items", args.id, "Item");
    await ctx.db.patch(args.id, { status: args.status, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "UPDATE_ITEM_STATUS",
      entityType: "item",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: item.organizationId,
      details: { status: args.status, previousStatus: item.status },
    });
    return args.id;
  },
});

/** Delete item (Admin / Manager). Blocked while allocations exist. */
/** With checkOnly nothing is deleted: it only says whether it could be, before the page hides the row. */
export const deleteItem = orgMutation({
  args: { id: v.id("items"), checkOnly: v.optional(v.boolean()) },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const item = await ctx.getOrgDoc("items", args.id, "Item");
    if (!args.checkOnly) await enforceRateLimit(ctx, ctx.user._id, "delete_item");
    const allocation = await ctx.db
      .query("allocations")
      .withIndex("by_item", (q) => q.eq("itemId", args.id))
      .first();
    if (allocation) {
      throw new ConvexError(`Cannot delete "${item.name}": it still has allocations. Deallocate them first.`);
    }

    const inUse = await itemInUse(ctx, item.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete "${item.name}": ${inUse}.`);

    if (args.checkOnly) return args.id;

    const itemResources = await ctx.db
      .query("itemResources")
      .withIndex("by_item", (q) => q.eq("itemId", args.id))
      .collect();
    for (const link of itemResources) {
      await ctx.db.delete(link._id);
    }

    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_ITEM",
      entityType: "item",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: item.organizationId,
      details: { name: item.name },
    });
    return args.id;
  },
});

/** Item status breakdown. */
export const getItemStatusDistribution = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const items = await ctx.db
      .query("items")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const distribution: Record<string, { count: number; totalQuantity: number }> = {
      PLANTED: { count: 0, totalQuantity: 0 },
      GROWING: { count: 0, totalQuantity: 0 },
      HARVESTED: { count: 0, totalQuantity: 0 },
      STORED: { count: 0, totalQuantity: 0 },
    };
    for (const item of items) {
      if (!distribution[item.status]) {
        distribution[item.status] = { count: 0, totalQuantity: 0 };
      }
      distribution[item.status].count++;
      distribution[item.status].totalQuantity += item.quantity;
    }
    return distribution;
  },
});

/** List variant items belonging to a parent item. */
export const listItemVariants = orgQuery({
  args: { parentItemId: v.id("items") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("items", args.parentItemId, "Item");
    return await ctx.db
      .query("items")
      .withIndex("by_parent_item", (q) => q.eq("parentItemId", args.parentItemId))
      .collect();
  },
});
