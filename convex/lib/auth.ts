// Authentication, organization isolation and role checks for every Convex function.
//
// Identity comes from the access token issued by our own auth system
// (convex/authApi.ts, verified through convex/auth.config.ts). The token's
// subject is the Convex user id. These helpers THROW when the
// caller is not signed in, has no user record, belongs to another organization,
// or lacks the required role. Nothing is skipped silently.

import { ConvexError } from "convex/values";
import type { QueryCtx, MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type Role = "ADMIN" | "MANAGER" | "OPERATOR";

/** Roles allowed to create / edit / delete master data (warehouses, items, resources). */
export const MANAGE_ROLES: Role[] = ["ADMIN", "MANAGER"];
/** Every signed-in member of an organization. */
export const ALL_ROLES: Role[] = ["ADMIN", "MANAGER", "OPERATOR"];

type Ctx = QueryCtx | MutationCtx;

/** Current user record, or null if not signed in / not yet synced. Never throws. */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const userId = ctx.db.normalizeId("users", identity.subject);
  if (!userId) return null;
  return await ctx.db.get(userId);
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
  return user;
}

/** Signed-in user with one of the given roles (in any organization). */
export async function requireRole(ctx: Ctx, allowedRoles: Role[]): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!allowedRoles.includes(user.role)) {
    throw new ConvexError(
      `Permission denied: this action needs one of [${allowedRoles.join(", ")}], your role is ${user.role}.`
    );
  }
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

/**
 * Loads a document that carries an organizationId and checks the caller belongs
 * to that organization. Throws "<label> not found" if it does not exist.
 */
export async function requireOrgDoc<
  T extends "warehouses" | "items" | "resources" | "allocations" | "alerts" | "transfers" | "suppliers" | "storageBins" | "purchaseOrders" | "customFieldDefinitions" | "itemCategories" | "unitDefinitions" | "lots" | "salesOrders" | "cycleCounts" | "workOrders" | "apiKeys" | "webhooks" | "customRoles"
>(
  ctx: Ctx,
  _table: T,
  id: Id<T>,
  label: string,
  roles: Role[] = ALL_ROLES
): Promise<{ doc: Doc<T>; user: Doc<"users"> }> {
  const doc = (await ctx.db.get(id)) as Doc<T> | null;
  if (!doc) throw new ConvexError(`${label} not found`);
  const user = await requireOrganization(
    ctx,
    (doc as unknown as { organizationId: Id<"organizations"> }).organizationId,
    roles
  );
  return { doc, user };
}

export async function requireAdmin(ctx: Ctx) {
  return await requireRole(ctx, ["ADMIN"]);
}

export async function requireManager(ctx: Ctx) {
  return await requireRole(ctx, MANAGE_ROLES);
}

/**
 * Enforce optional per-warehouse access for non-ADMIN users.
 * If a user has no rows in `warehousePermissions`, org-wide access applies.
 */
export async function requireWarehouseAccess(
  ctx: Ctx,
  organizationId: Id<"organizations">,
  warehouseId: Id<"warehouses">,
  mode: "read" | "write"
) {
  const user = await requireOrganization(ctx, organizationId, ALL_ROLES);
  if (user.role === "ADMIN") return user;

  const userPerms = await ctx.db
    .query("warehousePermissions")
    .withIndex("by_user_warehouse", (q) => q.eq("userId", user._id))
    .collect();
  if (userPerms.length === 0) return user;

  const match = userPerms.find((p) => p.warehouseId === warehouseId);
  const allowed = match ? (mode === "write" ? match.canWrite : match.canRead) : false;
  if (!allowed) {
    throw new ConvexError("Warehouse access denied");
  }
  return user;
}

/** User document without credential fields, safe to return to browsers. */
export function toPublicUser(user: Doc<"users">) {
  const { passwordHash: _hash, failedLoginCount: _failed, lockedUntil: _locked, ...safe } = user;
  return safe;
}
