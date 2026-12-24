import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { dayText, daysLeft, todayIn } from "./lib/expiry";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery, type OrgContextExtra } from "./lib/orgFunctions";
import { alertRule, capacityAlert, logAudit, settleAlert, stockAlert, type WantedAlert } from "./lib/activity";
import { groupBy } from "./lib/reportRead";

// Alerts are created automatically by allocations, deallocations and stock
// changes (see lib/activity.ts). There is deliberately no public createAlert.

const NEWEST = 500; // one alert per problem, so more than this means 500 things need attention
type Subject = { entityType?: string; entityId?: string };

/** The alerts about things this person may open: a warehouse, or stock standing in one. */
async function onlyVisible<T extends Subject>(ctx: QueryCtx & OrgContextExtra, alerts: T[]): Promise<T[]> {
  if (!ctx.permittedWarehouseIds) return alerts;
  const seen = await Promise.all(
    alerts.map(async ({ entityType, entityId }) => {
      if (!entityId) return true;
      if (entityType === "warehouse") return ctx.canAccessWarehouse(entityId as Id<"warehouses">, "read");
      const id = entityType === "allocation" ? ctx.db.normalizeId("allocations", entityId) : null;
      const allocation = id && (await ctx.db.get(id));
      return !allocation || ctx.canAccessWarehouse(allocation.warehouseId, "read");
    })
  );
  return alerts.filter((_, i) => seen[i]);
}

function unreadAlerts(ctx: QueryCtx, organizationId: Id<"organizations">) {
  return ctx.db
    .query("alerts")
    .withIndex("by_read", (q) => q.eq("organizationId", organizationId).eq("read", false))
    .order("desc")
    .take(NEWEST);
}

async function visibleAlert(ctx: QueryCtx & OrgContextExtra & { getOrgDoc: (t: "alerts", id: Id<"alerts">, n: string) => Promise<Doc<"alerts">> }, id: Id<"alerts">) {
  const alert = await ctx.getOrgDoc("alerts", id, "Alert");
  if ((await onlyVisible(ctx, [alert])).length === 0) throw new ConvexError("You do not have access to that warehouse");
  return alert;
}

// What needs attention now, newest first. Dismissed alerts are left out.
export const listAlerts = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    unreadOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const newest = await ctx.db
      .query("alerts")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(NEWEST);
    const alerts = await onlyVisible(ctx, newest.filter((a) => !a.dismissed && !(args.unreadOnly && a.read)));
    return args.limit ? alerts.slice(0, args.limit) : alerts;
  },
});

// Unread, undismissed count
export const getUnreadCount = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) =>
    (await onlyVisible(ctx, (await unreadAlerts(ctx, args.organizationId)).filter((a) => !a.dismissed))).length,
});

export const markAsRead = orgMutation({
  args: { id: v.id("alerts") },
  handler: async (ctx, args) => {
    await visibleAlert(ctx, args.id);
    await ctx.db.patch(args.id, { read: true });
  },
});

export const markAllAsRead = orgMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const unread = await onlyVisible(ctx, await unreadAlerts(ctx, args.organizationId));
    for (const alert of unread) await ctx.db.patch(alert._id, { read: true });
    return unread.length;
  },
});

/** Hides an alert for the whole team until its problem gets worse, or is solved and comes back. */
export const dismissAlert = orgMutation({
  args: { id: v.id("alerts") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    await visibleAlert(ctx, args.id);
    await ctx.db.patch(args.id, { dismissed: true, read: true });
  },
});

const DAY = 86400_000;
// Each new alert can send an email, and one function may only schedule 1,000 things.
// shortcut: at most 200 new alerts per check; the next daily check or "Check now" raises the rest.
const RAISE_LIMIT = 200;
const MANAGED = ["CAPACITY_WARNING", "DEPLETION_ALERT", "EXPIRY_WARNING", "SYSTEM_ALERT", "OVERDUE_PO"];

