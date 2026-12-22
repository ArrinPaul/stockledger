/// <reference types="node" />
// Public contact form for the marketing site. The HTTP route in http.ts calls
// `submit`; nothing here is exposed to browser clients through the Convex API.

import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { enforceKeyedRateLimit } from "./lib/rateLimit";

const HOUR = 60 * 60 * 1000;
const PER_CALLER = { maxAttempts: 5, windowMs: HOUR };
const ALL_CALLERS = { maxAttempts: 200, windowMs: HOUR };

export const LIMITS = { name: 100, email: 200, kind: 100, messageMin: 10, message: 4000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const submit = internalMutation({
  args: {
    name: v.string(),
    email: v.string(),
    kind: v.optional(v.string()),
    message: v.string(),
    caller: v.string(), // IP address or another stable caller id, used only for rate limiting
  },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    const email = args.email.trim().toLowerCase();
    const kind = args.kind?.trim().slice(0, LIMITS.kind) || undefined;
    const message = args.message.trim();
    if (!name || name.length > LIMITS.name) throw new ConvexError("Please enter your name.");
    if (!EMAIL.test(email) || email.length > LIMITS.email) throw new ConvexError("Please enter a valid email address.");
    if (message.length < LIMITS.messageMin) throw new ConvexError("Please tell us a little more.");
    if (message.length > LIMITS.message) throw new ConvexError("That message is too long.");

    await enforceKeyedRateLimit(ctx, `contact:${args.caller}`, PER_CALLER);
    await enforceKeyedRateLimit(ctx, "contact:all", ALL_CALLERS);

    const id = await ctx.db.insert("contactMessages", { name, email, kind, message, createdAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.contact.notify, { id });
    return id;
  },
});

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const getMessage = internalQuery({
  args: { id: v.id("contactMessages") },
  handler: async (ctx, args) => ctx.db.get(args.id),
});

// Emails the message to CONTACT_TO_EMAIL through Resend. Without RESEND_API_KEY
// and CONTACT_TO_EMAIL the message is still stored; read it in the Convex dashboard.
export const notify = internalAction({
  args: { id: v.id("contactMessages") },
  handler: async (ctx, args) => {
    const apiKey = process.env.RESEND_API_KEY;
    const to = process.env.CONTACT_TO_EMAIL;
    if (!apiKey || !to) {
      console.warn("[contact] RESEND_API_KEY or CONTACT_TO_EMAIL not set; message stored but not emailed.");
      return { sent: false as const };
    }
    const m = await ctx.runQuery(internal.contact.getMessage, { id: args.id });
    if (!m) return { sent: false as const };
    const from = process.env.RESEND_FROM_EMAIL || "Stockwell <onboarding@resend.dev>";
    const html =
      `<p><b>${escapeHtml(m.name)}</b> &lt;${escapeHtml(m.email)}&gt;</p>` +
      (m.kind ? `<p>Stores: ${escapeHtml(m.kind)}</p>` : "") +
      `<p style="white-space:pre-wrap">${escapeHtml(m.message)}</p>`;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [to],
          reply_to: m.email,
          subject: `Early access request from ${m.name}`,
          html,
          text: `${m.name} <${m.email}>\n${m.kind ? `Stores: ${m.kind}\n` : ""}\n${m.message}`,
        }),
      });
      if (!res.ok) {
        console.error(`[contact] Resend rejected the notification (${res.status}).`);
        return { sent: false as const };
      }
      return { sent: true as const };
    } catch (err) {
      console.error("[contact] Resend request failed", err instanceof Error ? err.message : err);
      return { sent: false as const };
    }
  },
});
