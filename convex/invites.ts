/// <reference types="node" />
// Team invitations by email. An admin invites an address with a role; the invitee opens the
// emailed link, signs in (or signs up) with that address, and accepts. Nobody is moved into an
// organization without accepting. The emailed token is random, single-use, expiring, and stored
// only as a SHA-256 hash.

import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { isValidEmail, normalizeEmail, randomToken, sha256Hex } from "./lib/password";

const HOUR = 60 * 60 * 1000;
const roleValidator = v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR"));

function siteUrl(): string {
  return (process.env.SITE_URL || "http://localhost:5173").replace(/\/$/, "");
}

async function currentUserId(ctx: { auth: { getUserIdentity: () => Promise<{ subject: string } | null> } }): Promise<Id<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Not authenticated. Please sign in again.");
  return identity.subject as Id<"users">;
}

/** Admin: email an invitation. Inviting the same address again replaces the earlier link. */
export const sendInvite = action({
  args: { organizationId: v.id("organizations"), email: v.string(), role: roleValidator },
  handler: async (ctx, args) => {
    const userId = await currentUserId(ctx);
    const admin = await ctx.runQuery(internal.invitesInternal.getAdminContext, { userId, organizationId: args.organizationId });
    if (!admin) throw new ConvexError("Only an administrator of this organization can invite people.");

    const email = normalizeEmail(args.email);
    if (!isValidEmail(email)) throw new ConvexError("Enter a valid email address.");
    const allowed = await ctx.runMutation(internal.authInternal.consumeRateLimit, {
      key: `invite:${args.organizationId}`,
      maxAttempts: 30,
      windowMs: HOUR,
    });
    if (!allowed) throw new ConvexError("Too many invitations sent. Please wait a while and try again.");
    if (await ctx.runQuery(internal.invitesInternal.isOrgMemberEmail, { organizationId: args.organizationId, email })) {
      throw new ConvexError("That person is already in your organization.");
    }

    const wait = await ctx.runMutation(internal.usage.consumeDaily, { organizationId: args.organizationId, what: "emails" });
    if (wait !== null) throw new ConvexError("This workspace has sent all the emails it can today. Please try again tomorrow.");

    const token = randomToken();
    await ctx.runMutation(internal.invitesInternal.createInviteRecord, {
      organizationId: args.organizationId,
      email,
      role: args.role,
      tokenHash: await sha256Hex(token),
      invitedBy: userId,
    });
    await ctx.runAction(internal.authEmail.sendAuthEmail, {
      to: email,
      kind: "invite",
      link: `${siteUrl()}/accept-invite?token=${encodeURIComponent(token)}`,
      organizationName: admin.organizationName,
      inviterName: admin.inviterName,
    });
    return { ok: true as const };
  },
});

/** Public: what a link is for, so the accept page can say so before anyone signs in. */
export const previewInvite = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<{ email: string; role: "ADMIN" | "MANAGER" | "OPERATOR"; organizationName: string }> => {
    // No rate limit: tokens are 32 random bytes and cannot be guessed, and one limit shared by every
    // caller would let anyone lock all invitees out by sending junk (same reasoning as verifyEmail).
    const invite = await ctx.runQuery(internal.invitesInternal.getPendingInvite, { tokenHash: await sha256Hex(args.token) });
    if (!invite) throw new ConvexError("This invitation is invalid or has expired.");
    return invite;
  },
});

/** Signed-in invitee: join the organization. */
export const acceptInvite = action({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const userId = await currentUserId(ctx);
    const allowed = await ctx.runMutation(internal.authInternal.consumeRateLimit, { key: `invite-accept:${userId}`, maxAttempts: 20, windowMs: HOUR });
    if (!allowed) throw new ConvexError("Too many attempts. Please wait a few minutes and try again.");
    await ctx.runMutation(internal.invitesInternal.applyInvite, { userId, tokenHash: await sha256Hex(args.token) });
    return { ok: true as const };
  },
});

/** Admin: invitations that are still open. */
export const listInvites = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const now = Date.now();
    const invites = await ctx.db
      .query("orgInvites")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return invites
      .filter((i) => !i.acceptedAt && !i.revokedAt && i.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((i) => ({ _id: i._id, email: i.email, role: i.role, createdAt: i.createdAt, expiresAt: i.expiresAt }));
  },
});

export const revokeInvite = orgMutation({
  args: { organizationId: v.id("organizations"), inviteId: v.id("orgInvites") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const invite = await ctx.db.get(args.inviteId);
    if (!invite || invite.organizationId !== ctx.orgId) throw new ConvexError("Invitation not found");
    if (!invite.acceptedAt && !invite.revokedAt) {
      await ctx.db.patch(invite._id, { revokedAt: Date.now() });
      await logAudit(ctx, {
        action: "REVOKE_INVITE",
        entityType: "user",
        entityId: invite._id,
        performedBy: ctx.user._id,
        organizationId: ctx.orgId,
        details: { email: invite.email },
      });
    }
    return invite._id;
  },
});
