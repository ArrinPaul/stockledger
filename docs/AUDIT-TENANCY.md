> Historical Phase 0 baseline written while Clerk was still the identity provider. Clerk has since been replaced by the custom auth system; see `docs/TENANCY.md` for the current model.

*Written before the project was renamed from StockLedger; the findings are unchanged.*

# Tenancy & Schema Baseline Audit

Generated as Phase 0.3 baseline prior to Phase 1 (Tenancy Guard Layer).

## 1. Schema Table Audit (`convex/schema.ts`)

| Table | `organizationId` | `by_organization` index | Notes |
|---|---|---|---|
| `users` | `v.optional(v.id("organizations"))` | Yes | Allowlisted for pre-org onboarding; scoped via `by_organization` once linked |
| `organizations` | N/A (root tenant) | N/A | Allowlisted root tenant table |
| `suppliers` | `v.id("organizations")` | Yes | — |
| `storageBins` | `v.id("organizations")` | Yes | — |
| `warehouses` | `v.id("organizations")` | Yes | — |
| `items` | `v.id("organizations")` | Yes | — |
| `crops` | `v.id("organizations")` | Yes | Legacy compatibility table |
| `resources` | `v.id("organizations")` | Yes | — |
| `itemResources` | **Missing** | **Missing** | Gap: join table lacks `organizationId` and `by_organization` |
| `cropResources` | **Missing** | **Missing** | Legacy join table lacks `organizationId` and `by_organization` |
| `allocations` | `v.id("organizations")` | Yes | — |
| `transfers` | `v.id("organizations")` | Yes | — |
| `auditLogs` | `v.id("organizations")` | Yes | — |
| `resourceUsageHistory` | `v.id("organizations")` | Yes | — |
| `aiCache` | `v.id("organizations")` | **Missing** | Has `by_org_key`, lacks standalone `by_organization` |
| `alerts` | `v.id("organizations")` | Yes | — |
| `purchaseOrders` | `v.id("organizations")` | Yes | — |
| `rateLimits` | N/A | N/A | Allowlisted global rate-limit table (`by_key`) |
| `errorReports` | N/A | N/A | Allowlisted global table: browser error reports (message, stack, route, user agent). No user or organization data. Written only by `errorReports.record` (internal), never readable from clients |
| `contactMessages` | N/A | N/A | Allowlisted global table: public marketing-site contact form (no signed-in user). Written only by `contact.submit` (internal), never readable from clients |
| `stockMovements` | `v.id("organizations")` | Yes | — |
| `customFieldDefinitions` | `v.id("organizations")` | Yes | — |
| `itemCategories` | `v.id("organizations")` | Yes | — |
| `unitDefinitions` | `v.id("organizations")` | Yes | — |
| `lots` | `v.id("organizations")` | Yes | — |
| `alertRules` | `v.id("organizations")` | Yes | — |
| `salesOrders` | `v.id("organizations")` | Yes | — |
| `salesOrderLines` | `v.id("organizations")` | Yes | — |
| `cycleCounts` | `v.id("organizations")` | Yes | — |
| `cycleCountLines` | `v.id("organizations")` | **Missing** | Has `by_cycle_count`, lacks `by_organization` |
| `supplierPriceHistory` | `v.id("organizations")` | Yes | — |
| `workOrders` | `v.id("organizations")` | Yes | — |
| `apiKeys` | `v.id("organizations")` | Yes | — |
| `webhooks` | `v.id("organizations")` | Yes | — |
| `customRoles` | `v.id("organizations")` | Yes | — |
| `warehousePermissions` | `v.id("organizations")` | Yes | — |
| `notificationDeliveries` | `v.id("organizations")` | Yes | — |
| `dashboardLayouts` | `v.id("organizations")` | **Missing** | WIP table has `by_org_user`, lacks standalone `by_organization` |

---

## 2. Convex Function Guard Audit

### `aiCache.ts`
- `cleanupExpiredCache` (`internalMutation`): `NONE` (cron cleanup)
- `getCachedWarehouseOptimization` (`query`): `requireOrganization`
- `getCachedResourceForecast` (`query`): `requireOrganization`
- `getCachedDemandForecast` (`query`): `requireOrganization`

