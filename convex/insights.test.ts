import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { expectConvexError, insertItem, insertResource, insertWarehouse, linkResource, seedWorld } from "./test.setup";
import type { TestConvex } from "./test.setup";

async function insertAllocation(
  t: TestConvex,
  orgId: Id<"organizations">,
  userId: Id<"users">,
  itemId: Id<"items">,
  warehouseId: Id<"warehouses">,
  allocatedQuantity: number,
  createdAt: number
) {
  await t.run(async (ctx) =>
    ctx.db.insert("allocations", { itemId, warehouseId, allocatedQuantity, createdBy: userId, organizationId: orgId, createdAt })
  );
}

async function populated() {
  const w = await seedWorld();
  const { t, a } = w;
  const full = await insertWarehouse(t, a.orgId, { name: "Full", totalCapacity: 1000, usedCapacity: 950 });
  await insertWarehouse(t, a.orgId, { name: "Empty", totalCapacity: 1000, usedCapacity: 100 });
  await insertWarehouse(t, a.orgId, { name: "Mid", totalCapacity: 1000, usedCapacity: 500 });
  const itemId = await insertItem(t, a.orgId, { quantity: 700, name: "Wheat" });
  await insertItem(t, a.orgId, { quantity: 300, name: "Lonely" });
  const res = await insertResource(t, a.orgId, { stockQuantity: 100, name: "Urea" });
  await linkResource(t, itemId, res, 1);
  const now = Date.now();
  const day = 86400000;
  await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, full, 10, now - 20 * day);
  await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, full, 20, now - 3 * day);
  await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, full, 30, now - 2 * day);
  return w;
}

