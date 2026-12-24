// What one workspace may use. This is the one place to change a number. It keeps a single workspace from running up
// the hosting bill or growing past what one screen can load. There are no paid plans: everyone has the same limits.
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { consumeKeyedRateLimit } from "./rateLimit";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** How many of each a workspace may hold at once. */
export const HOLD_LIMITS = {
  members: 25,
  warehouses: 50,
  items: 5000,
  resources: 1000,
  suppliers: 500,
  apiKeys: 10,
  webhooks: 10,
} as const;
export type HeldThing = keyof typeof HOLD_LIMITS;

/** Alert, digest and invitation emails; and calls to the public API. Both per workspace. */
export const DAILY_LIMITS = { emails: 50, apiCalls: 5000 } as const;
export type DailyThing = keyof typeof DAILY_LIMITS;

/** Saves by one person. Someone counting stock quickly makes about 1,200 an hour. */
export const WRITES_PER_HOUR = { maxAttempts: 2000, windowMs: HOUR };

const WORDS: Record<HeldThing, string> = {
  members: "members (open invitations count)",
  warehouses: "warehouses",
  items: "items",
  resources: "supplies",
  suppliers: "suppliers",
  apiKeys: "active API keys",
  webhooks: "webhooks",
};

/** Real number held, reading at most one row past `max`. */
export async function countHeld(ctx: QueryCtx, orgId: Id<"organizations">, what: HeldThing, max: number): Promise<number> {
  const now = Date.now();
  if (what === "members") {
    const [users, invites] = await Promise.all([
      ctx.db.query("users").withIndex("by_organization", (q) => q.eq("organizationId", orgId)).take(max + 1),
      ctx.db.query("orgInvites").withIndex("by_organization", (q) => q.eq("organizationId", orgId)).collect(),
    ]);
    return users.length + invites.filter((i) => !i.acceptedAt && !i.revokedAt && i.expiresAt > now).length;
  }
  if (what === "apiKeys") {
    const keys = await ctx.db.query("apiKeys").withIndex("by_organization", (q) => q.eq("organizationId", orgId)).collect();
    return keys.filter((k) => !k.revokedAt && (k.expiresAt === undefined || k.expiresAt > now)).length;
  }
  return (await ctx.db.query(what).withIndex("by_organization", (q) => q.eq("organizationId", orgId as never)).take(max + 1)).length;
}

/**
 * Call before adding `adding` rows. Refuses when the workspace would pass its limit; existing data is never touched.
 * Items and supplies keep a running count, so adding one does not read thousands of rows. Deleting does not lower that
 * count, so it is checked against the real number before anyone is refused.
 */
export async function reserve(ctx: MutationCtx, orgId: Id<"organizations">, what: HeldThing, adding = 1): Promise<void> {
  const limit = HOLD_LIMITS[what];
  const counted = what === "items" || what === "resources";
  const row = counted
    ? await ctx.db.query("usageCounters").withIndex("by_org_key", (q) => q.eq("organizationId", orgId).eq("key", what)).first()
    : null;
  let count = row?.count ?? (await countHeld(ctx, orgId, what, limit));
  if (row && count + adding > limit) count = await countHeld(ctx, orgId, what, limit);
  if (count + adding > limit) {
    throw new ConvexError(
      `This workspace can have up to ${limit.toLocaleString("en-US")} ${WORDS[what]}. It has ${Math.min(count, limit).toLocaleString("en-US")}. Remove some first, or contact support.`
    );
  }
  if (!counted) return;
  if (row) await ctx.db.patch(row._id, { count: count + adding });
  else await ctx.db.insert("usageCounters", { organizationId: orgId, key: what, count: count + adding });
}

export const dailyKey = (orgId: Id<"organizations">, what: DailyThing) => `daily-${what}:${orgId}`;

/** Uses one of today's allowance. Returns null when allowed, or the seconds until more is available. */
export async function spendDaily(ctx: MutationCtx, orgId: Id<"organizations">, what: DailyThing): Promise<number | null> {
  return await consumeKeyedRateLimit(ctx, dailyKey(orgId, what), { maxAttempts: DAILY_LIMITS[what], windowMs: DAY });
}