### `alerts.ts`
- `listAlerts` (`query`): `requireOrganization`
- `getUnreadCount` (`query`): `requireOrganization`
- `markAsRead` (`mutation`): `requireOrgDoc`
- `markAllAsRead` (`mutation`): `requireOrganization`
- `dismissAlert` (`mutation`): `requireOrgDoc`
- `deleteAlert` (`mutation`): `requireOrgDoc`
- `clearDismissed` (`mutation`): `requireOrganization`
- `listAlertRules` (`query`): `requireOrganization`
- `upsertAlertRule` (`mutation`): `requireOrganization`
- `scanAlerts` (`mutation`): `requireOrganization`
- `scanExpiringAllocations` (`internalMutation`): `NONE` (cron)

### `allocations.ts`
- `allocateCropToWarehouse` (`mutation`): `requireOrganization`, `requireWarehouseAccess`
- `deallocate` (`mutation`): `requireOrgDoc`
- `listAllocations` (`query`): `requireOrganization`
- `getAllocationsForWarehouse` (`query`): `requireOrgDoc`
- `getAllocationsForItem` (`query`): `requireOrgDoc`
- `getAllocationsForCrop` (`query`): `requireOrgDoc`
- `getAllocation` (`query`): `requireOrganization`
- `getAllocationSummary` (`query`): `requireOrganization`

### `auditLogs.ts`
- `listAuditLogs` (`query`): `requireOrganization`
- `getLogsForEntity` (`query`): `requireUser` (filters by `me.organizationId` in memory)
- `getLogsByUser` (`query`): `requireUser` (filters by `me.organizationId` in memory)
- `getRecentActivity` (`query`): `requireOrganization`

### `auth.ts`
- `handleWebhook` (`internalMutation`): `NONE` (Clerk Svix webhook)
- `getUserByClerkId` (`query`): `NONE` (checks `identity.subject === args.clerkId`)
- `getCurrentUser` (`query`): `getCurrentUser`
- `createOrGetUser` (`mutation`): `NONE` (uses `ctx.auth.getUserIdentity()`)

### `barcodes.ts`
- `lookupByBarcode` (`query`): `requireOrganization`

### `crops.ts` (Legacy)
- `createCrop` (`mutation`): `requireOrganization`
- `getCrop` (`query`): `requireOrgDoc`
- `listCrops` (`query`): `requireOrganization`
- `updateCrop` (`mutation`): `requireOrgDoc`
- `updateCropStatus` (`mutation`): `requireOrgDoc`
- `deleteCrop` (`mutation`): `requireOrgDoc`
- `getCropStatusDistribution` (`query`): `requireOrganization`

### `customFields.ts`
- `listCustomFields` (`query`): `requireOrganization`
- `createCustomField` (`mutation`): `requireOrganization`
- `updateCustomField` (`mutation`): `requireOrgDoc`
- `deleteCustomField` (`mutation`): `requireOrgDoc`

### `cycleCounts.ts`
- `listCycleCounts` (`query`): `requireOrganization`
- `createCycleCount` (`mutation`): `requireOrganization`
- `submitCycleCount` (`mutation`): `requireOrgDoc`
- `approveCycleCount` (`mutation`): `requireOrgDoc`
- `rejectCycleCount` (`mutation`): `requireOrgDoc`

### `dashboardLayouts.ts` (WIP)
- `getMyDashboardLayout` (`query`): `requireOrganization`
- `saveMyDashboardLayout` (`mutation`): `requireOrganization`

### `governance.ts`
- `softDeleteItem` (`mutation`): `requireOrgDoc`
- `restoreItem` (`mutation`): `requireOrgDoc`
- `exportOrganizationData` (`query`): `requireOrganization`
- `purgeOrgExpiredRecords` (`mutation`): `requireOrganization`
- `gdprDeleteOrganization` (`mutation`): `requireOrganization`

### `http.ts`
- `/clerk-webhook` (`httpAction`): Svix signature verification -> `internal.auth.handleWebhook`
- `/api/v1/items`, `/api/v1/stock-movements` (`httpAction`): Bearer API key (`verifyApiKey`)

### `imports.ts`
- `bulkImportWarehouses` (`mutation`): `requireOrganization`
- `bulkImportItems` (`mutation`): `requireOrganization`
- `bulkImportResources` (`mutation`): `requireOrganization`

