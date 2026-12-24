import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { toPublicUser } from "./lib/auth";
import type { OrgMutationCtx } from "./lib/orgFunctions";
import type { Id } from "./_generated/dataModel";
import { createPersonalOrganization, revokeUserSessions } from "./authInternal";

const roleValidator = v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR"));

// NOTE: there is deliberately no public createUser / updateUserOrganization.
// Both let an admin of ANY org (everyone is admin of their own personal org)
// pull or pre-register other people's accounts into their tenant. Users are
// provisioned only by the sign-up flow in convex/authApi.ts.

// List users in an organization (members only)
/**
 * Someone who stops being an admin still knows the API keys they made and may own the address their webhooks
 * post to. Their keys are revoked for good; their webhooks are switched off, and an admin can switch one back on.
 */
async function endIntegrationsOf(ctx: OrgMutationCtx, userId: Id<"users">) {
  const now = Date.now();
  const byOrg = <T extends "apiKeys" | "webhooks">(table: T) =>
    ctx.db.query(table).withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId as never)).collect();
  let keysRevoked = 0;
  for (const key of await byOrg("apiKeys")) {
    if (key.createdBy !== userId || key.revokedAt) continue;
    await ctx.db.patch(key._id, { revokedAt: now });
    keysRevoked++;
  }
  let webhooksOff = 0;
  for (const hook of await byOrg("webhooks")) {
    if (hook.createdBy !== userId || !hook.enabled) continue;
    await ctx.db.patch(hook._id, { enabled: false, updatedAt: now });
    webhooksOff++;
  }
  // An invitation is only as good as the admin behind it.
  let invitesCancelled = 0;
  const invites = await ctx.db.query("orgInvites").withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId)).collect();
  for (const invite of invites) {
    if (invite.invitedBy !== userId || invite.acceptedAt || invite.revokedAt) continue;
    await ctx.db.patch(invite._id, { revokedAt: now });
    invitesCancelled++;
  }
  return { keysRevoked, webhooksOff, invitesCancelled };
}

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
    const ended = target.role === "ADMIN" && args.role !== "ADMIN" ? await endIntegrationsOf(ctx, args.userId) : {};
    await logAudit(ctx, {
      action: "UPDATE_USER_ROLE", entityType: "user", entityId: args.userId,
      performedBy: ctx.user._id, organizationId: ctx.orgId, details: { name: target.name || target.email, role: args.role, previousRole: target.role, ...ended },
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
    const ended = await endIntegrationsOf(ctx, args.userId);
    await logAudit(ctx, {
      action: "DELETE_USER", entityType: "user", entityId: args.userId,
      performedBy: ctx.user._id, organizationId: ctx.orgId, details: { email: target.email, ...ended },
    });
    return args.userId;
  },
});

// Adding people to an organization happens only through invitations (see
// teamInvites): the invitee must accept, so nobody is moved without consent.
