import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { orgQuery } from "./lib/orgFunctions";
import { countHeld, DAILY_LIMITS, dailyKey, HOLD_LIMITS, spendDaily, type DailyThing, type HeldThing } from "./lib/usageLimits";

/** What the workspace uses against its limits, for Settings. */
export const getUsage = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx) => {
    const now = Date.now();
    const held = await Promise.all(
      (Object.keys(HOLD_LIMITS) as HeldThing[]).map(async (key) => ({
        key,
        used: await countHeld(ctx, ctx.orgId, key, HOLD_LIMITS[key]),
        limit: HOLD_LIMITS[key] as number,
      }))
    );
    const daily = await Promise.all(
      (Object.keys(DAILY_LIMITS) as DailyThing[]).map(async (key) => {
        const row = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", dailyKey(ctx.orgId, key))).first();
        return { key, used: row && row.windowEnd > now ? row.attempts : 0, limit: DAILY_LIMITS[key] as number };
      })
    );
    return { held, daily };
  },
});

/** Null when allowed, otherwise the seconds to wait. Called by the public API and by the actions that send email. */
export const consumeDaily = internalMutation({
  args: { organizationId: v.id("organizations"), what: v.union(v.literal("emails"), v.literal("apiCalls")) },
  handler: async (ctx, args) => await spendDaily(ctx, args.organizationId, args.what),
});
