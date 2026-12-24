// Shared side effects for mutations: audit logging, alert generation and
// AI-cache invalidation. Called inside the same transaction as the change.

import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { WithoutSystemFields } from "convex/server";
import type { Doc } from "../_generated/dataModel";
import { isWebhookEvent, wantsEvent } from "./webhookEvents";

export async function logAudit(
  ctx: MutationCtx,
  args: {
    action: string;
    entityType: string;
    entityId: string;
    performedBy: Id<"users">;
    organizationId: Id<"organizations">;
    details?: unknown;
  }
): Promise<void> {
  // JSON round-trip drops undefined fields, which Convex values cannot hold
  const details = args.details === undefined ? undefined : JSON.parse(JSON.stringify(args.details));
  const timestamp = Date.now();
  const id = await ctx.db.insert("auditLogs", { ...args, details, timestamp });
  await queueWebhooks(ctx, { id, ...args, details, timestamp });
}

/** "unitCost: 38 → 40; sku: B-1 → none", for the fields in `updates` that really differ. Undefined when none do. */
export function describeChanges(before: object, updates: object): string | undefined {
  const old = before as Record<string, unknown>;
  const show = (x: unknown) => (x === undefined || x === null || x === "" ? "none" : typeof x === "object" ? JSON.stringify(x) : String(x));
  const parts = Object.entries(updates)
    .filter(([key, value]) => key !== "updatedAt" && show(old[key]) !== show(value))
    .map(([key, value]) => `${key}: ${show(old[key])} → ${show(value)}`);
  return parts.length > 0 ? parts.join("; ").slice(0, 1000) : undefined;
}

/** Schedules the delivery of one event, but only when an enabled webhook of the organization asked for it. */
async function queueWebhooks(
  ctx: MutationCtx,
  e: { id: string; action: string; entityType: string; entityId: string; organizationId: Id<"organizations">; details?: unknown; timestamp: number }
): Promise<void> {
  if (!isWebhookEvent(e.action)) return;
  const hooks = await ctx.db
    .query("webhooks")
    .withIndex("by_organization", (q) => q.eq("organizationId", e.organizationId))
    .collect();
  if (!hooks.some((h) => h.enabled && wantsEvent(h.events, e.action))) return;
  await ctx.scheduler.runAfter(0, internal.integrations.dispatchWebhookEvent, {
    organizationId: e.organizationId,
    event: e.action,
    payload: JSON.stringify({
      id: e.id,
      event: e.action,
      occurredAt: e.timestamp,
      organizationId: e.organizationId,
      entityType: e.entityType,
      entityId: e.entityId,
      data: e.details ?? null,
    }),
  });
}

type AlertRuleType = Doc<"alertRules">["ruleType"];
type AlertRule = Pick<Doc<"alertRules">, "enabled" | "thresholdValue"> | null;
/** What an alert should say right now, or null when there is nothing wrong. */
export type WantedAlert = Pick<Doc<"alerts">, "type" | "title" | "message" | "severity" | "entityType"> | null;

export async function alertRule(ctx: QueryCtx, organizationId: Id<"organizations">, ruleType: AlertRuleType): Promise<AlertRule> {
  return await ctx.db
    .query("alertRules")
    .withIndex("by_org_type", (q) => q.eq("organizationId", organizationId).eq("ruleType", ruleType))
    .first();
}

export const LOW_STOCK_THRESHOLD = 50;

/** The minimum of every supply that has none of its own: the low-stock rule's number, or 50. */
export async function defaultMinimum(ctx: QueryCtx, organizationId: Id<"organizations">): Promise<number> {
  return (await alertRule(ctx, organizationId, "LOW_STOCK"))?.thresholdValue ?? LOW_STOCK_THRESHOLD;
}

/**
 * Makes the alerts of one thing match what is true now. There is at most one alert per thing: it is rewritten when the
 * numbers change, removed when the problem is gone, and a dismissed one stays quiet until it gets worse or comes back
 * after being solved. Returns true when a new alert was raised.
 */
export async function settleAlert(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  entityId: string,
  existing: Doc<"alerts">[],
  wanted: WantedAlert
): Promise<boolean> {
  const [current, ...extra] = [...existing].sort((a, b) => b._creationTime - a._creationTime);
  for (const a of extra) await ctx.db.delete(a._id);
  if (!wanted) {
    if (current) await ctx.db.delete(current._id);
    return false;
  }
  const worse = current && wanted.severity === "critical" && current.severity !== "critical";
  if (current && !worse) {
    if (current.title !== wanted.title || current.message !== wanted.message || current.severity !== wanted.severity) {
      await ctx.db.patch(current._id, { title: wanted.title, message: wanted.message, severity: wanted.severity });
    }
    return false;
  }
  if (current) await ctx.db.delete(current._id);
  await raiseAlert(ctx, { ...wanted, organizationId, entityId, read: false, dismissed: false, createdAt: Date.now() });
  return true;
}

