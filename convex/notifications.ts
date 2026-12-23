import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";

export const listNotificationDeliveries = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    return await ctx.db
      .query("notificationDeliveries")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(100);
  },
});

export const recordNotificationDelivery = internalMutation({
  args: {
    organizationId: v.id("organizations"),
    alertId: v.optional(v.id("alerts")),
    channel: v.union(v.literal("email"), v.literal("push")),
    recipient: v.string(),
    subject: v.string(),
    status: v.union(v.literal("SENT"), v.literal("SKIPPED"), v.literal("FAILED")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("notificationDeliveries", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const sendAlertEmail = internalAction({
  args: {
    organizationId: v.id("organizations"),
    alertId: v.optional(v.id("alerts")),
    recipient: v.string(),
    subject: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      await ctx.runMutation(internal.notifications.recordNotificationDelivery, {
        organizationId: args.organizationId,
        alertId: args.alertId,
        channel: "email",
        recipient: args.recipient,
        subject: args.subject,
        status: "SKIPPED",
        error: "RESEND_API_KEY not configured",
      });
      return { status: "SKIPPED" as const };
    }
    if ((await ctx.runMutation(internal.usage.consumeDaily, { organizationId: args.organizationId, what: "emails" })) !== null) {
      await ctx.runMutation(internal.notifications.recordNotificationDelivery, {
        organizationId: args.organizationId,
        alertId: args.alertId,
        channel: "email",
        recipient: args.recipient,
        subject: args.subject,
        status: "SKIPPED",
        error: "Daily email limit reached",
      });
      return { status: "SKIPPED" as const };
    }

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || "Stockwell <onboarding@resend.dev>",
          to: [args.recipient],
          subject: args.subject,
          text: args.body,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        await ctx.runMutation(internal.notifications.recordNotificationDelivery, {
          organizationId: args.organizationId,
          alertId: args.alertId,
          channel: "email",
          recipient: args.recipient,
          subject: args.subject,
          status: "FAILED",
          error: `HTTP ${res.status}: ${msg.slice(0, 200)}`,
        });
        return { status: "FAILED" as const };
      }
      await ctx.runMutation(internal.notifications.recordNotificationDelivery, {
        organizationId: args.organizationId,
        alertId: args.alertId,
        channel: "email",
        recipient: args.recipient,
        subject: args.subject,
        status: "SENT",
      });
      return { status: "SENT" as const };
    } catch (err) {
      await ctx.runMutation(internal.notifications.recordNotificationDelivery, {
        organizationId: args.organizationId,
        alertId: args.alertId,
        channel: "email",
        recipient: args.recipient,
        subject: args.subject,
        status: "FAILED",
        error: err instanceof Error ? err.message : "Network error",
      });
      return { status: "FAILED" as const };
    }
  },
});

export const sendTestNotification = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org?.emailNotificationsEnabled || !org.notificationEmail) {
      throw new ConvexError("Enable email notifications and set a notificationEmail first");
    }
    await ctx.scheduler.runAfter(0, internal.notifications.sendAlertEmail, {
      organizationId: args.organizationId,
      recipient: org.notificationEmail,
      subject: `[${org.name}] Test Alert Notification`,
      body: "This is a test notification from Stockwell.",
    });
    return true;
  },
});
