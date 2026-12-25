import { TERMS_VERSION } from "../../convex/lib/legal";
const day = 86_400_000;
const now = Date.now();
const ORG = "org1";

export const user = { _id: "u1", email: "asha@demo.example", name: "Asha Verma", role: "ADMIN", organizationId: ORG, policiesAcceptedVersion: TERMS_VERSION, createdAt: now - 90 * day };
export const organization = { _id: ORG, name: "Verma Traders", industry: "GENERAL", capacityWarningPct: 75, capacityCriticalPct: 90, valuationMethod: "FIFO", currency: "INR", timezone: "Asia/Kolkata", createdAt: now - 90 * day };

export const warehouses = [
  { _id: "w1", name: "Bay A", location: "Pune, main yard", totalCapacity: 240, usedCapacity: 148, organizationId: ORG, createdAt: now - 80 * day },
  { _id: "w2", name: "Bay B", location: "Pune, main yard", totalCapacity: 240, usedCapacity: 240, organizationId: ORG, createdAt: now - 80 * day },
  { _id: "w3", name: "Cold room", location: "Pune, rear block", totalCapacity: 100, usedCapacity: 38, organizationId: ORG, createdAt: now - 60 * day },
];

const names = ["Bearing 6204", "Hydraulic hose 2m", "Cable ties 300mm", "Pallet wrap 500mm", "Gasket kit G-12", "Safety gloves M", "Label roll 100x50", "Oil filter OF-77", "Brake pad set", "Packing tape 48mm"];
const statuses = ["STORED", "STORED", "INBOUND", "READY", "QA_HOLD", "STORED", "DISPATCHED", "STORED", "READY", "STORED"];
export const items = names.map((name, i) => ({
  _id: `i${i}`, name, sku: `SKU-${1040 + i}`, category: ["Parts", "Packaging", "Safety"][i % 3], unit: "pcs", unitCost: 40 + i * 13,
  quantity: [420, 12, 0, 88, 30, 260, 15, 74, 9, 150][i], status: statuses[i], organizationId: ORG, createdAt: now - (60 - i * 4) * day,
}));

export const resources = [
  { _id: "r1", name: "Steel stock 12mm", type: "RAW_MATERIAL", stockQuantity: 320, unit: "kg", unitCost: 62, minStockThreshold: 100, reorderQuantity: 200, organizationId: ORG },
  { _id: "r2", name: "Packaging film", type: "PACKAGING", stockQuantity: 14, unit: "rolls", unitCost: 410, minStockThreshold: 20, reorderQuantity: 40, organizationId: ORG },
  { _id: "r3", name: "Cutting oil", type: "CONSUMABLE", stockQuantity: 45, unit: "L", unitCost: 150, minStockThreshold: 30, reorderQuantity: 60, organizationId: ORG },
];
export const itemResources = [{ _id: "ir1", itemId: "i0", resourceId: "r1", requiredQuantity: 2 }];

export const allocations = items.slice(0, 6).map((it, i) => ({
  _id: `a${i}`, itemId: it._id, warehouseId: warehouses[i % 3]._id, allocatedQuantity: 20 + i * 11, batchNumber: `B-${200 + i}`, createdBy: "u1",
  organizationId: ORG, createdAt: now - i * day, itemName: it.name, warehouseName: warehouses[i % 3].name, createdByName: "Asha Verma",
}));

export const auditLogs = ["created item", "allocated stock", "adjusted count", "approved count", "invited member", "updated warehouse"].map((action, i) => ({
  _id: `l${i}`, action, entityType: ["item", "allocation", "count", "count", "user", "warehouse"][i], entityId: `x${i}`, performedBy: "u1", performedByName: "Asha Verma", timestamp: now - i * 3_600_000 * 5,
}));

const dashboardSummary = {
  summary: { totalWarehouses: 3, totalItems: 10, totalAllocations: 6, avgUtilization: 73.4 },
  warehouseUtilization: warehouses.map((w) => ({ name: w.name, utilization: Math.round((w.usedCapacity / w.totalCapacity) * 100) })),
  resourceStatus: { inStock: 1, lowStock: 2, outOfStock: 0 },
};

