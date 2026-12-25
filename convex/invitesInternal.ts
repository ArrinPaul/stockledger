// Internal database operations for email invitations. Called only by convex/invites.ts
// (never by the client), so authorization is decided there, from the verified identity.

import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/activity";
import { assertCanMoveIntoOrganization } from "./lib/membership";
import { consumeKeyedRateLimit } from "./lib/rateLimit";
import { reserve, spendDaily } from "./lib/usageLimits";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const roleValidator = v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR"));

/** The organization the user administers, or null if they are not an admin of `organizationId`. */
export const getAdminContext = internalQuery({
  args: { userId: v.id("users"), organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.organizationId !== args.organizationId || user.role !== "ADMIN") return null;
    const org = await ctx.db.get(args.organizationId);
    if (!org) return null;
    return { organizationName: org.name, inviterName: user.name ?? user.email };
  },
});

export const isOrgMemberEmail = internalQuery({
  args: { organizationId: v.id("organizations"), email: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();
    return !!user && user.organizationId === args.organizationId;
  },
});

/** Creates an invite, replacing any earlier pending invite for the same address in this organization. */
export const createInviteRecord = internalMutation({
  args: {
    organizationId: v.id("organizations"),
    email: v.string(),
    role: roleValidator,
    tokenHash: v.string(),
    invitedBy: v.id("users"),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const earlier = await ctx.db
      .query("orgInvites")
      .withIndex("by_org_email", (q) => q.eq("organizationId", args.organizationId).eq("email", args.email))
      .collect();
    for (const inv of earlier) {
      if (!inv.acceptedAt && !inv.revokedAt) await ctx.db.patch(inv._id, { revokedAt: now });
    }
    // In the same transaction, so an invitation refused here costs nothing: no seat, no try and no email.
    await reserve(ctx, args.organizationId, "members");
    const wait = await consumeKeyedRateLimit(ctx, `auth:invite:${args.organizationId}`, { maxAttempts: 30, windowMs: 60 * 60 * 1000 });
    if (wait !== null) throw new ConvexError("Too many invitations sent. Please wait up to an hour and try again.");
    if ((await spendDaily(ctx, args.organizationId, "emails")) !== null) {
      throw new ConvexError("This workspace has sent all the emails it can today. Please try again tomorrow.");
    }
    const id = await ctx.db.insert("orgInvites", {
      organizationId: args.organizationId,
      email: args.email,
      role: args.role,
      tokenHash: args.tokenHash,
      invitedBy: args.invitedBy,
      createdAt: now,
      expiresAt: now + INVITE_TTL_MS,
    });
    await logAudit(ctx, {
      action: "INVITE_USER",
      entityType: "user",
      entityId: id,
      performedBy: args.invitedBy,
      organizationId: args.organizationId,
      details: { email: args.email, role: args.role },
    });
    return id;
  },
});

/** An invite counts only while the person who sent it is still an admin there, so a removed admin cannot get back in through one. */
async function inviterIsAdmin(ctx: QueryCtx, inv: Doc<"orgInvites">) {
  const inviter = await ctx.db.get(inv.invitedBy);
  return inviter?.organizationId === inv.organizationId && inviter.role === "ADMIN";
}

/** What an invite link is for. Null when the token is unknown, used, revoked or expired. */
export const getPendingInvite = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const inv = await ctx.db
      .query("orgInvites")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .first();
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < Date.now() || !(await inviterIsAdmin(ctx, inv))) return null;
    const org = await ctx.db.get(inv.organizationId);
    if (!org) return null;
    return { email: inv.email, role: inv.role, organizationName: org.name };
  },
});

/**
 * Accepts an invite for the signed-in user. The user must be the invited address (verified)
 * and may only leave an unused personal organization.
 */
export const applyInvite = internalMutation({
  args: { userId: v.id("users"), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const inv = await ctx.db
      .query("orgInvites")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .first();
    const now = Date.now();
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt < now || !(await inviterIsAdmin(ctx, inv))) {
      throw new ConvexError("This invitation is invalid or has expired.");
    }
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("Your account was not found. Please sign in again.");
    if (user.email !== inv.email) {
      throw new ConvexError(`This invitation was sent to ${inv.email}. Sign in with that address to accept it.`);
    }
    if (!user.emailVerifiedAt) throw new ConvexError("Verify your email address before accepting an invitation.");
    await assertCanMoveIntoOrganization(ctx, user, inv.organizationId);

    await ctx.db.patch(user._id, {
      organizationId: inv.organizationId,
      role: inv.role,
      customRoleId: undefined,
      updatedAt: now,
    });
    await ctx.db.patch(inv._id, { acceptedAt: now });
    await logAudit(ctx, {
      action: "ACCEPT_INVITE",
      entityType: "user",
      entityId: user._id,
      performedBy: user._id,
      organizationId: inv.organizationId,
      details: { email: inv.email, role: inv.role },
    });
    return { organizationId: inv.organizationId };
  },
});
