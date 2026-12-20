// Tests for modules that had none: purchase orders (stock and price history) and lots.
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, seedWorld } from "./test.setup";

describe("purchaseOrders", () => {
  async function setup() {
    const w = await seedWorld();
    const resourceId = await insertResource(w.t, w.a.orgId, { name: "Steel", stockQuantity: 100 });
    const supplierId = await w.a.as.MANAGER.mutation(api.suppliers.createSupplier, { organizationId: w.a.orgId, name: "Acme Metals" });
    return { ...w, resourceId, supplierId };
  }
  const stock = (t: Awaited<ReturnType<typeof setup>>["t"], id: Awaited<ReturnType<typeof setup>>["resourceId"]) =>
    t.run(async (ctx) => (await ctx.db.get(id))!.stockQuantity);

  it("receives in parts, adds stock each time, records the price, and refuses over-receiving", async () => {
    const { t, a, resourceId, supplierId } = await setup();
    const po = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, {
      organizationId: a.orgId, resourceId, supplierId, quantity: 50, unitCost: 2.5,
    });
    await a.as.MANAGER.mutation(api.purchaseOrders.markOrdered, { id: po });
    await a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po, quantity: 20 });
    expect(await stock(t, resourceId)).toBe(120);
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po, quantity: 31 }), /only 30 remaining/);
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po, quantity: 0 }), /greater than 0/);
    await a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po });
    expect(await stock(t, resourceId)).toBe(150);
    const doc = await t.run((ctx) => ctx.db.get(po));
    expect(doc?.status).toBe("RECEIVED");
    const history = await t.run((ctx) => ctx.db.query("supplierPriceHistory").collect());
    expect(history.map((h) => h.quantity).sort()).toEqual([20, 30]);
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po }), /already received/);
  });

  it("cancelled orders add no stock and cannot be received", async () => {
    const { t, a, resourceId } = await setup();
    const po = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, { organizationId: a.orgId, resourceId, quantity: 10 });
    await a.as.MANAGER.mutation(api.purchaseOrders.cancelPurchaseOrder, { id: po });
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po }), /already cancelled/);
    expect(await stock(t, resourceId)).toBe(100);
  });

  it("only managers create orders, and other organizations cannot touch them", async () => {
    const { a, b, resourceId } = await setup();
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.createPurchaseOrder, { organizationId: a.orgId, resourceId, quantity: 1 }), /Permission denied/);
    const po = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, { organizationId: a.orgId, resourceId, quantity: 5 });
    await expectConvexError(b.as.ADMIN.mutation(api.purchaseOrders.receivePurchaseOrder, { id: po }));
  });
});

describe("lots", () => {
  it("creates a lot, changes its status (managers only) and finds it by lot number", async () => {
    const { t, a } = await seedWorld();
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    const lotId = await a.as.OPERATOR.mutation(api.lots.createLot, { organizationId: a.orgId, itemId, lotNumber: " L-100 ", quantity: 10 });
    expect((await t.run((ctx) => ctx.db.get(lotId)))?.lotNumber).toBe("L-100");
    await expectConvexError(a.as.OPERATOR.mutation(api.lots.updateLotStatus, { id: lotId, status: "RECALLED" }), /Permission denied/);
    await a.as.MANAGER.mutation(api.lots.updateLotStatus, { id: lotId, status: "RECALLED", notes: "contaminated" });
    expect((await t.run((ctx) => ctx.db.get(lotId)))?.status).toBe("RECALLED");
  });

  it("rejects bad lot numbers and negative quantities", async () => {
    const { t, a } = await seedWorld();
    const itemId = await insertItem(t, a.orgId);
    await expectConvexError(a.as.MANAGER.mutation(api.lots.createLot, { organizationId: a.orgId, itemId, lotNumber: "  ", quantity: 1 }), /1–80/);
    await expectConvexError(a.as.MANAGER.mutation(api.lots.createLot, { organizationId: a.orgId, itemId, lotNumber: "x".repeat(81), quantity: 1 }), /1–80/);
    await expectConvexError(a.as.MANAGER.mutation(api.lots.createLot, { organizationId: a.orgId, itemId, lotNumber: "L1", quantity: -1 }), /negative/);
  });

  it("an item of another organization cannot be given a lot", async () => {
    const { t, a, b } = await seedWorld();
    const foreign = await insertItem(t, b.orgId);
    await expectConvexError(a.as.MANAGER.mutation(api.lots.createLot, { organizationId: a.orgId, itemId: foreign, lotNumber: "L1", quantity: 1 }));
  });
});
