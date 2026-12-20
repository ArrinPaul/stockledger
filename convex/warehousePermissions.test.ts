import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertWarehouse, seedWorld } from "./test.setup";

describe("per-warehouse permissions & custom roles", () => {
  it("restricts operator writes to assigned warehouses while leaving ADMIN unrestricted", async () => {
    const { a, t } = await seedWorld();
    const whA = await insertWarehouse(t, a.orgId, { name: "WH-A", totalCapacity: 500 });
    const whB = await insertWarehouse(t, a.orgId, { name: "WH-B", totalCapacity: 500 });
    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Pallets",
      quantity: 200,
    });

    // Restrict OPERATOR to whA only
    await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, {
      organizationId: a.orgId,
      userId: a.userIds.OPERATOR,
      warehouseId: whA,
      canRead: true,
      canWrite: true,
    });

    // Allowed on whA
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whA,
      quantity: 20,
      organizationId: a.orgId,
    });

    // Blocked on whB
    await expectConvexError(
      a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
        itemId,
        warehouseId: whB,
        quantity: 20,
        organizationId: a.orgId,
      }),
      /Warehouse access denied/
    );

    // ADMIN still has access to whB
    await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whB,
      quantity: 20,
      organizationId: a.orgId,
    });

    // Removing restriction restores org-wide access
    await a.as.ADMIN.mutation(api.permissions.removeWarehousePermission, {
      organizationId: a.orgId,
      userId: a.userIds.OPERATOR,
      warehouseId: whA,
    });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whB,
      quantity: 10,
      organizationId: a.orgId,
    });
  });

  it("creates, assigns, and deletes custom roles (Admin only)", async () => {
    const { a } = await seedWorld();

    await expectConvexError(
      a.as.MANAGER.mutation(api.permissions.createCustomRole, {
        organizationId: a.orgId,
        name: "QA Lead",
        permissions: ["lot:qa_hold", "cycle_count:approve"],
      }),
      /Permission denied/
    );

    const roleId = await a.as.ADMIN.mutation(api.permissions.createCustomRole, {
      organizationId: a.orgId,
      name: "QA Lead",
      permissions: ["lot:qa_hold", "cycle_count:approve"],
    });
    await a.as.ADMIN.mutation(api.permissions.assignCustomRoleToUser, {
      userId: a.userIds.OPERATOR,
      customRoleId: roleId,
    });

    const roles = await a.as.OPERATOR.query(api.permissions.listCustomRoles, {
      organizationId: a.orgId,
    });
    expect(roles).toHaveLength(1);
    expect(roles[0].permissions).toEqual(["lot:qa_hold", "cycle_count:approve"]);

    await a.as.ADMIN.mutation(api.permissions.deleteCustomRole, { id: roleId });
  });

  it("an admin of another organization cannot remove this organization's restriction", async () => {
    const { t, a, b } = await seedWorld();
    const whB = await insertWarehouse(t, b.orgId, { name: "B-1", totalCapacity: 100 });
    await b.as.ADMIN.mutation(api.permissions.setWarehousePermission, {
      organizationId: b.orgId,
      userId: b.userIds.OPERATOR,
      warehouseId: whB,
      canRead: true,
      canWrite: false,
    });

    // Org A's admin knows (or guessed) B's user id and warehouse id.
    await a.as.ADMIN.mutation(api.permissions.removeWarehousePermission, {
      organizationId: a.orgId,
      userId: b.userIds.OPERATOR,
      warehouseId: whB,
    });

    const rows = await t.run(async (ctx) => ctx.db.query("warehousePermissions").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].organizationId).toBe(b.orgId);
  });

  it("logs every permission change: grant, change and removal", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { name: "WH", totalCapacity: 100 });
    const args = { organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: wh };
    await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, { ...args, canRead: true, canWrite: false });
    await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, { ...args, canRead: true, canWrite: true });
    await a.as.ADMIN.mutation(api.permissions.removeWarehousePermission, args);
    const actions = await t.run(async (ctx) => (await ctx.db.query("auditLogs").collect()).map((l) => l.action));
    expect(actions.filter((x) => x === "SET_WAREHOUSE_PERMISSION")).toHaveLength(2);
    expect(actions.filter((x) => x === "REMOVE_WAREHOUSE_PERMISSION")).toHaveLength(1);
  });

  it("deleting a custom role takes it off the people who had it", async () => {
    const { t, a } = await seedWorld();
    const roleId = await a.as.ADMIN.mutation(api.permissions.createCustomRole, {
      organizationId: a.orgId,
      name: "Floor lead",
      permissions: [],
    });
    await a.as.ADMIN.mutation(api.permissions.assignCustomRoleToUser, { userId: a.userIds.OPERATOR, customRoleId: roleId });
    await a.as.ADMIN.mutation(api.permissions.deleteCustomRole, { id: roleId });
    const user = await t.run(async (ctx) => ctx.db.get(a.userIds.OPERATOR));
    expect(user?.customRoleId).toBeUndefined();
  });
});
