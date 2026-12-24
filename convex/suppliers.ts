import { ConvexError, v } from "convex/values";
import { isAmount } from "./lib/amount";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { supplierInUse } from "./lib/openReferences";
import { logAudit } from "./lib/activity";
import { customFieldValuesValidator, validateCustomFields } from "./customFields";
import { reserve } from "./lib/usageLimits";

export const createSupplier = orgMutation({
  args: {
    name: v.string(),
    contactEmail: v.optional(v.string()),
    phone: v.optional(v.string()),
    leadTimeDays: v.optional(v.number()),
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
    organizationId: v.id("organizations"),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name || name.length > 100) {
      throw new ConvexError("Supplier name must be 1–100 characters");
    }
    if (args.leadTimeDays !== undefined && (!isAmount(args.leadTimeDays) || args.leadTimeDays < 0 || args.leadTimeDays > 3650)) {
      throw new ConvexError("Lead time must be between 0 and 3,650 days");
    }
    const customFields = await validateCustomFields(ctx, args.organizationId, "supplier", args.customFields);
    const now = Date.now();
    await reserve(ctx, ctx.orgId, "suppliers");
    const id = await ctx.db.insert("suppliers", {
      name,
      contactEmail: args.contactEmail?.trim() || undefined,
      phone: args.phone?.trim() || undefined,
      leadTimeDays: args.leadTimeDays,
      notes: args.notes?.trim() || undefined,
      customFields,
      organizationId: args.organizationId,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_SUPPLIER",
      entityType: "supplier",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: ctx.orgId,
      details: { name },
    });
    return id;
  },
});

export const listSuppliers = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("suppliers")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

export const updateSupplier = orgMutation({
  args: {
    id: v.id("suppliers"),
    name: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    phone: v.optional(v.string()),
    leadTimeDays: v.optional(v.union(v.number(), v.null())), // null clears it
    notes: v.optional(v.string()),
    customFields: v.optional(customFieldValuesValidator),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("suppliers", args.id, "Supplier");
    const updates: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name || name.length > 100) throw new ConvexError("Supplier name must be 1–100 characters");
      updates.name = name;
    }
    if (args.contactEmail !== undefined) updates.contactEmail = args.contactEmail.trim() || undefined;
    if (args.phone !== undefined) updates.phone = args.phone.trim() || undefined;
    if (args.leadTimeDays === null) updates.leadTimeDays = undefined;
    else if (args.leadTimeDays !== undefined) {
      if (!isAmount(args.leadTimeDays) || args.leadTimeDays < 0 || args.leadTimeDays > 3650) {
        throw new ConvexError("Lead time must be between 0 and 3,650 days");
      }
      updates.leadTimeDays = args.leadTimeDays;
    }
    if (args.notes !== undefined) updates.notes = args.notes.trim() || undefined;
    if (args.customFields !== undefined) {
      updates.customFields = await validateCustomFields(
        ctx,
        doc.organizationId,
        "supplier",
        args.customFields,
        { excludeId: args.id, existingValues: doc.customFields }
      );
    }
    await ctx.db.patch(args.id, updates);
    await logAudit(ctx, {
      action: "UPDATE_SUPPLIER",
      entityType: "supplier",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: updates,
    });
    return args.id;
  },
});

export const deleteSupplier = orgMutation({
  args: { id: v.id("suppliers") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("suppliers", args.id, "Supplier");
    const inUse = await supplierInUse(ctx, doc.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete "${doc.name}": ${inUse}.`);
    const supplies = await ctx.db.query("resources").withIndex("by_organization", (q) => q.eq("organizationId", doc.organizationId)).collect();
    for (const r of supplies) if (r.supplierId === args.id) await ctx.db.patch(r._id, { supplierId: undefined });
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_SUPPLIER",
      entityType: "supplier",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name },
    });
    return args.id;
  },
});
