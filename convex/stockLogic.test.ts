// Regression tests for the stock-logic findings in docs/AUDIT-REPORT.md (3, 4, 6, 7, 15, 16).
// Each test describes the wrong behaviour that used to happen.

import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  expectConvexError,
  insertItem,
  insertResource,
  insertWarehouse,
  linkResource,
  seedWorld,
  type TestConvex,
} from "./test.setup";

async function insertLot(
  t: TestConvex,
  orgId: Id<"organizations">,
  itemId: Id<"items">,
  lotNumber: string,
  opts: { status?: "ACTIVE" | "QA_HOLD" | "RECALLED" | "EXPIRED"; expiresAt?: number } = {}
) {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("lots", {
      organizationId: orgId,
      itemId,
      lotNumber,
      quantity: 1000,
      status: opts.status ?? "ACTIVE",
      expiresAt: opts.expiresAt,
      createdAt: now,
      updatedAt: now,
    })
  );
}

const DAY = 24 * 60 * 60 * 1000;

describe("finding 3: supplies come back in proportion to what is still allocated", () => {
  it("transfer 60 of 100, then deallocate the remaining 40: only 40 units of supplies return", async () => {
    const { t, a } = await seedWorld();
    const from = await insertWarehouse(t, a.orgId, { name: "From", totalCapacity: 1000 });
    const to = await insertWarehouse(t, a.orgId, { name: "To", totalCapacity: 1000 });
    const itemId = await insertItem(t, a.orgId, { name: "Widget", quantity: 100 });
    const resId = await insertResource(t, a.orgId, { name: "Steel", stockQuantity: 1000 });
    await linkResource(t, itemId, resId, 1);
    const allocId = await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: from, quantity: 100, organizationId: a.orgId,
    });
    expect((await t.run((ctx) => ctx.db.get(resId)))?.stockQuantity).toBe(900);

    await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 60, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.allocations.deallocate, { id: allocId });

    expect((await t.run((ctx) => ctx.db.get(resId)))?.stockQuantity).toBe(940);
  });

  it("ship 60 of 100, then deallocate the remaining 40: only 40 units of supplies return", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 1000 });
    const itemId = await insertItem(t, a.orgId, { name: "Widget", quantity: 100 });
    const resId = await insertResource(t, a.orgId, { name: "Steel", stockQuantity: 1000 });
    await linkResource(t, itemId, resId, 1);
    const allocId = await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: wh, quantity: 100, organizationId: a.orgId,
    });
    const so = await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "Acme",
      lines: [{ itemId, warehouseId: wh, quantity: 60 }],
    });
    await a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: so });
    await a.as.MANAGER.mutation(api.salesOrders.shipSalesOrder, { id: so });
    await a.as.OPERATOR.mutation(api.allocations.deallocate, { id: allocId });

    expect((await t.run((ctx) => ctx.db.get(resId)))?.stockQuantity).toBe(940);
  });
});

describe("finding 7: a transfer keeps lot, batch and expiry", () => {
  it("received stock keeps its lot; a cancelled transfer returns it to the source with the lot", async () => {
    const { t, a } = await seedWorld();
    const from = await insertWarehouse(t, a.orgId, { name: "From" });
    const to = await insertWarehouse(t, a.orgId, { name: "To" });
    const itemId = await insertItem(t, a.orgId, { quantity: 100 });
    const lotId = await insertLot(t, a.orgId, itemId, "L-1");
    const expiresAt = Date.now() + 90 * DAY;
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, lotId, warehouseId: from, quantity: 100, expiresAt, organizationId: a.orgId,
    });

    const t1 = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 60, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: t1 });
    const atDest = await t.run((ctx) => ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", to)).collect());
    expect(atDest).toHaveLength(1);
    expect(atDest[0].lotId).toBe(lotId);
    expect(atDest[0].batchNumber).toBe("L-1");
    expect(atDest[0].expiresAt).toBe(expiresAt);

    const t2 = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 40, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id: t2 });
    const atSource = await t.run((ctx) => ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", from)).collect());
    expect(atSource).toHaveLength(1);
    expect(atSource[0].allocatedQuantity).toBe(40);
    expect(atSource[0].lotId).toBe(lotId);
    expect(atSource[0].expiresAt).toBe(expiresAt);
  });

  it("stock received without a chosen bin does not inherit a bin of the source warehouse", async () => {
    const { t, a } = await seedWorld();
    const from = await insertWarehouse(t, a.orgId, { name: "From" });
    const to = await insertWarehouse(t, a.orgId, { name: "To" });
    const itemId = await insertItem(t, a.orgId, { quantity: 100 });
    const binId = await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: from, code: "A-01", capacity: 500 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: from, binId, quantity: 100, organizationId: a.orgId,
    });
    const tr = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 60, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: tr });
    const atDest = await t.run((ctx) => ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", to)).collect());
    expect(atDest).toHaveLength(1);
    expect(atDest[0].binId).toBeUndefined();
    // and a cancelled transfer goes back into its original bin
    const tr2 = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 40, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id: tr2 });
    const atSource = await t.run((ctx) => ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", from)).collect());
    expect(atSource.reduce((s, x) => s + x.allocatedQuantity, 0)).toBe(40);
    expect(atSource.every((x) => x.binId === binId)).toBe(true);
  });

  it("a transfer that spans two lots is received as two allocations", async () => {
    const { t, a } = await seedWorld();
    const from = await insertWarehouse(t, a.orgId, { name: "From" });
    const to = await insertWarehouse(t, a.orgId, { name: "To" });
    const itemId = await insertItem(t, a.orgId, { quantity: 100 });
    const l1 = await insertLot(t, a.orgId, itemId, "L-1");
    const l2 = await insertLot(t, a.orgId, itemId, "L-2");
    for (const [lotId, q] of [[l1, 30], [l2, 70]] as const) {
      await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
        itemId, lotId, warehouseId: from, quantity: q, organizationId: a.orgId,
      });
    }
    const tr = await a.as.OPERATOR.mutation(api.transfers.createTransfer, {
      itemId, fromWarehouseId: from, toWarehouseId: to, quantity: 50, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.transfers.receiveTransfer, { id: tr });
    const atDest = await t.run((ctx) => ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", to)).collect());
    const byLot = Object.fromEntries(atDest.map((x) => [x.lotId, x.allocatedQuantity]));
    expect(byLot).toEqual({ [l1]: 30, [l2]: 20 });
  });
});

