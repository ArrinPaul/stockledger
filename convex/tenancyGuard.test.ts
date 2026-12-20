import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import {
  expectConvexError,
  insertResource,
  insertWarehouse,
  seedWorld,
} from "./test.setup";

// authSessions / authTokens hold credentials keyed by userId. They are only touched by
// internal functions in convex/authInternal.ts and never returned to clients.
const SCHEMA_TENANCY_ALLOWLIST = new Set(["users", "organizations", "rateLimits", "authSessions", "authTokens", "contactMessages", "errorReports"]);
const RAW_FUNCTION_ALLOWLIST = new Set([
  "auth.ts",
  "authApi.ts", // public sign-in actions run before any organization exists
  "organizations.ts",
  "rateLimiting.ts",
]);

describe("tenancyGuard: schema & wrapper enforcement", () => {
  it("every business table has organizationId and a by_organization index", () => {
    const tables = (schema as unknown as {
      tables: Record<
        string,
        {
          validator: { fields: Record<string, unknown> };
          indexes: { indexDescriptor: string; fields: string[] }[];
        }
      >;
    }).tables;

    const missingOrgField: string[] = [];
    const missingOrgIndex: string[] = [];

    for (const [tableName, tableDef] of Object.entries(tables)) {
      if (SCHEMA_TENANCY_ALLOWLIST.has(tableName)) continue;
      const fields = tableDef.validator?.fields ?? {};
      if (!("organizationId" in fields)) {
        missingOrgField.push(tableName);
      }
      const hasByOrg = (tableDef.indexes ?? []).some(
        (idx) =>
          idx.indexDescriptor === "by_organization" &&
          idx.fields[0] === "organizationId"
      );
      if (!hasByOrg) {
        missingOrgIndex.push(tableName);
      }
    }

    expect(missingOrgField, "Tables missing organizationId").toEqual([]);
    expect(missingOrgIndex, "Tables missing by_organization index").toEqual([]);
  });

  it("all business Convex modules use orgQuery / orgMutation wrappers instead of raw query / mutation", () => {
    const convexDir = path.resolve(__dirname);
    const files = fs
      .readdirSync(convexDir)
      .filter(
        (f) =>
          f.endsWith(".ts") &&
          !f.endsWith(".test.ts") &&
          f !== "test.setup.ts" &&
          f !== "schema.ts" &&
          f !== "auth.config.ts" &&
          f !== "crons.ts" &&
          f !== "http.ts" &&
          !RAW_FUNCTION_ALLOWLIST.has(f)
      );

    const violations: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(path.join(convexDir, file), "utf8");
      const lines = src.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (/^export\s+const\s+\w+\s*=\s*(query|mutation)\s*\(/.test(lines[i])) {
          violations.push(`${file}:${i + 1} (${lines[i].trim()})`);
        }
      }
    }

    expect(violations, "Functions bypassing orgQuery/orgMutation").toEqual([]);
  });
});

describe("tenancyGuard: unauthenticated & no-org rejection", () => {
  it("rejects unauthenticated callers across core modules", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(t.query(api.warehouses.listWarehouses, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.items.listItems, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.suppliers.listSuppliers, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.allocations.listAllocations, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.transfers.listTransfers, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.purchaseOrders.listPurchaseOrders, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.salesOrders.listSalesOrders, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.cycleCounts.listCycleCounts, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.workOrders.listWorkOrders, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.lots.listLots, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.customFields.listCustomFields, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.dashboardLayouts.getDashboardLayout, { organizationId: a.orgId }), /Not authenticated/);
    await expectConvexError(t.query(api.savedViews.listSavedViews, { organizationId: a.orgId, entity: "items" }), /Not authenticated/);
  });

  it("rejects authenticated callers with no organizationId", async () => {
    const { t, a } = await seedWorld();
    const now = Date.now();
    const noOrgId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        email: "noorg@test.local",
        name: "No Org",
        role: "ADMIN",
        createdAt: now,
        updatedAt: now,
      });
    });
    const asNoOrg = t.withIdentity({ subject: noOrgId, email: "noorg@test.local", name: "No Org" });
    await expectConvexError(
      asNoOrg.query(api.items.listItems, { organizationId: a.orgId }),
      /do not belong to an organization/
    );
    await expectConvexError(
      asNoOrg.query(api.warehouses.listWarehouses, { organizationId: a.orgId }),
      /do not belong to an organization/
    );
  });
});

