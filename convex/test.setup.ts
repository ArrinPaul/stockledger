/// <reference types="vite/client" />
// Shared test helper for convex-test.
//
// The file name has two dots on purpose: the Convex bundler skips any file in
// convex/ whose name contains more than one dot (same rule that skips
// `*.test.ts`), so this helper is never deployed by `npx convex dev`. The glob
// below uses the pattern from the Convex docs and also skips files with more
// than one dot, so test files are never loaded as Convex modules.
import { internal } from "./_generated/api";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { expect } from "vitest";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";

export const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.*.ts", "!./**/*.*.js"]);

export type Role = "ADMIN" | "MANAGER" | "OPERATOR";
export type TestConvex = ReturnType<typeof newTest>;
export type AsUser = ReturnType<TestConvex["withIdentity"]>;

export function newTest() {
  return convexTest(schema, modules);
}

export interface OrgFixture {
  orgId: Id<"organizations">;
  userIds: Record<Role, Id<"users">>;
  as: Record<Role, AsUser>;
}

export interface World {
  t: TestConvex;
  a: OrgFixture;
  b: OrgFixture;
}

const ROLES: Role[] = ["ADMIN", "MANAGER", "OPERATOR"];

async function seedOrg(t: TestConvex, label: string): Promise<OrgFixture> {
  const now = Date.now();
  const orgId = await t.run(async (ctx) =>
    ctx.db.insert("organizations", { name: `Org ${label}`, createdAt: now, updatedAt: now })
  );
  const userIds = {} as Record<Role, Id<"users">>;
  const as = {} as Record<Role, AsUser>;
  for (const role of ROLES) {
    const email = `${role.toLowerCase()}@${label.toLowerCase()}.test`;
    userIds[role] = await t.run(async (ctx) =>
      ctx.db.insert("users", {
        email,
        name: `${label} ${role}`,
        role,
        organizationId: orgId,
        createdAt: now,
        updatedAt: now,
      })
    );
    // The access token subject is the Convex user id (see convex/lib/auth.ts).
    as[role] = t.withIdentity({ subject: userIds[role], email, name: `${label} ${role}` });
  }
  return { orgId, userIds, as };
}

/** Two organizations, each with an ADMIN, a MANAGER and an OPERATOR. */
export async function seedWorld(): Promise<World> {
  const t = newTest();
  const a = await seedOrg(t, "A");
  const b = await seedOrg(t, "B");
  return { t, a, b };
}

export async function insertWarehouse(
  t: TestConvex,
  organizationId: Id<"organizations">,
  opts: { totalCapacity?: number; usedCapacity?: number; name?: string } = {}
): Promise<Id<"warehouses">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("warehouses", {
      name: opts.name ?? "Warehouse",
      location: "Somewhere",
      totalCapacity: opts.totalCapacity ?? 1000,
      usedCapacity: opts.usedCapacity ?? 0,
      organizationId,
      createdAt: now,
      updatedAt: now,
    })
  );
}

export async function insertItem(
  t: TestConvex,
  organizationId: Id<"organizations">,
  opts: { quantity?: number; name?: string } = {}
): Promise<Id<"items">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("items", {
      name: opts.name ?? "Wheat",
      quantity: opts.quantity ?? 500,
      status: "PLANTED",
      organizationId,
      createdAt: now,
      updatedAt: now,
    })
  );
}


export async function insertResource(
  t: TestConvex,
  organizationId: Id<"organizations">,
  opts: { stockQuantity?: number; name?: string; type?: "FERTILIZER" | "PESTICIDE" } = {}
): Promise<Id<"resources">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("resources", {
      name: opts.name ?? "Urea",
      type: opts.type ?? "FERTILIZER",
      stockQuantity: opts.stockQuantity ?? 1000,
      unit: "kg",
      organizationId,
      createdAt: now,
      updatedAt: now,
    })
  );
}

export async function linkResource(
  t: TestConvex,
  itemId: Id<"items">,
  resourceId: Id<"resources">,
  requiredQuantity: number
): Promise<Id<"itemResources">> {
  return await t.run(async (ctx) => {
    const organizationId = (await ctx.db.get(itemId))!.organizationId;
    return await ctx.db.insert("itemResources", { organizationId, itemId, resourceId, requiredQuantity, createdAt: Date.now() });
  });
}

/** Every table that allocation logic can touch, for before/after comparisons. */
export async function snapshot(t: TestConvex) {
  return await t.run(async (ctx) => ({
    users: await ctx.db.query("users").collect(),
    organizations: await ctx.db.query("organizations").collect(),
    warehouses: await ctx.db.query("warehouses").collect(),
    items: await ctx.db.query("items").collect(),
    resources: await ctx.db.query("resources").collect(),
    itemResources: await ctx.db.query("itemResources").collect(),
    allocations: await ctx.db.query("allocations").collect(),
    resourceUsageHistory: await ctx.db.query("resourceUsageHistory").collect(),
    auditLogs: await ctx.db.query("auditLogs").collect(),
    alerts: await ctx.db.query("alerts").collect(),
  }));
}

/** Asserts the promise rejects with a ConvexError (optionally matching a message). */
export async function expectConvexError(promise: Promise<unknown>, message?: RegExp): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  expect(caught, "expected the call to throw").toBeDefined();
  expect(caught).toBeInstanceOf(ConvexError);
  if (message) {
    const data = (caught as ConvexError<string>).data;
    expect(String(data)).toMatch(message);
  }
}

/**
 * Creates a user with a personal organization the same way sign-up does, and returns
 * its id plus an identity-bound caller. Skips password hashing (tests of sign-up itself
 * live in authApi.test.ts).
 */
export async function createPersonalUser(t: TestConvex, email: string, name = "Test User") {
  const userId = await t.mutation(internal.authInternal.createAccount, {
    email,
    name,
    passwordHash: "pbkdf2$sha256$1$AA$AA",
    verified: true,
  });
  if (!userId) throw new Error("createPersonalUser: email already registered");
  const user = await t.run(async (ctx) => ctx.db.get(userId));
  return { userId, organizationId: user!.organizationId!, as: t.withIdentity({ subject: userId, email, name }) };
}
