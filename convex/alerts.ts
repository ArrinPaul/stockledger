import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { dayText, daysLeft, orgToday } from "./lib/expiry";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { checkResourceAlert, checkWarehouseAlert, logAudit, raiseAlert } from "./lib/activity";
import { namesNoHiddenWarehouse } from "./lib/hiddenWarehouses";

// Alerts are created automatically by allocations, deallocations and stock
// changes (see lib/activity.ts). There is deliberately no public createAlert.

// List alerts for organization (newest first)
export const listAlerts = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    unreadOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    let alerts = await ctx.db
      .query("alerts")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(500);
    const visible = await namesNoHiddenWarehouse(ctx);
    alerts = alerts.filter((a) => visible({ ...a, text: `${a.title} ${a.message}` }));
    if (args.unreadOnly) alerts = alerts.filter((a) => !a.read && !a.dismissed);
    if (args.limit) alerts = alerts.slice(0, args.limit);
    return alerts;
  },
});

// Unread, undismissed count
export const getUnreadCount = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const alerts = await ctx.db
      .query("alerts")
      .withIndex("by_read", (q) => q.eq("organizationId", args.organizationId).eq("read", false))
      .collect();
    const visible = await namesNoHiddenWarehouse(ctx);
    return alerts.filter((a) => !a.dismissed && visible({ ...a, text: `${a.title} ${a.message}` })).length;
  },
});

export const markAsRead = orgMutation({
  args: { id: v.id("alerts") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("alerts", args.id, "Alert");
    await ctx.db.patch(args.id, { read: true });
  },
});

export const markAllAsRead = orgMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const unread = await ctx.db
      .query("alerts")
      .withIndex("by_read", (q) => q.eq("organizationId", args.organizationId).eq("read", false))
      .collect();
    for (const alert of unread) await ctx.db.patch(alert._id, { read: true });
    return unread.length;
  },
});

export const dismissAlert = orgMutation({
  args: { id: v.id("alerts") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("alerts", args.id, "Alert");
    await ctx.db.patch(args.id, { dismissed: true, read: true });
  },
});

export const deleteAlert = orgMutation({
  args: { id: v.id("alerts") },
  handler: async (ctx, args) => {
    await ctx.getOrgDoc("alerts", args.id, "Alert");
    await ctx.db.delete(args.id);
  },
});

export const clearDismissed = orgMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const alerts = await ctx.db
      .query("alerts")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    let deleted = 0;
    for (const alert of alerts) {
      if (alert.dismissed) {
        await ctx.db.delete(alert._id);
        deleted++;
      }
    }
    return deleted;
  },
});

async function scan(ctx: MutationCtx, organizationId: Id<"organizations">) {
  const before = await ctx.db
    .query("alerts")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();
  const warehouses = await ctx.db
    .query("warehouses")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();
  const resources = await ctx.db
    .query("resources")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();
  for (const wh of warehouses) await checkWarehouseAlert(ctx, wh._id);
  for (const res of resources) await checkResourceAlert(ctx, res._id);
  await checkExpiringForOrg(ctx, organizationId);
  await checkOverduePurchaseOrders(ctx, organizationId);
  const after = await ctx.db
    .query("alerts")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();
  return after.length - before.length;
}

async function getAlertRule(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  ruleType: "LOW_STOCK" | "EXPIRY_WINDOW" | "CAPACITY" | "OVERDUE_PO"
) {
  return await ctx.db
    .query("alertRules")
    .withIndex("by_org_type", (q) => q.eq("organizationId", organizationId).eq("ruleType", ruleType))
    .first();
}