describe("tenancyGuard: parameterized cross-org isolation", () => {
  it("org B gets empty lists on own orgId and errors on org A ids across all entity modules", async () => {
    const w = await seedWorld();
    const { t, a, b } = w;
    const whA = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });
    const resA = await insertResource(t, a.orgId, { stockQuantity: 100 });
    const supA = await a.as.ADMIN.mutation(api.suppliers.createSupplier, {
      organizationId: a.orgId,
      name: "Supplier A",
    });
    const binA = await a.as.ADMIN.mutation(api.storageBins.createBin, {
      warehouseId: whA,
      code: "BIN-A1",
    });
    const itemA = await a.as.ADMIN.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Item A",
      quantity: 50,
    });
    const allocA = await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, {
      organizationId: a.orgId,
      itemId: itemA,
      warehouseId: whA,
      quantity: 10,
    });
    const lotA = await a.as.ADMIN.mutation(api.lots.createLot, {
      organizationId: a.orgId,
      itemId: itemA,
      lotNumber: "LOT-A1",
      quantity: 10,
    });
    const poA = await a.as.ADMIN.mutation(api.purchaseOrders.createPurchaseOrder, {
      organizationId: a.orgId,
      resourceId: resA,
      supplierId: supA,
      quantity: 20,
    });
    const soA = await a.as.ADMIN.mutation(api.salesOrders.createSalesOrder, {
      organizationId: a.orgId,
      orderNumber: "SO-A1",
      customerName: "Cust A",
      lines: [{ itemId: itemA, warehouseId: whA, quantity: 2 }],
    });
    const ccA = await a.as.ADMIN.mutation(api.cycleCounts.createCycleCount, {
      organizationId: a.orgId,
      warehouseId: whA,
      targets: [{ entityType: "item", entityId: itemA }],
    });
    const woA = await a.as.ADMIN.mutation(api.workOrders.createWorkOrder, {
      organizationId: a.orgId,
      orderNumber: "WO-A1",
      outputItemId: itemA,
      targetQuantity: 5,
    });
    const cfA = await a.as.ADMIN.mutation(api.customFields.createCustomField, {
      organizationId: a.orgId,
      name: "Field A",
      fieldType: "text",
      required: false,
    });
    const catA = await a.as.ADMIN.mutation(api.itemCategories.createCategory, {
      organizationId: a.orgId,
      name: "Cat A",
    });
    const unitA = await a.as.ADMIN.mutation(api.units.createUnit, {
      organizationId: a.orgId,
      name: "Kilogram",
      symbol: "kg",
      baseUnitSymbol: "kg",
      conversionFactor: 1,
    });

    // Org B listing its own orgId sees zero rows from Org A
    expect(await b.as.ADMIN.query(api.warehouses.listWarehouses, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.storageBins.listBins, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.suppliers.listSuppliers, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.items.listItems, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.resources.listResources, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.allocations.listAllocations, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.transfers.listTransfers, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.purchaseOrders.listPurchaseOrders, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.salesOrders.listSalesOrders, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.cycleCounts.listCycleCounts, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.workOrders.listWorkOrders, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.lots.listLots, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.customFields.listCustomFields, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.itemCategories.listCategories, { organizationId: b.orgId })).toEqual([]);
    expect(await b.as.ADMIN.query(api.units.listUnits, { organizationId: b.orgId })).toEqual([]);

    // Org B attempting get / update / delete on Org A doc IDs is rejected
    await expectConvexError(b.as.ADMIN.query(api.warehouses.getWarehouse, { id: whA }));
    await expectConvexError(b.as.ADMIN.mutation(api.warehouses.updateWarehouse, { id: whA, name: "Hack" }));
    await expectConvexError(b.as.ADMIN.mutation(api.warehouses.deleteWarehouse, { id: whA }));
    await expectConvexError(b.as.ADMIN.query(api.storageBins.listBinsByWarehouse, { warehouseId: whA }));
    await expectConvexError(b.as.ADMIN.mutation(api.storageBins.deleteBin, { id: binA }));
    await expectConvexError(b.as.ADMIN.mutation(api.suppliers.deleteSupplier, { id: supA }));
    await expectConvexError(b.as.ADMIN.query(api.items.getItem, { id: itemA }));
    await expectConvexError(b.as.ADMIN.mutation(api.items.updateItem, { id: itemA, name: "Hack" }));
    await expectConvexError(b.as.ADMIN.mutation(api.items.deleteItem, { id: itemA }));
    await expectConvexError(b.as.ADMIN.query(api.resources.getResource, { id: resA }));
    await expectConvexError(b.as.ADMIN.mutation(api.resources.updateResource, { id: resA, name: "Hack" }));
    await expectConvexError(b.as.ADMIN.mutation(api.resources.deleteResource, { id: resA }));
    await expectConvexError(b.as.ADMIN.query(api.allocations.getAllocation, { id: allocA }));
    await expectConvexError(b.as.ADMIN.mutation(api.allocations.deallocate, { id: allocA }));
    await expectConvexError(b.as.ADMIN.mutation(api.lots.updateLotStatus, { id: lotA, status: "RECALLED" }));
    await expectConvexError(b.as.ADMIN.mutation(api.purchaseOrders.markOrdered, { id: poA }));
    await expectConvexError(b.as.ADMIN.mutation(api.purchaseOrders.cancelPurchaseOrder, { id: poA }));
    await expectConvexError(b.as.ADMIN.query(api.salesOrders.getPickList, { id: soA }));
    await expectConvexError(b.as.ADMIN.mutation(api.salesOrders.cancelSalesOrder, { id: soA }));
    await expectConvexError(b.as.ADMIN.mutation(api.cycleCounts.rejectCycleCount, { id: ccA }));
    await expectConvexError(b.as.ADMIN.mutation(api.workOrders.cancelWorkOrder, { id: woA }));
    await expectConvexError(b.as.ADMIN.mutation(api.customFields.updateCustomField, { id: cfA, name: "Hack" }));
    await expectConvexError(b.as.ADMIN.mutation(api.customFields.deleteCustomField, { id: cfA }));
    await expectConvexError(b.as.ADMIN.mutation(api.itemCategories.deleteCategory, { id: catA }));
    await expectConvexError(b.as.ADMIN.mutation(api.units.deleteUnit, { id: unitA }));
  });
});

