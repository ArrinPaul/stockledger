/// <reference types="node" />
// Sends account emails (verification, password reset) through Resend.
// Without RESEND_API_KEY nothing is sent; set AUTH_LOG_LINKS=true on a dev
// deployment to print the link in the Convex logs instead.

import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { escapeHtml } from "./lib/escapeHtml";

export const sendAuthEmail = internalAction({
  args: {
    to: v.string(),
    kind: v.union(v.literal("verify"), v.literal("reset"), v.literal("finish"), v.literal("changeEmail"), v.literal("invite")),
    link: v.string(),
    organizationName: v.optional(v.string()),
    inviterName: v.optional(v.string()),
  },
  handler: async (_ctx, args) => {
    const subject: string =
      args.kind === "verify"
        ? "Verify your email address"
        : args.kind === "finish"
          ? "Finish creating your account"
        : args.kind === "changeEmail"
          ? "Confirm your new email address"
          : args.kind === "invite"
            ? `You are invited to join ${args.organizationName ?? "a Stockwell workspace"}`
            : "Reset your password";
    const intro =
      args.kind === "verify"
        ? "Welcome to Stockwell. Confirm your email address to finish creating your account."
        : args.kind === "finish"
          ? "This address was used to sign up for Stockwell more than once. Choose your password to confirm the address and finish. If this was not you, ignore this email."
        : args.kind === "invite"
          ? `${args.inviterName ?? "An administrator"} invited you to join ${args.organizationName ?? "their workspace"} on Stockwell. Sign in or create an account with this email address to accept.`
        : args.kind === "changeEmail"
          ? "Confirm that this address should become the sign-in email for your Stockwell account. If this was not you, ignore this email."
          : "We received a request to reset your Stockwell password. If this was not you, ignore this email.";
    const action = args.kind === "verify" ? "Verify email" : args.kind === "finish" ? "Choose password" : args.kind === "changeEmail" ? "Confirm email" : args.kind === "invite" ? "Accept invitation" : "Reset password";
    const apiKey = process.env.RESEND_API_KEY;

    if (process.env.AUTH_LOG_LINKS === "true") {
      console.log(`[auth] ${args.kind} link for ${args.to}: ${args.link}`);
    }
    if (!apiKey) {
      console.warn(`[auth] RESEND_API_KEY not set; ${args.kind} email to ${args.to} was not sent.`);
      return { sent: false as const };
    }

    const from = process.env.AUTH_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || "Stockwell <onboarding@resend.dev>";
    // Organization and inviter names are typed by users, so everything is escaped before it goes into HTML.
    const html = `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(args.link)}">${escapeHtml(action)}</a></p><p>This link expires soon and works once.</p>`;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [args.to], subject: subject.replace(/\s+/g, " ").trim(), html, text: `${intro}\n\n${args.link}` }),
      });
      if (!res.ok) {
        console.error(`[auth] Resend rejected ${args.kind} email (${res.status}).`);
        return { sent: false as const };
      }
      return { sent: true as const };
    } catch (err) {
      console.error("[auth] Resend request failed", err instanceof Error ? err.message : err);
      return { sent: false as const };
    }
  },
});
