import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const DAY_MS = 86_400_000;

/** An expiry date is a day, stored as midnight UTC of that day. This is today, in the workspace's own time zone, in the same form. */
export function todayIn(timezone: string | undefined, now: number): number {
  try {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(now)
      .split("-")
      .map(Number);
    return Date.UTC(y, m - 1, d);
  } catch {
    return Math.floor(now / DAY_MS) * DAY_MS;
  }
}

/** Whole days until the last good day: 0 on that day, negative once it has expired. */
export const daysLeft = (expiresAt: number, today: number): number => Math.floor(expiresAt / DAY_MS) - Math.floor(today / DAY_MS);

export async function orgToday(ctx: QueryCtx, organizationId: Id<"organizations">, now = Date.now()): Promise<number> {
  return todayIn((await ctx.db.get(organizationId))?.timezone, now);
}

export const dayText = (expiresAt: number): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(expiresAt);
