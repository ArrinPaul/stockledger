// Deleting something that other records still point at must be refused, not leave dangling references.
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, seedWorld } from "./test.setup";

describe("delete guards", () => {
  it("asking first deletes nothing and gives the same answer", async () => {
    const { t, a } = await seedWorld();
    const free = await insertItem(t, a.orgId, { name: "Free" });
    const wh = await insertWarehouse(t, a.orgId);
    const res = await insertResource(t, a.orgId);
    const ask = { checkOnly: true };
    await a.as.MANAGER.mutation(api.items.deleteItem, { id: free, ...ask });
    await a.as.MANAGER.mutation(api.warehouses.deleteWarehouse, { id: wh, ...ask });
    await a.as.MANAGER.mutation(api.resources.deleteResource, { id: res, ...ask });
    expect(await t.run(async (ctx) => [await ctx.db.get(free), await ctx.db.get(wh), await ctx.db.get(res)].every(Boolean))).toBe(true);
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId: free, warehouseId: wh, quantity: 1, organizationId: a.orgId });
    await expectConvexError(a.as.MANAGER.mutation(api.items.deleteItem, { id: free, ...ask }), /still has allocations/);
  });

  it("a bin that holds stock cannot be deleted; an empty one can", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    const bin = await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: wh, code: "A-1", capacity: 100 });
    const empty = await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: wh, code: "A-2", capacity: 100 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: wh, binId: bin, quantity: 10, organizationId: a.orgId });
    await expectConvexError(a.as.MANAGER.mutation(api.storageBins.deleteBin, { id: bin }), /still|holds|allocation/i);
    await a.as.MANAGER.mutation(api.storageBins.deleteBin, { id: empty });
    expect(await t.run((ctx) => ctx.db.get(empty))).toBeNull();
  });

  it("a warehouse with a transfer on the way cannot be deleted", async () => {
    const { t, a } = await seedWorld();
    const from = await insertWarehouse(t, a.orgId, { name: "From" });
    const to = await insertWarehouse(t, a.orgId, { name: "To" });
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: from, quantity: 10, organizationId: a.orgId });
    await a.as.OPERATOR.mutation(api.transfers.createTransfer, { itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 10, organizationId: a.orgId });
    await expectConvexError(a.as.MANAGER.mutation(api.warehouses.deleteWarehouse, { id: to }), /transfer/i);
  });

  it("an item on an open sales order or transfer cannot be deleted", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "A", lines: [{ itemId, warehouseId: wh, quantity: 1 }],
    });
    await expectConvexError(a.as.MANAGER.mutation(api.items.deleteItem, { id: itemId }), /order|used/i);
  });

  it("a resource on an open purchase order cannot be deleted", async () => {
    const { t, a } = await seedWorld();
    const resourceId = await insertResource(t, a.orgId);
    await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, { organizationId: a.orgId, resourceId, quantity: 5 });
    await expectConvexError(a.as.MANAGER.mutation(api.resources.deleteResource, { id: resourceId }), /purchase|order/i);
  });
});