function noBadNumbers(value: unknown): void {
  const json = JSON.stringify(value);
  expect(json).not.toMatch(/NaN|Infinity/);
  const walk = (v: unknown): void => {
    if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
}

describe("insights.getWarehouseOptimization", () => {
  it("returns page fields for an org with data", async () => {
    const { a } = await populated();
    const r = await a.as.ADMIN.query(api.insights.getWarehouseOptimization, { organizationId: a.orgId });
    expect(r.summary).toEqual({ avgUtilization: 51.7, overloadedCount: 1, underutilizedCount: 1, totalRemainingCapacity: 1450 });
    expect(r.warehouses).toHaveLength(3);
    expect(r.warehouses.find((x) => x.name === "Full")?.utilization).toBe(95);
    expect(r.redistributionSuggestions).toEqual([{ item: "Wheat", suggestedMove: 60, from: "Full", fromUtil: 95, to: "Empty", toUtil: 10 }]);
    expect(r.capacityPlanning).toEqual([{ warehouse: "Full", utilization: 95, growthRate: 2, estimatedDaysToFull: 25 }]);
    expect(r.metrics.totalWarehouses).toBe(3);
    expect(Array.isArray(r.suggestions)).toBe(true);
    noBadNumbers(r);
  });

  it("handles an empty org", async () => {
    const { a, b } = await seedWorld();
    void b;
    const r = await a.as.ADMIN.query(api.insights.getWarehouseOptimization, { organizationId: a.orgId });
    expect(r.summary).toEqual({ avgUtilization: 0, overloadedCount: 0, underutilizedCount: 0, totalRemainingCapacity: 0 });
    expect(r.warehouses).toEqual([]);
    expect(r.redistributionSuggestions).toEqual([]);
    expect(r.capacityPlanning).toEqual([]);
    noBadNumbers(r);
  });

  it("survives a zero-capacity warehouse", async () => {
    const { t, a } = await seedWorld();
    await insertWarehouse(t, a.orgId, { name: "Zero", totalCapacity: 0, usedCapacity: 0 });
    const r = await a.as.ADMIN.query(api.insights.getWarehouseOptimization, { organizationId: a.orgId });
    expect(r.warehouses).toEqual([{ name: "Zero", utilization: 0 }]);
    noBadNumbers(r);
  });

  it("rejects an org B user for org A", async () => {
    const { a, b } = await seedWorld();
    await expectConvexError(b.as.ADMIN.query(api.insights.getWarehouseOptimization, { organizationId: a.orgId }));
  });
});

describe("insights.getResourceForecast", () => {
  it("adds resources[] derived from forecasts", async () => {
    const { a } = await populated();
    const r = await a.as.ADMIN.query(api.insights.getResourceForecast, { organizationId: a.orgId });
    expect(r.resources).toHaveLength(1);
    const res = r.resources[0];
    expect(res.name).toBe("Urea");
    expect(res.currentStock).toBe(100);
    expect(typeof res.trend).toBe("string");
    expect(res.avgDailyUsage).toBe(2);
    expect(res.daysUntilDepletion).toBe(50);
    expect(r.forecasts).toHaveLength(1);
    noBadNumbers(r.resources);
  });

  it("empty org gives empty resources", async () => {
    const { a } = await seedWorld();
    const r = await a.as.ADMIN.query(api.insights.getResourceForecast, { organizationId: a.orgId });
    expect(r.resources).toEqual([]);
    noBadNumbers(r);
  });

  it("rejects an org B user for org A", async () => {
    const { a, b } = await seedWorld();
    await expectConvexError(b.as.ADMIN.query(api.insights.getResourceForecast, { organizationId: a.orgId }));
  });
});

describe("insights.getDemandForecast", () => {
  it("adds summary and items[]", async () => {
    const { a } = await populated();
    const r = await a.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    expect(r.items).toHaveLength(2);
    const wheat = r.items.find((c) => c.name === "Wheat");
    expect(wheat?.currentQuantity).toBe(700);
    expect(wheat?.growthRate).toBe(400);
    expect(wheat?.trend).toBe("increasing");
    expect(wheat?.projections).toHaveLength(6);
    expect(typeof wheat?.projections[0].projected).toBe("number");
    expect(typeof wheat?.seasonalFactor).toBe("number");
    const lonely = r.items.find((c) => c.name === "Lonely");
    expect(lonely).toMatchObject({ trend: "no_data", growthRate: 0, seasonalFactor: 1, projections: [], currentQuantity: 300 });
    expect(r.summary).toEqual({ totalCurrentQuantity: 1000, avgGrowthRate: 400, highDemandItems: 1 });
    expect(r.forecasts).toHaveLength(2);
    noBadNumbers(r);
  });

  it("empty org", async () => {
    const { a } = await seedWorld();
    const r = await a.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    expect(r.items).toEqual([]);
    expect(r.summary).toEqual({ totalCurrentQuantity: 0, avgGrowthRate: 0, highDemandItems: 0 });
    noBadNumbers(r);
  });

  it("rejects an org B user for org A", async () => {
    const { a, b } = await seedWorld();
    await expectConvexError(b.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId }));
  });

  it("computes deterministic safetyStock and reorderPoint using supplier leadTimeDays", async () => {
    const { t, a } = await seedWorld();
    const supplierId = await a.as.MANAGER.mutation(api.suppliers.createSupplier, {
      organizationId: a.orgId,
      name: "LeadTime Supplier",
      leadTimeDays: 10,
    });
    const whId = await insertWarehouse(t, a.orgId, { totalCapacity: 1000 });
    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Item X",
      quantity: 500,
    });
    const resId = await a.as.MANAGER.mutation(api.resources.createResource, {
      organizationId: a.orgId,
      name: "Res X",
      type: "RAW_MATERIAL",
      stockQuantity: 100,
      supplierId,
    });
    await a.as.MANAGER.mutation(api.resources.linkResourceToItem, {
      itemId,
      resourceId: resId,
      requiredQuantity: 1,
    });
    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whId,
      quantity: 60,
      organizationId: a.orgId,
    });

    const forecast = await a.as.OPERATOR.query(api.insights.getResourceForecast, {
      organizationId: a.orgId,
    });
    expect(forecast.forecasts).toHaveLength(1);
    expect(forecast.forecasts[0].leadTimeDays).toBe(10);
    expect(Number(forecast.forecasts[0].safetyStock)).toBeGreaterThan(0);
    expect(Number(forecast.forecasts[0].reorderPoint)).toBeGreaterThanOrEqual(
      Number(forecast.forecasts[0].safetyStock)
    );
  });
});

