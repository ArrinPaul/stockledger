import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, linkResource, seedWorld } from "./test.setup";

describe("workOrders & bill of materials", () => {
  it("computes BOM producible units, consumes components on start, produces finished goods on complete, and maintains ledger conservation", async () => {
    const { a, t } = await seedWorld();
    const whId = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });

    const finishedId = await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Control Panel Assembly",
      quantity: 0,
      status: "IN_PROGRESS",
    });
    const pcbId = await a.as.MANAGER.mutation(api.resources.createResource, {
      organizationId: a.orgId,
      name: "PCB Board",
      type: "COMPONENT",
      stockQuantity: 25,
    });
    const chassisId = await a.as.MANAGER.mutation(api.resources.createResource, {
      organizationId: a.orgId,
      name: "Metal Chassis",
      type: "RAW_MATERIAL",
      stockQuantity: 12,
    });

    await a.as.MANAGER.mutation(api.resources.linkResourceToItem, {
      itemId: finishedId,
      resourceId: pcbId,
      requiredQuantity: 2,
    });
    await a.as.MANAGER.mutation(api.resources.linkResourceToItem, {
      itemId: finishedId,
      resourceId: chassisId,
      requiredQuantity: 1,
    });

    const bom = await a.as.OPERATOR.query(api.workOrders.getBomForItem, { itemId: finishedId });
    expect(bom.components).toHaveLength(2);
    // 25 / 2 = 12, 12 / 1 = 12
    expect(bom.maxProducibleUnits).toBe(12);

    // Work order for 20 units -> fails on start (insufficient BOM)
    const tooBigId = await a.as.MANAGER.mutation(api.workOrders.createWorkOrder, {
      organizationId: a.orgId,
      orderNumber: "WO-BIG",
      outputItemId: finishedId,
      targetQuantity: 20,
      warehouseId: whId,
    });
    await expectConvexError(
      a.as.OPERATOR.mutation(api.workOrders.startWorkOrder, { id: tooBigId }),
      /Insufficient BOM components/
    );

    // Work order for 10 units -> PLANNED -> IN_PROGRESS -> COMPLETED
    const woId = await a.as.MANAGER.mutation(api.workOrders.createWorkOrder, {
      organizationId: a.orgId,
      orderNumber: "WO-1001",
      outputItemId: finishedId,
      targetQuantity: 10,
      warehouseId: whId,
    });
    await a.as.OPERATOR.mutation(api.workOrders.startWorkOrder, { id: woId });

    const pcbMid = await a.as.OPERATOR.query(api.resources.getResource, { id: pcbId });
    const chassisMid = await a.as.OPERATOR.query(api.resources.getResource, { id: chassisId });
    expect(pcbMid.stockQuantity).toBe(5);
    expect(chassisMid.stockQuantity).toBe(2);

    await a.as.OPERATOR.mutation(api.workOrders.completeWorkOrder, { id: woId });

    const finishedAfter = await a.as.OPERATOR.query(api.items.getItem, { id: finishedId });
    const whAfter = await a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: whId });
    expect(finishedAfter.quantity).toBe(10);
    expect(whAfter.usedCapacity).toBe(10);

    // Ledger conservation for finished item and PCB
    const itemMovs = await a.as.OPERATOR.query(api.stockMovements.listStockMovements, {
      organizationId: a.orgId,
      entityType: "item",
      entityId: finishedId,
    });
    const pcbMovs = await a.as.OPERATOR.query(api.stockMovements.listStockMovements, {
      organizationId: a.orgId,
      entityType: "resource",
      entityId: pcbId,
    });
    expect(itemMovs.reduce((s, m) => s + m.delta, 0)).toBe(10);
    expect(pcbMovs.reduce((s, m) => s + m.delta, 0)).toBe(5);
  });

  it("finished goods carry the cost of their parts and become a lot, and an order without a warehouse is not for limited people", async () => {
    const { a, t } = await seedWorld();
    const org = { organizationId: a.orgId };
    const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });
    const itemId = await insertItem(t, a.orgId, { quantity: 0, name: "Kit" });
    const partId = await insertResource(t, a.orgId, { stockQuantity: 100 });
    await t.run((ctx) => ctx.db.patch(partId, { unitCost: 3 }));
    await linkResource(t, itemId, partId, 2);
    const make = (orderNumber: string, warehouseId?: typeof wh) => a.as.MANAGER.mutation(api.workOrders.createWorkOrder, { ...org, orderNumber, outputItemId: itemId, targetQuantity: 10, warehouseId });
    const id = await make("WO-1", wh);
    await expectConvexError(make("wo-1"), /already exists/);
    await a.as.MANAGER.mutation(api.workOrders.completeWorkOrder, { id, lotNumber: "K1", expiresAt: 4e12 });
    const state = await t.run(async (ctx) => ({ item: await ctx.db.get(itemId), lot: await ctx.db.query("lots").first(), alloc: await ctx.db.query("allocations").first() }));
    expect(state.item).toMatchObject({ quantity: 10, unitCost: 6 });
    expect(state.lot).toMatchObject({ lotNumber: "K1", quantity: 10, warehouseId: wh });
    expect(state.alloc).toMatchObject({ lotId: state.lot!._id, expiresAt: 4e12 });

    const open = await make("WO-2");
    await t.run((ctx) => ctx.db.insert("warehousePermissions", { ...org, userId: a.userIds.OPERATOR, warehouseId: wh, canRead: true, canWrite: true, createdAt: 1, updatedAt: 1 }));
    await expectConvexError(a.as.OPERATOR.mutation(api.workOrders.startWorkOrder, { id: open }), /every warehouse/);
  });
});
