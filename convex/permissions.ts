import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import type { Id } from "./_generated/dataModel";

export const listCustomRoles = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("customRoles")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

export const createCustomRole = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    name: v.string(),
    permissions: v.array(v.string()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name || name.length > 60) {
      throw new ConvexError("Role name must be 1–60 characters");
    }
    const now = Date.now();
    const id = await ctx.db.insert("customRoles", {
      organizationId: args.organizationId,
      name,
      permissions: Array.from(new Set(args.permissions.map((p) => p.trim()).filter(Boolean))),
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_CUSTOM_ROLE",
      entityType: "customRole",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { name, permissions: args.permissions },
    });
    return id;
  },
});

export const deleteCustomRole = orgMutation({
  args: { id: v.id("customRoles") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("customRoles", args.id, "Custom role");
    const holders = await ctx.db
      .query("users")
      .withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId))
      .collect();
    for (const u of holders) if (u.customRoleId === args.id) await ctx.db.patch(u._id, { customRoleId: undefined, updatedAt: Date.now() });
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_CUSTOM_ROLE",
      entityType: "customRole",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name },
    });
    return args.id;
  },
});

export const assignCustomRoleToUser = orgMutation({
  args: {
    userId: v.id("users"),
    customRoleId: v.optional(v.id("customRoles")),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.userId);
    if (!target || target.organizationId !== ctx.orgId) {
      throw new ConvexError("User not found");
    }
    if (args.customRoleId) {
      const role = await ctx.db.get(args.customRoleId);
      if (!role || role.organizationId !== ctx.orgId) {
        throw new ConvexError("Custom role not found");
      }
    }
    await ctx.db.patch(args.userId, { customRoleId: args.customRoleId, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "ASSIGN_CUSTOM_ROLE",
      entityType: "user",
      entityId: args.userId,
      performedBy: ctx.user._id,
      organizationId: ctx.orgId,
      details: { customRoleId: args.customRoleId },
    });
    return args.userId;
  },
});

export const listWarehousePermissions = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    return await ctx.db
      .query("warehousePermissions")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

export const setWarehousePermission = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    userId: v.id("users"),
    warehouseId: v.id("warehouses"),
    canRead: v.boolean(),
    canWrite: v.boolean(),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const [targetUser, wh] = await Promise.all([
      ctx.db.get(args.userId),
      ctx.db.get(args.warehouseId),
    ]);
    if (!targetUser || targetUser.organizationId !== args.organizationId) {
      throw new ConvexError("User not found in organization");
    }
    if (!wh || wh.organizationId !== args.organizationId) {
      throw new ConvexError("Warehouse not found");
    }

    const existing = await ctx.db
      .query("warehousePermissions")
      .withIndex("by_user_warehouse", (q) =>
        q.eq("userId", args.userId).eq("warehouseId", args.warehouseId)
      )
      .first();

    const now = Date.now();
    let id: Id<"warehousePermissions">;
    if (existing) {
      id = existing._id;
      await ctx.db.patch(id, {
        canRead: args.canRead || args.canWrite,
        canWrite: args.canWrite,
        updatedAt: now,
      });
    } else {
      id = await ctx.db.insert("warehousePermissions", {
        organizationId: args.organizationId,
        userId: args.userId,
        warehouseId: args.warehouseId,
        canRead: args.canRead || args.canWrite,
        canWrite: args.canWrite,
        createdAt: now,
        updatedAt: now,
      });
    }
    // Changing who can see or write a warehouse is a security change, so every change is logged, not only the first.
    await logAudit(ctx, {
      action: "SET_WAREHOUSE_PERMISSION",
      entityType: "warehousePermission",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { userId: args.userId, warehouseId: args.warehouseId, canRead: args.canRead, canWrite: args.canWrite },
    });
    return id;
  },
});

export const removeWarehousePermission = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    userId: v.id("users"),
    warehouseId: v.id("warehouses"),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("warehousePermissions")
      .withIndex("by_user_warehouse", (q) =>
        q.eq("userId", args.userId).eq("warehouseId", args.warehouseId)
      )
      .first();
    // The ids come from the caller, so the row must be checked: without this, an admin of any organization
    // could delete another organization's restriction by guessing a user id and a warehouse id.
    if (existing && existing.organizationId === ctx.orgId) {
      await ctx.db.delete(existing._id);
      await logAudit(ctx, {
        action: "REMOVE_WAREHOUSE_PERMISSION",
        entityType: "warehousePermission",
        entityId: existing._id,
        performedBy: ctx.user._id,
        organizationId: ctx.orgId,
        details: { userId: args.userId, warehouseId: args.warehouseId },
      });
    }
    return true;
  },
});
