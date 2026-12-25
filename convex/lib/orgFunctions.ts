import { ConvexError } from "convex/values";
import type { ObjectType, PropertyValidators } from "convex/values";
import type { RegisteredMutation, RegisteredQuery } from "convex/server";
import { mutation, query } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { ALL_ROLES, requireUser, type Role } from "./auth";
import { checkArgs } from "./argLimits";
import { enforceKeyedRateLimit } from "./rateLimit";
import { WRITES_PER_HOUR } from "./usageLimits";

export interface WarehouseAccessHelper {
  /** Null when the user has unrestricted org-wide warehouse access (ADMIN or no overrides). */
  permittedWarehouseIds: Set<Id<"warehouses">> | null;
  canAccessWarehouse: (warehouseId: Id<"warehouses">, mode: "read" | "write") => boolean;
  requireWarehouse: (warehouseId: Id<"warehouses">, mode: "read" | "write") => void;
}

export interface OrgContextExtra extends WarehouseAccessHelper {
  user: Doc<"users">;
  orgId: Id<"organizations">;
  role: Role;
  getOrgDoc: <T extends TableNames>(
    table: T,
    id: Id<T>,
    label: string
  ) => Promise<Doc<T>>;
}

export type OrgQueryCtx = QueryCtx & OrgContextExtra;
export type OrgMutationCtx = MutationCtx & OrgContextExtra;

async function buildOrgContext(
  ctx: QueryCtx | MutationCtx,
  args: Record<string, unknown>,
  roles: Role[]
): Promise<OrgContextExtra> {
  const user = await requireUser(ctx);
  if (!user.organizationId) {
    throw new ConvexError("Access denied: you do not belong to an organization.");
  }

  const argOrgId = args.organizationId;
  if (argOrgId !== undefined && user.organizationId !== argOrgId) {
    throw new ConvexError("Access denied: you do not belong to this organization.");
  }

  if (!roles.includes(user.role)) {
    throw new ConvexError(
      `Permission denied: this action needs one of [${roles.join(", ")}], your role is ${user.role}.`
    );
  }

  const orgId = user.organizationId;
  let permMap: Map<Id<"warehouses">, { canRead: boolean; canWrite: boolean }> | null = null;
  let permittedWarehouseIds: Set<Id<"warehouses">> | null = null;

  if (user.role !== "ADMIN") {
    const userPerms = await ctx.db
      .query("warehousePermissions")
      .withIndex("by_user_warehouse", (q) => q.eq("userId", user._id))
      .collect();
    if (userPerms.length > 0) {
      permMap = new Map();
      permittedWarehouseIds = new Set();
      for (const p of userPerms) {
        permMap.set(p.warehouseId, { canRead: p.canRead, canWrite: p.canWrite });
        if (p.canRead || p.canWrite) {
          permittedWarehouseIds.add(p.warehouseId);
        }
      }
    }
  }

  const canAccessWarehouse = (warehouseId: Id<"warehouses">, mode: "read" | "write"): boolean => {
    if (!permMap) return true;
    const match = permMap.get(warehouseId);
    if (!match) return false;
    return mode === "write" ? match.canWrite : match.canRead;
  };

  const requireWarehouse = (warehouseId: Id<"warehouses">, mode: "read" | "write"): void => {
    if (!canAccessWarehouse(warehouseId, mode)) {
      throw new ConvexError("Warehouse access denied");
    }
  };

  const getOrgDoc = async <T extends TableNames>(
    table: T,
    id: Id<T>,
    label: string
  ): Promise<Doc<T>> => {
    void table;
    const doc = (await ctx.db.get(id)) as Doc<T> | null;
    if (!doc) throw new ConvexError(`${label} not found`);
    const docOrgId = (doc as unknown as { organizationId?: Id<"organizations"> }).organizationId;
    if (docOrgId !== orgId) {
      throw new ConvexError("Access denied: you do not belong to this organization.");
    }
    return doc;
  };

  return {
    user,
    orgId,
    role: user.role,
    permittedWarehouseIds,
    canAccessWarehouse,
    requireWarehouse,
    getOrgDoc,
  };
}

/**
 * Organization-scoped Convex query wrapper.
 * Resolves the authenticated user, their organizationId, role, and warehouse
 * permissions once, rejecting unauthenticated, no-org, cross-org, or
 * unauthorized-role callers before the handler runs.
 */
export function orgQuery<ArgsValidator extends PropertyValidators, Output>(config: {
  args: ArgsValidator;
  roles?: Role[];
  handler: (ctx: OrgQueryCtx, args: ObjectType<ArgsValidator>) => Promise<Output>;
}): RegisteredQuery<"public", ObjectType<ArgsValidator>, Promise<Output>> {
  const allowedRoles = config.roles ?? ALL_ROLES;
  return query({
    args: config.args,
    handler: (async (ctx: QueryCtx, args: ObjectType<ArgsValidator>): Promise<Output> => {
      const extra = await buildOrgContext(ctx, args as Record<string, unknown>, allowedRoles);
      const orgCtx: OrgQueryCtx = Object.assign(Object.create(ctx), extra);
      return await config.handler(orgCtx, args);
    }) as never,
  }) as unknown as RegisteredQuery<"public", ObjectType<ArgsValidator>, Promise<Output>>;
}

/**
 * Organization-scoped Convex mutation wrapper.
 * Resolves the authenticated user, their organizationId, role, and warehouse
 * permissions once, rejecting unauthenticated, no-org, cross-org, or
 * unauthorized-role callers before the handler runs.
 */
export function orgMutation<ArgsValidator extends PropertyValidators, Output>(config: {
  args: ArgsValidator;
  roles?: Role[];
  handler: (ctx: OrgMutationCtx, args: ObjectType<ArgsValidator>) => Promise<Output>;
}): RegisteredMutation<"public", ObjectType<ArgsValidator>, Promise<Output>> {
  const allowedRoles = config.roles ?? ALL_ROLES;
  return mutation({
    args: config.args,
    handler: (async (ctx: MutationCtx, args: ObjectType<ArgsValidator>): Promise<Output> => {
      const extra = await buildOrgContext(ctx, args as Record<string, unknown>, allowedRoles);
      checkArgs(args);
      await enforceKeyedRateLimit(ctx, `writes:${extra.user._id}`, WRITES_PER_HOUR);
      const orgCtx: OrgMutationCtx = Object.assign(Object.create(ctx), extra);
      return await config.handler(orgCtx, args);
    }) as never,
  }) as unknown as RegisteredMutation<"public", ObjectType<ArgsValidator>, Promise<Output>>;
}
