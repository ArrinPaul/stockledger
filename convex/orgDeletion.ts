// Permanent deletion of a whole organization (GDPR erasure).
//
// An action, not a mutation: the caller must type the organization name and re-enter their
// password, and checking a password needs the slow hash that actions are allowed to run. The
// deletion itself runs in small batches so a large organization cannot exceed one transaction.

import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { ORG_TABLES } from "./lib/orgData";
import { verifyPassword } from "./lib/password";

const BATCH = 200;

export const getDeletionContext = internalQuery({
  args: { userId: v.id("users"), organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    const org = await ctx.db.get(args.organizationId);
    if (!user || !org || user.organizationId !== args.organizationId || user.role !== "ADMIN") return null;
    return {
      orgName: org.name,
      passwordHash: user.passwordHash ?? null,
      lockedUntil: user.lockedUntil ?? null,
    };
  },
});

/** Deletes up to BATCH records of one organization. Returns true when nothing is left. */
export const deleteBatch = internalMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    let budget = BATCH;
    for (const table of ORG_TABLES) {
      const docs = await ctx.db
        .query(table)
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId as never))
        .take(budget);
      for (const d of docs) await ctx.db.delete(d._id);
      budget -= docs.length;
      if (budget <= 0) return false;
    }
    // Business data is gone. Remove the people, their sign-in records, and the organization.
    const users = await ctx.db
      .query("users")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(budget);
    for (const u of users) {
      const sessions = await ctx.db.query("authSessions").withIndex("by_user", (q) => q.eq("userId", u._id)).collect();
      for (const s of sessions) await ctx.db.delete(s._id);
      const tokens = await ctx.db.query("authTokens").withIndex("by_user_type", (q) => q.eq("userId", u._id)).collect();
      for (const t of tokens) await ctx.db.delete(t._id);
      await ctx.db.delete(u._id);
    }
    if (users.length >= budget) return false;
    const org = await ctx.db.get(args.organizationId);
    if (org?.logoStorageId) await ctx.storage.delete(org.logoStorageId);
    await ctx.db.delete(args.organizationId);
    return true;
  },
});

export const gdprDeleteOrganization = action({
  args: { organizationId: v.id("organizations"), confirmName: v.string(), password: v.string() },
  handler: async (ctx, args): Promise<{ deletedOrganizationId: typeof args.organizationId }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated. Please sign in again.");
    const userId = identity.subject as never;
    const info = await ctx.runQuery(internal.orgDeletion.getDeletionContext, { userId, organizationId: args.organizationId });
    if (!info) throw new ConvexError("Permission denied");
    if (info.lockedUntil && info.lockedUntil > Date.now()) {
      throw new ConvexError("Too many failed attempts. Try again in a few minutes.");
    }
    if (!info.passwordHash || !(await verifyPassword(args.password, info.passwordHash))) {
      await ctx.runMutation(internal.authInternal.recordLoginFailure, { userId });
      throw new ConvexError("Password is incorrect");
    }
    if (args.confirmName.trim() !== info.orgName) {
      throw new ConvexError("Organization name confirmation does not match");
    }
    for (let guard = 0; guard < 10_000; guard++) {
      const done = await ctx.runMutation(internal.orgDeletion.deleteBatch, { organizationId: args.organizationId });
      if (done) return { deletedOrganizationId: args.organizationId };
    }
    throw new ConvexError("Deletion did not finish. Run it again to continue.");
  },
});
