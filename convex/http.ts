/// <reference types="node" />
import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { publicJwks } from "./lib/jwt";
import { clientAddress } from "./lib/rateLimit";

const http = httpRouter();

// Public signing keys for access tokens issued by convex/authApi.ts.
// Convex fetches this (see convex/auth.config.ts) to verify every signed-in request.
http.route({
  path: "/.well-known/jwks.json",
  method: "GET",
  handler: httpAction(async () => {
    try {
      return new Response(JSON.stringify(await publicJwks()), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
      });
    } catch {
      return new Response(JSON.stringify({ error: "Auth keys are not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }),
});

async function authenticateApiRequest(
  ctx: Parameters<Parameters<typeof httpAction>[0]>[0],
  request: Request,
  requiredScope: string
) {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;
  const key = await ctx.runQuery(internal.integrations.verifyApiKey, { rawKey: token });
  if (!key) return null;
  // "movements:read" is what the dashboard offers for movement access, so it counts as "stock:read".
  const accepted = requiredScope === "stock:read" ? ["stock:read", "movements:read"] : [requiredScope];
  if (!accepted.some((s) => key.scopes.includes(s)) && !key.scopes.includes("*")) return null;
  return key;
}

/** Counts this call against the workspace's daily allowance. Returns the reply to send when it is used up. */
async function overApiLimit(ctx: Parameters<Parameters<typeof httpAction>[0]>[0], organizationId: Id<"organizations">) {
  const wait = await ctx.runMutation(internal.usage.consumeDaily, { organizationId, what: "apiCalls" });
  if (wait === null) return null;
  return new Response(JSON.stringify({ error: "Daily API limit reached" }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(wait) },
  });
}

http.route({
  path: "/api/v1/items",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateApiRequest(ctx, request, "items:read");
    if (!auth) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    const limited = await overApiLimit(ctx, auth.organizationId);
    if (limited) return limited;
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get("limit") ?? "100");
    const { items, nextCursor } = await ctx.runQuery(internal.integrations.listItemsForApi, {
      organizationId: auth.organizationId,
      cursor: params.get("cursor") ?? undefined,
      limit: Number.isFinite(limit) ? limit : 100,
    });
    return new Response(JSON.stringify({ items, nextCursor }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

http.route({
  path: "/api/v1/stock-movements",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticateApiRequest(ctx, request, "stock:read");
    if (!auth) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    const limited = await overApiLimit(ctx, auth.organizationId);
    if (limited) return limited;
    const movements = await ctx.runQuery(internal.integrations.listMovementsForApi, {
      organizationId: auth.organizationId,
    });
    return new Response(JSON.stringify({ movements }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

// Public contact form (marketing site). Set CONTACT_ALLOWED_ORIGIN to the site's
// origin in production; it falls back to "*" because the route only stores a message.
function contactHeaders() {
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": process.env.CONTACT_ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

http.route({
  path: "/contact",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: contactHeaders() })),
});

http.route({
  path: "/contact",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const reply = (status: number, body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), { status, headers: contactHeaders() });
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return reply(400, { error: "Invalid request." });
    }
    // Honeypot: real visitors never fill the hidden "website" field. Pretend success.
    if (typeof body.website === "string" && body.website.trim() !== "") return reply(200, { ok: true });
    const text = (x: unknown) => (typeof x === "string" ? x : "");
    const caller = clientAddress(request.headers.get("x-forwarded-for"));
    try {
      await ctx.runMutation(internal.contact.submit, {
        name: text(body.name),
        email: text(body.email),
        kind: text(body.kind) || undefined,
        message: text(body.message),
        caller,
      });
      return reply(200, { ok: true });
    } catch (err) {
      const msg = err instanceof ConvexError && typeof err.data === "string" ? err.data : "Something went wrong. Please try again.";
      return reply(err instanceof ConvexError ? 400 : 500, { error: msg });
    }
  }),
});

// Browser error reports. The app posts here with a simple (no preflight) request. Set SITE_URL so
// only the app's origin is allowed to read the reply; reports hold no user data either way.
function errorHeaders() {
  const site = process.env.SITE_URL;
  let origin = "*";
  try {
    if (site) origin = new URL(site).origin;
  } catch {
    /* keep * */
  }
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

http.route({
  path: "/errors",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: errorHeaders() })),
});

http.route({
  path: "/errors",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const reply = (status: number, body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), { status, headers: errorHeaders() });
    const raw = await request.text();
    if (raw.length > 20000) return reply(413, { error: "Too large." });
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return reply(400, { error: "Invalid request." });
    }
    const text = (x: unknown) => (typeof x === "string" ? x : "");
    const caller = clientAddress(request.headers.get("x-forwarded-for"));
    try {
      await ctx.runMutation(internal.errorReports.record, {
        message: text(body.message),
        stack: text(body.stack) || undefined,
        route: text(body.route) || "/",
        source: text(body.source) || "unknown",
        userAgent: text(body.userAgent) || undefined,
        release: text(body.release) || undefined,
        caller,
      });
      return reply(200, { ok: true });
    } catch (err) {
      // Reporting must never be a source of errors: a rate-limited or bad report is simply dropped.
      return reply(err instanceof ConvexError ? 429 : 500, { ok: false });
    }
  }),
});

export default http;
