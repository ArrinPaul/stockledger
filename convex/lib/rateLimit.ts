// Per-user rate limiting for write paths. Throws ConvexError when exceeded.
// Mutations that throw are rolled back by Convex, so only successful
// operations consume quota, and the limit is keyed on the authenticated user.

import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const MINUTE = 60 * 1000;

export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
}

export const RATE_LIMITS: Record<string, RateLimitConfig> = {
  allocate: { maxAttempts: 60, windowMs: MINUTE },
  deallocate: { maxAttempts: 60, windowMs: MINUTE },
  create_warehouse: { maxAttempts: 30, windowMs: MINUTE },
  create_item: { maxAttempts: 60, windowMs: MINUTE },
  create_resource: { maxAttempts: 60, windowMs: MINUTE },
  delete_warehouse: { maxAttempts: 30, windowMs: MINUTE },
  delete_item: { maxAttempts: 30, windowMs: MINUTE },
  delete_resource: { maxAttempts: 30, windowMs: MINUTE },
};

export const DEFAULT_RATE_LIMIT: RateLimitConfig = { maxAttempts: 120, windowMs: MINUTE };

/**
 * Address of the caller from an X-Forwarded-For header. The proxy in front of the deployment adds the
 * address it saw at the END of the list; everything before that was written by the caller and can be
 * made up to dodge a per-address limit. So the last entry is used, never the first.
 */
export function clientAddress(forwardedFor: string | null): string {
  const parts = (forwardedFor ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "unknown";
}

export function rateLimitKey(operation: string, userId: Id<"users">): string {
  return `${operation}:${userId}`;
}

export async function enforceRateLimit(ctx: MutationCtx, userId: Id<"users">, operation: string): Promise<void> {
  const config = RATE_LIMITS[operation] ?? DEFAULT_RATE_LIMIT;
  await enforceKeyedRateLimit(ctx, rateLimitKey(operation, userId), config);
}

/** Rate limit on an arbitrary key (for example a caller's IP on a public endpoint). */
export async function enforceKeyedRateLimit(ctx: MutationCtx, key: string, config: RateLimitConfig): Promise<void> {
  const now = Date.now();

  const existing = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

  if (!existing) {
    await ctx.db.insert("rateLimits", { key, attempts: 1, windowStart: now, windowEnd: now + config.windowMs });
    return;
  }
  if (now > existing.windowEnd) {
    await ctx.db.patch(existing._id, { attempts: 1, windowStart: now, windowEnd: now + config.windowMs });
    return;
  }
  if (existing.attempts >= config.maxAttempts) {
    const seconds = Math.max(1, Math.ceil((existing.windowEnd - now) / 1000));
    throw new ConvexError(`Too many requests. Please wait ${seconds}s and try again.`);
  }
  await ctx.db.patch(existing._id, { attempts: existing.attempts + 1 });
}