describe("demand forecast honesty", () => {
  it("two allocations made today do not look like a huge daily rate", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { name: "W", totalCapacity: 1000, usedCapacity: 0 });
    const itemId = await insertItem(t, a.orgId, { quantity: 10, name: "Bolts" });
    const now = Date.now();
    await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, wh, 70, now - 1000);
    await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, wh, 70, now);
    const r = await a.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    expect(r.forecasts[0]).toMatchObject({ forecast: null, confidence: "insufficient_data" });
    expect(r.items[0]).toMatchObject({ trend: "no_data", projections: [] });
  });

  it("three equal put-aways spread over time are not a rise", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { name: "W", totalCapacity: 1000, usedCapacity: 0 });
    const itemId = await insertItem(t, a.orgId, { quantity: 10, name: "Bolts" });
    for (const d of [40, 25, 5, 1]) await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, wh, 40, Date.now() - d * 86400000);
    const r = await a.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    expect(r.items[0]).toMatchObject({ trend: "stable", growthRate: 0 });
  });

  it("items are not given invented seasonality by their name, and a short history stays neutral", async () => {
    const { t, a } = await seedWorld();
    const wh = await insertWarehouse(t, a.orgId, { name: "W", totalCapacity: 1000, usedCapacity: 0 });
    const itemId = await insertItem(t, a.orgId, { quantity: 10, name: "Wheat" });
    const day = 86400000;
    const now = Date.now();
    for (const d of [90, 60, 30, 5]) await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, wh, 40, now - d * day);
    const r = await a.as.ADMIN.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    const months = (r.forecasts[0] as { forecast: { seasonalMultiplier: number }[] }).forecast;
    expect(months.every((m) => m.seasonalMultiplier === 1)).toBe(true);
  });
});

describe("insights use what the person may see and what is really there", () => {
  it("leaves hidden warehouses out of growth and demand", async () => {
    const { t, a } = await seedWorld();
    const mine = await insertWarehouse(t, a.orgId, { name: "Mine", totalCapacity: 100, usedCapacity: 30 });
    const hidden = await insertWarehouse(t, a.orgId, { name: "Hidden", totalCapacity: 100, usedCapacity: 90 });
    await t.run((ctx) => ctx.db.insert("warehousePermissions", { organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: mine, canRead: true, canWrite: true, createdAt: Date.now(), updatedAt: Date.now() } as never));
    const itemId = await insertItem(t, a.orgId, { quantity: 10, name: "Bolts" });
    const day = 86400000;
    for (const d of [20, 10, 2]) {
      await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, mine, 10, Date.now() - d * day);
      await insertAllocation(t, a.orgId, a.userIds.ADMIN, itemId, hidden, 300, Date.now() - d * day);
    }
    const w = await a.as.OPERATOR.query(api.insights.getWarehouseOptimization, { organizationId: a.orgId });
    expect(w.capacityPlanning).toEqual([{ warehouse: "Mine", utilization: 30, growthRate: 1, estimatedDaysToFull: 70 }]);
    const d = await a.as.OPERATOR.query(api.insights.getDemandForecast, { organizationId: a.orgId });
    expect((d.forecasts[0] as { baseDailyRate: number }).baseDailyRate).toBeCloseTo(1.5, 1);
  });

  it("an empty supply is critical, and one already on order is not asked for again", async () => {
    const { t, a } = await seedWorld();
    const empty = await insertResource(t, a.orgId, { stockQuantity: 0, name: "Empty" });
    const get = async () => (await a.as.ADMIN.query(api.insights.getResourceForecast, { organizationId: a.orgId })).forecasts[0];
    expect(await get()).toMatchObject({ daysUntilDepletion: 0, severity: "critical", onOrder: 0, recommendedOrderNow: true });
    await t.run((ctx) => ctx.db.insert("purchaseOrders", { organizationId: a.orgId, resourceId: empty, quantity: 100, status: "ORDERED", createdBy: a.userIds.ADMIN, createdAt: Date.now() } as never));
    expect(await get()).toMatchObject({ onOrder: 100, recommendedOrderNow: false });
  });
});
