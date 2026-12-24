import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, insertWarehouse, seedWorld } from "./test.setup";

describe("team and warehouse access", () => {
  it("the last limit is only removed on purpose, and deleting its warehouse does not open the others", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const userId = a.userIds.OPERATOR;
    const [one, two] = [await insertWarehouse(t, a.orgId, { name: "One" }), await insertWarehouse(t, a.orgId, { name: "Two" })];
    const admin = a.as.ADMIN;
    const limit = (warehouseId: typeof one) => admin.mutation(api.permissions.setWarehousePermission, { ...org, userId, warehouseId, canRead: true, canWrite: true });
    const seen = async () => (await a.as.OPERATOR.query(api.warehouses.listWarehouses, org)).map((w) => w.name).sort();
    await limit(one);
    await expectConvexError(admin.mutation(api.permissions.removeWarehousePermission, { ...org, userId, warehouseId: one }), /every warehouse/);
    expect(await seen()).toEqual(["One"]);
    await limit(two);
    await admin.mutation(api.warehouses.deleteWarehouse, { id: two });
    await admin.mutation(api.warehouses.deleteWarehouse, { id: one });
    const rest = await admin.query(api.permissions.listWarehousePermissions, org);
    expect(rest.map((p) => p.warehouseId)).toEqual([one]);
    await insertWarehouse(t, a.orgId, { name: "Three" });
    expect(await seen()).toEqual([]);
    await admin.mutation(api.permissions.removeWarehousePermission, { ...org, userId, warehouseId: one, openAll: true });
    expect(await seen()).toEqual(["Three"]);
    await expectConvexError(admin.mutation(api.permissions.setWarehousePermission, { ...org, userId: a.userIds.ADMIN, warehouseId: one, canRead: true, canWrite: true }), /not found|Admins/);
  });

  it("invitations end with the admin who sent them", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.MANAGER, role: "ADMIN" });
    const id = await t.run((ctx) => ctx.db.insert("orgInvites", { organizationId: a.orgId, email: "x@y.test", role: "ADMIN", tokenHash: "h", invitedBy: a.userIds.MANAGER, createdAt: Date.now(), expiresAt: Date.now() + 1e6 }));
    await a.as.ADMIN.mutation(api.users.updateUserRole, { userId: a.userIds.MANAGER, role: "OPERATOR" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.revokedAt).toBeTypeOf("number");
  });

  it("an access token from before signing out everywhere no longer works", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const as = (signedAt: number) => t.withIdentity({ subject: a.userIds.OPERATOR, signedAt });
    const before = as(Date.now() - 60_000);
    await before.query(api.items.listItems, org);
    await t.mutation(internal.authInternal.revokeAllSessions, { userId: a.userIds.OPERATOR });
    await expectConvexError(before.query(api.items.listItems, org), /sign in again/);
    await as(Date.now()).query(api.items.listItems, org);
  });
});
