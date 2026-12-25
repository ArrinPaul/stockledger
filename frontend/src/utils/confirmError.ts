/** The server answers "CONFIRM: ..." when an action is allowed but needs a second look. Returns that text, or null. */
export function confirmText(err: unknown): string | null {
  const data = (err as { data?: unknown } | null)?.data;
  return typeof data === "string" && data.startsWith("CONFIRM: ") ? data.slice("CONFIRM: ".length) : null;
}