export const byFunction: Record<string, unknown> = {
  "auth:getCurrentUser": user,
  "usage:getUsage": {
    held: [["members", 4, 25], ["warehouses", 3, 50], ["items", 10, 5000], ["resources", 3, 1000], ["suppliers", 2, 500], ["apiKeys", 1, 10], ["webhooks", 8, 10]].map(([key, used, limit]) => ({ key, used, limit })),
    daily: [{ key: "emails", used: 12, limit: 50 }, { key: "apiCalls", used: 340, limit: 5000 }],
  },
  "organizations:listOrganizations": [{ ...organization, role: "ADMIN" }],
  "organizations:getOrganization": organization,
  "warehouses:listWarehouses": warehouses,
  "items:listItems": items,
  "resources:listResources": resources,
  "alerts:getUnreadCount": 0,
  "cycleCounts:listCycleCounts": [
    {
      _id: "cc1", organizationId: ORG, warehouseId: "w1", warehouseName: "Bay A", status: "OPEN", createdBy: "u1", createdAt: now - day, updatedAt: now - day,
    },
  ],
  "cycleCounts:listCountLines": [
    { _id: "cl1", entityType: "item", entityId: "i0", expectedQuantity: 420, name: "Bearing 6204", lot: null, bin: null },
    { _id: "cl2", entityType: "item", entityId: "i1", expectedQuantity: 12, name: "Hydraulic hose 2m", lot: null, bin: null },
    { _id: "cl3", entityType: "resource", entityId: "r1", expectedQuantity: 320, name: "Steel stock 12mm", lot: null, bin: null },
  ],
  "lots:listByExpiry": {
    rows: [
      { key: "l1", lotId: "l1", status: "ACTIVE", lotNumber: "OF-77-A", itemId: "i7", itemName: "Oil filter OF-77", warehouseName: "Bay A", quantity: 12, expiresAt: now - 3 * day, daysLeft: -3, band: "expired", useFirst: false },
      { key: "l2", lotId: "l2", status: "ACTIVE", lotNumber: "GK-12-B", itemId: "i4", itemName: "Gasket kit G-12", warehouseName: "Bay A", quantity: 30, expiresAt: now + 5 * day, daysLeft: 5, band: "week", useFirst: true },
      { key: "l3", lotId: "l3", status: "ACTIVE", lotNumber: "OF-77-B", itemId: "i7", itemName: "Oil filter OF-77", warehouseName: "Cold room", quantity: 40, expiresAt: now + 21 * day, daysLeft: 21, band: "month", useFirst: true },
      { key: "l4", lotId: "l4", status: "ACTIVE", lotNumber: "GK-12-C", itemId: "i4", itemName: "Gasket kit G-12", warehouseName: "Bay B", quantity: 60, expiresAt: now + 120 * day, daysLeft: 120, band: "later", useFirst: false },
    ],
    counts: { expired: 1, week: 1, month: 1, later: 1, noExpiry: 2 },
  },
  "purchaseOrders:getReorderSuggestions": [
    { resourceId: "r1", resourceName: "Hydraulic oil", currentStock: 12, pendingOnOrder: 0, hasOpenOrder: false, minStockThreshold: 40, suggestedQuantity: 60, supplierId: "s1", supplierName: "Kaveri Industrial", estimatedCost: 5400 },
    { resourceId: "r2", resourceName: "Packing tape", currentStock: 0, pendingOnOrder: 0, hasOpenOrder: false, minStockThreshold: 50, suggestedQuantity: 100, estimatedCost: 1800 },
  ],
  "resources:listItemResources": itemResources,
  "allocations:listAllocations": allocations,
  "auditLogs:listAuditLogs": auditLogs,
  "auditLogs:getLogsForEntity": [
    { _id: "e3", action: "UPDATE_ITEM", entityType: "item", entityId: "i0", performedByName: "Ravi Nair", timestamp: now - 2 * 3_600_000, details: { field: "unitCost", from: 38, to: 40 } },
    { _id: "e2", action: "ALLOCATE_ITEM", entityType: "item", entityId: "i0", performedByName: "Asha Verma", timestamp: now - 3 * day, details: { quantity: 60, warehouse: "Bay A" } },
    { _id: "e1", action: "CREATE_ITEM", entityType: "item", entityId: "i0", performedByName: "Asha Verma", timestamp: now - 40 * day, details: { name: "Bearing 6204" } },
  ],
  "reports:getDashboardSummary": dashboardSummary,
  "users:listUsers": [user, { _id: "u2", email: "ravi@demo.example", name: "Ravi Nair", role: "MANAGER", organizationId: ORG, createdAt: now - 40 * day }, { _id: "u3", email: "meera@demo.example", name: "Meera Shah", role: "OPERATOR", organizationId: ORG, createdAt: now - 12 * day }],
};