function alertsAbout(ctx: MutationCtx, entityId: string) {
  return ctx.db.query("alerts").withIndex("by_entity", (q) => q.eq("entityId", entityId)).collect();
}

/** The thing is gone, or its problem is solved. */
export async function clearAlerts(ctx: MutationCtx, entityId: string) {
  for (const a of await alertsAbout(ctx, entityId)) await ctx.db.delete(a._id);
}

export function capacityAlert(wh: Doc<"warehouses">, org: Doc<"organizations"> | null, rule: AlertRule): WantedAlert {
  if (rule?.enabled === false || wh.totalCapacity <= 0) return null;
  const util = (wh.usedCapacity / wh.totalCapacity) * 100;
  const critical = util >= (org?.capacityCriticalPct ?? 95);
  if (!critical && util < (org?.capacityWarningPct ?? rule?.thresholdValue ?? 85)) return null;
  const free = Math.max(0, wh.totalCapacity - wh.usedCapacity);
  return {
    type: "CAPACITY_WARNING",
    title: `${critical ? "Critical" : "Warning"}: ${wh.name} at ${util.toFixed(1)}%`,
    message:
      free === 0
        ? `Warehouse "${wh.name}" is full.`
        : critical
          ? `Warehouse "${wh.name}" is nearly full. Only ${free} units of capacity remain.`
          : `Warehouse "${wh.name}" is getting full. ${free} units remaining.`,
    severity: critical ? "critical" : "warning",
    entityType: "warehouse",
  };
}

export function stockAlert(res: Doc<"resources">, rule: AlertRule): WantedAlert {
  const minimum = res.minStockThreshold ?? rule?.thresholdValue ?? LOW_STOCK_THRESHOLD;
  if (rule?.enabled === false || res.stockQuantity >= minimum) return null;
  const amount = (n: number) => `${n} ${res.unit ?? (n === 1 ? "unit" : "units")}`;
  const out = res.stockQuantity <= 0;
  return {
    type: "DEPLETION_ALERT",
    title: out ? `Depleted: ${res.name}` : `Low Stock: ${res.name}`,
    message:
      (out ? `${res.name} is completely out of stock.` : `${res.name} has only ${amount(res.stockQuantity)} remaining.`) +
      (res.reorderQuantity && res.reorderQuantity > 0 ? ` Suggested reorder: ${amount(res.reorderQuantity)}.` : ""),
    severity: out ? "critical" : "warning",
    entityType: "resource",
  };
}

/** Raise, refresh or clear the capacity alert of one warehouse. */
export async function checkWarehouseAlert(ctx: MutationCtx, warehouseId: Id<"warehouses">) {
  const wh = await ctx.db.get(warehouseId);
  if (!wh) return;
  const org = await ctx.db.get(wh.organizationId);
  const rule = await alertRule(ctx, wh.organizationId, "CAPACITY");
  await settleAlert(ctx, wh.organizationId, wh._id, await alertsAbout(ctx, wh._id), capacityAlert(wh, org, rule));
}

/** Raise, refresh or clear the low-stock alert of one resource. */
export async function checkResourceAlert(ctx: MutationCtx, resourceId: Id<"resources">) {
  const res = await ctx.db.get(resourceId);
  if (!res) return;
  const rule = await alertRule(ctx, res.organizationId, "LOW_STOCK");
  await settleAlert(ctx, res.organizationId, res._id, await alertsAbout(ctx, res._id), stockAlert(res, rule));
}

/**
 * Writes an alert and, when the organization turned on email notifications and gave an address, queues an email
 * about it. Every alert goes through here so none can be raised without the email going out.
 */
export async function raiseAlert(ctx: MutationCtx, alert: WithoutSystemFields<Doc<"alerts">>): Promise<Id<"alerts">> {
  const id = await ctx.db.insert("alerts", alert);
  const org = await ctx.db.get(alert.organizationId);
  if (org?.emailNotificationsEnabled && org.notificationEmail) {
    await ctx.scheduler.runAfter(0, internal.notifications.sendAlertEmail, {
      organizationId: alert.organizationId,
      alertId: id,
      recipient: org.notificationEmail,
      subject: `[${org.name}] ${alert.title}`,
      body: alert.message,
    });
  }
  return id;
}
