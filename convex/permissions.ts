import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import type { Id } from "./_generated/dataModel";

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
    if (targetUser.role === "ADMIN") throw new ConvexError("Admins always have every warehouse");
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
    /** Must be true to remove a person's last limit, because that opens every warehouse to them. */
    openAll: v.optional(v.boolean()),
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
      const limits = await ctx.db.query("warehousePermissions").withIndex("by_user_warehouse", (q) => q.eq("userId", args.userId)).take(2);
      if (limits.length === 1 && !args.openAll) {
        throw new ConvexError("This is the person's last warehouse limit. Removing it gives them every warehouse.");
      }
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