describe("finding 17: restricted users in transfers and allocation totals", () => {
  it("sees and cancels only what touches warehouses they may use", async () => {
    const { t, a } = await seedWorld();
    const w1 = await insertWarehouse(t, a.orgId, { name: "W1" });
    const w2 = await insertWarehouse(t, a.orgId, { name: "W2" });
    const w3 = await insertWarehouse(t, a.orgId, { name: "W3" });
    const itemId = await t.run((ctx) => ctx.db.insert("items", { name: "X", quantity: 100, status: "PLANTED", organizationId: a.orgId, createdAt: 1, updatedAt: 1 }));
    for (const wh of [w2, w3]) {
      await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, { itemId, warehouseId: wh, quantity: 10, organizationId: a.orgId });
    }
    const hidden = await a.as.ADMIN.mutation(api.transfers.createTransfer, { itemId, fromWarehouseId: w2, toWarehouseId: w3, quantity: 5, organizationId: a.orgId });
    await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, {
      organizationId: a.orgId, userId: a.userIds.OPERATOR, warehouseId: w1, canRead: true, canWrite: true,
    });
    expect(await a.as.OPERATOR.query(api.transfers.listTransfers, { organizationId: a.orgId })).toHaveLength(0);
    await expectConvexError(a.as.OPERATOR.mutation(api.transfers.cancelTransfer, { id: hidden }), /Warehouse access denied/);
    const summary = await a.as.OPERATOR.query(api.allocations.getAllocationSummary, { organizationId: a.orgId });
    expect(summary.totalQuantityAllocated).toBe(0);
    const admin = await a.as.ADMIN.query(api.allocations.getAllocationSummary, { organizationId: a.orgId });
    expect(admin.totalQuantityAllocated).toBeGreaterThan(0);
  });
});

describe("tenancyGuard: warehouse-restricted user isolation", () => {
  it("restricted user cannot read or write another warehouse", async () => {
    const { a, t } = await seedWorld();
    const whA = await insertWarehouse(t, a.orgId, { name: "WH-A", totalCapacity: 500 });
    const whB = await insertWarehouse(t, a.orgId, { name: "WH-B", totalCapacity: 500 });
    const itemId = await a.as.ADMIN.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Pallets",
      quantity: 100,
    });
    const allocB = await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, {
      organizationId: a.orgId,
      itemId,
      warehouseId: whB,
      quantity: 15,
    });

    // Restrict OPERATOR to whA only (read + write)
    await a.as.ADMIN.mutation(api.permissions.setWarehousePermission, {
      organizationId: a.orgId,
      userId: a.userIds.OPERATOR,
      warehouseId: whA,
      canRead: true,
      canWrite: true,
    });

    // List queries filter out whB
    const visibleWh = await a.as.OPERATOR.query(api.warehouses.listWarehouses, { organizationId: a.orgId });
    expect(visibleWh.map((w) => w._id)).toEqual([whA]);
    const visibleAllocs = await a.as.OPERATOR.query(api.allocations.listAllocations, { organizationId: a.orgId });
    expect(visibleAllocs).toEqual([]);

    // Direct reads on whB fail
    await expectConvexError(a.as.OPERATOR.query(api.warehouses.getWarehouse, { id: whB }), /Warehouse access denied/);
    await expectConvexError(
      a.as.OPERATOR.query(api.warehouses.getWarehouseUtilization, { id: whB }),
      /Warehouse access denied/
    );
    await expectConvexError(
      a.as.OPERATOR.query(api.allocations.getAllocationsForWarehouse, { warehouseId: whB }),
      /Warehouse access denied/
    );
    await expectConvexError(a.as.OPERATOR.query(api.allocations.getAllocation, { id: allocB }), /Warehouse access denied/);

    // Direct writes on whB fail
    await expectConvexError(
      a.as.OPERATOR.mutation(api.allocations.allocateItemToWarehouse, {
        organizationId: a.orgId,
        itemId,
        warehouseId: whB,
        quantity: 5,
      }),
      /Warehouse access denied/
    );
    await expectConvexError(a.as.OPERATOR.mutation(api.allocations.deallocate, { id: allocB }), /Warehouse access denied/);
    await expectConvexError(
      a.as.OPERATOR.mutation(api.transfers.createTransfer, {
        organizationId: a.orgId,
        itemId,
        fromWarehouseId: whB,
        toWarehouseId: whA,
        quantity: 5,
      }),
      /Warehouse access denied/
    );
  });
});
