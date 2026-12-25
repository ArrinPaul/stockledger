import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, type OrgMutationCtx } from "./lib/orgFunctions";
import { enforceRateLimit } from "./lib/rateLimit";
import { isAmount } from "./lib/amount";
import { checkResourceAlert, logAudit } from "./lib/activity";
import { recordStockMovement } from "./lib/stockLedger";
import { itemStatusValidator, resourceTypeValidator } from "./lib/domain";
import { customFieldValuesValidator, validateItemCustomFields } from "./customFields";
import { reserve } from "./lib/usageLimits";

const MAX_IMPORT_ROWS = 200;

const same = (s: string) => s.trim().toLowerCase();

/** An amount, or the reason why it is not one. Empty is fine only when `optional`. */
function amount(value: number | undefined, label: string, min: number): string | null {
  if (value === undefined) return null;
  try {
    return isAmount(value) && value >= min ? null : `${label} must be ${min > 0 ? "greater than 0" : "0 or more"}`;
  } catch (e) {
    return e instanceof ConvexError ? `${label}: ${String(e.data)}` : `${label} is not valid`;
  }
}

/**
 * Checks every row first and saves only the good ones, so the workspace limit counts what is really added. `check`
 * returns why a row is left out, or null.
 */
async function importRows<Row extends { name: string }>(
  ctx: OrgMutationCtx,
  rows: Row[],
  what: { table: "warehouses" | "items" | "resources"; action: string; entityType: string },
  check: (row: Row) => Promise<string | null> | string | null,
  save: (row: Row) => Promise<void>
) {
  if (rows.length === 0) throw new ConvexError("No rows provided");
  if (rows.length > MAX_IMPORT_ROWS) throw new ConvexError(`Maximum ${MAX_IMPORT_ROWS} rows per import`);
  const errors: { row: number; message: string }[] = [];
  const good: Row[] = [];
  for (const [i, raw] of rows.entries()) {
    const row = { ...raw, name: raw.name.trim() };
    const problem = !row.name || row.name.length > 100 ? "Name must be 1–100 characters" : await check(row);
    if (problem) errors.push({ row: i + 1, message: problem });
    else good.push(row);
  }
  if (good.length > 0) {
    await reserve(ctx, ctx.orgId, what.table, good.length);
    for (const row of good) await save(row);
    await logAudit(ctx, {
      action: what.action,
      entityType: what.entityType,
      entityId: ctx.orgId,
      performedBy: ctx.user._id,
      organizationId: ctx.orgId,
      details: { imported: good.length, skipped: errors.length },
    });
  }
  return { imported: good.length, skipped: errors.length, errors };
}

/** Remembers what exists, so a file imported twice (or a row twice in one file) does not double anything. */
async function takenNames(ctx: OrgMutationCtx, table: "warehouses" | "items" | "resources") {
  const rows = await ctx.db.query(table).withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId)).collect();
  return {
    names: new Set(rows.map((r) => same(r.name))),
    skus: new Map(rows.flatMap((r) => ("sku" in r && r.sku ? [[same(r.sku), r.name] as const] : []))),
  };
}

export const bulkImportWarehouses = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    rows: v.array(
      v.object({
        name: v.string(),
        location: v.string(),
        totalCapacity: v.number(),
      })
    ),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_warehouse");
    const { names } = await takenNames(ctx, "warehouses");
    const now = Date.now();
    return await importRows(
      ctx,
      args.rows,
      { table: "warehouses", action: "BULK_IMPORT_WAREHOUSES", entityType: "warehouse" },
      (row) => {
        const location = row.location.trim();
        if (!location || location.length > 200) return "Location must be 1–200 characters";
        const bad = amount(row.totalCapacity, "Total capacity", 1e-6);
        if (bad) return bad;
        if (names.has(same(row.name))) return `There is already a warehouse called ${row.name}`;
        names.add(same(row.name));
        return null;
      },
      async (row) => {
        await ctx.db.insert("warehouses", {
          name: row.name,
          location: row.location.trim(),
          totalCapacity: row.totalCapacity,
          usedCapacity: 0,
          organizationId: args.organizationId,
          createdAt: now,
          updatedAt: now,
        });
      }
    );
  },
});

