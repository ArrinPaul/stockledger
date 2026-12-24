// Authentication, organization isolation and role checks for every Convex function.
//
// Identity comes from the access token issued by our own auth system
// (convex/authApi.ts, verified through convex/auth.config.ts). The token's
// subject is the Convex user id. These helpers THROW when the
// caller is not signed in, has no user record, belongs to another organization,
// or lacks the required role. Nothing is skipped silently.

import { ConvexError } from "convex/values";
import type { UserIdentity } from "convex/server";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type Role = "ADMIN" | "MANAGER" | "OPERATOR";

/** Roles allowed to create / edit / delete master data (warehouses, items, resources). */
export const MANAGE_ROLES: Role[] = ["ADMIN", "MANAGER"];
/** Every signed-in member of an organization. */
export const ALL_ROLES: Role[] = ["ADMIN", "MANAGER", "OPERATOR"];

type Ctx = QueryCtx | MutationCtx;

const CLOCK_SLACK = 2000; // the token and the sign-out may be timed by two machines

/** A token made before the person ended all their sessions is no longer good, although it has not expired yet. */
function stillSignedIn(user: Doc<"users"> | null, identity: UserIdentity): boolean {
  return !user?.signedOutAt || Number(identity.signedAt ?? 0) + CLOCK_SLACK >= user.signedOutAt;
}

/** Current user record, or null if not signed in / not yet synced. Never throws. */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const userId = ctx.db.normalizeId("users", identity.subject);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  return stillSignedIn(user, identity) ? user : null;
}

/** Signed-in user with a user record. Throws otherwise. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new ConvexError("Not authenticated. Please sign in again.");
  }
  const userId = ctx.db.normalizeId("users", identity.subject);
  const user = userId ? await ctx.db.get(userId) : null;
  if (!user) {
    throw new ConvexError("Your account was not found. Please sign in again.");
  }
  if (!stillSignedIn(user, identity)) throw new ConvexError("Not authenticated. Please sign in again.");
  return user;
}

/** Signed-in member of `organizationId`, optionally with one of `roles`. */
export async function requireOrganization(
  ctx: Ctx,
  organizationId: Id<"organizations"> | string,
  roles: Role[] = ALL_ROLES
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!user.organizationId || user.organizationId !== organizationId) {
    throw new ConvexError("Access denied: you do not belong to this organization.");
  }
  if (!roles.includes(user.role)) {
    throw new ConvexError(
      `Permission denied: this action needs one of [${roles.join(", ")}], your role is ${user.role}.`
    );
  }
  return user;
}

/** User document without credential fields, safe to return to browsers. */
export function toPublicUser(user: Doc<"users">) {
  const { passwordHash: _hash, failedLoginCount: _failed, lockedUntil: _locked, ...safe } = user;
  return safe;
}
