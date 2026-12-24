import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const DAY_MS = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>(); // making one is slow, and reports need a day per row

/** An expiry date is a day, stored as midnight UTC of that day. This is today, in the workspace's own time zone, in the same form. */
export function todayIn(timezone: string | undefined, now: number): number {
  try {
    const zone = timezone || "UTC";
    let format = formats.get(zone);
    if (!format) {
      format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
      formats.set(zone, format);
    }
    const [y, m, d] = format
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

/** The workspace's calendar day of a moment, as 2026-03-05. */
export const dayKey = (timezone: string | undefined, at: number): string => new Date(todayIn(timezone, at)).toISOString().slice(0, 10);

export const dayText = (expiresAt: number): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(expiresAt);
