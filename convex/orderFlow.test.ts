import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

async function world() {
  const w = await seedWorld();
  const org = { organizationId: w.a.orgId };
  const bay = await insertWarehouse(w.t, w.a.orgId, { name: "Bay", totalCapacity: 1000, usedCapacity: 30 });
  const other = await insertWarehouse(w.t, w.a.orgId, { name: "Other", totalCapacity: 1000, usedCapacity: 0 });
  const itemId = await insertItem(w.t, w.a.orgId, { quantity: 30, name: "Milk" });
  const now = Date.now();
  const lotId = await w.t.run(async (ctx) => {
    const bin = (code: string) => ctx.db.insert("storageBins", { ...org, warehouseId: bay, code, createdAt: now, updatedAt: now } as never);
    const [a, b] = [await bin("A-01"), await bin("B-01")];
    const lot = await ctx.db.insert("lots", { ...org, itemId, lotNumber: "L1", quantity: 10, status: "ACTIVE", createdAt: now, updatedAt: now });
    const base = { ...org, itemId, warehouseId: bay, createdBy: w.a.userIds.ADMIN };
    await ctx.db.insert("allocations", { ...base, lotId: lot, binId: a, allocatedQuantity: 10, createdAt: now });
    await ctx.db.insert("allocations", { ...base, binId: b, allocatedQuantity: 20, createdAt: now + 1 });
    return lot;
  });
  const order = (orderNumber: string, quantity: number, extra: object = {}) =>
    w.a.as.MANAGER.mutation(api.salesOrders.createSalesOrder, { ...org, orderNumber, customerName: "Acme", lines: [{ itemId, warehouseId: bay, quantity }], ...extra });
  return { ...w, org, bay, other, itemId, lotId, order };
}

describe("orders and transfers", () => {
  it("reserved stock is counted while the order is open and freed when it is cancelled", async () => {
    const { a, order } = await world();
    const [one, two] = [await order("1", 25), await order("2", 10)];
    await a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: one });
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: two }), /Available: 5/);
    await a.as.MANAGER.mutation(api.salesOrders.cancelSalesOrder, { id: one });
    await a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: two });
    await a.as.MANAGER.mutation(api.salesOrders.shipSalesOrder, { id: two });
    await a.as.MANAGER.mutation(api.salesOrders.reserveSalesOrder, { id: await order("3", 20) });
  });

  it("the pick list says which bins the stock is in", async () => {
    const { a, order } = await world();
    const [line] = await a.as.MANAGER.query(api.salesOrders.getPickList, { id: await order("1", 15) });
    expect(line.binCode).toBe("A-01: 10, B-01: 5");
  });

  it("a refusal for a hidden warehouse tells nothing about the order, also when cancelling", async () => {
    const { t, a, org, other, order } = await world();
    const id = await order("1", 5);
    await t.run((ctx) => ctx.db.insert("warehousePermissions", { ...org, userId: a.userIds.MANAGER, warehouseId: other, canRead: true, canWrite: true, createdAt: 1, updatedAt: 1 }));
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.shipSalesOrder, { id }), /Warehouse access denied/);
    await expectConvexError(a.as.MANAGER.mutation(api.salesOrders.cancelSalesOrder, { id }), /Warehouse access denied/);
  });

  it("asks before held stock is moved, and a transfer can come back to a warehouse that is full now", async () => {
    const { t, a, org, bay, other, itemId, lotId } = await world();
    await t.run((ctx) => ctx.db.patch(lotId, { status: "QA_HOLD" }));
    const move = { ...org, itemId, fromWarehouseId: bay, toWarehouseId: other, quantity: 5 };
    await expectConvexError(a.as.MANAGER.mutation(api.transfers.createTransfer, move), /CONFIRM: Lot L1/);
    const id = await a.as.MANAGER.mutation(api.transfers.createTransfer, { ...move, confirmed: true });
    await t.run((ctx) => ctx.db.patch(bay, { totalCapacity: 25 }));
    await a.as.MANAGER.mutation(api.transfers.cancelTransfer, { id });
    expect((await t.run((ctx) => ctx.db.get(bay)))?.usedCapacity).toBe(30);
  });

  it("refuses texts that are too long, wrong addresses, tiny amounts and impossible dates everywhere", async () => {
    const { a, org, bay, itemId, order } = await world();
    await expectConvexError(order("1", 5, { customerName: "x".repeat(501) }), /Customer name is too long/);
    await expectConvexError(order("1", 5, { customerEmail: "not-an-email" }), /valid email/);
    await expectConvexError(order("1", 1e-9), /too small/);
    await expectConvexError(
      a.as.MANAGER.mutation(api.allocations.allocateItemToWarehouse, { ...org, itemId, warehouseId: bay, quantity: 1, expiresAt: Date.UTC(9999, 0, 1) }),
      /between 2000 and 2100/
    );
  });
});
