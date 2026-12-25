import { ConvexError } from "convex/values";

/** Far above any real stock figure, low enough that totals stay exact. */
export const MAX_AMOUNT = 1_000_000_000;

/** True for a usable number. Throws for one that is too large, so the message can say so. */
export function isAmount(n: number): boolean {
  if (Number.isFinite(n) && Math.abs(n) > MAX_AMOUNT) throw new ConvexError("That number is too large. The most allowed is 1,000,000,000.");
  if (n !== 0 && tidy(n) === 0) throw new ConvexError("That number is too small.");
  return Number.isFinite(n);
}

/** Rounds away the noise of adding decimals, so 0.1 + 0.2 is 0.3 and stock never reads 10.299999999999999. */
export const tidy = (n: number): number => Math.round(n * 1e6) / 1e6;
