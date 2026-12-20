import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import {
  expectConvexError,
  insertItem,
  insertResource,
  insertWarehouse,
  linkResource,
  seedWorld,
  snapshot,
} from "./test.setup";
import type { AsUser } from "./test.setup";
import type { Id } from "./_generated/dataModel";

async function world() {
  const w = await seedWorld();
  const { t, a } = w;
  const warehouseId = await insertWarehouse(t, a.orgId, { totalCapacity: 1000, usedCapacity: 0 });
  const itemId = await insertItem(t, a.orgId, { quantity: 500 });
  const resourceId = await insertResource(t, a.orgId, { stockQuantity: 1000 });
  await linkResource(t, itemId, resourceId, 1);
  const allocationId = await a.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, {
    itemId, warehouseId, quantity: 10, organizationId: a.orgId,
  });
  const extraItemId = await a.as.ADMIN.mutation(api.items.createItem, {
    name: "Org A Item", quantity: 100, organizationId: a.orgId,
  });
  const customFieldId = await a.as.ADMIN.mutation(api.customFields.createCustomField, {
    organizationId: a.orgId, name: "Lot Code", fieldType: "text", required: false,
  });
  const categoryId = await a.as.ADMIN.mutation(api.itemCategories.createCategory, {
    organizationId: a.orgId, name: "General",
  });
  const unitId = await a.as.ADMIN.mutation(api.units.createUnit, {
    organizationId: a.orgId, name: "Piece", symbol: "pcs", baseUnitSymbol: "pcs", conversionFactor: 1,
  });
  const lotId = await a.as.ADMIN.mutation(api.lots.createLot, {
    organizationId: a.orgId, itemId: extraItemId, lotNumber: "LOT-ORG-A", quantity: 10,
  });
  const salesOrderId = await a.as.ADMIN.mutation(api.salesOrders.createSalesOrder, {
    organizationId: a.orgId,
    orderNumber: "SO-ORG-A",
    customerName: "Org A Customer",
    lines: [{ itemId: extraItemId, warehouseId, quantity: 1 }],
  });
  const cycleCountId = await a.as.ADMIN.mutation(api.cycleCounts.createCycleCount, {
    organizationId: a.orgId,
    warehouseId,
    targets: [{ entityType: "resource", entityId: resourceId }],
  });
  const workOrderId = await a.as.ADMIN.mutation(api.workOrders.createWorkOrder, {
    organizationId: a.orgId,
    orderNumber: "WO-ORG-A",
    outputItemId: extraItemId,
    targetQuantity: 5,
  });
  const apiKeyRes = await a.as.ADMIN.mutation(api.integrations.createApiKey, {
    organizationId: a.orgId, name: "Org A Key", scopes: ["items:read"],
  });
  const webhookRes = await a.as.ADMIN.mutation(api.integrations.createWebhook, {
    organizationId: a.orgId, url: "https://example.com/hook", events: ["ALLOCATION_CREATED"],
  });
  const customRoleId = await a.as.ADMIN.mutation(api.permissions.createCustomRole, {
    organizationId: a.orgId, name: "Org A Role", permissions: ["item:read"],
  });
  const alertId = await t.run(async (ctx) =>
    ctx.db.insert("alerts", {
      organizationId: a.orgId, type: "SYSTEM_ALERT", title: "x", message: "y",
      severity: "info", read: false, dismissed: false, createdAt: Date.now(),
    })
  );
  return { ...w, warehouseId, itemId, extraItemId, customFieldId, categoryId, unitId, lotId, salesOrderId, cycleCountId, workOrderId, apiKeyId: apiKeyRes.id, webhookId: webhookRes.id, customRoleId, resourceId, allocationId, alertId };
}

type Ctx = Awaited<ReturnType<typeof world>>;
type Case = [string, (b: AsUser, c: Ctx) => Promise<unknown>];

