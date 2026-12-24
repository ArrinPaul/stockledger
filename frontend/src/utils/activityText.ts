/** "UPDATE_ITEM" or "created item" becomes "Update item" or "Created item". */
export function describeAction(action: string): string {
  const words = action.toLowerCase().replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "unitCost" becomes "Unit cost". */
export function humanKey(key: string): string {
  const words = key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Plain values from the log's details, for example "Quantity: 40". A field change reads "Unit cost: 38 → 40". Nested data is left out. */
export function detailSummary(details: unknown, max = 3): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  if (typeof d.field === "string" && d.from !== undefined && d.to !== undefined) return `${humanKey(d.field)}: ${String(d.from)} → ${String(d.to)}`;
  return Object.entries(details as Record<string, unknown>)
    .filter(([k, v]) => ["string", "number", "boolean"].includes(typeof v) && !/Id$/.test(k))
    .slice(0, max)
    .map(([k, v]) => `${humanKey(k)}: ${String(v)}`)
    .join(" · ");
}
