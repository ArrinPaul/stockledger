import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { insertItem, insertWarehouse, seedWorld } from "./test.setup";

describe("reports", () => {
  it("keep same-named items apart, count travelling stock as spoken for, and leave hidden warehouses out", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const [near, far] = [await insertWarehouse(t, a.orgId, { name: "Near", totalCapacity: 500 }), await insertWarehouse(t, a.orgId, { name: "Far", totalCapacity: 500 })];
    const [one, two] = [await insertItem(t, a.orgId, { name: "Bolt", quantity: 50 }), await insertItem(t, a.orgId, { name: "Bolt", quantity: 50 })];
    const put = (itemId: typeof one, warehouseId: typeof near, quantity: number) => a.as.MANAGER.mutation(api.allocations.allocateItemToWarehouse, { ...org, itemId, warehouseId, quantity });
    await put(one, near, 10);
    await put(two, far, 7);
    await a.as.MANAGER.mutation(api.transfers.createTransfer, { ...org, itemId: one, fromWarehouseId: near, toWarehouseId: far, quantity: 4 });

    const byItem = await a.as.MANAGER.query(api.reports.getAllocationReport, { ...org, groupBy: "item" });
    expect(byItem.groups.map((g) => g.totalQuantity).sort()).toEqual([6, 7]);
    const items = await a.as.MANAGER.query(api.reports.getItemReport, org);
    expect(items.items.find((i) => i.itemId === one)).toMatchObject({ totalAllocated: 6, remainingQuantity: 40 });

    await t.run((ctx) => ctx.db.insert("warehousePermissions", { ...org, userId: a.userIds.OPERATOR, warehouseId: near, canRead: true, canWrite: true, createdAt: 1, updatedAt: 1 }));
    expect((await a.as.OPERATOR.query(api.reports.getItemReport, org)).summary.totalAllocated).toBe(6);
  });
});

describe("audit log", () => {
  it("says what changed, and keeps webhook tokens out of it and webhooks for admins", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    await t.run((ctx) => ctx.db.patch(a.orgId, { enabledModules: undefined }));
    const id = await a.as.MANAGER.mutation(api.items.createItem, { ...org, name: "Bolt", quantity: 5, status: "STORED", unitCost: 38 });
    await a.as.MANAGER.mutation(api.items.updateItem, { id, unitCost: 40, quantity: 9 });
    await a.as.ADMIN.mutation(api.integrations.createWebhook, { ...org, url: "https://hooks.example.com/x?token=TOPSECRET", events: ["CREATE_ITEM"] });

    const admin = await a.as.ADMIN.query(api.auditLogs.listAuditLogs, org);
    expect(admin.find((l) => l.action === "UPDATE_ITEM")?.details).toMatchObject({ name: "Bolt", changed: "unitCost: 38 → 40; quantity: 5 → 9" });
    expect(admin.some((l) => l.entityType === "webhook")).toBe(true);
    expect(JSON.stringify(admin)).not.toContain("TOPSECRET");
    const operator = await a.as.OPERATOR.query(api.auditLogs.listAuditLogs, org);
    expect(operator.some((l) => l.entityType === "webhook")).toBe(false);
  });
});
