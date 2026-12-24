import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, linkResource, seedWorld } from "./test.setup";

async function world() {
  const w = await seedWorld();
  await w.t.run((ctx) => ctx.db.patch(w.a.orgId, { enabledModules: undefined }));
  return { ...w, m: w.a.as.MANAGER, org: { organizationId: w.a.orgId } };
}

describe("editing", () => {
  it("null clears a field, a field left out stays, and stock changed in the form is in the history", async () => {
    const { t, m, a, org } = await world();
    const itemId = await m.mutation(api.items.createItem, { ...org, name: "Bolt", quantity: 5, status: "STORED", sku: "B-1", unitCost: 12 });
    await m.mutation(api.items.updateItem, { id: itemId, name: "Bolt M8", sku: null });
    const item = await m.query(api.items.getItem, { id: itemId });
    expect(item).toMatchObject({ name: "Bolt M8", quantity: 5, unitCost: 12 });
    expect(item.sku).toBeUndefined();

    const resourceId = await insertResource(t, a.orgId, { stockQuantity: 10 });
    await m.mutation(api.resources.updateResource, { id: resourceId, stockQuantity: 500, minStockThreshold: 4 });
    await m.mutation(api.resources.updateResource, { id: resourceId, minStockThreshold: null });
    const [row, moves] = await t.run(async (ctx) => [await ctx.db.get(resourceId), await ctx.db.query("stockMovements").collect()] as const);
    expect(row?.minStockThreshold).toBeUndefined();
    expect(moves.filter((x) => x.entityId === resourceId).map((x) => [x.delta, x.balanceAfter])).toEqual([[490, 500]]);
  });

  it("refuses absurd amounts", async () => {
    const { m, org } = await world();
    await expectConvexError(m.mutation(api.warehouses.createWarehouse, { ...org, name: "W", location: "L", totalCapacity: 1e308 }), /too large/);
    await expectConvexError(m.mutation(api.items.createItem, { ...org, name: "I", quantity: 1e308, status: "STORED" }), /too large/);
  });
});

describe("purchase orders", () => {
  it("finishes a decimal order received in parts, and the price paid becomes the supply's cost", async () => {
    const { t, a, m, org } = await world();
    const resourceId = await insertResource(t, a.orgId, { stockQuantity: 10 });
    const id = await m.mutation(api.purchaseOrders.createPurchaseOrder, { ...org, resourceId, quantity: 0.3, unitCost: 15 });
    await m.mutation(api.purchaseOrders.receivePurchaseOrder, { id, quantity: 0.1 });
    await m.mutation(api.purchaseOrders.receivePurchaseOrder, { id, quantity: 0.2 });
    const [po, res] = await t.run(async (ctx) => [await ctx.db.get(id), await ctx.db.get(resourceId)] as const);
    expect(po?.status).toBe("RECEIVED");
    expect(res).toMatchObject({ stockQuantity: 10.3, unitCost: 15 });
  });
});

