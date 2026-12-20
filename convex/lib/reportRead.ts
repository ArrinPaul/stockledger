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
  });
}
