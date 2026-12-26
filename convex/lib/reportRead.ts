import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

// A Convex query that reads more than about 16,000 documents (or 8 MiB) fails outright. Reports used to read
// every row of several tables, so a big organization would get an error instead of a report. Now each table is read
// up to REPORT_ROW_CAP rows; when a table has more, the report is built from the first rows and says so
// (`truncated: true`), which the Reports page shows. A partial report that says so beats a broken one.
// The cap is per table, and one report reads at most a handful of tables plus one lookup per row.
export const REPORT_ROW_CAP = 3000;

export interface CapState {
  truncated: boolean;
}

/** Reads up to REPORT_ROW_CAP rows of a query, and records in `state` when there were more. */
export async function capped<T>(query: { take: (n: number) => Promise<T[]> }, state: CapState): Promise<T[]> {
  const rows = await query.take(REPORT_ROW_CAP + 1);
  if (rows.length > REPORT_ROW_CAP) {
    state.truncated = true;
    return rows.slice(0, REPORT_ROW_CAP);
  }
  return rows;
}

/** Allocations of one organization, limited by the database to the date range when there is one. */
export function allocationsInRange(ctx: QueryCtx, organizationId: Id<"organizations">, startDate?: number, endDate?: number) {
  return ctx.db.query("allocations").withIndex("by_org_created", (q) => {
    const org = q.eq("organizationId", organizationId);
    if (startDate !== undefined && endDate !== undefined) return org.gte("createdAt", startDate).lte("createdAt", endDate);
    if (startDate !== undefined) return org.gte("createdAt", startDate);
    if (endDate !== undefined) return org.lte("createdAt", endDate);
    return org;
  }).order("desc"); // when there are too many rows, the newest are the ones worth keeping
}

/** Every name in one read per table. Looking each row up on its own passes the limit of 4,096 reads at about 1,400 rows. */
export async function namesOf(ctx: QueryCtx, organizationId: Id<"organizations">, table: "items" | "warehouses" | "users" | "resources") {
  const rows = await ctx.db.query(table).withIndex("by_organization", (q) => q.eq("organizationId", organizationId)).collect();
  return new Map<string, string>(rows.map((r): [string, string] => [r._id, r.name || "Unknown"]));
}

export function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

/** How full the warehouses are together, in percent. One figure for every page: a small full bay does not outweigh a large empty one. */
export function overallUse(warehouses: { usedCapacity: number; totalCapacity: number }[]): number {
  const total = warehouses.reduce((sum, w) => sum + w.totalCapacity, 0);
  return total > 0 ? (warehouses.reduce((sum, w) => sum + w.usedCapacity, 0) / total) * 100 : 0;
}