async function checkExpiringForOrg(ctx: MutationCtx, organizationId: Id<"organizations">) {
  const rule = await getAlertRule(ctx, organizationId, "EXPIRY_WINDOW");
  if (rule && !rule.enabled) return;
  const windowDays = rule ? rule.thresholdValue : 14;
  const now = Date.now();
  const today = await orgToday(ctx, organizationId, now);
  const [allocations, lots, existing] = await Promise.all([
    ctx.db.query("allocations").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    ctx.db.query("alerts").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
  ]);
  const placedLots = new Set(allocations.map((a) => a.lotId));
  // Stock in a warehouse, and lots that are not in one yet: nobody else would warn about those.
  const dated = [
    ...allocations.map((a) => ({ id: a._id as string, kind: "allocation", itemId: a.itemId, batch: a.batchNumber, quantity: a.allocatedQuantity, expiresAt: a.expiresAt })),
    ...lots
      .filter((l) => l.status === "ACTIVE" && l.quantity > 0 && !placedLots.has(l._id))
      .map((l) => ({ id: l._id as string, kind: "lot", itemId: l.itemId, batch: l.lotNumber as string | undefined, quantity: l.quantity, expiresAt: l.expiresAt })),
  ];

  for (const row of dated) {
    if (!row.expiresAt) continue;
    const left = daysLeft(row.expiresAt, today);
    if (left > windowDays) continue;
    const isExpired = left < 0;
    const severity = isExpired ? "critical" : "warning";
    const alertType = rule ? "EXPIRY_WARNING" : "SYSTEM_ALERT";
    const already = existing.some(
      (a) =>
        (a.type === "SYSTEM_ALERT" || a.type === "EXPIRY_WARNING") &&
        a.entityId === row.id &&
        a.severity === severity &&
        !a.dismissed
    );
    if (already) continue;

    const item = row.itemId ? await ctx.db.get(row.itemId) : null;
    const label = row.batch ? `${item?.name ?? "Item"} (${row.batch})` : item?.name ?? "Batch";
    await raiseAlert(ctx, {
      organizationId,
      type: alertType,
      title: isExpired ? `Expired Batch: ${label}` : `Expiring Soon: ${label}`,
      message: `${label} (${row.quantity} units) ${isExpired ? "expired" : "expires"} on ${dayText(row.expiresAt)}.`,
      severity,
      entityType: row.kind,
      entityId: row.id,
      read: false,
      dismissed: false,
      createdAt: now,
    });
  }
}

async function checkOverduePurchaseOrders(ctx: MutationCtx, organizationId: Id<"organizations">) {
  const rule = await getAlertRule(ctx, organizationId, "OVERDUE_PO");
  if (rule && !rule.enabled) return;
  const overdueDays = rule ? rule.thresholdValue : 7;
  const cutoff = Date.now() - overdueDays * 86400_000;

  const pos = await ctx.db
    .query("purchaseOrders")
    .withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", "ORDERED"))
    .collect();
  if (pos.length === 0) return;

  const existing = await ctx.db
    .query("alerts")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();

  const now = Date.now();
  for (const po of pos) {
    if (po.createdAt > cutoff) continue;
    const already = existing.some(
      (a) => a.type === "OVERDUE_PO" && a.entityId === po._id && !a.dismissed
    );
    if (already) continue;
    const resource = await ctx.db.get(po.resourceId);
    await raiseAlert(ctx, {
      organizationId,
      type: "OVERDUE_PO",
      title: `Overdue Purchase Order: ${resource?.name ?? "Supply"}`,
      message: `Purchase order for ${po.quantity} units of ${resource?.name ?? "supply"} has been open for over ${overdueDays} days.`,
      severity: "warning",
      entityType: "purchaseOrder",
      entityId: po._id,
      read: false,
      dismissed: false,
      createdAt: now,
    });
  }
}

export const listAlertRules = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("alertRules")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

export const upsertAlertRule = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    ruleType: v.union(
      v.literal("LOW_STOCK"),
      v.literal("EXPIRY_WINDOW"),
      v.literal("CAPACITY"),
      v.literal("OVERDUE_PO")
    ),
    enabled: v.boolean(),
    thresholdValue: v.number(),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.thresholdValue) || args.thresholdValue <= 0) {
      throw new ConvexError("Threshold value must be greater than 0");
    }
    const existing = await getAlertRule(ctx, args.organizationId, args.ruleType);
    const now = Date.now();
    let id: Id<"alertRules">;
    if (existing) {
      await ctx.db.patch(existing._id, {
        enabled: args.enabled,
        thresholdValue: args.thresholdValue,
        updatedAt: now,
      });
      id = existing._id;
    } else {
      id = await ctx.db.insert("alertRules", {
        organizationId: args.organizationId,
        ruleType: args.ruleType,
        enabled: args.enabled,
        thresholdValue: args.thresholdValue,
        createdAt: now,
        updatedAt: now,
      });
    }
    await logAudit(ctx, {
      action: "UPSERT_ALERT_RULE",
      entityType: "alertRule",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { ruleType: args.ruleType, enabled: args.enabled, thresholdValue: args.thresholdValue },
    });
    return id;
  },
});

// Re-check every warehouse and resource now (button in the notification panel)
export const scanAlerts = orgMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return await scan(ctx, args.organizationId);
  },
});

// Five organizations per run, then the job schedules itself for the next five (see reconcileWarehouseCapacity).
const EXPIRY_SCAN_ORGS = 5;

export const scanExpiringAllocations = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const page = await ctx.db.query("organizations").paginate({ numItems: EXPIRY_SCAN_ORGS, cursor: args.cursor ?? null });
    for (const org of page.page) {
      await checkExpiringForOrg(ctx, org._id);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.alerts.scanExpiringAllocations, { cursor: page.continueCursor });
    }
  },
});
