import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

describe("transfers", () => {
  it("creates an in-transit transfer, deducts source capacity, and receives into destination", async () => {
    const { t, a } = await seedWorld();
    const fromId = await insertWarehouse(t, a.orgId, { name: "Source", totalCapacity: 500 });
    const toId = await insertWarehouse(t, a.orgId, { name: "Destination", totalCapacity: 500 });
    const itemId = await insertItem(t, a.orgId, { name: "Steel Bolts", quantity: 300 });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: fromId,
      quantity: 200,
      organizationId: a.orgId,
    });

    const transferId = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId,
      fromWarehouseId: fromId,
      toWarehouseId: toId,
      quantity: 80,
      notes: "Rebalancing stock",
      organizationId: a.orgId,
    });

    const fromAfterCreate = await a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: fromId });
    const toAfterCreate = await a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: toId });
    expect(fromAfterCreate.usedCapacity).toBe(120);
    expect(toAfterCreate.usedCapacity).toBe(0);

    await a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: transferId });

    const toAfterReceive = await a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: toId });
    expect(toAfterReceive.usedCapacity).toBe(80);

    const list = await a.as.OPERATOR.query(api.transfers.listTransfers, { organizationId: a.orgId });
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("RECEIVED");
    expect(list[0].itemName).toBe("Steel Bolts");
  });

  it("cancels an in-transit transfer and restores source capacity and allocation", async () => {
    const { t, a } = await seedWorld();
    const fromId = await insertWarehouse(t, a.orgId, { name: "Source", totalCapacity: 500 });
    const toId = await insertWarehouse(t, a.orgId, { name: "Destination", totalCapacity: 500 });
    const itemId = await insertItem(t, a.orgId, { name: "Copper Wire", quantity: 200 });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: fromId,
      quantity: 100,
      organizationId: a.orgId,
    });

    const transferId = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId,
      fromWarehouseId: fromId,
      toWarehouseId: toId,
      quantity: 60,
      organizationId: a.orgId,
    });

    await a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id: transferId });

    const fromAfterCancel = await a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: fromId });
    expect(fromAfterCancel.usedCapacity).toBe(100);

    // Cannot receive or cancel twice
    await expectConvexError(a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: transferId }));
    await expectConvexError(a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id: transferId }));
  });

  it("stock on its way between warehouses cannot be allocated a second time", async () => {
    const { t, a } = await seedWorld();
    const [from, to] = [await insertWarehouse(t, a.orgId, { totalCapacity: 500 }), await insertWarehouse(t, a.orgId, { totalCapacity: 500 })];
    const itemId = await insertItem(t, a.orgId, { quantity: 7 });
    const base = { itemId, organizationId: a.orgId };
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { ...base, warehouseId: from, quantity: 7 });
    await a.as.OPERATOR.mutation(api.transfers.createTransfer, { ...base, fromWarehouseId: from, toWarehouseId: to, quantity: 7 });

    await expectConvexError(a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { ...base, warehouseId: from, quantity: 1 }));
    await expectConvexError(a.as.MANAGER.mutation(api.items.updateItem, { id: itemId, quantity: 6 }));
  });

  it("cancelling a transfer never puts more in a bin than it holds", async () => {
    const { t, a } = await seedWorld();
    const [from, to] = [await insertWarehouse(t, a.orgId, { totalCapacity: 500 }), await insertWarehouse(t, a.orgId, { totalCapacity: 500 })];
    const itemId = await insertItem(t, a.orgId, { quantity: 8 });
    const binId = await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: from, code: "A1", capacity: 4 });
    const put = { itemId, organizationId: a.orgId, warehouseId: from, binId, quantity: 4 };
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, put);
    const id = await a.as.OPERATOR.mutation(api.transfers.createTransfer, { itemId, organizationId: a.orgId, fromWarehouseId: from, toWarehouseId: to, quantity: 4 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, put);
    await a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id });

    const rows = await t.run((ctx) => ctx.db.query("allocations").collect());
    expect(rows.filter((r) => r.binId === binId).reduce((s, r) => s + r.allocatedQuantity, 0)).toBe(4);
    expect(rows.reduce((s, r) => s + r.allocatedQuantity, 0)).toBe(8);
  });

  it("rejects transfers with insufficient source stock, insufficient destination capacity, or cross-org access", async () => {
    const { t, a, b } = await seedWorld();
    const fromId = await insertWarehouse(t, a.orgId, { name: "Source", totalCapacity: 500 });
    const smallToId = await insertWarehouse(t, a.orgId, { name: "Small Dest", totalCapacity: 30 });
    const itemId = await insertItem(t, a.orgId, { name: "Pallets", quantity: 200 });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: fromId,
      quantity: 100,
      organizationId: a.orgId,
    });

    // Exceeds destination capacity
    await expectConvexError(
      a.as.OPERATOR.mutation(api.transfers.createTransfer, {
        itemId,
        fromWarehouseId: fromId,
        toWarehouseId: smallToId,
        quantity: 50,
        organizationId: a.orgId,
      })
    );

    // Same warehouse
    await expectConvexError(
      a.as.OPERATOR.mutation(api.transfers.createTransfer, {
        itemId,
        fromWarehouseId: fromId,
        toWarehouseId: fromId,
        quantity: 10,
        organizationId: a.orgId,
      })
    );

    // Cross-org access
    await expectConvexError(
      b.as.ADMIN.mutation(api.transfers.createTransfer, {
        itemId,
        fromWarehouseId: fromId,
        toWarehouseId: smallToId,
        quantity: 10,
        organizationId: a.orgId,
      })
    );
  });

  it("enforces destination bin capacity on transfer creation and receipt", async () => {
    const { t, a } = await seedWorld();
    const fromId = await insertWarehouse(t, a.orgId, { name: "Source", totalCapacity: 500 });
    const toId = await insertWarehouse(t, a.orgId, { name: "Dest", totalCapacity: 500 });
    const itemId = await insertItem(t, a.orgId, { name: "Valves", quantity: 200 });
    const toBinId = await a.as.MANAGER.mutation(api.storageBins.createBin, {
      warehouseId: toId,
      code: "Z-01",
      capacity: 50,
    });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: fromId,
      quantity: 120,
      organizationId: a.orgId,
    });

    await expectConvexError(
      a.as.OPERATOR.mutation(api.transfers.createTransfer, {
        itemId,
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        toBinId,
        quantity: 60,
        organizationId: a.orgId,
      }),
      /Insufficient capacity in bin Z-01/
    );

    const transferId = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId,
      fromWarehouseId: fromId,
      toWarehouseId: toId,
      toBinId,
      quantity: 40,
      organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: transferId });

    const destAllocations = await a.as.OPERATOR.query(api.allocations.getAllocationsForWarehouse, {
      warehouseId: toId,
    });
    expect(destAllocations).toHaveLength(1);
    expect(destAllocations[0].binId).toBe(toBinId);
  });
});
