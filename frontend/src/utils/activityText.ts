/** "UPDATE_ITEM" or "created item" becomes "Update item" or "Created item". */
export function describeAction(action: string): string {
  const words = action.toLowerCase().replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Plain values from the log's details, for example "quantity: 40". Nested data is left out. */
export function detailSummary(details: unknown, max = 3): string {
  if (!details || typeof details !== "object") return "";
  return Object.entries(details as Record<string, unknown>)
    .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
    .slice(0, max)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}
