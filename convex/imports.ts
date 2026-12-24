import { ConvexError, v } from "convex/values";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation } from "./lib/orgFunctions";
import { enforceRateLimit } from "./lib/rateLimit";
import { MAX_AMOUNT } from "./lib/amount";
import { checkResourceAlert, logAudit } from "./lib/activity";
import { recordStockMovement } from "./lib/stockLedger";
import { itemStatusValidator, resourceTypeValidator } from "./lib/domain";
import { customFieldValuesValidator, validateItemCustomFields } from "./customFields";
import { reserve } from "./lib/usageLimits";

const MAX_IMPORT_ROWS = 200;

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

    if (args.rows.length === 0) throw new ConvexError("No rows provided");
    if (args.rows.length > MAX_IMPORT_ROWS) {
      throw new ConvexError(`Maximum ${MAX_IMPORT_ROWS} rows per import`);
    }
    await reserve(ctx, ctx.orgId, "warehouses", args.rows.length);

    const now = Date.now();
    let imported = 0;
    const errors: { row: number; message: string }[] = [];

    for (let i = 0; i < args.rows.length; i++) {
      const row = args.rows[i];
      const name = row.name.trim();
      const location = row.location.trim();
      if (!name || name.length > 100) {
        errors.push({ row: i + 1, message: "Name must be 1–100 characters" });
        continue;
      }
      if (!location || location.length > 200) {
        errors.push({ row: i + 1, message: "Location must be 1–200 characters" });
        continue;
      }
      if (!(row.totalCapacity <= MAX_AMOUNT) || row.totalCapacity <= 0) {
        errors.push({ row: i + 1, message: "Total capacity must be greater than 0" });
        continue;
      }
      await ctx.db.insert("warehouses", {
        name,
        location,
        totalCapacity: row.totalCapacity,
        usedCapacity: 0,
        organizationId: args.organizationId,
        createdAt: now,
        updatedAt: now,
      });
      imported++;
    }

    if (imported > 0) {
      await logAudit(ctx, {
        action: "BULK_IMPORT_WAREHOUSES",
        entityType: "warehouse",
        entityId: args.organizationId,
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { imported, skipped: errors.length },
      });
    }

    return { imported, skipped: errors.length, errors };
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
        customFields: v.optional(customFieldValuesValidator),
      })
    ),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_item");

    if (args.rows.length === 0) throw new ConvexError("No rows provided");
    if (args.rows.length > MAX_IMPORT_ROWS) {
      throw new ConvexError(`Maximum ${MAX_IMPORT_ROWS} rows per import`);
    }
    await reserve(ctx, ctx.orgId, "items", args.rows.length);

    const now = Date.now();
    let imported = 0;
    const errors: { row: number; message: string }[] = [];

    for (let i = 0; i < args.rows.length; i++) {
      const row = args.rows[i];
      const name = row.name.trim();
      if (!name || name.length > 100) {
        errors.push({ row: i + 1, message: "Name must be 1–100 characters" });
        continue;
      }
      if (!(row.quantity <= MAX_AMOUNT) || row.quantity < 0) {
        errors.push({ row: i + 1, message: "Quantity cannot be negative" });
        continue;
      }
      const category = row.category?.trim() || undefined;
      let validatedCustomFields;
      try {
        validatedCustomFields = await validateItemCustomFields(
          ctx,
          args.organizationId,
          category,
          row.customFields
        );
      } catch (err) {
        errors.push({
          row: i + 1,
          message: err instanceof ConvexError ? String(err.data) : "Invalid custom field value",
        });
        continue;
      }
      const itemId = await ctx.db.insert("items", {
        name,
        quantity: row.quantity,
        status: row.status ?? "PLANTED",
        sku: row.sku?.trim() || undefined,
        category,
        unit: row.unit?.trim() || undefined,
        customFields: validatedCustomFields,
        organizationId: args.organizationId,
        createdAt: now,
        updatedAt: now,
      });
      if (row.quantity > 0) {
        await recordStockMovement(ctx, {
          organizationId: args.organizationId,
          entityType: "item",
          entityId: itemId,
          type: "IN",
          delta: row.quantity,
          balanceAfter: row.quantity,
          reason: "Bulk CSV import",
          referenceType: "item",
          referenceId: itemId,
          performedBy: ctx.user._id,
          createdAt: now,
        });
      }
      imported++;
    }

    if (imported > 0) {
      await logAudit(ctx, {
        action: "BULK_IMPORT_ITEMS",
        entityType: "item",
        entityId: args.organizationId,
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { imported, skipped: errors.length },
      });
    }

    return { imported, skipped: errors.length, errors };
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
      })
    ),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await enforceRateLimit(ctx, ctx.user._id, "create_resource");

    if (args.rows.length === 0) throw new ConvexError("No rows provided");
    if (args.rows.length > MAX_IMPORT_ROWS) {
      throw new ConvexError(`Maximum ${MAX_IMPORT_ROWS} rows per import`);
    }
    await reserve(ctx, ctx.orgId, "resources", args.rows.length);

    const now = Date.now();
    let imported = 0;
    const errors: { row: number; message: string }[] = [];

    for (let i = 0; i < args.rows.length; i++) {
      const row = args.rows[i];
      const name = row.name.trim();
      if (!name || name.length > 100) {
        errors.push({ row: i + 1, message: "Name must be 1–100 characters" });
        continue;
      }
      if (!(row.stockQuantity <= MAX_AMOUNT) || row.stockQuantity < 0) {
        errors.push({ row: i + 1, message: "Stock quantity cannot be negative" });
        continue;
      }
      const resourceId = await ctx.db.insert("resources", {
        name,
        type: row.type,
        stockQuantity: row.stockQuantity,
        unit: row.unit?.trim() || undefined,
        organizationId: args.organizationId,
        createdAt: now,
        updatedAt: now,
      });
      if (row.stockQuantity > 0) {
        await recordStockMovement(ctx, {
          organizationId: args.organizationId,
          entityType: "resource",
          entityId: resourceId,
          type: "IN",
          delta: row.stockQuantity,
          balanceAfter: row.stockQuantity,
          reason: "Bulk CSV import",
          referenceType: "resource",
          referenceId: resourceId,
          performedBy: ctx.user._id,
          createdAt: now,
        });
      }
      await checkResourceAlert(ctx, resourceId);
      imported++;
    }

    if (imported > 0) {
      await logAudit(ctx, {
        action: "BULK_IMPORT_RESOURCES",
        entityType: "resource",
        entityId: args.organizationId,
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { imported, skipped: errors.length },
      });
    }

    return { imported, skipped: errors.length, errors };
  },
});
