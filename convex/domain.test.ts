import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("universal domain & industry profiles", () => {
  it("allows an ADMIN to update the organization industry profile and blocks non-ADMINs", async () => {
    const { a } = await seedWorld();

    await a.as.ADMIN.mutation(api.organizations.updateOrganization, {
      id: a.orgId,
      industry: "MANUFACTURING",
    });

    const org = await a.as.OPERATOR.query(api.organizations.getOrganization, { id: a.orgId });
    expect(org?.industry).toBe("MANUFACTURING");

    await expectConvexError(
      a.as.MANAGER.mutation(api.organizations.updateOrganization, {
        id: a.orgId,
        industry: "RETAIL",
      })
    );
  });

  it("supports universal item statuses, optional SKU/unit fields, and universal resource types", async () => {
    const { a } = await seedWorld();

    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      name: "Lithium Cell Pack 48V",
      quantity: 200,
      status: "INBOUND",
      sku: "SKU-BAT-48V",
      category: "Powertrain",
      unit: "packs",
      organizationId: a.orgId,
    });

    await a.as.OPERATOR.mutation(api.items.updateItemStatus, {
      id: itemId,
      status: "QA_HOLD",
    });

    const item = await a.as.OPERATOR.query(api.items.getItem, { id: itemId });
    expect(item.sku).toBe("SKU-BAT-48V");
    expect(item.category).toBe("Powertrain");
    expect(item.unit).toBe("packs");
    expect(item.status).toBe("QA_HOLD");

    const dist = await a.as.OPERATOR.query(api.items.getItemStatusDistribution, {
      organizationId: a.orgId,
    });
    expect(dist.QA_HOLD.count).toBe(1);
    expect(dist.PLANTED.count).toBe(0);

    const resId = await a.as.MANAGER.mutation(api.resources.createResource, {
      name: "Thermal Paste Tube",
      type: "COMPONENT",
      stockQuantity: 150,
      unit: "tubes",
      organizationId: a.orgId,
    });

    const res = await a.as.OPERATOR.query(api.resources.getResource, { id: resId });
    expect(res.type).toBe("COMPONENT");
    expect(res.stockQuantity).toBe(150);
  });

  it("forecasts universal items without agricultural seasonal bias", async () => {
    const { t, a } = await seedWorld();

    const whId = await a.as.ADMIN.mutation(api.warehouses.createWarehouse, {
      name: "Fulfillment Hub",
      location: "Zone 1",
      totalCapacity: 1000,
      organizationId: a.orgId,
    });

    const itemId = await a.as.ADMIN.mutation(api.items.createItem, {
      name: "USB-C Hub Pro",
      quantity: 500,
      status: "READY",
      organizationId: a.orgId,
    });

    const now = Date.now();
    const day = 86400000;
    await t.run(async (ctx) => {
      await ctx.db.insert("allocations", { itemId, warehouseId: whId, allocatedQuantity: 30, createdBy: a.userIds.ADMIN, organizationId: a.orgId, createdAt: now - 20 * day });
      await ctx.db.insert("allocations", {
        itemId,
        warehouseId: whId,
        allocatedQuantity: 30,
        createdBy: a.userIds.ADMIN,
        organizationId: a.orgId,
        createdAt: now - 10 * day,
      });
      await ctx.db.insert("allocations", {
        itemId,
        warehouseId: whId,
        allocatedQuantity: 30,
        createdBy: a.userIds.ADMIN,
        organizationId: a.orgId,
        createdAt: now - 1 * day,
      });
    });

    const fc = await a.as.ADMIN.query(api.insights.getDemandForecast, {
      organizationId: a.orgId,
    });

    expect(fc.items).toHaveLength(1);
    expect(fc.items[0].name).toBe("USB-C Hub Pro");
    expect(fc.items[0].projections.length).toBe(6);
  });

  it("supports creating org with industry and saving customDomainConfig overrides", async () => {
    const { t, a } = await seedWorld();
    const newOrgId = await t.run(async (ctx) =>
      ctx.db.insert("organizations", { name: "Cold Co", industry: "COLD_CHAIN", createdAt: Date.now(), updatedAt: Date.now() })
    );
    const created = await t.run(async (ctx) => ctx.db.get(newOrgId));
    expect(created?.industry).toBe("COLD_CHAIN");

    await a.as.ADMIN.mutation(api.organizations.updateOrganization, {
      id: a.orgId,
      locale: "hi",
      currency: "INR",
      timezone: "Asia/Kolkata",
      customDomainConfig: {
        terms: { item: "Pallet", items: "Pallets" },
      },
    });
    const updated = await a.as.OPERATOR.query(api.organizations.getOrganization, { id: a.orgId });
    expect(updated?.customDomainConfig?.terms?.item).toBe("Pallet");
    expect(updated?.locale).toBe("hi");
    expect(updated?.currency).toBe("INR");
    expect(updated?.timezone).toBe("Asia/Kolkata");
  });
});
