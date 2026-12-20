import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { toPublicUser } from "./lib/auth";
import { createPersonalOrganization, revokeUserSessions } from "./authInternal";

const roleValidator = v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR"));

// NOTE: there is deliberately no public createUser / updateUserOrganization.
// Both let an admin of ANY org (everyone is admin of their own personal org)
// pull or pre-register other people's accounts into their tenant. Users are
// provisioned only by the sign-up flow in convex/authApi.ts.

// Get user by ID (same organization only)
export const getUser = orgQuery({
  args: { id: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.id);
    if (!user || user.organizationId !== ctx.orgId) return null;
    return toPublicUser(user);
  },
});

// List users in an organization (members only)
export const listUsers = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const users = await ctx.db
      .query("users")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return users.map(toPublicUser);
  },
});

// Change a member's role (Admin of that organization only)
export const updateUserRole = orgMutation({
  args: { userId: v.id("users"), role: roleValidator },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.userId);
    if (!target || target.organizationId !== ctx.orgId) throw new ConvexError("User not found");
    if (target._id === ctx.user._id && args.role !== "ADMIN") {
      const admins = (await ctx.db
        .query("users")
        .withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId))
        .collect()).filter((u) => u.role === "ADMIN");
      if (admins.length <= 1) throw new ConvexError("You are the only admin. Promote someone else first.");
    }
    await ctx.db.patch(args.userId, { role: args.role, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "UPDATE_USER_ROLE", entityType: "user", entityId: args.userId,
      performedBy: ctx.user._id, organizationId: ctx.orgId, details: { role: args.role },
    });
    return args.userId;
  },
});

// Remove a user record (Admin of that organization only)
export const deleteUser = orgMutation({
  args: { userId: v.id("users") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.userId);
    if (!target || target.organizationId !== ctx.orgId) throw new ConvexError("User not found");
    if (target._id === ctx.user._id) throw new ConvexError("You cannot delete your own account here.");
    // Remove from this organization, not from the product: the person keeps their login, loses access
    // here, and gets a workspace of their own. Their sessions end so no old token keeps working.
    const permissions = await ctx.db
      .query("warehousePermissions")
      .withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId))
      .collect();
    for (const p of permissions) if (p.userId === args.userId) await ctx.db.delete(p._id);
    const personalOrgId = await createPersonalOrganization(ctx, target.name || target.email);
    await ctx.db.patch(args.userId, {
      organizationId: personalOrgId,
      role: "ADMIN",
      customRoleId: undefined,
      updatedAt: Date.now(),
    });
    await revokeUserSessions(ctx, args.userId);
    await logAudit(ctx, {
      action: "DELETE_USER", entityType: "user", entityId: args.userId,
      performedBy: ctx.user._id, organizationId: ctx.orgId,
    });
    return args.userId;
  },
});

// Adding people to an organization happens only through invitations (see
// teamInvites): the invitee must accept, so nobody is moved without consent.