const cases: Case[] = [
  // warehouses
  ["warehouses.listWarehouses", (b, c) => b.query(api.warehouses.listWarehouses, { organizationId: c.a.orgId })],
  ["warehouses.getWarehouse", (b, c) => b.query(api.warehouses.getWarehouse, { id: c.warehouseId })],
  ["warehouses.createWarehouse", (b, c) => b.mutation(api.warehouses.createWarehouse, { name: "n", location: "l", totalCapacity: 5, organizationId: c.a.orgId })],
  ["warehouses.updateWarehouse", (b, c) => b.mutation(api.warehouses.updateWarehouse, { id: c.warehouseId, name: "hacked" })],
  ["warehouses.deleteWarehouse", (b, c) => b.mutation(api.warehouses.deleteWarehouse, { id: c.warehouseId })],
  ["warehouses.getWarehouseUtilization", (b, c) => b.query(api.warehouses.getWarehouseUtilization, { id: c.warehouseId })],
  ["warehouses.getOrganizationWarehouseUtilization", (b, c) => b.query(api.warehouses.getOrganizationWarehouseUtilization, { organizationId: c.a.orgId })],
  ["warehouses.reconcileOrgCapacity", (b, c) => b.mutation(api.warehouses.reconcileOrgCapacity, { organizationId: c.a.orgId })],
  // custom fields
  ["customFields.listCustomFields", (b, c) => b.query(api.customFields.listCustomFields, { organizationId: c.a.orgId })],
  ["customFields.createCustomField", (b, c) => b.mutation(api.customFields.createCustomField, { organizationId: c.a.orgId, name: "Hack", fieldType: "text", required: false })],
  ["customFields.updateCustomField", (b, c) => b.mutation(api.customFields.updateCustomField, { id: c.customFieldId, name: "Hacked" })],
  ["customFields.deleteCustomField", (b, c) => b.mutation(api.customFields.deleteCustomField, { id: c.customFieldId })],
  // stock movements
  ["stockMovements.listStockMovements", (b, c) => b.query(api.stockMovements.listStockMovements, { organizationId: c.a.orgId })],
  // items
  ["items.listItems", (b, c) => b.query(api.items.listItems, { organizationId: c.a.orgId })],
  ["items.getItem", (b, c) => b.query(api.items.getItem, { id: c.extraItemId })],
  ["items.createItem", (b, c) => b.mutation(api.items.createItem, { name: "n", quantity: 1, organizationId: c.a.orgId })],
  ["items.updateItem", (b, c) => b.mutation(api.items.updateItem, { id: c.extraItemId, name: "hacked" })],
  ["items.updateItemStatus", (b, c) => b.mutation(api.items.updateItemStatus, { id: c.extraItemId, status: "STORED" })],
  ["items.deleteItem", (b, c) => b.mutation(api.items.deleteItem, { id: c.extraItemId })],
  ["items.getItemStatusDistribution", (b, c) => b.query(api.items.getItemStatusDistribution, { organizationId: c.a.orgId })],
  ["items.listItemVariants", (b, c) => b.query(api.items.listItemVariants, { parentItemId: c.extraItemId })],
  // item categories
  ["itemCategories.listCategories", (b, c) => b.query(api.itemCategories.listCategories, { organizationId: c.a.orgId })],
  ["itemCategories.createCategory", (b, c) => b.mutation(api.itemCategories.createCategory, { organizationId: c.a.orgId, name: "Hack" })],
  ["itemCategories.updateCategory", (b, c) => b.mutation(api.itemCategories.updateCategory, { id: c.categoryId, name: "Hacked" })],
  ["itemCategories.deleteCategory", (b, c) => b.mutation(api.itemCategories.deleteCategory, { id: c.categoryId })],
  // units
  ["units.listUnits", (b, c) => b.query(api.units.listUnits, { organizationId: c.a.orgId })],
  ["units.createUnit", (b, c) => b.mutation(api.units.createUnit, { organizationId: c.a.orgId, name: "Hack", symbol: "hk", baseUnitSymbol: "pcs", conversionFactor: 1 })],
  ["units.deleteUnit", (b, c) => b.mutation(api.units.deleteUnit, { id: c.unitId })],
  ["units.convertQuantity", (b, c) => b.query(api.units.convertQuantity, { quantity: 1, fromUnitId: c.unitId, toUnitId: c.unitId })],
  // items (legacy itemId fixture)
  ["items.listItems", (b, c) => b.query(api.items.listItems, { organizationId: c.a.orgId })],
  ["items.getItem", (b, c) => b.query(api.items.getItem, { id: c.itemId })],
  ["items.createItem", (b, c) => b.mutation(api.items.createItem, { name: "n", quantity: 1, organizationId: c.a.orgId })],
  ["items.updateItem", (b, c) => b.mutation(api.items.updateItem, { id: c.itemId, name: "hacked" })],
  ["items.updateItem (status only)", (b, c) => b.mutation(api.items.updateItem, { id: c.itemId, status: "STORED" })],
  ["items.updateItemStatus", (b, c) => b.mutation(api.items.updateItemStatus, { id: c.itemId, status: "STORED" })],
  ["items.deleteItem", (b, c) => b.mutation(api.items.deleteItem, { id: c.itemId })],
  ["items.getItemStatusDistribution", (b, c) => b.query(api.items.getItemStatusDistribution, { organizationId: c.a.orgId })],
  // resources
  ["resources.listResources", (b, c) => b.query(api.resources.listResources, { organizationId: c.a.orgId })],
  ["resources.getResource", (b, c) => b.query(api.resources.getResource, { id: c.resourceId })],
  ["resources.createResource", (b, c) => b.mutation(api.resources.createResource, { name: "n", type: "FERTILIZER", stockQuantity: 1, organizationId: c.a.orgId })],
  ["resources.updateResource", (b, c) => b.mutation(api.resources.updateResource, { id: c.resourceId, name: "hacked" })],
  ["resources.adjustStock", (b, c) => b.mutation(api.resources.adjustStock, { id: c.resourceId, delta: 5 })],
  ["resources.deleteResource", (b, c) => b.mutation(api.resources.deleteResource, { id: c.resourceId })],
  ["resources.linkResourceToItem (itemId)", (b, c) => b.mutation(api.resources.linkResourceToItem, { itemId: c.itemId, resourceId: c.resourceId, requiredQuantity: 9 })],
  ["resources.unlinkResourceFromItem (itemId)", (b, c) => b.mutation(api.resources.unlinkResourceFromItem, { itemId: c.itemId, resourceId: c.resourceId })],
  ["resources.getResourcesForItem (itemId)", (b, c) => b.query(api.resources.getResourcesForItem, { itemId: c.itemId })],
  ["resources.getItemsForResource", (b, c) => b.query(api.resources.getItemsForResource, { resourceId: c.resourceId })],
  ["resources.getResourceStockSummary", (b, c) => b.query(api.resources.getResourceStockSummary, { organizationId: c.a.orgId })],
  ["resources.listItemResources", (b, c) => b.query(api.resources.listItemResources, { organizationId: c.a.orgId })],
  ["resources.linkResourceToItem", (b, c) => b.mutation(api.resources.linkResourceToItem, { itemId: c.extraItemId, resourceId: c.resourceId, requiredQuantity: 2 })],
  ["resources.unlinkResourceFromItem", (b, c) => b.mutation(api.resources.unlinkResourceFromItem, { itemId: c.extraItemId, resourceId: c.resourceId })],
  ["resources.getResourcesForItem", (b, c) => b.query(api.resources.getResourcesForItem, { itemId: c.extraItemId })],
  // allocations
  ["allocations.allocateItemToWarehouse", (b, c) => b.mutation(api.allocations.allocateItemToWarehouse, { itemId: c.itemId, warehouseId: c.warehouseId, quantity: 1, organizationId: c.a.orgId })],
  ["allocations.deallocate", (b, c) => b.mutation(api.allocations.deallocate, { id: c.allocationId })],
  ["allocations.listAllocations", (b, c) => b.query(api.allocations.listAllocations, { organizationId: c.a.orgId })],
  ["allocations.getAllocationsForWarehouse", (b, c) => b.query(api.allocations.getAllocationsForWarehouse, { warehouseId: c.warehouseId })],
  ["allocations.getAllocationsForItem (itemId)", (b, c) => b.query(api.allocations.getAllocationsForItem, { itemId: c.itemId })],
  ["allocations.getAllocationsForItem", (b, c) => b.query(api.allocations.getAllocationsForItem, { itemId: c.extraItemId })],
  ["allocations.getAllocation", (b, c) => b.query(api.allocations.getAllocation, { id: c.allocationId })],
  ["allocations.getAllocationSummary", (b, c) => b.query(api.allocations.getAllocationSummary, { organizationId: c.a.orgId })],
  // alerts
  ["alerts.listAlerts", (b, c) => b.query(api.alerts.listAlerts, { organizationId: c.a.orgId })],
  ["alerts.getUnreadCount", (b, c) => b.query(api.alerts.getUnreadCount, { organizationId: c.a.orgId })],
  ["alerts.markAsRead", (b, c) => b.mutation(api.alerts.markAsRead, { id: c.alertId })],
  ["alerts.markAllAsRead", (b, c) => b.mutation(api.alerts.markAllAsRead, { organizationId: c.a.orgId })],
  ["alerts.dismissAlert", (b, c) => b.mutation(api.alerts.dismissAlert, { id: c.alertId })],
  ["alerts.deleteAlert", (b, c) => b.mutation(api.alerts.deleteAlert, { id: c.alertId })],
  ["alerts.clearDismissed", (b, c) => b.mutation(api.alerts.clearDismissed, { organizationId: c.a.orgId })],
  ["alerts.scanAlerts", (b, c) => b.mutation(api.alerts.scanAlerts, { organizationId: c.a.orgId })],
  ["alerts.listAlertRules", (b, c) => b.query(api.alerts.listAlertRules, { organizationId: c.a.orgId })],
  ["alerts.upsertAlertRule", (b, c) => b.mutation(api.alerts.upsertAlertRule, { organizationId: c.a.orgId, ruleType: "EXPIRY_WINDOW", enabled: true, thresholdValue: 14 })],
  // lots
  ["lots.listLots", (b, c) => b.query(api.lots.listLots, { organizationId: c.a.orgId })],
  ["lots.createLot", (b, c) => b.mutation(api.lots.createLot, { organizationId: c.a.orgId, itemId: c.extraItemId, lotNumber: "HACK", quantity: 1 })],
  ["lots.updateLotStatus", (b, c) => b.mutation(api.lots.updateLotStatus, { id: c.lotId, status: "QA_HOLD" })],
  ["lots.recallLookup", (b, c) => b.query(api.lots.recallLookup, { organizationId: c.a.orgId, lotNumber: "LOT-ORG-A" })],
  // barcodes
  ["barcodes.lookupByBarcode", (b, c) => b.query(api.barcodes.lookupByBarcode, { organizationId: c.a.orgId, code: "LOT-ORG-A" })],
  // sales orders
  ["salesOrders.listSalesOrders", (b, c) => b.query(api.salesOrders.listSalesOrders, { organizationId: c.a.orgId })],
  ["salesOrders.createSalesOrder", (b, c) => b.mutation(api.salesOrders.createSalesOrder, { organizationId: c.a.orgId, orderNumber: "SO-HACK", customerName: "Hack", lines: [{ itemId: c.extraItemId, warehouseId: c.warehouseId, quantity: 1 }] })],
  ["salesOrders.reserveSalesOrder", (b, c) => b.mutation(api.salesOrders.reserveSalesOrder, { id: c.salesOrderId })],
  ["salesOrders.getPickList", (b, c) => b.query(api.salesOrders.getPickList, { id: c.salesOrderId })],
  ["salesOrders.pickSalesOrder", (b, c) => b.mutation(api.salesOrders.pickSalesOrder, { id: c.salesOrderId })],
  ["salesOrders.shipSalesOrder", (b, c) => b.mutation(api.salesOrders.shipSalesOrder, { id: c.salesOrderId })],
  ["salesOrders.cancelSalesOrder", (b, c) => b.mutation(api.salesOrders.cancelSalesOrder, { id: c.salesOrderId })],
  // cycle counts
  ["cycleCounts.listCycleCounts", (b, c) => b.query(api.cycleCounts.listCycleCounts, { organizationId: c.a.orgId })],
  ["cycleCounts.createCycleCount", (b, c) => b.mutation(api.cycleCounts.createCycleCount, { organizationId: c.a.orgId, warehouseId: c.warehouseId, targets: [{ entityType: "resource", entityId: c.resourceId }] })],
  ["cycleCounts.submitCycleCount", (b, c) => b.mutation(api.cycleCounts.submitCycleCount, { id: c.cycleCountId, counts: [] })],
  ["cycleCounts.approveCycleCount", (b, c) => b.mutation(api.cycleCounts.approveCycleCount, { id: c.cycleCountId })],
  ["cycleCounts.rejectCycleCount", (b, c) => b.mutation(api.cycleCounts.rejectCycleCount, { id: c.cycleCountId })],
  // purchase orders (new queries)
  ["purchaseOrders.getSupplierPriceHistory", (b, c) => b.query(api.purchaseOrders.getSupplierPriceHistory, { organizationId: c.a.orgId })],
  ["purchaseOrders.getReorderSuggestions", (b, c) => b.query(api.purchaseOrders.getReorderSuggestions, { organizationId: c.a.orgId })],
  // work orders & BOM
  ["workOrders.getBomForItem", (b, c) => b.query(api.workOrders.getBomForItem, { itemId: c.extraItemId })],
  ["workOrders.listWorkOrders", (b, c) => b.query(api.workOrders.listWorkOrders, { organizationId: c.a.orgId })],
  ["workOrders.createWorkOrder", (b, c) => b.mutation(api.workOrders.createWorkOrder, { organizationId: c.a.orgId, orderNumber: "WO-HACK", outputItemId: c.extraItemId, targetQuantity: 1 })],
  ["workOrders.startWorkOrder", (b, c) => b.mutation(api.workOrders.startWorkOrder, { id: c.workOrderId })],
  ["workOrders.completeWorkOrder", (b, c) => b.mutation(api.workOrders.completeWorkOrder, { id: c.workOrderId })],
  ["workOrders.cancelWorkOrder", (b, c) => b.mutation(api.workOrders.cancelWorkOrder, { id: c.workOrderId })],
  // integrations
  ["integrations.listApiKeys", (b, c) => b.query(api.integrations.listApiKeys, { organizationId: c.a.orgId })],
  ["integrations.createApiKey", (b, c) => b.mutation(api.integrations.createApiKey, { organizationId: c.a.orgId, name: "Hack", scopes: ["*"] })],
  ["integrations.revokeApiKey", (b, c) => b.mutation(api.integrations.revokeApiKey, { id: c.apiKeyId })],
  ["integrations.listWebhooks", (b, c) => b.query(api.integrations.listWebhooks, { organizationId: c.a.orgId })],
  ["integrations.createWebhook", (b, c) => b.mutation(api.integrations.createWebhook, { organizationId: c.a.orgId, url: "https://hack.example.com", events: ["ALLOCATION_CREATED"] })],
  ["integrations.toggleWebhook", (b, c) => b.mutation(api.integrations.toggleWebhook, { id: c.webhookId, enabled: false })],
  ["integrations.deleteWebhook", (b, c) => b.mutation(api.integrations.deleteWebhook, { id: c.webhookId })],
  // custom roles & warehouse permissions
  ["permissions.listCustomRoles", (b, c) => b.query(api.permissions.listCustomRoles, { organizationId: c.a.orgId })],
  ["permissions.createCustomRole", (b, c) => b.mutation(api.permissions.createCustomRole, { organizationId: c.a.orgId, name: "Hack", permissions: [] })],
  ["permissions.deleteCustomRole", (b, c) => b.mutation(api.permissions.deleteCustomRole, { id: c.customRoleId })],
  ["permissions.listWarehousePermissions", (b, c) => b.query(api.permissions.listWarehousePermissions, { organizationId: c.a.orgId })],
  ["permissions.setWarehousePermission", (b, c) => b.mutation(api.permissions.setWarehousePermission, { organizationId: c.a.orgId, userId: c.a.userIds.OPERATOR, warehouseId: c.warehouseId, canRead: true, canWrite: true })],
  // notifications
  ["notifications.listNotificationDeliveries", (b, c) => b.query(api.notifications.listNotificationDeliveries, { organizationId: c.a.orgId })],
  ["notifications.sendTestNotification", (b, c) => b.mutation(api.notifications.sendTestNotification, { organizationId: c.a.orgId })],
  // dashboard layouts
  ["dashboardLayouts.getDashboardLayout", (b, c) => b.query(api.dashboardLayouts.getDashboardLayout, { organizationId: c.a.orgId })],
  ["dashboardLayouts.saveDashboardLayout", (b, c) => b.mutation(api.dashboardLayouts.saveDashboardLayout, { organizationId: c.a.orgId, scope: "org", widgets: [] })],
  // saved views
  ["savedViews.listSavedViews", (b, c) => b.query(api.savedViews.listSavedViews, { organizationId: c.a.orgId, entity: "items" })],
  ["savedViews.createSavedView", (b, c) => b.mutation(api.savedViews.createSavedView, { organizationId: c.a.orgId, entity: "items", name: "Hack", shared: false })],
  // governance
  ["governance.softDeleteItem", (b, c) => b.mutation(api.governance.softDeleteItem, { id: c.extraItemId })],
  ["governance.restoreItem", (b, c) => b.mutation(api.governance.restoreItem, { id: c.extraItemId })],
  ["governance.exportOrganizationData", (b, c) => b.query(api.governance.exportOrganizationData, { organizationId: c.a.orgId })],
  ["governance.exportOrganizationPage", (b, c) => b.query(api.governance.exportOrganizationPage, { organizationId: c.a.orgId, table: "items" })],
  ["governance.purgeOrgExpiredRecords", (b, c) => b.mutation(api.governance.purgeOrgExpiredRecords, { organizationId: c.a.orgId, retentionDays: 30 })],
  ["orgDeletion.gdprDeleteOrganization", (b, c) => b.action(api.orgDeletion.gdprDeleteOrganization, { organizationId: c.a.orgId, confirmName: "Org A", password: "whatever-123" })],
  // audit logs
  ["auditLogs.listAuditLogs", (b, c) => b.query(api.auditLogs.listAuditLogs, { organizationId: c.a.orgId })],
  ["auditLogs.getRecentActivity", (b, c) => b.query(api.auditLogs.getRecentActivity, { organizationId: c.a.orgId })],
  // reports
  ["reports.getWarehouseReport", (b, c) => b.query(api.reports.getWarehouseReport, { organizationId: c.a.orgId })],
  ["reports.getAllocationReport", (b, c) => b.query(api.reports.getAllocationReport, { organizationId: c.a.orgId })],
  ["reports.getResourceUsageReport", (b, c) => b.query(api.reports.getResourceUsageReport, { organizationId: c.a.orgId })],
  ["reports.getItemReport", (b, c) => b.query(api.reports.getItemReport, { organizationId: c.a.orgId })],
  ["reports.getDashboardSummary", (b, c) => b.query(api.reports.getDashboardSummary, { organizationId: c.a.orgId })],
  ["reports.getValuationReport", (b, c) => b.query(api.reports.getValuationReport, { organizationId: c.a.orgId })],
];

