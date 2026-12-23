import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { OrgContextExtra } from "./orgFunctions";

/**
 * For the audit log and alerts, which quote warehouses in free-form details. Returns a test that is false for a record
 * naming a warehouse this person may not open, by id (also when the warehouse has since been deleted) or by name.
 * People without warehouse limits see everything.
 */
export async function namesNoHiddenWarehouse(
  ctx: QueryCtx & OrgContextExtra
): Promise<(record: { entityType?: string; entityId?: string; details?: unknown; text?: string }) => boolean> {
  if (!ctx.permittedWarehouseIds) return () => true;
  const canRead = (id: string) => ctx.canAccessWarehouse(id as Id<"warehouses">, "read");
  const all = await ctx.db.query("warehouses").withIndex("by_organization", (q) => q.eq("organizationId", ctx.orgId)).collect();
  const readable = new Set(all.filter((w) => canRead(w._id)).map((w) => w.name));
  const hiddenNames = all.map((w) => w.name).filter((n) => !readable.has(n));
  return ({ entityType, entityId, details, text }) => {
    if (entityType === "warehouse" && entityId && !canRead(entityId)) return false;
    const json = JSON.stringify(details ?? null);
    for (const [, id] of json.matchAll(/"\w*[wW]arehouseId":"([^"]+)"/g)) if (!canRead(id)) return false;
    return !hiddenNames.some((n) => json.includes(JSON.stringify(n)) || text?.includes(n));
  };
}
