import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

type OrderTable = "salesOrders" | "workOrders" | "purchaseOrders" | "transfers" | "cycleCounts";

/** Newest records a list always shows, whatever their status. */
export const RECENT = 200;

/**
 * Every record still in one of the `open` statuses, plus the newest RECENT of any status, newest first.
 * Reading the whole history instead would pass Convex's per-query read limit after a few months of orders,
 * and the page would stop loading. Older closed records stay in the database and in the workspace export.
 */
export async function openAndRecent<T extends OrderTable>(
  ctx: QueryCtx,
  table: T,
  organizationId: Id<"organizations">,
  open: Doc<T>["status"][]
): Promise<Doc<T>[]> {
  // The five tables share these two indexes, which TypeScript cannot see through the generic name.
  const db = ctx.db as unknown as { query: (t: string) => ReturnType<QueryCtx["db"]["query"]> };
  type Eq = { eq: (field: string, value: unknown) => Eq };
  const rows = (index: string, range: (q: Eq) => Eq) =>
    db.query(table).withIndex(index as never, range as never).order("desc");

  const recent = (await rows("by_organization", (q) => q.eq("organizationId", organizationId)).take(RECENT)) as unknown as Doc<T>[];
  if (recent.length < RECENT) return recent;
  const older = await Promise.all(
    open.map((status) => rows("by_status", (q) => q.eq("organizationId", organizationId).eq("status", status)).collect())
  );
  const seen = new Set<string>(recent.map((r) => r._id));
  return [...recent, ...(older.flat() as unknown as Doc<T>[]).filter((r) => !seen.has(r._id))].sort(
    (a, b) => b._creationTime - a._creationTime
  );
}