### `integrations.ts`
- `listApiKeys` (`query`): `requireOrganization`
- `createApiKey` (`mutation`): `requireOrganization`
- `revokeApiKey` (`mutation`): `requireOrgDoc`
- `verifyApiKey` (`internalQuery`): `NONE` (internal HTTP API auth)
- `listItemsForApi` (`internalQuery`): `NONE` (internal HTTP API)
- `listMovementsForApi` (`internalQuery`): `NONE` (internal HTTP API)
- `listWebhooks` (`query`): `requireOrganization`
- `createWebhook` (`mutation`): `requireOrganization`
- `toggleWebhook` (`mutation`): `requireOrgDoc`
- `deleteWebhook` (`mutation`): `requireOrgDoc`
- `getActiveWebhooksForEvent` (`internalQuery`): `NONE` (internal)
- `dispatchWebhookEvent` (`internalAction`): `NONE` (internal)

### `itemCategories.ts`
- `listCategories` (`query`): `requireOrganization`
- `createCategory` (`mutation`): `requireOrganization`
- `updateCategory` (`mutation`): `requireOrgDoc`
- `deleteCategory` (`mutation`): `requireOrgDoc`

### `items.ts`
- `createItem` (`mutation`): `requireOrganization`
- `getItem` (`query`): `requireOrgDoc`
- `listItems` (`query`): `requireOrganization`
- `updateItem` (`mutation`): `requireOrgDoc`
- `updateItemStatus` (`mutation`): `requireOrgDoc`
- `deleteItem` (`mutation`): `requireOrgDoc`
- `getItemStatusDistribution` (`query`): `requireOrganization`
- `listItemVariants` (`query`): `requireOrgDoc`

### `lots.ts`
- `listLots` (`query`): `requireOrganization`
- `createLot` (`mutation`): `requireOrganization`
- `updateLotStatus` (`mutation`): `requireOrgDoc`
- `recallLookup` (`query`): `requireOrganization`

### `migrations.ts`
- `migrateCropsToItems` (`internalMutation`): `NONE` (internal migration)

### `notifications.ts`
- `listNotificationDeliveries` (`query`): `requireOrganization`
- `recordNotificationDelivery` (`internalMutation`): `NONE` (internal)
- `sendAlertEmail` (`internalAction`): `NONE` (internal)
- `sendTestNotification` (`mutation`): `requireOrganization`

### `organizations.ts`
- `createOrganization` (`mutation`): `requireUser`
- `getOrganization` (`query`): `getCurrentUser`
- `listOrganizations` (`query`): `getCurrentUser`
- `updateOrganization` (`mutation`): `requireOrganization`
- `deleteOrganization` (`mutation`): `requireOrganization`

### `permissions.ts`
- `listCustomRoles` (`query`): `requireOrganization`
- `createCustomRole` (`mutation`): `requireOrganization`
- `deleteCustomRole` (`mutation`): `requireOrgDoc`
- `assignCustomRoleToUser` (`mutation`): `requireOrganization`
- `listWarehousePermissions` (`query`): `requireOrganization`
- `setWarehousePermission` (`mutation`): `requireOrganization`
- `removeWarehousePermission` (`mutation`): `requireOrganization`

### `purchaseOrders.ts`
- `createPurchaseOrder` (`mutation`): `requireOrganization`
- `markOrdered` (`mutation`): `requireOrgDoc`
- `receivePurchaseOrder` (`mutation`): `requireOrgDoc`
- `cancelPurchaseOrder` (`mutation`): `requireOrgDoc`
- `listPurchaseOrders` (`query`): `requireOrganization`
- `getSupplierPriceHistory` (`query`): `requireOrganization`
- `getReorderSuggestions` (`query`): `requireOrganization`

### `rateLimiting.ts`
- `getRateLimitStatus` (`query`): `requireUser`
- `cleanupExpiredRateLimits` (`internalMutation`): `NONE` (cron)

### `reports.ts`
- `getWarehouseReport` (`query`): `requireOrganization`
- `getAllocationReport` (`query`): `requireOrganization`
- `getResourceUsageReport` (`query`): `requireOrganization`
- `getCropReport` (`query`): `requireOrganization`
- `getDashboardSummary` (`query`): `requireOrganization`
- `getValuationReport` (`query`): `requireOrganization`

### `resourceTracking.ts`
- `getResourceUsageHistory` (`query`): `requireOrgDoc`
- `predictResourceDepletion` (`query`): `requireOrgDoc`
- `predictAllResourceDepletions` (`query`): `requireOrganization`
- `getSeasonalForecast` (`query`): `requireOrganization`

