import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { RECENT } from "./lib/openAndRecent";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

/** An operator who may use "Open" but has no access to "Hidden", with stock in both. */
async function restricted() {
  const { t, a } = await seedWorld();
  const open = await insertWarehouse(t, a.orgId, { name: "Open" });
  const hidden = await insertWarehouse(t, a.orgId, { name: "Hidden" });
  const itemId = await insertItem(t, a.orgId, { name: "Widget", quantity: 100 });
  const allocs = [];
  for (const warehouseId of [open, hidden]) {
    allocs.push(await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId, quantity: 20, organizationId: a.orgId }));
  }
  await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, {
    organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: open, canRead: true, canWrite: true,
  });
  return { t, a, open, hidden, itemId, openAlloc: allocs[0], org: { organizationId: a.orgId } };
}

describe("per-warehouse limits hold on every path", () => {
  it("reads leave out the hidden warehouse", async () => {
    const { a, open, hidden, itemId, org } = await restricted();
    await a.as.ADMIN.mutation(api.storageBins.createBin, { warehouseId: hidden, code: "H-1" });
    const targets = [{ entityType: "item" as const, entityId: itemId as string }];
    await a.as.ADMIN.mutation(api.cycleCounts.createCycleCount, { ...org, warehouseId: hidden, targets });
    const op = a.as.OPERATOR;

    expect((await op.query(api.allocations.getAllocationsForItem, { itemId })).map((x) => x.warehouseId)).toEqual([open]);
    expect(await op.query(api.cycleCounts.listCycleCounts, org)).toEqual([]);
    expect(await op.query(api.storageBins.listBins, org)).toEqual([]);
    await expectConvexError(op.query(api.storageBins.listBinsByWarehouse, { warehouseId: hidden }), /Warehouse access denied/);
    const moves = await op.query(api.stockMovements.listStockMovements, org);
    expect(moves.some((m) => m.warehouseId === hidden)).toBe(false);
    // The admin still sees everything.
    expect(await a.as.ADMIN.query(api.cycleCounts.listCycleCounts, org)).toHaveLength(1);
  });

  it("writes to the hidden warehouse are refused", async () => {
    const { t, a, hidden, itemId, org } = await restricted();
    const op = a.as.OPERATOR;
    const targets = [{ entityType: "item" as const, entityId: itemId as string }];
    const lines = [{ itemId, warehouseId: hidden, quantity: 5 }];
    await expectConvexError(op.mutation(api.cycleCounts.createCycleCount, { ...org, warehouseId: hidden, targets }), /Warehouse access denied/);
    await expectConvexError(op.mutation(api.salesOrders.createSalesOrder, { ...org, orderNumber: "SO-1", customerName: "Acme", lines }), /Warehouse access denied/);

    const so = await a.as.ADMIN.mutation(api.salesOrders.createSalesOrder, { ...org, orderNumber: "SO-2", customerName: "Acme", lines });
    await expectConvexError(op.mutation(api.salesOrders.reserveSalesOrder, { id: so }), /Warehouse access denied/);
    await a.as.ADMIN.mutation(api.salesOrders.reserveSalesOrder, { id: so });
    await expectConvexError(op.mutation(api.salesOrders.pickSalesOrder, { id: so }), /Warehouse access denied/);
    await expectConvexError(op.mutation(api.salesOrders.shipSalesOrder, { id: so }), /Warehouse access denied/);

    const wo = await a.as.ADMIN.mutation(api.workOrders.createWorkOrder, { ...org, orderNumber: "WO-1", outputItemId: itemId, targetQuantity: 1, warehouseId: hidden });
    await expectConvexError(op.mutation(api.workOrders.startWorkOrder, { id: wo }), /Warehouse access denied/);
    expect((await t.run((ctx) => ctx.db.get(so)))?.status).toBe("RESERVED");
  });
});

it("an allocation never carries its creator's password hash or lock state", async () => {
  const { t, a, openAlloc } = await restricted();
  await t.run((ctx) => ctx.db.patch(a.userIds.ADMIN, { passwordHash: "pbkdf2$secret", failedLoginCount: 2 }));
  const got = await a.as.OPERATOR.query(api.allocations.getAllocation, { id: openAlloc });
  expect(got?.createdByUser?._id).toBe(a.userIds.ADMIN);
  expect(JSON.stringify(got)).not.toMatch(/passwordHash|pbkdf2|failedLoginCount/);
});

it("a long order history is not read in full, and an old open order still shows", async () => {
  const { t, a } = await seedWorld();
  const add = (n: number, status: "DRAFT" | "SHIPPED") =>
    t.run((ctx) => ctx.db.insert("salesOrders", {
      organizationId: a.orgId, orderNumber: `SO-${n}`, customerName: "Acme", status, createdBy: a.userIds.ADMIN, createdAt: n, updatedAt: n,
    }));
  const oldOpen = await add(0, "DRAFT");
  const oldClosed = await add(1, "SHIPPED");
  for (let n = 2; n < RECENT + 2; n++) await add(n, "SHIPPED");
  const ids = (await a.as.ADMIN.query(api.salesOrders.listSalesOrders, { organizationId: a.orgId })).map((o) => o._id);
  expect(ids).toHaveLength(RECENT + 1);
  expect(ids[ids.length - 1]).toBe(oldOpen);
  expect(ids).not.toContain(oldClosed);
});
