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

type Ctx = Parameters<Parameters<typeof httpAction>[0]>[0];
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/**
 * One read-only list of the public API: key, scope, daily allowance, `limit` and `cursor` are checked here. For
 * servers only, so there are no cross-origin headers: a key must never be used from a web page. See docs/API.md.
 */
function apiList(
  path: string,
  scopes: string[],
  read: (ctx: Ctx, page: { organizationId: Id<"organizations">; cursor?: string; limit?: number }) => Promise<unknown>
) {
  http.route({
    path,
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const token = /^bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      const key = token ? await ctx.runQuery(internal.integrations.verifyApiKey, { rawKey: token }) : null;
      if (!key) return json(401, { error: "Unauthorized" });
      if (![...scopes, "*"].some((scope) => key.scopes.includes(scope))) {
        return json(403, { error: `This key does not have the scope ${scopes[0]}` });
      }
      // Counts this call against the workspace's daily allowance
      const wait = await ctx.runMutation(internal.usage.consumeDaily, { organizationId: key.organizationId, what: "apiCalls" });
      if (wait !== null) return json(429, { error: "Daily API limit reached" }, { "Retry-After": String(wait) });

      const params = new URL(request.url).searchParams;
      const limit = params.get("limit");
      if (limit !== null && !(/^\d{1,3}$/.test(limit) && Number(limit) >= 1 && Number(limit) <= 200)) {
        return json(400, { error: "limit must be a whole number from 1 to 200" });
      }
      const cursor = params.get("cursor") || undefined;
      try {
        return json(200, await read(ctx, { organizationId: key.organizationId, cursor, limit: limit === null ? undefined : Number(limit) }));
      } catch (err) {
        console.error(`[api] ${path} failed:`, err);
        // The cursor is the only thing from the caller that reaches the database
        return cursor ? json(400, { error: "Unknown cursor. Use the nextCursor of the previous page." }) : json(500, { error: "Something went wrong" });
      }
    }),
  });
}

apiList("/api/v1/items", ["items:read"], (ctx, page) => ctx.runQuery(internal.integrations.listItemsForApi, page));
// "movements:read" is what the dashboard offers for movement access, so it counts as "stock:read".
apiList("/api/v1/stock-movements", ["movements:read", "stock:read"], (ctx, page) => ctx.runQuery(internal.integrations.listMovementsForApi, page));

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
