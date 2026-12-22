import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, insertItem, insertResource, insertWarehouse, seedWorld } from "./test.setup";

describe("WMS upgrades: purchase orders, valuation, expiry alerts, thresholds, and industry seed", () => {
  it("runs full purchase order lifecycle and increments resource stock on receipt", async () => {
    const { t, a, b } = await seedWorld();
    const resId = await insertResource(t, a.orgId, { name: "Cardboard Boxes", stockQuantity: 20 });

    const poId = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, {
      organizationId: a.orgId,
      resourceId: resId,
      quantity: 100,
      unitCost: 1.5,
    });

    await a.as.MANAGER.mutation(api.purchaseOrders.markOrdered, { id: poId });
    await a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: poId });

    const updated = await a.as.OPERATOR.query(api.resources.getResource, { id: resId });
    expect(updated.stockQuantity).toBe(120);

    // Cannot receive twice
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: poId }));
    // Cross-org isolation
    await expectConvexError(b.as.ADMIN.query(api.purchaseOrders.listPurchaseOrders, { organizationId: a.orgId }));
  });

  it("supports barcode and unitCost on items and resources", async () => {
    const { a } = await seedWorld();
    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      name: "Smart Sensor",
      quantity: 50,
      status: "READY",
      sku: "SEN-900",
      barcode: "8901234567890",
      unitCost: 24.5,
      organizationId: a.orgId,
    });
    const item = await a.as.OPERATOR.query(api.items.getItem, { id: itemId });
    expect(item.barcode).toBe("8901234567890");
    expect(item.unitCost).toBe(24.5);
  });

  it("uses per-org capacityWarningPct and scans expiring allocations", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, {
      id: a.orgId,
      capacityWarningPct: 60,
      capacityCriticalPct: 80,
    });

    const whId = await insertWarehouse(t, a.orgId, { name: "Zone B", totalCapacity: 100 });
    const itemId = await insertItem(t, a.orgId, { name: "Perishable Lot", quantity: 100 });

    await a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
      itemId,
      warehouseId: whId,
      quantity: 65,
      batchNumber: "LOT-EXP-1",
      expiresAt: Date.now() + 3 * 86400_000,
      organizationId: a.orgId,
    });

    await t.mutation(internal.alerts.scanExpiringAllocations, {});
    const alerts = await a.as.OPERATOR.query(api.alerts.listAlerts, { organizationId: a.orgId });
    expect(alerts.some((al) => al.type === "CAPACITY_WARNING" && al.severity === "warning")).toBe(true);
    expect(alerts.some((al) => al.type === "SYSTEM_ALERT" && al.title.includes("Expiring Soon"))).toBe(true);
  });
});