describe("sales orders", () => {
  async function shelf() {
    const w = await world();
    const warehouseId = await insertWarehouse(w.t, w.a.orgId, { totalCapacity: 500 });
    const itemId = await insertItem(w.t, w.a.orgId, { quantity: 20 });
    const [x, y] = [await w.m.mutation(api.storageBins.createBin, { warehouseId, code: "X" }), await w.m.mutation(api.storageBins.createBin, { warehouseId, code: "Y" })];
    for (const binId of [x, y]) await w.m.mutation(api.allocations.allocateItemToWarehouse, { ...w.org, itemId, warehouseId, binId, quantity: 10 });
    const order = (orderNumber: string, quantity: number, binId?: typeof x) =>
      w.m.mutation(api.salesOrders.createSalesOrder, { ...w.org, orderNumber, customerName: "Buyer", lines: [{ itemId, warehouseId, quantity, binId }] });
    const inBin = async (binId: typeof x) =>
      (await w.t.run((ctx) => ctx.db.query("allocations").collect())).filter((r) => r.binId === binId).reduce((s, r) => s + r.allocatedQuantity, 0);
    return { ...w, itemId, warehouseId, x, y, order, inBin };
  }

  it("ships from the bin the line names, and refuses a bin that holds too little", async () => {
    const w = await shelf();
    const id = await w.order("A", 4, w.y);
    await w.m.mutation(api.salesOrders.reserveSalesOrder, { id });
    await w.m.mutation(api.salesOrders.shipSalesOrder, { id });
    expect([await w.inBin(w.x), await w.inBin(w.y)]).toEqual([10, 6]);
    await expectConvexError(w.m.mutation(api.salesOrders.reserveSalesOrder, { id: await w.order("B", 7, w.y) }), /holds only 6/);
  });

  it("stock promised to an open order cannot be taken out or moved away", async () => {
    const w = await shelf();
    const id = await w.order("A", 15);
    await w.m.mutation(api.salesOrders.reserveSalesOrder, { id });
    const [first] = await w.t.run((ctx) => ctx.db.query("allocations").collect());
    const elsewhere = await insertWarehouse(w.t, w.a.orgId, { totalCapacity: 500 });
    await expectConvexError(w.m.mutation(api.allocations.deallocate, { id: first._id }), /reserved for open sales orders/);
    await expectConvexError(
      w.m.mutation(api.transfers.createTransfer, { ...w.org, itemId: w.itemId, fromWarehouseId: w.warehouseId, toWarehouseId: elsewhere, quantity: 6 }),
      /reserved for open sales orders/
    );
    await w.m.mutation(api.salesOrders.cancelSalesOrder, { id });
    await w.m.mutation(api.allocations.deallocate, { id: first._id });
  });
});

describe("work orders", () => {
  it.each([["more", 5, 10], ["less", 1, 2], ["exactly", 2, 4]])("takes parts for what was really made (%s than planned)", async (_n, produced, used) => {
    for (const start of [true, false]) {
      const { t, a, m, org } = await world();
      const outputItemId = await insertItem(t, a.orgId, { quantity: 0 });
      const resourceId = await insertResource(t, a.orgId, { stockQuantity: 100 });
      await linkResource(t, outputItemId, resourceId, 2);
      const id = await m.mutation(api.workOrders.createWorkOrder, { ...org, orderNumber: "WO-1", outputItemId, targetQuantity: 2 });
      if (start) await m.mutation(api.workOrders.startWorkOrder, { id });
      await m.mutation(api.workOrders.completeWorkOrder, { id, producedQuantity: produced });
      const [item, res] = await t.run(async (ctx) => [await ctx.db.get(outputItemId), await ctx.db.get(resourceId)] as const);
      expect([item?.quantity, res?.stockQuantity]).toEqual([produced, 100 - used]);
    }
  });
});

describe("deleting", () => {
  it("is refused while something still points there, and tidies what it may remove", async () => {
    const { t, a, m, org } = await world();
    const warehouseId = await insertWarehouse(t, a.orgId, {});
    const itemId = await insertItem(t, a.orgId, { quantity: 5 });
    const binId = await m.mutation(api.storageBins.createBin, { warehouseId, code: "A" });
    const lotId = await m.mutation(api.lots.createLot, { ...org, itemId, lotNumber: "L", quantity: 1, warehouseId, binId });
    await expectConvexError(m.mutation(api.items.deleteItem, { id: itemId }), /has lots/);

    const wo = await m.mutation(api.workOrders.createWorkOrder, { ...org, orderNumber: "WO-1", outputItemId: itemId, targetQuantity: 1, warehouseId });
    await expectConvexError(m.mutation(api.warehouses.deleteWarehouse, { id: warehouseId }), /work order/);
    await m.mutation(api.workOrders.cancelWorkOrder, { id: wo });
    await m.mutation(api.warehouses.deleteWarehouse, { id: warehouseId });
    const [bins, lot] = await t.run(async (ctx) => [await ctx.db.query("storageBins").collect(), await ctx.db.get(lotId)] as const);
    expect(bins).toHaveLength(0);
    expect(lot?.warehouseId ?? lot?.binId).toBeUndefined();
  });
});
