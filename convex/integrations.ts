import { ConvexError, v } from "convex/values";
import { internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { requireModule } from "./lib/moduleGuard";
import { isModuleEnabled } from "./lib/modules";
import { logAudit } from "./lib/activity";
import { ALL_EVENTS, isWebhookEvent, wantsEvent } from "./lib/webhookEvents";
import { reserve } from "./lib/usageLimits";

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const API_SCOPES = ["items:read", "stock:read", "movements:read", "*"];
const DEFAULT_KEY_DAYS = 365;
const MAX_KEY_DAYS = 730;

export const listApiKeys = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const keys = await ctx.db
      .query("apiKeys")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return keys.map(({ keyHash: _hash, ...rest }) => rest);
  },
});

export const createApiKey = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    name: v.string(),
    scopes: v.array(v.string()),
    expiresInDays: v.optional(v.number()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name || name.length > 80) {
      throw new ConvexError("API key name must be 1–80 characters");
    }
    const unknown = args.scopes.filter((s) => !API_SCOPES.includes(s));
    if (unknown.length > 0 || args.scopes.length === 0) {
      throw new ConvexError(`Scopes must be from: ${API_SCOPES.join(", ")}`);
    }
    const days = args.expiresInDays ?? DEFAULT_KEY_DAYS;
    if (!Number.isFinite(days) || days < 1 || days > MAX_KEY_DAYS) {
      throw new ConvexError(`Key lifetime must be between 1 and ${MAX_KEY_DAYS} days`);
    }
    const rawKey = `sl_${randomHex(24)}`;
    const keyPrefix = rawKey.slice(0, 11);
    const keyHash = await sha256Hex(rawKey);
    await reserve(ctx, ctx.orgId, "apiKeys");
    const id = await ctx.db.insert("apiKeys", {
      organizationId: args.organizationId,
      name,
      keyPrefix,
      keyHash,
      scopes: args.scopes,
      expiresAt: Date.now() + days * 86400_000,
      createdBy: ctx.user._id,
      createdAt: Date.now(),
    });
    await logAudit(ctx, {
      action: "CREATE_API_KEY",
      entityType: "apiKey",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { name, keyPrefix, scopes: args.scopes },
    });
    return { id, rawKey, keyPrefix };
  },
});

export const revokeApiKey = orgMutation({
  args: { id: v.id("apiKeys") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("apiKeys", args.id, "API key");
    if (doc.revokedAt !== undefined) return args.id; // keeps the date it stopped working
    await ctx.db.patch(args.id, { revokedAt: Date.now() });
    await logAudit(ctx, {
      action: "REVOKE_API_KEY",
      entityType: "apiKey",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name, keyPrefix: doc.keyPrefix },
    });
    return args.id;
  },
});

export const verifyApiKey = internalQuery({
  args: { rawKey: v.string() },
  handler: async (ctx, args) => {
    const keyHash = await sha256Hex(args.rawKey.trim());
    const doc = await ctx.db
      .query("apiKeys")
      .withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
      .first();
    if (!doc || doc.revokedAt !== undefined) return null;
    if (doc.expiresAt !== undefined && doc.expiresAt < Date.now()) return null;
    return { organizationId: doc.organizationId, scopes: doc.scopes };
  },
});

const pageArgs = { organizationId: v.id("organizations"), cursor: v.optional(v.string()), limit: v.optional(v.number()) };

/** Removed items are left out, as in the app, so a page can hold fewer than `limit`: follow nextCursor until it is null. */
export const listItemsForApi = internalQuery({
  args: pageArgs,
  handler: async (ctx, args) => {
    const numItems = args.limit ?? 100;
    const page = await ctx.db
      .query("items")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .paginate({ numItems, cursor: args.cursor ?? null });
    return { items: page.page, nextCursor: page.isDone ? null : page.continueCursor };
  },
});

export const listMovementsForApi = internalQuery({
  args: pageArgs,
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("stockMovements")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .paginate({ numItems: args.limit ?? 200, cursor: args.cursor ?? null });
    return {
      movements: page.page.map(({ performedBy: _person, ...rest }) => rest),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/** True for addresses that only exist inside a network: loopback, private, link-local (cloud metadata), unspecified. */
function isInternalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (h.includes(":")) {
    return h === "::" || h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith("::ffff:");
  }
  return false;
}

// A public name can still point at an internal address. Webhooks are sent from Convex's servers, whose own network
// refuses that, so nothing of this app can be reached that way.
/** Returns why a webhook URL is not allowed, or null. Local http://localhost stays allowed for development. */
export function webhookUrlProblem(url: string): string | null {
  if (url.length > 2000) return "Webhook URL can have at most 2,000 characters";
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return "Invalid webhook URL";
  }
  if (parsed.username || parsed.password) return "Webhook URL must not contain a username or password";
  const isLocalDev = parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (isLocalDev) return null;
  if (parsed.protocol !== "https:") return "Webhook URL must use HTTPS (or http://localhost for local dev)";
  if (isInternalHost(parsed.hostname)) return "Webhook URL must point to a public address, not an internal one";
  return null;
}

/** Many services put a token in the address, so only the host is written down. */
const withoutSecrets = (url: string) => new URL(url).origin;

function validateWebhookUrl(url: string) {
  const problem = webhookUrlProblem(url);
  if (problem) throw new ConvexError(problem);
  return new URL(url.trim()).toString();
}

export const listWebhooks = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const hooks = await ctx.db
      .query("webhooks")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return hooks.map(({ secret: _secret, ...rest }) => rest);
  },
});

