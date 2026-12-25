import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { alertRule, defaultMinimum } from "./lib/activity";
import { daysLeft, todayIn } from "./lib/expiry";

const ORGS_PER_PAGE = 20;
const READ_LIMIT = 2000;
const NAMED = 5;

export interface DigestFacts {
  orgName: string;
  lowStock: { name: string; stock: number; min: number }[];
  expiredLots: number;
  expiringLots: number;
  expiryDays: number;
  openOrders: number;
  draftOrders: number;
  appUrl?: string;
}

/** The email, or null when there is nothing worth a message (a quiet week sends nothing). */
export function buildDigest(f: DigestFacts): { subject: string; body: string } | null {
  const lines: string[] = [];
  if (f.lowStock.length > 0) {
    const named = f.lowStock.slice(0, NAMED).map((r) => `${r.name} (${r.stock} left, minimum ${r.min})`).join(", ");
    const more = f.lowStock.length > NAMED ? `, and ${f.lowStock.length - NAMED} more` : "";
    lines.push(`Low stock (${f.lowStock.length}): ${named}${more}`);
  }
  if (f.expiredLots > 0 || f.expiringLots > 0) {
    lines.push(`Lots: ${f.expiredLots} expired, ${f.expiringLots} expiring within ${f.expiryDays} days`);
  }
  if (f.openOrders > 0) {
    lines.push(`Open purchase orders: ${f.openOrders}${f.draftOrders > 0 ? ` (${f.draftOrders} still drafts)` : ""}`);
  }
  if (lines.length === 0) return null;
  const body = [`Weekly stock summary for ${f.orgName}`, "", ...lines, ...(f.appUrl ? ["", `Open Stockwell: ${f.appUrl}`] : []), "", "You get this because weekly summaries are switched on in Settings, Alert rules."].join("\n");
  return { subject: `${f.orgName}: weekly stock summary`, body };
}

async function factsFor(ctx: import("./_generated/server").MutationCtx, org: Doc<"organizations">, now: number): Promise<DigestFacts> {
  const [resources, lots, orders] = await Promise.all([
    ctx.db.query("resources").withIndex("by_organization", (q) => q.eq("organizationId", org._id)).take(READ_LIMIT),
    ctx.db.query("lots").withIndex("by_organization", (q) => q.eq("organizationId", org._id)).take(READ_LIMIT),
    ctx.db.query("purchaseOrders").withIndex("by_organization", (q) => q.eq("organizationId", org._id)).take(READ_LIMIT),
  ]);
  const live = lots.filter((l) => l.status === "ACTIVE" && l.quantity > 0 && l.expiresAt !== undefined);
  const minimum = await defaultMinimum(ctx, org._id);
  const expiryDays = (await alertRule(ctx, org._id, "EXPIRY_WINDOW"))?.thresholdValue ?? 14; // the same default as the alerts
  const today = todayIn(org.timezone, now);
  const open = orders.filter((o) => o.status === "DRAFT" || o.status === "ORDERED" || o.status === "PARTIALLY_RECEIVED");
  return {
    orgName: org.name,
    lowStock: resources
      .map((r) => ({ name: r.name, stock: r.stockQuantity, min: r.minStockThreshold ?? minimum }))
      .filter((r) => r.stock < r.min)
      .sort((a, b) => a.stock - b.stock),
    expiredLots: live.filter((l) => daysLeft(l.expiresAt!, today) < 0).length,
    expiringLots: live.filter((l) => daysLeft(l.expiresAt!, today) >= 0 && daysLeft(l.expiresAt!, today) <= expiryDays).length,
    expiryDays,
    openOrders: open.length,
    draftOrders: open.filter((o) => o.status === "DRAFT").length,
    appUrl: process.env.SITE_URL || undefined,
  };
}

/**
 * Weekly job. Only organizations that switched the digest on AND have alert email set up are mailed, through the
 * same sender as alert emails so each message lands in the delivery log. Pages through organizations.
 */
export const sendWeeklyDigests = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const page = await ctx.db.query("organizations").paginate({ numItems: ORGS_PER_PAGE, cursor: args.cursor ?? null });
    const now = Date.now();
    for (const org of page.page) {
      if (!org.weeklyDigestEnabled || !org.emailNotificationsEnabled || !org.notificationEmail) continue;
      const mail = buildDigest(await factsFor(ctx, org, now));
      if (!mail) continue;
      await ctx.scheduler.runAfter(0, internal.notifications.sendAlertEmail, {
        organizationId: org._id,
        recipient: org.notificationEmail,
        subject: mail.subject,
        body: mail.body,
      });
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.digest.sendWeeklyDigests, { cursor: page.continueCursor });
    }
  },
});
