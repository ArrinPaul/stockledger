// Tests for core modules that had none: resources, items, warehouses.
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, seedWorld, linkResource } from "./test.setup";

describe("resources", () => {
  it("adjusts stock both ways, refuses going below zero and a zero adjustment, and writes the ledger", async () => {
    const { t, a } = await seedWorld();
    const id = await insertResource(t, a.orgId, { stockQuantity: 50 });
    await a.as.OPERATOR.mutation(api.resources.adjustStock, { id, delta: 25 });
    await a.as.OPERATOR.mutation(api.resources.adjustStock, { id, delta: -10 });
    expect((await t.run((ctx) => ctx.db.get(id)))?.stockQuantity).toBe(65);
    await expectConvexError(a.as.OPERATOR.mutation(api.resources.adjustStock, { id, delta: -1000 }));
    await expectConvexError(a.as.OPERATOR.mutation(api.resources.adjustStock, { id, delta: 0 }), /non-zero/);
    const moves = await t.run((ctx) => ctx.db.query("stockMovements").collect());
    expect(moves.filter((m) => m.entityId === id).map((m) => m.delta).sort((x, y) => x - y)).toEqual([-10, 25]);
  });

  it("validates input on create and keeps organizations apart", async () => {
    const { t, a, b } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.resources.createResource, { organizationId: a.orgId, name: "x", type: "FERTILIZER", stockQuantity: -1 }));
    await expectConvexError(a.as.MANAGER.mutation(api.resources.createResource, { organizationId: a.orgId, name: "x", type: "FERTILIZER", stockQuantity: 1, unitCost: -2 }), /negative/);
    const id = await insertResource(t, a.orgId);
    await expectConvexError(b.as.ADMIN.mutation(api.resources.adjustStock, { id, delta: 1 }));
  });

  it("a linked resource cannot be deleted until it is unlinked", async () => {
    const { t, a } = await seedWorld();
    const itemId = await insertItem(t, a.orgId);
    const id = await insertResource(t, a.orgId);
    await linkResource(t, itemId, id, 2);
    await expectConvexError(a.as.MANAGER.mutation(api.resources.deleteResource, { id }), /linked to items/);
  });
});

describe("items", () => {
  it("rejects negative quantity and cost, and forbids operators from renaming", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.items.createItem, { organizationId: a.orgId, name: "x", quantity: -1 }), /negative/);
    await expectConvexError(a.as.MANAGER.mutation(api.items.createItem, { organizationId: a.orgId, name: "x", quantity: 1, unitCost: -1 }), /negative/);
    const id = await insertItem(t, a.orgId);
    await expectConvexError(a.as.OPERATOR.mutation(api.items.updateItem, { id, name: "renamed" }), /Permission denied/);
    await a.as.OPERATOR.mutation(api.items.updateItem, { id, status: "STORED" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.status).toBe("STORED");
  });

  it("cannot lower the quantity below what is allocated, and an item with allocations cannot be deleted", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    const id = await insertItem(t, a.orgId, { quantity: 100 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId: id, warehouseId: wh, quantity: 60, organizationId: a.orgId });
    await expectConvexError(a.as.MANAGER.mutation(api.items.updateItem, { id, quantity: 50 }), /already allocated/);
    await a.as.MANAGER.mutation(api.items.updateItem, { id, quantity: 80 });
    await expectConvexError(a.as.MANAGER.mutation(api.items.deleteItem, { id }), /allocations/);
  });
});

describe("warehouses", () => {
  it("validates capacity, and capacity cannot drop below what is used", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.warehouses.createWarehouse, { organizationId: a.orgId, name: "W", location: "L", totalCapacity: 0 }));
    const id = await a.as.MANAGER.mutation(api.warehouses.createWarehouse, { organizationId: a.orgId, name: "W", location: "L", totalCapacity: 100 });
    const itemId = await insertItem(t, a.orgId, { quantity: 40 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: id, quantity: 40, organizationId: a.orgId });
    await expectConvexError(a.as.MANAGER.mutation(api.warehouses.updateWarehouse, { id, totalCapacity: 30 }), /less than used/);
    await expectConvexError(a.as.MANAGER.mutation(api.warehouses.deleteWarehouse, { id }), /allocations/);
  });

  it("an allocation beyond capacity is refused", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 10 });
    const itemId = await insertItem(t, a.orgId, { quantity: 50 });
    await expectConvexError(a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: wh, quantity: 11, organizationId: a.orgId }), /capacity/i);
  });

  it("operators cannot create or delete warehouses", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.OPERATOR.mutation(api.warehouses.createWarehouse, { organizationId: a.orgId, name: "W", location: "L", totalCapacity: 5 }), /Permission denied/);
    const wh = await insertWarehouse(t, a.orgId);
    await expectConvexError(a.as.OPERATOR.mutation(api.warehouses.deleteWarehouse, { id: wh }), /Permission denied/);
  });
});