describe("finding 6: shipping never takes expired, recalled or on-hold stock", () => {
  async function setup() {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 1000 });
    const itemId = await insertItem(t, a.orgId, { quantity: 100 });
    return { t, a, wh, itemId };
  }

  it("skips a recalled lot even though it expires first", async () => {
    const { t, a, wh, itemId } = await setup();
    const bad = await insertLot(t, a.orgId, itemId, "BAD", { expiresAt: Date.now() + 5 * DAY });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, lotId: bad, warehouseId: wh, quantity: 50, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: wh, quantity: 50, organizationId: a.orgId,
    });
    await t.run((ctx) => ctx.db.patch(bad, { status: "RECALLED" }));

    const so = await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "Acme",
      lines: [{ itemId, warehouseId: wh, quantity: 50 }],
    });
    await a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: so });
    await a.as.MANAGER.mutation(api.salesOrders.shipSalesOrder, { id: so });

    const left = await t.run((ctx) => ctx.db.query("allocations").collect());
    expect(left).toHaveLength(1);
    expect(left[0].lotId).toBe(bad); // the recalled lot is untouched
    expect(left[0].allocatedQuantity).toBe(50);
  });

  it("cannot reserve more than the shippable stock (recalled and past-expiry stock does not count)", async () => {
    const { t, a, wh, itemId } = await setup();
    const held = await insertLot(t, a.orgId, itemId, "HOLD");
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, lotId: held, warehouseId: wh, quantity: 40, organizationId: a.orgId,
    });
    await t.run((ctx) => ctx.db.patch(held, { status: "QA_HOLD" }));
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: wh, quantity: 30, expiresAt: Date.now() - DAY, organizationId: a.orgId,
    });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: wh, quantity: 20, organizationId: a.orgId,
    });

    const so = await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "Acme",
      lines: [{ itemId, warehouseId: wh, quantity: 21 }],
    });
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: so }), /Available: 20/);
  });

  it("refuses a line that names a recalled lot", async () => {
    const { t, a, wh, itemId } = await setup();
    const lot = await insertLot(t, a.orgId, itemId, "L-1");
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, lotId: lot, warehouseId: wh, quantity: 50, organizationId: a.orgId,
    });
    await t.run((ctx) => ctx.db.patch(lot, { status: "RECALLED" }));
    const so = await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "Acme",
      lines: [{ itemId, warehouseId: wh, quantity: 10, lotId: lot }],
    });
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: so }));
  });
});

