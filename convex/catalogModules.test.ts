// Tests for catalogue modules that had none: suppliers, units, categories, saved views, storage bins.
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertResource, insertWarehouse, seedWorld } from "./test.setup";

describe("suppliers", () => {
  it("managers manage them, operators only read, other organizations see nothing", async () => {
    const { a, b } = await seedWorld();
    const id = await a.as.MANAGER.mutation(api.suppliers.createSupplier, { organizationId: a.orgId, name: "Acme" });
    await expectConvexError(a.as.OPERATOR.mutation(api.suppliers.createSupplier, { organizationId: a.orgId, name: "X" }), /Permission denied/);
    expect(await a.as.OPERATOR.query(api.suppliers.listSuppliers, { organizationId: a.orgId })).toHaveLength(1);
    await expectConvexError(b.as.ADMIN.query(api.suppliers.listSuppliers, { organizationId: a.orgId }));
    await expectConvexError(b.as.ADMIN.mutation(api.suppliers.deleteSupplier, { id }));
  });

  it("a supplier on an open purchase order cannot be deleted", async () => {
    const { t, a } = await seedWorld();
    const resourceId = await insertResource(t, a.orgId);
    const supplierId = await a.as.MANAGER.mutation(api.suppliers.createSupplier, { organizationId: a.orgId, name: "Acme" });
    await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, { organizationId: a.orgId, resourceId, supplierId, quantity: 5 });
    await expectConvexError(a.as.MANAGER.mutation(api.suppliers.deleteSupplier, { id: supplierId }), /purchase order/);
  });
});

describe("units", () => {
  it("converts between units, rejects duplicates and bad factors", async () => {
    const { a } = await seedWorld();
    const kg = await a.as.MANAGER.mutation(api.units.createUnit, { organizationId: a.orgId, name: "Kilogram", symbol: "kg", baseUnitSymbol: "g", conversionFactor: 1000 });
    const g = await a.as.MANAGER.mutation(api.units.createUnit, { organizationId: a.orgId, name: "Gram", symbol: "g", baseUnitSymbol: "g", conversionFactor: 1 });
    const res = await a.as.OPERATOR.query(api.units.convertQuantity, { quantity: 2, fromUnitId: kg, toUnitId: g });
    expect(res.quantity).toBe(2000);
    await expectConvexError(a.as.MANAGER.mutation(api.units.createUnit, { organizationId: a.orgId, name: "K", symbol: "kg", baseUnitSymbol: "g", conversionFactor: 5 }), /already exists/);
    await expectConvexError(a.as.MANAGER.mutation(api.units.createUnit, { organizationId: a.orgId, name: "Z", symbol: "z", baseUnitSymbol: "g", conversionFactor: 0 }), /greater than 0/);
    await expectConvexError(a.as.OPERATOR.mutation(api.units.createUnit, { organizationId: a.orgId, name: "Q", symbol: "q", baseUnitSymbol: "g", conversionFactor: 1 }), /Permission denied/);
  });

  it("cannot convert units of another organization", async () => {
    const { a, b } = await seedWorld();
    const mine = await a.as.MANAGER.mutation(api.units.createUnit, { organizationId: a.orgId, name: "Kg", symbol: "kg", baseUnitSymbol: "g", conversionFactor: 1000 });
    const theirs = await b.as.MANAGER.mutation(api.units.createUnit, { organizationId: b.orgId, name: "Kg", symbol: "kg", baseUnitSymbol: "g", conversionFactor: 1000 });
    await expectConvexError(a.as.OPERATOR.query(api.units.convertQuantity, { quantity: 1, fromUnitId: mine, toUnitId: theirs }));
  });
});

describe("item categories", () => {
  it("blocks cycles, self-parenting, and deleting a category that has children", async () => {
    const { a } = await seedWorld();
    const mk = (name: string, parentId?: never) => a.as.MANAGER.mutation(api.itemCategories.createCategory, { organizationId: a.orgId, name, parentId });
    const root = await mk("Root");
    const child = await a.as.MANAGER.mutation(api.itemCategories.createCategory, { organizationId: a.orgId, name: "Child", parentId: root });
    await expectConvexError(a.as.MANAGER.mutation(api.itemCategories.updateCategory, { id: root, parentId: root }), /own parent/);
    await expectConvexError(a.as.MANAGER.mutation(api.itemCategories.updateCategory, { id: root, parentId: child }), /cycle/);
    await expectConvexError(a.as.MANAGER.mutation(api.itemCategories.deleteCategory, { id: root }), /child categories/);
    await a.as.MANAGER.mutation(api.itemCategories.deleteCategory, { id: child });
    await a.as.MANAGER.mutation(api.itemCategories.deleteCategory, { id: root });
  });

  it("a parent from another organization is refused", async () => {
    const { a, b } = await seedWorld();
    const theirs = await b.as.MANAGER.mutation(api.itemCategories.createCategory, { organizationId: b.orgId, name: "Theirs" });
    await expectConvexError(a.as.MANAGER.mutation(api.itemCategories.createCategory, { organizationId: a.orgId, name: "Mine", parentId: theirs }), /Parent category not found/);
  });
});

describe("saved views", () => {
  it("only the owner or an admin can delete a view", async () => {
    const { a } = await seedWorld();
    const id = await a.as.MANAGER.mutation(api.savedViews.createSavedView, { organizationId: a.orgId, entity: "items", name: "Low stock", shared: true });
    await expectConvexError(a.as.OPERATOR.mutation(api.savedViews.deleteSavedView, { id }), /only the view owner/);
    await a.as.ADMIN.mutation(api.savedViews.deleteSavedView, { id });
  });

  it("private views are not listed for other users", async () => {
    const { a } = await seedWorld();
    await a.as.MANAGER.mutation(api.savedViews.createSavedView, { organizationId: a.orgId, entity: "items", name: "Mine", shared: false });
    expect(await a.as.OPERATOR.query(api.savedViews.listSavedViews, { organizationId: a.orgId, entity: "items" })).toHaveLength(0);
    expect(await a.as.MANAGER.query(api.savedViews.listSavedViews, { organizationId: a.orgId, entity: "items" })).toHaveLength(1);
  });
});

describe("storage bins", () => {
  it("rejects a second bin with the same code in one warehouse, but allows it in another", async () => {
    const { t, a } = await seedWorld();
    const w1 = await insertWarehouse(t, a.orgId, { name: "W1" });
    const w2 = await insertWarehouse(t, a.orgId, { name: "W2" });
    await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w1, code: "A-01" });
    await expectConvexError(a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w1, code: " A-01 " }), /already exists/);
    await a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w2, code: "A-01" });
  });

  it("validates code and capacity, and keeps organizations apart", async () => {
    const { t, a, b } = await seedWorld();
    const w1 = await insertWarehouse(t, a.orgId);
    await expectConvexError(a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w1, code: " " }), /1–50/);
    await expectConvexError(a.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w1, code: "X", capacity: 0 }), /greater than 0/);
    await expectConvexError(b.as.MANAGER.mutation(api.storageBins.createBin, { warehouseId: w1, code: "X" }));
  });
});
