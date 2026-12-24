import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, seedWorld } from "./test.setup";

const DAY = 86400_000;

async function world() {
  const w = await seedWorld();
  const org = { organizationId: w.a.orgId };
  const list = (as = w.a.as.ADMIN) => as.query(api.alerts.listAlerts, org);
  const scan = (as = w.a.as.ADMIN) => as.mutation(api.alerts.scanAlerts, org);
  return { ...w, org, list, scan };
}

describe("alerts follow the problem they are about", () => {
  it("a dismissed alert stays away until it gets worse, and goes when the problem is solved", async () => {
    const { t, a, list, scan } = await world();
    const id = await insertResource(t, a.orgId, { stockQuantity: 10, name: "Tape" });
    expect(await scan()).toBe(1);
    const [alert] = await list();
    await expectConvexError(a.as.OPERATOR.mutation(api.alerts.dismissAlert, { id: alert._id }), /Permission denied/);
    await a.as.MANAGER.mutation(api.alerts.dismissAlert, { id: alert._id });
    expect(await scan()).toBe(0);
    expect(await list()).toEqual([]);

    await a.as.ADMIN.mutation(api.resources.adjustStock, { id, delta: -10 });
    expect((await list()).map((x) => x.title)).toEqual(["Depleted: Tape"]);
    await a.as.ADMIN.mutation(api.resources.adjustStock, { id, delta: 500 });
    expect(await list()).toEqual([]);
    await a.as.ADMIN.mutation(api.resources.adjustStock, { id, delta: -480 });
    expect((await list()).map((x) => x.message)).toEqual(["Tape has only 20 kg remaining."]);
    await a.as.ADMIN.mutation(api.resources.deleteResource, { id });
    expect(await list()).toEqual([]);
  });

  it("switching a rule off removes its alerts, and its number is the default minimum", async () => {
    const { t, a, org, list } = await world();
    await insertResource(t, a.orgId, { stockQuantity: 60, name: "Tape" });
    const rule = (thresholdValue: number, enabled = true) =>
      a.as.ADMIN.mutation(api.alerts.upsertAlertRule, { ...org, ruleType: "LOW_STOCK", enabled, thresholdValue });
    await rule(100);
    expect(await list()).toHaveLength(1);
    expect((await a.as.ADMIN.query(api.resources.getResourceStockSummary, org)).lowStock).toBe(1);
    await rule(100, false);
    expect(await list()).toEqual([]);
    await expectConvexError(rule(1e300), /at most/);
  });

  it("the capacity rule is the workspace's warning threshold", async () => {
    const { t, a, org, list } = await world();
    await insertWarehouse(t, a.orgId, { name: "Bay", totalCapacity: 100, usedCapacity: 60 });
    await a.as.ADMIN.mutation(api.alerts.upsertAlertRule, { ...org, ruleType: "CAPACITY", enabled: true, thresholdValue: 50 });
    expect((await list()).map((x) => x.title)).toEqual(["Warning: Bay at 60.0%"]);
    expect((await a.as.ADMIN.query(api.organizations.getOrganization, { id: a.orgId } as never) as { capacityWarningPct?: number })?.capacityWarningPct).toBe(50);
  });

  it("an order is late from the day it was ordered, and cancelling it clears the alert", async () => {
    const { t, a, list, scan } = await world();
    const resourceId = await insertResource(t, a.orgId, { stockQuantity: 500, name: "Tape" });
    const id = await t.run((ctx) => ctx.db.insert("purchaseOrders", { organizationId: a.orgId, resourceId, quantity: 5, status: "DRAFT", createdBy: a.userIds.ADMIN, createdAt: Date.now() - 9 * DAY }));
    await a.as.ADMIN.mutation(api.purchaseOrders.markOrdered, { id });
    expect(await scan()).toBe(0);
    await t.run((ctx) => ctx.db.patch(id, { orderedAt: Date.now() - 8 * DAY }));
    expect(await scan()).toBe(1);
    await a.as.ADMIN.mutation(api.purchaseOrders.cancelPurchaseOrder, { id });
    expect(await list()).toEqual([]);
  });

  it("a person limited to one warehouse cannot see or change alerts about the others", async () => {
    const { t, a, org, list, scan } = await world();
    const mine = await insertWarehouse(t, a.orgId, { name: "Mine", totalCapacity: 100, usedCapacity: 10 });
    const hidden = await insertWarehouse(t, a.orgId, { name: "Bay B", totalCapacity: 100, usedCapacity: 99 });
    await insertResource(t, a.orgId, { stockQuantity: 1, name: "Bay B labels" });
    const itemId = await insertItem(t, a.orgId, { quantity: 5, name: "Milk" });
    await t.run(async (ctx) => {
      await ctx.db.insert("allocations", { itemId, warehouseId: hidden, allocatedQuantity: 5, createdBy: a.userIds.ADMIN, organizationId: a.orgId, createdAt: Date.now(), expiresAt: Date.now() });
      await ctx.db.insert("warehousePermissions", { organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: mine, canRead: true, canWrite: true, createdAt: Date.now(), updatedAt: Date.now() });
    });
    expect(await scan(a.as.OPERATOR)).toBe(1); // only the supply, although its name holds a hidden warehouse's
    expect((await list(a.as.OPERATOR)).map((x) => x.title)).toEqual(["Low Stock: Bay B labels"]);
    expect(await list()).toHaveLength(3);
    expect(await a.as.OPERATOR.mutation(api.alerts.markAllAsRead, org)).toBe(1);
    expect(await a.as.ADMIN.query(api.alerts.getUnreadCount, org)).toBe(2);
    const other = (await list()).find((x) => x.entityId === hidden)!;
    await expectConvexError(a.as.OPERATOR.mutation(api.alerts.markAsRead, { id: other._id }), /access/);
  });

  it("the daily check covers every organization", async () => {
    const { t, a, b, list } = await world();
    await insertResource(t, a.orgId, { stockQuantity: 1, name: "Tape" });
    await insertResource(t, b.orgId, { stockQuantity: 1, name: "Glue" });
    for (const organizationId of [a.orgId, b.orgId]) await t.mutation(internal.alerts.scanOrganization, { organizationId });
    expect(await list()).toHaveLength(1);
    expect(await b.as.ADMIN.query(api.alerts.listAlerts, { organizationId: b.orgId })).toHaveLength(1);
  });
});
