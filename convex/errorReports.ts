/// <reference types="node" />
// Errors reported by the browser. The HTTP route in http.ts calls `record`; nothing here is
// exposed to browser clients through the Convex API. Reports hold no user or organization data.

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { enforceKeyedRateLimit } from "./lib/rateLimit";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PER_CALLER = { maxAttempts: 30, windowMs: HOUR };
const ALL_CALLERS = { maxAttempts: 600, windowMs: HOUR };
/** The same error is emailed at most this often, however many times it happens. */
export const EMAIL_EVERY_MS = 6 * HOUR;
const KEEP_FOR_MS = 30 * DAY;

export const MAX = { message: 500, stack: 4000, route: 200, userAgent: 300, release: 50, source: 30 };

const clip = (s: string | undefined, n: number) => (s ? s.slice(0, n) : undefined);

/** A short stable id for "the same error": message plus the first line of the stack, digits ignored. */
export function fingerprint(message: string, stack?: string): string {
  const firstFrame = (stack ?? "").split("\n").find((l) => l.includes("at ") || l.includes("@")) ?? "";
  const text = (message + "|" + firstFrame).replace(/\d+/g, "#");
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

export const record = internalMutation({
  args: {
    message: v.string(),
    stack: v.optional(v.string()),
    route: v.string(),
    source: v.string(),
    userAgent: v.optional(v.string()),
    release: v.optional(v.string()),
    caller: v.string(), // IP address or another stable caller id, used only for rate limiting
  },
  handler: async (ctx, args) => {
    const message = clip(args.message.trim(), MAX.message);
    if (!message) return { stored: false as const };

    await enforceKeyedRateLimit(ctx, `errors:${args.caller}`, PER_CALLER);
    await enforceKeyedRateLimit(ctx, "errors:all", ALL_CALLERS);

    const stack = clip(args.stack, MAX.stack);
    const fp = fingerprint(message, stack);
    const now = Date.now();
    const existing = await ctx.db.query("errorReports").withIndex("by_fingerprint", (q) => q.eq("fingerprint", fp)).first();

    if (existing) {
      const due = !existing.lastEmailedAt || now - existing.lastEmailedAt > EMAIL_EVERY_MS;
      await ctx.db.patch(existing._id, {
        count: existing.count + 1,
        lastSeen: now,
        ...(due ? { lastEmailedAt: now } : {}),
      });
      if (due) await ctx.scheduler.runAfter(0, internal.errorReports.notify, { id: existing._id });
      return { stored: true as const, isNew: false as const };
    }

    const id = await ctx.db.insert("errorReports", {
      fingerprint: fp,
      message,
      stack,
      route: clip(args.route, MAX.route) ?? "/",
      source: clip(args.source, MAX.source) ?? "unknown",
      userAgent: clip(args.userAgent, MAX.userAgent),
      release: clip(args.release, MAX.release),
      count: 1,
      firstSeen: now,
      lastSeen: now,
      lastEmailedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.errorReports.notify, { id });
    return { stored: true as const, isNew: true as const };
  },
});

export const get = internalQuery({
  args: { id: v.id("errorReports") },
  handler: async (ctx, args) => ctx.db.get(args.id),
});

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Emails the report to ERROR_ALERT_EMAIL (or CONTACT_TO_EMAIL) through Resend. Without a key and an
// address the report is still stored; read the errorReports table in the Convex dashboard.
export const notify = internalAction({
  args: { id: v.id("errorReports") },
  handler: async (ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const to = process.env.ERROR_ALERT_EMAIL || process.env.CONTACT_TO_EMAIL;
    if (!apiKey || !to) {
      console.warn("[errors] RESEND_API_KEY or ERROR_ALERT_EMAIL not set; report stored but not emailed.");
      return { sent: false as const };
    }
    const r = await ctx.runQuery(internal.errorReports.get, { id: args.id });
    if (!r) return { sent: false as const };
    const from = process.env.RESEND_FROM_EMAIL || "Stockwell <onboarding@resend.dev>";
    const html =
      `<p><b>${escapeHtml(r.message)}</b></p>` +
      `<p>Seen ${r.count} time${r.count === 1 ? "" : "s"} · ${escapeHtml(r.source)} · ${escapeHtml(r.route)}` +
      (r.release ? ` · ${escapeHtml(r.release)}` : "") +
      `</p>` +
      (r.userAgent ? `<p>${escapeHtml(r.userAgent)}</p>` : "") +
      (r.stack ? `<pre style="white-space:pre-wrap;font-size:12px">${escapeHtml(r.stack)}</pre>` : "");
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [to],
          subject: `Stockwell error: ${r.message.slice(0, 80)}`,
          html,
          text: `${r.message}\nSeen ${r.count}x · ${r.source} · ${r.route}\n\n${r.stack ?? ""}`,
        }),
      });
      if (!res.ok) {
        console.error(`[errors] Resend rejected the alert (${res.status}).`);
        return { sent: false as const };
      }
      return { sent: true as const };
    } catch (err) {
      console.error("[errors] Resend request failed", err instanceof Error ? err.message : err);
      return { sent: false as const };
    }
  },
});

/** Daily cleanup: reports not seen for 30 days. */
export const deleteOld = internalMutation({
  handler: async (ctx) => {
    const old = await ctx.db
      .query("errorReports")
      .withIndex("by_last_seen", (q) => q.lt("lastSeen", Date.now() - KEEP_FOR_MS))
      .take(200);
    for (const r of old) await ctx.db.delete(r._id);
    return old.length;
  },
});