describe("cross-organization isolation (org B user, org A ids)", () => {
  for (const role of ["ADMIN", "MANAGER", "OPERATOR"] as const) {
    it.each(cases)(`${role} of org B is rejected: %s`, async (_name, run) => {
      const c = await world();
      const before = await snapshot(c.t);
      await expectConvexError(run(c.b.as[role], c));
      expect(await snapshot(c.t)).toEqual(before);
    });
  }

  it("org B cannot allocate org A's warehouse/item even with its own organizationId", async () => {
    const c = await world();
    const bWarehouse = await insertWarehouse(c.t, c.b.orgId);
    const bItem = await insertItem(c.t, c.b.orgId);
    const before = await snapshot(c.t);
    await expectConvexError(
      c.b.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, { itemId: c.itemId, warehouseId: bWarehouse, quantity: 1, organizationId: c.b.orgId }),
      /Item not found/
    );
    await expectConvexError(
      c.b.as.ADMIN.mutation(api.allocations.allocateItemToWarehouse, { itemId: bItem, warehouseId: c.warehouseId, quantity: 1, organizationId: c.b.orgId }),
      /Warehouse not found/
    );
    expect(await snapshot(c.t)).toEqual(before);
  });

  it("org B cannot link org A's resource to its own item", async () => {
    const c = await world();
    const bItem = await insertItem(c.t, c.b.orgId);
    await expectConvexError(
      c.b.as.ADMIN.mutation(api.resources.linkResourceToItem, { itemId: bItem, resourceId: c.resourceId, requiredQuantity: 1 }),
      /Resource not found/
    );
  });

  it("id-based audit queries return nothing from another org instead of leaking", async () => {
    const c = await world();
    const byEntity = await c.b.as.ADMIN.query(api.auditLogs.getLogsForEntity, { entityType: "allocation", entityId: c.allocationId });
    expect(byEntity).toEqual([]);
    const byUser = await c.b.as.ADMIN.query(api.auditLogs.getLogsByUser, { userId: c.a.userIds.ADMIN });
    expect(byUser).toEqual([]);
    // sanity: org A itself sees them
    const own = await c.a.as.ADMIN.query(api.auditLogs.getLogsForEntity, { entityType: "allocation", entityId: c.allocationId });
    expect(own.length).toBeGreaterThan(0);
  });

  it("unauthenticated callers are rejected", async () => {
    const c = await world();
    await expectConvexError(c.t.query(api.warehouses.listWarehouses, { organizationId: c.a.orgId }), /Not authenticated/);
  });

  it("a deleted warehouse id reports not found for org members (no throw of non-Convex errors)", async () => {
    const c = await world();
    const id: Id<"warehouses"> = await insertWarehouse(c.t, c.a.orgId);
    await c.t.run(async (ctx) => ctx.db.delete(id));
    await expectConvexError(c.a.as.ADMIN.query(api.warehouses.getWarehouse, { id }), /not found/);
  });
});