/** Checks everything in the organization once. Returns the things a new alert was raised about. */
export async function scan(ctx: MutationCtx, organizationId: Id<"organizations">): Promise<Subject[]> {
  const org = await ctx.db.get(organizationId);
  if (!org) return [];
  const [alerts, warehouses, resources, allocations, lots, late, capacityRule, stockRule, expiryRule, overdueRule] = await Promise.all([
    ctx.db.query("alerts").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).order("desc").take(5000),
    ctx.db.query("warehouses").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    ctx.db.query("resources").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    ctx.db.query("allocations").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect(),
    Promise.all(
      (["ORDERED", "PARTIALLY_RECEIVED"] as const).map((status) =>
        ctx.db.query("purchaseOrders").withIndex("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status)).collect()
      )
    ).then((r) => r.flat()),
    alertRule(ctx, organizationId, "CAPACITY"),
    alertRule(ctx, organizationId, "LOW_STOCK"),
    alertRule(ctx, organizationId, "EXPIRY_WINDOW"),
    alertRule(ctx, organizationId, "OVERDUE_PO"),
  ]);
  const now = Date.now();
  const wanted = new Map<string, NonNullable<WantedAlert>>();
  const want = (id: string, alert: WantedAlert) => { if (alert) wanted.set(id, alert); };

  for (const wh of warehouses) want(wh._id, capacityAlert(wh, org, capacityRule));
  for (const res of resources) want(res._id, stockAlert(res, stockRule));

  if (expiryRule?.enabled !== false) {
    const windowDays = expiryRule?.thresholdValue ?? 14;
    const today = todayIn(org.timezone, now);
    const placedLots = new Set(allocations.map((a) => a.lotId));
    // Stock in a warehouse, and lots that are not in one yet: nobody else would warn about those.
    const dated = [
      ...allocations.map((a) => ({ id: a._id as string, kind: "allocation", itemId: a.itemId, batch: a.batchNumber, quantity: a.allocatedQuantity, expiresAt: a.expiresAt })),
      ...lots
        .filter((l) => l.status === "ACTIVE" && l.quantity > 0 && !placedLots.has(l._id))
        .map((l) => ({ id: l._id as string, kind: "lot", itemId: l.itemId, batch: l.lotNumber as string | undefined, quantity: l.quantity, expiresAt: l.expiresAt })),
    ].filter((r) => r.expiresAt && daysLeft(r.expiresAt, today) <= windowDays);
    // shortcut: 1,000 soonest; a longer list is on the Expiry page
    for (const row of dated.sort((a, b) => a.expiresAt! - b.expiresAt!).slice(0, 1000)) {
      const expired = daysLeft(row.expiresAt!, today) < 0;
      const item = row.itemId ? await ctx.db.get(row.itemId) : null;
      const label = row.batch ? `${item?.name ?? "Item"} (${row.batch})` : item?.name ?? "Batch";
      want(row.id, {
        type: "EXPIRY_WARNING",
        title: expired ? `Expired Batch: ${label}` : `Expiring Soon: ${label}`,
        message: `${label} (${row.quantity} ${row.quantity === 1 ? "unit" : "units"}) ${expired ? "expired" : "expires"} on ${dayText(row.expiresAt!)}.`,
        severity: expired ? "critical" : "warning",
        entityType: row.kind,
      });
    }
  }

  if (overdueRule?.enabled !== false) {
    const days = overdueRule?.thresholdValue ?? 7;
    const names = new Map(resources.map((r) => [r._id as string, r.name]));
    for (const po of late) {
      if ((po.orderedAt ?? po.createdAt) > now - days * DAY) continue;
      const name = names.get(po.resourceId) ?? "supply";
      want(po._id, {
        type: "OVERDUE_PO",
        title: `Overdue Purchase Order: ${name}`,
        message: `The order for ${po.quantity} units of ${name} has been open for over ${days} days.`,
        severity: "warning",
        entityType: "purchaseOrder",
      });
    }
  }

  const about = groupBy(alerts.filter((a) => a.entityId && MANAGED.includes(a.type)), (a) => a.entityId);
  for (const [id, old] of about) if (id && !wanted.has(id)) await settleAlert(ctx, organizationId, id, old, null);
  const raised: Subject[] = [];
  for (const [id, alert] of wanted) {
    const old = about.get(id) ?? [];
    if (old.length === 0 && raised.length >= RAISE_LIMIT) continue;
    if (await settleAlert(ctx, organizationId, id, old, alert)) raised.push({ entityType: alert.entityType, entityId: id });
  }
  return raised;
}

function alertRuleRow(ctx: QueryCtx, organizationId: Id<"organizations">, ruleType: Doc<"alertRules">["ruleType"]) {
  return ctx.db
    .query("alertRules")
    .withIndex("by_org_type", (q) => q.eq("organizationId", organizationId).eq("ruleType", ruleType))
    .first();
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
    const max = { LOW_STOCK: 1_000_000, EXPIRY_WINDOW: 365, CAPACITY: 99, OVERDUE_PO: 365 }[args.ruleType];
    if (args.thresholdValue > max) throw new ConvexError(`Threshold value must be at most ${max}`);
    if (args.ruleType === "CAPACITY") {
      const org = await ctx.db.get(args.organizationId);
      if (args.thresholdValue >= (org?.capacityCriticalPct ?? 95)) {
        throw new ConvexError("The warning threshold must be lower than the critical threshold");
      }
      await ctx.db.patch(args.organizationId, { capacityWarningPct: args.thresholdValue }); // the same number as in Settings, General
    }
    const existing = await alertRuleRow(ctx, args.organizationId, args.ruleType);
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
    await scan(ctx, args.organizationId); // so a rule that is switched off takes its alerts with it
    return id;
  },
});

// Re-check every warehouse and resource now (button in the notification panel)
export const scanAlerts = orgMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return (await onlyVisible(ctx, await scan(ctx, args.organizationId))).length;
  },
});

const ORGS_PER_PAGE = 100;

/** Daily job. Every organization is checked in its own transaction, so one that fails does not stop the others. */
export const scanExpiringAllocations = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const page = await ctx.db.query("organizations").paginate({ numItems: ORGS_PER_PAGE, cursor: args.cursor ?? null });
    for (const org of page.page) await ctx.scheduler.runAfter(0, internal.alerts.scanOrganization, { organizationId: org._id });
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.alerts.scanExpiringAllocations, { cursor: page.continueCursor });
    }
  },
});

export const scanOrganization = internalMutation({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args): Promise<void> => {
    await scan(ctx, args.organizationId);
  },
});
