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

  it("orders, recall search and dashboard totals leave it out, and say so", async () => {
    const { t, a, open, hidden, itemId, org } = await restricted();
    const order = (orderNumber: string, warehouseIds: (typeof open)[]) =>
      a.as.ADMIN.mutation(api.salesOrders.createSalesOrder, {
        ...org, orderNumber, customerName: "Acme", lines: warehouseIds.map((warehouseId) => ({ itemId, warehouseId, quantity: 1 })),
      });
    await order("SO-hidden", [hidden]);
    const mixed = await order("SO-mixed", [open, hidden]);
    const op = a.as.OPERATOR;

    const orders = await op.query(api.salesOrders.listSalesOrders, org);
    expect(orders.map((o) => [o.orderNumber, o.lines.length, o.hiddenLines])).toEqual([["SO-mixed", 1, 1]]);
    await expectConvexError(op.query(api.salesOrders.getPickList, { id: mixed }), /Warehouse access denied/);
    expect(await a.as.ADMIN.query(api.salesOrders.listSalesOrders, org)).toHaveLength(2);

    const lotId = await a.as.ADMIN.mutation(api.lots.createLot, { ...org, itemId, lotNumber: "L-1", quantity: 40 });
    await t.run(async (ctx) => {
      for (const al of await ctx.db.query("allocations").collect()) await ctx.db.patch(al._id, { lotId });
    });
    const [found] = await op.query(api.lots.recallLookup, { ...org, lotNumber: "L-1" });
    expect(found.locations.map((l) => l.warehouseId)).toEqual([open]);
    expect(found.hiddenLocations).toBe(1);

    const { summary, warehouseUtilization } = await op.query(api.reports.getDashboardSummary, org);
    expect(summary).toMatchObject({ totalWarehouses: 1, totalAllocations: 1 });
    expect(warehouseUtilization.map((w) => w.id)).toEqual([open]);
  });

  it("the audit log and alerts do not mention it, even after it is deleted", async () => {
    const { t, a, open, hidden, org } = await restricted();
    await t.run(async (ctx) => {
      const log = (action: string, entityType: string, entityId: string, details: object) =>
        ctx.db.insert("auditLogs", { action, entityType, entityId, details, performedBy: a.userIds.ADMIN, organizationId: a.orgId, timestamp: Date.now() });
      await log("BY_NAME", "transfer", "x", { from: "Open", to: "Hidden" });
      await log("BY_ID", "transfer", "x", { toWarehouseId: hidden });
      await log("ITSELF", "warehouse", hidden, {});
      await log("ALLOWED", "warehouse", open, { name: "Open" });
      const alert = (title: string, entityId: string) =>
        ctx.db.insert("alerts", { organizationId: a.orgId, type: "CAPACITY_WARNING", title, message: "", severity: "warning", entityType: "warehouse", entityId, read: false, dismissed: false, createdAt: Date.now() });
      await alert("Hidden is full", hidden);
      await alert("Open is full", open);
    });
    const op = a.as.OPERATOR;
    const actions = async () => (await op.query(api.auditLogs.listAuditLogs, org)).map((l) => l.action);
    const secret = ["BY_NAME", "BY_ID", "ITSELF"];
    expect(await actions()).toContain("ALLOWED");
    expect((await actions()).filter((x) => secret.includes(x))).toEqual([]);
    expect((await op.query(api.auditLogs.getRecentActivity, { ...org, limit: 50 })).filter((l) => secret.includes(l.action))).toEqual([]);
    expect(await op.query(api.auditLogs.getLogsForEntity, { entityType: "warehouse", entityId: hidden })).toEqual([]);
    expect(JSON.stringify((await op.query(api.reports.getDashboardSummary, org)).recentActivity)).not.toContain("Hidden");
    expect((await op.query(api.alerts.listAlerts, org)).map((x) => x.title)).toEqual(["Open is full"]);
    expect(await op.query(api.alerts.getUnreadCount, org)).toBe(1);

    await t.run((ctx) => ctx.db.delete(hidden));
    expect((await actions()).filter((x) => x === "BY_ID" || x === "ITSELF")).toEqual([]);
    // An admin still sees the full log.
    const all = (await a.as.ADMIN.query(api.auditLogs.listAuditLogs, org)).map((l) => l.action);
    expect(all).toEqual(expect.arrayContaining([...secret, "ALLOWED"]));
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