### `resources.ts`
- `createResource` (`mutation`): `requireOrganization`
- `getResource` (`query`): `requireOrgDoc`
- `listResources` (`query`): `requireOrganization`
- `updateResource` (`mutation`): `requireOrgDoc`
- `adjustStock` (`mutation`): `requireOrgDoc`
- `deleteResource` (`mutation`): `requireOrgDoc`
- `linkResourceToCrop` (`mutation`): `requireOrgDoc`
- `unlinkResourceFromCrop` (`mutation`): `requireOrgDoc`
- `getResourcesForCrop` (`query`): `requireOrgDoc`
- `getCropsForResource` (`query`): `requireOrgDoc`
- `getResourceStockSummary` (`query`): `requireOrganization`
- `listItemResources` (`query`): `requireOrganization`
- `linkResourceToItem` (`mutation`): `requireOrgDoc`
- `unlinkResourceFromItem` (`mutation`): `requireOrgDoc`
- `getResourcesForItem` (`query`): `requireOrgDoc`
- `getItemsForResource` (`query`): `requireOrgDoc`
- `listCropResources` (`query`): `requireOrganization`

### `salesOrders.ts`
- `listSalesOrders` (`query`): `requireOrganization`
- `createSalesOrder` (`mutation`): `requireOrganization`
- `reserveSalesOrder` (`mutation`): `requireOrgDoc`
- `getPickList` (`query`): `requireOrgDoc`
- `pickSalesOrder` (`mutation`): `requireOrgDoc`
- `shipSalesOrder` (`mutation`): `requireOrgDoc`
- `cancelSalesOrder` (`mutation`): `requireOrgDoc`

### `seed.ts`
- `seedData` (`mutation`): `requireOrganization`
- `setupTestEnvironment` (`mutation`): `requireOrganization`, `requireUser`

### `stockMovements.ts`
- `listStockMovements` (`query`): `requireOrganization`

### `storageBins.ts`
- `createBin` (`mutation`): `requireOrgDoc`
- `listBinsByWarehouse` (`query`): `requireOrgDoc`
- `listBins` (`query`): `requireOrganization`
- `deleteBin` (`mutation`): `requireOrgDoc`

### `suppliers.ts`
- `createSupplier` (`mutation`): `requireOrganization`
- `listSuppliers` (`query`): `requireOrganization`
- `deleteSupplier` (`mutation`): `requireOrgDoc`

### `transfers.ts`
- `createTransfer` (`mutation`): `requireOrganization`, `requireWarehouseAccess`
- `receiveTransfer` (`mutation`): `requireOrgDoc`, `requireWarehouseAccess`
- `cancelTransfer` (`mutation`): `requireOrgDoc`
- `listTransfers` (`query`): `requireOrganization`

### `units.ts`
- `listUnits` (`query`): `requireOrganization`
- `createUnit` (`mutation`): `requireOrganization`
- `deleteUnit` (`mutation`): `requireOrgDoc`
- `convertQuantity` (`query`): `requireOrgDoc`

### `users.ts`
- `getUserByClerkId` (`query`): `requireUser` (checks `user.organizationId === me.organizationId`)
- `listUsers` (`query`): `requireOrganization`
- `updateUserRole` (`mutation`): `requireOrganization`
- `deleteUser` (`mutation`): `requireOrganization`
- `addMemberByEmail` (`mutation`): `requireOrganization`, `requireUser`

### `warehouses.ts`
- `createWarehouse` (`mutation`): `requireOrganization`
- `getWarehouse` (`query`): `requireOrgDoc`
- `listWarehouses` (`query`): `requireOrganization`
- `updateWarehouse` (`mutation`): `requireOrgDoc`
- `deleteWarehouse` (`mutation`): `requireOrgDoc`
- `getWarehouseUtilization` (`query`): `requireOrgDoc`
- `getOrganizationWarehouseUtilization` (`query`): `requireOrganization`
- `reconcileOrgCapacity` (`mutation`): `requireOrganization`
- `reconcileWarehouseCapacity` (`internalMutation`): `NONE` (cron)

### `workOrders.ts`
- `getBomForItem` (`query`): `requireOrgDoc`
- `listWorkOrders` (`query`): `requireOrganization`
- `createWorkOrder` (`mutation`): `requireOrganization`
- `startWorkOrder` (`mutation`): `requireOrgDoc`
- `completeWorkOrder` (`mutation`): `requireOrgDoc`
- `cancelWorkOrder` (`mutation`): `requireOrgDoc`