export const bulkImportItems = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    rows: v.array(
      v.object({
        name: v.string(),
        quantity: v.number(),
        status: v.optional(itemStatusValidator),
        sku: v.optional(v.string()),
        category: v.optional(v.string()),
        unit: v.optional(v.string()),
        unitCost: v.optional(v.number()),
        customFields: v.optional(customFieldValuesValidator),
      })
    ),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_item");
    const { names, skus } = await takenNames(ctx, "items");
    const now = Date.now();
    return await importRows(
      ctx,
      args.rows,
      { table: "items", action: "BULK_IMPORT_ITEMS", entityType: "item" },
      async (row) => {
        const bad = amount(row.quantity, "Quantity", 0) ?? amount(row.unitCost, "Unit cost", 0);
        if (bad) return bad;
        const sku = row.sku?.trim();
        if (sku && skus.has(same(sku))) return `SKU ${sku} is already used by ${skus.get(same(sku))}`;
        if (!sku && names.has(same(row.name))) return `There is already an item called ${row.name}. Give it a SKU to add it anyway`;
        try {
          row.customFields = await validateItemCustomFields(ctx, args.organizationId, row.category?.trim() || undefined, row.customFields);
        } catch (err) {
          return err instanceof ConvexError ? String(err.data) : "Invalid custom field value";
        }
        names.add(same(row.name));
        if (sku) skus.set(same(sku), row.name);
        return null;
      },
      async (row) => {
        const itemId = await ctx.db.insert("items", {
          name: row.name,
          quantity: row.quantity,
          status: row.status ?? "PLANTED",
          sku: row.sku?.trim() || undefined,
          category: row.category?.trim() || undefined,
          unit: row.unit?.trim() || undefined,
          unitCost: row.unitCost,
          customFields: row.customFields,
          organizationId: args.organizationId,
          createdAt: now,
          updatedAt: now,
        });
        await recordOpeningStock(ctx, "item", itemId, row.quantity, now);
      }
    );
  },
});

export const bulkImportResources = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    rows: v.array(
      v.object({
        name: v.string(),
        type: resourceTypeValidator,
        stockQuantity: v.number(),
        unit: v.optional(v.string()),
        unitCost: v.optional(v.number()),
        minStockThreshold: v.optional(v.number()),
        reorderQuantity: v.optional(v.number()),
        supplier: v.optional(v.string()),
      })
    ),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_resource");
    const { names } = await takenNames(ctx, "resources");
    const suppliers = await ctx.db.query("suppliers").withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId)).collect();
    const supplierId = new Map(suppliers.map((s) => [same(s.name), s._id]));
    const now = Date.now();
    return await importRows(
      ctx,
      args.rows,
      { table: "resources", action: "BULK_IMPORT_RESOURCES", entityType: "resource" },
      (row) => {
        const bad =
          amount(row.stockQuantity, "Stock quantity", 0) ??
          amount(row.unitCost, "Unit cost", 0) ??
          amount(row.minStockThreshold, "Minimum", 0) ??
          amount(row.reorderQuantity, "Reorder quantity", 0);
        if (bad) return bad;
        if (names.has(same(row.name))) return `There is already a supply called ${row.name}`;
        if (row.supplier?.trim() && !supplierId.has(same(row.supplier))) return `There is no supplier called ${row.supplier.trim()}. Add the supplier first`;
        names.add(same(row.name));
        return null;
      },
      async (row) => {
        const resourceId = await ctx.db.insert("resources", {
          name: row.name,
          type: row.type,
          stockQuantity: row.stockQuantity,
          unit: row.unit?.trim() || undefined,
          unitCost: row.unitCost,
          minStockThreshold: row.minStockThreshold,
          reorderQuantity: row.reorderQuantity,
          supplierId: row.supplier ? supplierId.get(same(row.supplier)) : undefined,
          organizationId: args.organizationId,
          createdAt: now,
          updatedAt: now,
        });
        await recordOpeningStock(ctx, "resource", resourceId, row.stockQuantity, now);
        await checkResourceAlert(ctx, resourceId);
      }
    );
  },
});

async function recordOpeningStock(ctx: OrgMutationCtx, entityType: "item" | "resource", entityId: Id<"items"> | Id<"resources">, quantity: number, now: number) {
  if (quantity <= 0) return;
  await recordStockMovement(ctx, {
    organizationId: ctx.orgId,
    entityType,
    entityId,
    type: "IN",
    delta: quantity,
    balanceAfter: quantity,
    reason: "Bulk CSV import",
    referenceType: entityType,
    referenceId: entityId,
    performedBy: ctx.user._id,
    createdAt: now,
  });
}
