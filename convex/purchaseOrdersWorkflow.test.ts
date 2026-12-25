import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("purchaseOrders partial receipts, price history, and reorder suggestions", () => {
  it("handles partial receipts, records supplier price history, and suppresses reorder suggestions while on order", async () => {
    const { a } = await seedWorld();

    const supplierId = await a.as.MANAGER.mutation(api.suppliers.createSupplier, {
      organizationId: a.orgId,
      name: "Acme Packaging Co",
    });

    const resourceId = await a.as.MANAGER.mutation(api.resources.createResource, {
      organizationId: a.orgId,
      name: "Shipping Cartons",
      type: "PACKAGING",
      stockQuantity: 10,
      minStockThreshold: 50,
      reorderQuantity: 100,
      unitCost: 2.5,
      supplierId,
    });

    // Before PO: reorder suggestion should appear
    const beforeSuggestions = await a.as.OPERATOR.query(api.purchaseOrders.getReorderSuggestions, {
      organizationId: a.orgId,
    });
    expect(beforeSuggestions).toHaveLength(1);
    expect(beforeSuggestions[0].suggestedQuantity).toBe(100);
    expect(beforeSuggestions[0].estimatedCost).toBe(250);

    // Create PO for 100 units
    const poId = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, {
      organizationId: a.orgId,
      resourceId,
      supplierId,
      quantity: 100,
      unitCost: 2.4,
    });
    await a.as.MANAGER.mutation(api.purchaseOrders.markOrdered, { id: poId });

    // While on order, effectiveStock = 10 + 100 >= 50 -> no duplicate reorder suggestion
    const duringSuggestions = await a.as.OPERATOR.query(api.purchaseOrders.getReorderSuggestions, {
      organizationId: a.orgId,
    });
    expect(duringSuggestions).toHaveLength(0);

    // Partial receipt of 40 units
    await a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: poId, quantity: 40 });
    let poList = await a.as.OPERATOR.query(api.purchaseOrders.listPurchaseOrders, {
      organizationId: a.orgId,
    });
    expect(poList[0].status).toBe("PARTIALLY_RECEIVED");
    expect(poList[0].receivedQuantity).toBe(40);

    // Over-receipt rejected
    await expectConvexError(
      a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: poId, quantity: 70 }),
      /only 60 remaining/
    );

    // Receive remaining 60 units
    await a.as.OPERATOR.mutation(api.purchaseOrders.receivePurchaseOrder, { id: poId, quantity: 60 });
    poList = await a.as.OPERATOR.query(api.purchaseOrders.listPurchaseOrders, {
      organizationId: a.orgId,
    });
    expect(poList[0].status).toBe("RECEIVED");

    const res = await a.as.OPERATOR.query(api.resources.getResource, { id: resourceId });
    expect(res.stockQuantity).toBe(110);

    // Supplier price history captured both receipts
    const history = await a.as.OPERATOR.query(api.purchaseOrders.getSupplierPriceHistory, {
      organizationId: a.orgId,
      resourceId,
    });
    expect(history).toHaveLength(2);
    expect(history[0].unitCost).toBe(2.4);
  });
});

it("an order without a supplier still records what was paid", async () => {
  const { a } = await seedWorld();
  const org = { organizationId: a.orgId };
  const resourceId = await a.as.MANAGER.mutation(api.resources.createResource, { ...org, name: "Tape", type: "PACKAGING", stockQuantity: 0 });
  const id = await a.as.MANAGER.mutation(api.purchaseOrders.createPurchaseOrder, { ...org, resourceId, quantity: 4, unitCost: 3 });
  await a.as.MANAGER.mutation(api.purchaseOrders.markOrdered, { id });
  await a.as.MANAGER.mutation(api.purchaseOrders.receivePurchaseOrder, { id });
  const [row] = await a.as.MANAGER.query(api.purchaseOrders.getSupplierPriceHistory, { ...org, resourceId });
  expect(row).toMatchObject({ unitCost: 3, quantity: 4 });
  expect(row.supplierName).toBeUndefined();
});