export const createWebhook = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    url: v.string(),
    events: v.array(v.string()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    await requireModule(ctx, ctx.orgId, "webhooks");
    const url = validateWebhookUrl(args.url);
    // Free text used to be accepted, and no event name was ever sent, so a typo looked the same as success.
    const events = [...new Set(args.events.map((e) => e.trim().toUpperCase()).filter(Boolean))];
    if (events.length === 0) {
      throw new ConvexError("Select at least one webhook event");
    }
    const unknown = events.filter((e) => e !== ALL_EVENTS && !isWebhookEvent(e));
    if (unknown.length > 0) {
      throw new ConvexError(`Unknown webhook event: ${unknown.join(", ")}. Use ${ALL_EVENTS} for everything, or names such as ALLOCATION_CREATED, SHIP_SALES_ORDER, CREATE_ITEM.`);
    }
    const secret = `whsec_${randomHex(24)}`;
    const now = Date.now();
    await reserve(ctx, ctx.orgId, "webhooks");
    const id = await ctx.db.insert("webhooks", {
      organizationId: args.organizationId,
      url,
      events,
      secret,
      enabled: true,
      createdBy: ctx.user._id,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_WEBHOOK",
      entityType: "webhook",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { url: withoutSecrets(url), events },
    });
    return { id, secret };
  },
});

export const toggleWebhook = orgMutation({
  args: { id: v.id("webhooks"), enabled: v.boolean() },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("webhooks", args.id, "Webhook");
    await ctx.db.patch(args.id, { enabled: args.enabled, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "TOGGLE_WEBHOOK",
      entityType: "webhook",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { enabled: args.enabled },
    });
    return args.id;
  },
});

export const deleteWebhook = orgMutation({
  args: { id: v.id("webhooks") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("webhooks", args.id, "Webhook");
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_WEBHOOK",
      entityType: "webhook",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { url: withoutSecrets(doc.url) },
    });
    return args.id;
  },
});

export const getActiveWebhooksForEvent = internalQuery({
  args: { organizationId: v.id("organizations"), event: v.string() },
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org || !isModuleEnabled(org.enabledModules, "webhooks")) return [];
    const hooks = await ctx.db
      .query("webhooks")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    return hooks.filter((h) => h.enabled && wantsEvent(h.events, args.event));
  },
});

export const dispatchWebhookEvent = internalAction({
  args: {
    organizationId: v.id("organizations"),
    event: v.string(),
    payload: v.string(),
  },
  handler: async (ctx, args) => {
    const hooks = await ctx.runQuery(internal.integrations.getActiveWebhooksForEvent, {
      organizationId: args.organizationId,
      event: args.event,
    });
    // All at once: one slow receiver must not hold up the others
    await Promise.all(hooks.map(async (hook) => {
      // Re-check at send time: older hooks were saved before the address check existed.
      if (webhookUrlProblem(hook.url)) return;
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(hook.secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      // The signature covers the time as well as the body ("<seconds>.<body>"), so a receiver can refuse a
      // call that is older than a few minutes and a captured call cannot be replayed later.
      const timestamp = String(Math.floor(Date.now() / 1000));
      const sigBytes = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(`${timestamp}.${args.payload}`)
      );
      const sigHex = Array.from(new Uint8Array(sigBytes))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      await fetch(hook.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Stockwell-Event": args.event,
          "X-Stockwell-Timestamp": timestamp,
          "X-Stockwell-Signature": `sha256=${sigHex}`,
          // The old names, sent alongside for a while so receivers written before the rename keep working.
          "X-StockLedger-Event": args.event,
          "X-StockLedger-Timestamp": timestamp,
          "X-StockLedger-Signature": `sha256=${sigHex}`,
        },
        body: args.payload,
        // A slow or hanging receiver must not tie up the action, and a redirect must not lead somewhere
        // the address check never saw.
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      })
        .then((res) => {
          if (res.status >= 300) console.error(`[webhook] ${hook.url} answered ${res.status} for ${args.event}`);
        })
        .catch((err) => console.error(`[webhook] delivery to ${hook.url} failed for ${args.event}:`, err instanceof Error ? err.message : err));
    }));
  },
});
