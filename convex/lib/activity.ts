// Shared side effects for mutations: audit logging, alert generation and
// AI-cache invalidation. Called inside the same transaction as the change.

import type { MutationCtx } from "../_generated/server";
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

const HOUR = 3600_000;

async function hasRecentAlert(
  ctx: MutationCtx,
  organizationId: Id<"organizations">,
  type: "CAPACITY_WARNING" | "DEPLETION_ALERT",
  entityId: string,
  severity: "warning" | "critical",
  windowMs: number
) {
  const recent = await ctx.db
    .query("alerts")
    .withIndex("by_organization", (q) =>
      q.eq("organizationId", organizationId).gte("_creationTime", Date.now() - windowMs)
    )
    .collect();
  return recent.some(
    (a) => a.type === type && a.entityId === entityId && a.severity === severity && !a.dismissed
  );
}

/** Raise capacity / stock alerts for one warehouse. */
export async function checkWarehouseAlert(ctx: MutationCtx, warehouseId: Id<"warehouses">) {
  const wh = await ctx.db.get(warehouseId);
  if (!wh || wh.totalCapacity <= 0) return;
  const org = await ctx.db.get(wh.organizationId);
  const warningPct = org?.capacityWarningPct ?? 85;
  const criticalPct = org?.capacityCriticalPct ?? 95;
  const util = (wh.usedCapacity / wh.totalCapacity) * 100;
  if (util < warningPct) return;
  const severity = util >= criticalPct ? "critical" : "warning";
  if (await hasRecentAlert(ctx, wh.organizationId, "CAPACITY_WARNING", wh._id, severity, HOUR)) return;
  await raiseAlert(ctx, {
    organizationId: wh.organizationId,
    type: "CAPACITY_WARNING",
    title: `${severity === "critical" ? "Critical" : "Warning"}: ${wh.name} at ${util.toFixed(1)}%`,
    message:
      severity === "critical"
        ? `Warehouse "${wh.name}" is nearly full. Only ${wh.totalCapacity - wh.usedCapacity} units of capacity remain.`
        : `Warehouse "${wh.name}" is getting full. ${wh.totalCapacity - wh.usedCapacity} units remaining.`,
    severity,
    entityType: "warehouse",
    entityId: wh._id,
    read: false,
    dismissed: false,
    createdAt: Date.now(),
  });
}

export const LOW_STOCK_THRESHOLD = 50;

/** Raise low-stock / out-of-stock alerts for one resource. */
export async function checkResourceAlert(ctx: MutationCtx, resourceId: Id<"resources">) {
  const res = await ctx.db.get(resourceId);
  if (!res) return;
  const threshold = res.minStockThreshold ?? LOW_STOCK_THRESHOLD;
  if (res.stockQuantity >= threshold) return;
  const severity = res.stockQuantity <= 0 ? "critical" : "warning";
  if (await hasRecentAlert(ctx, res.organizationId, "DEPLETION_ALERT", res._id, severity, 2 * HOUR)) return;
  const reorderHint =
    res.reorderQuantity && res.reorderQuantity > 0
      ? ` Suggested reorder: ${res.reorderQuantity}${res.unit ? " " + res.unit : " units"}.`
      : "";
  await raiseAlert(ctx, {
    organizationId: res.organizationId,
    type: "DEPLETION_ALERT",
    title: severity === "critical" ? `Depleted: ${res.name}` : `Low Stock: ${res.name}`,
    message:
      (severity === "critical"
        ? `${res.name} (${res.type}) is completely out of stock. Restock immediately.`
        : `${res.name} has only ${res.stockQuantity}${res.unit ? " " + res.unit : " units"} remaining.`) + reorderHint,
    severity,
    entityType: "resource",
    entityId: res._id,
    read: false,
    dismissed: false,
    createdAt: Date.now(),
  });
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
