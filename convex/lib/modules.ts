// Optional parts of the product an organization can switch off. Pure data (no Convex imports) so the
// backend and the Settings page share one list. Switching a module off hides it and blocks new writes to
// it; the data stays and comes back when the module is switched on again.

export const MODULE_IDS = ["lots", "salesOrders", "workOrders", "cycleCounts", "aiInsights", "webhooks"] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** An organization that never chose has every module on. */
export function isModuleEnabled(enabled: readonly string[] | undefined, id: ModuleId): boolean {
  return enabled === undefined || enabled.includes(id);
}

/** Drops unknown ids and repeats, keeps the fixed order. */
export function normalizeModules(ids: readonly string[]): ModuleId[] {
  return MODULE_IDS.filter((m) => ids.includes(m));
}
