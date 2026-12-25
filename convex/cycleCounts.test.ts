import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, seedWorld } from "./test.setup";

describe("cycleCounts & stock adjustments with approval", () => {
  it("computes variance, enforces manager approval, and adjusts stock through the ledger", async () => {
    const { a, t } = await seedWorld();
    const whId = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });
    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Steel Rod",
      quantity: 100,
    });
    const resId = await insertResource(t, a.orgId, { stockQuantity: 60 });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whId,
      quantity: 50,
      organizationId: a.orgId,
    });

    const ccId = await a.as.OPERATOR.mutation(api.cycleCounts.createCycleCount, {
      organizationId: a.orgId,
      warehouseId: whId,
      targets: [
        { entityType: "item", entityId: itemId },
        { entityType: "resource", entityId: resId },
      ],
    });

    const lines1 = await a.as.OPERATOR.query(api.cycleCounts.listCountLines, { id: ccId });
    const itemLine = lines1.find((l) => l.entityType === "item")!;
    const resLine = lines1.find((l) => l.entityType === "resource")!;
    expect(itemLine.expectedQuantity).toBe(50);
    expect(resLine.expectedQuantity).toBe(60);

    await a.as.OPERATOR.mutation(api.cycleCounts.submitCycleCount, {
      id: ccId,
      counts: [
        { lineId: itemLine._id, countedQuantity: 45, reason: "Damaged units" },
        { lineId: resLine._id, countedQuantity: 65, reason: "Found extra pack" },
      ],
    });

    // OPERATOR cannot approve
    await expectConvexError(
      a.as.OPERATOR.mutation(api.cycleCounts.approveCycleCount, { id: ccId }),
      /Permission denied/
    );

    // MANAGER approves -> adjusts item (-5) and resource (+5) via ledger
    await a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id: ccId });

    const itemAfter = await a.as.OPERATOR.query(api.items.getItem, { id: itemId });
    const resAfter = await a.as.OPERATOR.query(api.resources.getResource, { id: resId });
    expect(itemAfter.quantity).toBe(95);
    expect(resAfter.stockQuantity).toBe(65);

    const itemMovements = await a.as.OPERATOR.query(api.stockMovements.listStockMovements, {
      organizationId: a.orgId,
      entityType: "item",
      entityId: itemId,
    });
    expect(itemMovements.reduce((s, m) => s + m.delta, 0)).toBe(95);
  });

  it("leaves stock unchanged when a cycle count is rejected", async () => {
    const { a, t } = await seedWorld();
    const whId = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });
    const resId = await insertResource(t, a.orgId, { stockQuantity: 40 });

    const ccId = await a.as.OPERATOR.mutation(api.cycleCounts.createCycleCount, {
      organizationId: a.orgId,
      warehouseId: whId,
      targets: [{ entityType: "resource", entityId: resId }],
    });
    const list = await a.as.OPERATOR.query(api.cycleCounts.listCountLines, { id: ccId });
    await a.as.OPERATOR.mutation(api.cycleCounts.submitCycleCount, {
      id: ccId,
      counts: [{ lineId: list[0]._id, countedQuantity: 10 }],
    });
    await a.as.MANAGER.mutation(api.cycleCounts.rejectCycleCount, { id: ccId });

    const resAfter = await a.as.OPERATOR.query(api.resources.getResource, { id: resId });
    expect(resAfter.stockQuantity).toBe(40);
  });

  it("counts per lot and bin, warns before a harmful approval, and never lets a person approve their own count", async () => {
    const { a, t } = await seedWorld();
    const org = { organizationId: a.orgId };
    const whId = await insertWarehouse(t, a.orgId, { name: "Bay", totalCapacity: 100, usedCapacity: 60 });
    const itemId = await insertItem(t, a.orgId, { quantity: 60, name: "Milk" });
    const goneId = await insertItem(t, a.orgId, { quantity: 0, name: "Gone" });
    const now = Date.now();
    const lots = await t.run(async (ctx) => {
      const out = [];
      for (const [lotNumber, quantity] of [["L1", 40], ["L2", 20]] as const) {
        const lotId = await ctx.db.insert("lots", { ...org, itemId, lotNumber, quantity, status: "ACTIVE", warehouseId: whId, createdAt: now, updatedAt: now });
        await ctx.db.insert("allocations", { ...org, itemId, warehouseId: whId, lotId, batchNumber: lotNumber, allocatedQuantity: quantity, createdBy: a.userIds.ADMIN, createdAt: now });
        out.push(lotId);
      }
      return out;
    });
    const target = { entityType: "item" as const, entityId: itemId };
    const id = await a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, { ...org, warehouseId: whId, targets: [target, target, { entityType: "item", entityId: goneId }] });
    const lines = await a.as.MANAGER.query(api.cycleCounts.listCountLines, { id });
    expect(lines.map((l) => [l.name, l.lot, l.expectedQuantity])).toEqual([["Milk", "L1", 40], ["Milk", "L2", 20], ["Gone", null, 0]]);
    await a.as.MANAGER.mutation(api.cycleCounts.submitCycleCount, { id, counts: lines.map((l) => ({ lineId: l._id, countedQuantity: l.lot === "L1" ? 120 : l.lot === "L2" ? 5 : 3 })) });
    await t.run((ctx) => ctx.db.delete(goneId));

    await expectConvexError(a.as.MANAGER.mutation(api.cycleCounts.approveCycleCount, { id }), /counted this yourself/);
    await expectConvexError(a.as.ADMIN.mutation(api.cycleCounts.approveCycleCount, { id }), /CONFIRM: Bay would hold 125/);
    expect((await t.run((ctx) => ctx.db.get(itemId)))?.quantity).toBe(60);
    await a.as.ADMIN.mutation(api.cycleCounts.approveCycleCount, { id, confirmed: true });
    const after = await t.run(async (ctx) => ({ l1: (await ctx.db.get(lots[0]))?.quantity, l2: (await ctx.db.get(lots[1]))?.quantity, item: (await ctx.db.get(itemId))?.quantity, used: (await ctx.db.get(whId))?.usedCapacity }));
    expect(after).toEqual({ l1: 120, l2: 5, item: 125, used: 125 });
  });
});

it("says so when stock moved under a line that was counted as expected", async () => {
  const { a, t } = await seedWorld();
  const org = { organizationId: a.orgId };
  const whId = await insertWarehouse(t, a.orgId);
  const itemId = await insertItem(t, a.orgId, { quantity: 60, name: "Milk" });
  const add = (quantity: number) => a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, { ...org, itemId, warehouseId: whId, quantity });
  await add(47);
  const id = await a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, { ...org, warehouseId: whId, targets: [{ entityType: "item", entityId: itemId }] });
  const [line] = await a.as.MANAGER.query(api.cycleCounts.listCountLines, { id });
  await add(3);
  await a.as.MANAGER.mutation(api.cycleCounts.submitCycleCount, { id, counts: [{ lineId: line._id, countedQuantity: 47 }] });
  await expectConvexError(a.as.ADMIN.mutation(api.cycleCounts.approveCycleCount, { id }), /counted 47 as expected, but the app now has 50/);
  await a.as.ADMIN.mutation(api.cycleCounts.approveCycleCount, { id, confirmed: true });
  expect((await t.run((ctx) => ctx.db.get(itemId)))?.quantity).toBe(60);
});
