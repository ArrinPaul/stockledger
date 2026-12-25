// Events a webhook can subscribe to. Each one is the name of an audit-log action: whenever the app writes that
// action (convex/lib/activity.ts logAudit), every enabled webhook of the organization that asked for it, or
// for "*" (everything), is called. Management and security actions are left out on purpose (API keys,
// webhooks, roles, invitations, permissions, organization settings): a receiver should not learn about those.
// convex/webhooks.test.ts fails if an audit action exists that is in neither list, so a new one cannot be forgotten.

export const ALL_EVENTS = "*";

export const WEBHOOK_EVENTS = [
  "CREATE_ITEM", "UPDATE_ITEM", "UPDATE_ITEM_STATUS", "DELETE_ITEM", "SOFT_DELETE_ITEM", "RESTORE_ITEM", "BULK_IMPORT_ITEMS",
  "CREATE_WAREHOUSE", "UPDATE_WAREHOUSE", "DELETE_WAREHOUSE", "BULK_IMPORT_WAREHOUSES", "RECONCILE_WAREHOUSE_CAPACITY",
  "CREATE_RESOURCE", "UPDATE_RESOURCE", "DELETE_RESOURCE", "BULK_IMPORT_RESOURCES", "LINK_RESOURCE", "UNLINK_RESOURCE", "DEDUCT_RESOURCE", "RESTOCK_RESOURCE",
  "ALLOCATION_CREATED", "ALLOCATION_DELETED",
  "CREATE_TRANSFER", "RECEIVE_TRANSFER", "CANCEL_TRANSFER",
  "CREATE_PURCHASE_ORDER", "MARK_PO_ORDERED", "RECEIVE_PURCHASE_ORDER", "PARTIAL_RECEIVE_PURCHASE_ORDER", "CANCEL_PURCHASE_ORDER",
  "CREATE_SALES_ORDER", "RESERVE_SALES_ORDER", "PICK_SALES_ORDER", "SHIP_SALES_ORDER", "CANCEL_SALES_ORDER",
  "CREATE_WORK_ORDER", "START_WORK_ORDER", "COMPLETE_WORK_ORDER", "CANCEL_WORK_ORDER",
  "CREATE_CYCLE_COUNT", "SUBMIT_CYCLE_COUNT", "APPROVE_CYCLE_COUNT", "REJECT_CYCLE_COUNT",
  "CREATE_LOT", "UPDATE_LOT_STATUS",
  "CREATE_BIN", "DELETE_BIN",
  "CREATE_SUPPLIER", "UPDATE_SUPPLIER", "DELETE_SUPPLIER",
  "CREATE_CATEGORY", "UPDATE_CATEGORY", "DELETE_CATEGORY",
  "CREATE_UNIT", "UPDATE_UNIT", "DELETE_UNIT",
  "CREATE_CUSTOM_FIELD", "UPDATE_CUSTOM_FIELD", "ARCHIVE_CUSTOM_FIELD",
] as const;

/** Audit actions that never go to webhooks (management and security changes, layout preferences, demo data). */
export const NOT_WEBHOOK_EVENTS = [
  "CREATE_API_KEY", "REVOKE_API_KEY", "CREATE_WEBHOOK", "TOGGLE_WEBHOOK", "DELETE_WEBHOOK",
  "ACCEPT_POLICIES", "EXPORT_WORKSPACE_DATA", "PURGE_OLD_RECORDS",
  "UPDATE_USER_ROLE", "DELETE_USER", "INVITE_USER", "ACCEPT_INVITE", "REVOKE_INVITE",
  "SET_WAREHOUSE_PERMISSION", "REMOVE_WAREHOUSE_PERMISSION",
  "UPDATE_ORGANIZATION", "UPSERT_ALERT_RULE", "UPDATE_MODULES", "UPDATE_BRANDING", "COMPLETE_ONBOARDING", "CREATE_ANNOUNCEMENT", "DELETE_ANNOUNCEMENT", "APPLY_WORKSPACE_TEMPLATE", "REVERT_WORKSPACE_TEMPLATE",
  "CREATE_DASHBOARD_LAYOUT", "UPDATE_DASHBOARD_LAYOUT", "RESET_DASHBOARD_LAYOUT",
] as const;

export function isWebhookEvent(event: string): boolean {
  return (WEBHOOK_EVENTS as readonly string[]).includes(event);
}

/** True when a webhook subscribed to `events` wants `event`. */
export function wantsEvent(events: string[], event: string): boolean {
  return events.includes(ALL_EVENTS) || events.includes(event);
}
