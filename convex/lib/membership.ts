import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

/**
 * A user belongs to exactly one organization, so joining another one moves them. That is only
 * safe when the organization they leave is an unused personal one (they are its only member and
 * it holds no warehouses, items or resources). Otherwise someone could be pulled out of a live
 * tenant, so this throws.
 */
export async function assertCanMoveIntoOrganization(
  ctx: QueryCtx | MutationCtx,
  target: Doc<"users">,
  newOrganizationId: Id<"organizations">
): Promise<void> {
  if (target.organizationId === newOrganizationId) {
    throw new ConvexError("You are already in this organization.");
  }
  const oldOrgId = target.organizationId;
  if (!oldOrgId) return;
  const members = await ctx.db
    .query("users")
    .withIndex("by_organization", (q) => q.eq("organizationId", oldOrgId))
    .take(2);
  const hasWarehouse = await ctx.db
    .query("warehouses")
    .withIndex("by_organization", (q) => q.eq("organizationId", oldOrgId))
    .first();
  const hasItem = await ctx.db
    .query("items")
    .withIndex("by_organization", (q) => q.eq("organizationId", oldOrgId))
    .first();
  const hasResource = await ctx.db
    .query("resources")
    .withIndex("by_organization", (q) => q.eq("organizationId", oldOrgId))
    .first();
  if (members.length > 1 || hasWarehouse || hasItem || hasResource) {
    throw new ConvexError(
      "Your account already has a workspace in use, and an account can only be in one. Ask for an invitation to a different email address, or delete your own workspace in Settings first."
    );
  }
}