describe("finding 4: approving a cycle count keeps item totals and allocations equal", () => {
  async function counted(countedQuantity: number) {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 1000 });
    const itemId = await insertItem(t, a.orgId, { quantity: 100 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId, warehouseId: wh, quantity: 100, organizationId: a.orgId,
    });
    const cc = await a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, {
      organizationId: a.orgId, warehouseId: wh, targets: [{ entityType: "item", entityId: itemId }],
    });
    const lines = await t.run((ctx) => ctx.db.query("cycleCountLines").collect());
    await a.as.MANAGER.mutation(api.cycleCounts.submitCycleCount, {
      id: cc, counts: lines.map((l) => ({ lineId: l._id, countedQuantity })),
    });
    return { t, a, wh, itemId, cc };
  }
  const state = (t: TestConvex, itemId: Id<"items">, wh: Id<"warehouses">) =>
    t.run(async (ctx) => ({
      quantity: (await ctx.db.get(itemId))!.quantity,
      allocated: (await ctx.db.query("allocations").collect()).reduce((s, x) => s + x.allocatedQuantity, 0),
      used: (await ctx.db.get(wh))!.usedCapacity,
    }));

  it("a shortage (counted 90 of 100) removes 10 from the allocations too", async () => {
    const { t, a, wh, itemId, cc } = await counted(90);
    await a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id: cc });
    expect(await state(t, itemId, wh)).toEqual({ quantity: 90, allocated: 90, used: 90 });
  });

  it("a surplus (counted 110 of 100) adds 10 to the allocations too", async () => {
    const { t, a, wh, itemId, cc } = await counted(110);
    await a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id: cc });
    expect(await state(t, itemId, wh)).toEqual({ quantity: 110, allocated: 110, used: 110 });
  });

  it("a second count right after shows no difference", async () => {
    const { t, a, wh, itemId, cc } = await counted(90);
    await a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id: cc });
    const cc2 = await a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, {
      organizationId: a.orgId, warehouseId: wh, targets: [{ entityType: "item", entityId: itemId }],
    });
    const line = (await t.run((ctx) => ctx.db.query("cycleCountLines").collect())).find((l) => l.cycleCountId === cc2)!;
    expect(line.expectedQuantity).toBe(90);
  });

  it("refuses to approve when the stock moved after the count was started", async () => {
    const { t, a, wh, itemId, cc } = await counted(90);
    // Someone ships/transfers part of the stock between the count and its approval.
    await t.run(async (ctx) => {
      const alloc = (await ctx.db.query("allocations").collect())[0];
      await ctx.db.patch(alloc._id, { allocatedQuantity: 70 });
    });
    await expectConvexError(a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id: cc }), /changed since/);
    expect((await state(t, itemId, wh)).quantity).toBe(100); // nothing was applied
  });
});

describe("finding 15: order numbers are unique and one order cannot over-reserve", () => {
  it("rejects a second sales order or work order with the same number", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    const line = { itemId, warehouseId: wh, quantity: 1 };
    await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, { organizationId: a.orgId, orderNumber: "SO-7", customerName: "A", lines: [line] });
    await expectConvexError(
      a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, { organizationId: a.orgId, orderNumber: " SO-7 ", customerName: "B", lines: [line] }),
      /already exists/
    );
    await a.as.MANAGER.mutation(api.workOrders.createWorkOrder, { organizationId: a.orgId, orderNumber: "WO-7", outputItemId: itemId, targetQuantity: 1 });
    await expectConvexError(
      a.as.MANAGER.mutation(api.workOrders.createWorkOrder, { organizationId: a.orgId, orderNumber: "WO-7", outputItemId: itemId, targetQuantity: 2 }),
      /already exists/
    );
  });

  it("allows the same number in a different organization", async () => {
    const { t, a, b } = await seedWorld();
    const mk = async (org: typeof a) => {
      const wh = await insertWarehouse(t, org.orgId);
      const itemId = await insertItem(t, org.orgId, { quantity: 10 });
      return org.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
        organizationId: org.orgId, orderNumber: "SO-1", customerName: "X", lines: [{ itemId, warehouseId: wh, quantity: 1 }],
      });
    };
    await mk(a);
    await expect(mk(b)).resolves.toBeTruthy();
  });

  it("two lines of 8 against 10 in stock cannot be reserved together", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId);
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: wh, quantity: 10, organizationId: a.orgId });
    const so = await a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId, orderNumber: "SO-1", customerName: "A",
      lines: [{ itemId, warehouseId: wh, quantity: 8 }, { itemId, warehouseId: wh, quantity: 8 }],
    });
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: so }), /Insufficient available stock/);
  });
});

describe("finding 16: cancelling a started work order returns what it actually used", () => {
  it("still returns the original amount after the recipe was edited", async () => {
    const { t, a } = await seedWorld();
    const outId = await insertItem(t, a.orgId, { name: "Bike", quantity: 0 });
    const resId = await insertResource(t, a.orgId, { name: "Bolts", stockQuantity: 1000 });
    const linkId = await linkResource(t, outId, resId, 4);
    const wo = await a.as.MANAGER.mutation(api.workOrders.createWorkOrder, {
      organizationId: a.orgId, orderNumber: "WO-1", outputItemId: outId, targetQuantity: 10,
    });
    await a.as.MANAGER.mutation(api.workOrders.startWorkOrder, { id: wo });
    expect((await t.run((ctx) => ctx.db.get(resId)))?.stockQuantity).toBe(960); // 4 x 10 used

    await t.run((ctx) => ctx.db.patch(linkId, { requiredQuantity: 6 })); // recipe edited meanwhile
    await a.as.MANAGER.mutation(api.workOrders.cancelWorkOrder, { id: wo });
    expect((await t.run((ctx) => ctx.db.get(resId)))?.stockQuantity).toBe(1000); // not 1020
  });
});
