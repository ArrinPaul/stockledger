import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { TERMS_VERSION } from "./lib/legal";
import { createPersonalUser, expectConvexError, insertWarehouse, seedWorld, snapshot } from "./test.setup";

describe("users.updateUserRole", () => {
  it("rejects the sole admin demoting themself", async () => {
    const { t, a } = await seedWorld();
    const before = await snapshot(t);
    await expectConvexError(
      a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.ADMIN, role: "MANAGER" }),
      /only admin/
    );
    expect(await snapshot(t)).toEqual(before);
  });

  it("allows an admin to demote themself when another admin exists", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.MANAGER, role: "ADMIN" });
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.ADMIN, role: "OPERATOR" });
    const me = await t.run(async (ctx) => ctx.db.get(a.userIds.ADMIN));
    expect(me?.role).toBe("OPERATOR");
  });

  it("lets an admin change another member's role and writes an audit log", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.OPERATOR, role: "MANAGER" });
    const op = await t.run(async (ctx) => ctx.db.get(a.userIds.OPERATOR));
    expect(op?.role).toBe("MANAGER");
    const logs = await t.run(async (ctx) => ctx.db.query("auditLogs").collect());
    expect(logs.some((l) => l.action === "UPDATE_USER_ROLE")).toBe(true);
  });

  it("rejects non-admins", async () => {
    const { a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.users.updateUserRole, { userId: a.userIds.OPERATOR, role: "ADMIN" }), /Permission denied/);
    await expectConvexError(a.as.OPERATOR.mutation(api.users.updateUserRole, { userId: a.userIds.OPERATOR, role: "ADMIN" }), /Permission denied/);
  });

  it("rejects an admin of another organization", async () => {
    const { t, a, b } = await seedWorld();
    const before = await snapshot(t);
    await expectConvexError(b.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.ADMIN, role: "OPERATOR" }));
    expect(await snapshot(t)).toEqual(before);
  });
});

describe("users.deleteUser", () => {
  it("rejects self-removal", async () => {
    const { t, a } = await seedWorld();
    const before = await snapshot(t);
    await expectConvexError(a.as.ADMIN.mutation(api.users.deleteUser, { userId: a.userIds.ADMIN }), /cannot delete your own/);
    expect(await snapshot(t)).toEqual(before);
  });

  it("finding 18: removing a member ends their access but keeps their account, with their own new workspace", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("authSessions", { userId: a.userIds.OPERATOR, refreshTokenHash: "r1", createdAt: now, expiresAt: now + 1e9 });
      await ctx.db.insert("warehousePermissions", { organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: wh, canRead: true, canWrite: true, createdAt: now, updatedAt: now });
    });
    await a.as.ADMIN.mutation(api.users.deleteUser, { userId: a.userIds.OPERATOR });
    await t.run(async (ctx) => {
      const u = await ctx.db.get(a.userIds.OPERATOR);
      expect(u).not.toBeNull();
      expect(u!.organizationId).not.toBe(a.orgId);
      expect(u!.role).toBe("ADMIN"); // admin of their own new workspace only
      expect((await ctx.db.query("authSessions").collect()).every((s) => s.revokedAt)).toBe(true);
      expect(await ctx.db.query("warehousePermissions").collect()).toHaveLength(0);
    });
    // and they can no longer read the old organization
    const asRemoved = t.withIdentity({ subject: a.userIds.OPERATOR, signedAt: Date.now() });
    await expectConvexError(asRemoved.query(api.warehouses.listWarehouses, { organizationId: a.orgId }), /Permission denied|not a member|access/i);
  });

  it("rejects non-admins and admins of other organizations", async () => {
    const { t, a, b } = await seedWorld();
    const before = await snapshot(t);
    await expectConvexError(a.as.MANAGER.mutation(api.users.deleteUser, { userId: a.userIds.OPERATOR }), /Permission denied/);
    await expectConvexError(b.as.ADMIN.mutation(api.users.deleteUser, { userId: a.userIds.OPERATOR }));
    expect(await snapshot(t)).toEqual(before);
  });
});

describe("users removed endpoints", () => {
  it("no longer exposes createUser / updateUserOrganization / addMemberByEmail", () => {
    const names = Object.keys(api.users);
    expect(names).not.toContain("createUser");
    expect(names).not.toContain("updateUserOrganization");
    expect(names).not.toContain("addMemberByEmail");
  });

  it("removing or demoting an admin ends their API keys and webhooks, and nobody else's", async () => {
    const { t, a } = await seedWorld();
    await t.run((ctx) => ctx.db.patch(a.userIds.MANAGER, { role: "ADMIN" }));
    const make = async (who: "ADMIN" | "MANAGER") => ({
      key: await a.as[who].mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: who, scopes: ["*"] }),
      hook: await a.as[who].mutation(api.integrations.createWebhook, { organizationId: a.orgId, url: "https://hooks.example/x", events: ["*"] }),
    });
    const mine = await make("ADMIN");
    const theirs = await make("MANAGER");
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.MANAGER, role: "MANAGER" });

    expect(await t.query(internal.integrations.verifyApiKey, { rawKey: theirs.key.rawKey })).toBeNull();
    expect(await t.query(internal.integrations.verifyApiKey, { rawKey: mine.key.rawKey })).not.toBeNull();
    expect((await t.run((ctx) => ctx.db.get(theirs.hook.id)))?.enabled).toBe(false);
    expect((await t.run((ctx) => ctx.db.get(mine.hook.id)))?.enabled).toBe(true);

    await t.run((ctx) => ctx.db.patch(a.userIds.MANAGER, { role: "ADMIN" }));
    const again = await make("MANAGER");
    await a.as.ADMIN.mutation(api.users.deleteUser, { userId: a.userIds.MANAGER });
    expect(await t.query(internal.integrations.verifyApiKey, { rawKey: again.key.rawKey })).toBeNull();
  });

  it("records which policies a person accepted, and refuses an old version", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.OPERATOR.mutation(api.auth.acceptPolicies, { version: "2000-01-01" }), /policies have changed/);
    await expectConvexError(t.mutation(api.auth.acceptPolicies, { version: TERMS_VERSION }), /Not authenticated/);
    await a.as.OPERATOR.mutation(api.auth.acceptPolicies, { version: TERMS_VERSION });
    const me = await a.as.OPERATOR.query(api.auth.getCurrentUser, {});
    expect(me).toMatchObject({ policiesAcceptedVersion: TERMS_VERSION, policiesAcceptedAt: expect.any(Number) });
  });
});
