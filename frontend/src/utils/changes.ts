/** An undefined value means "leave alone" to the server, so a cleared field travels as null. */
type Changes<T> = { [K in keyof T]?: T[K] | null };

/**
 * Only the fields that differ from what the form was opened with. Sending all of them would undo what somebody
 * else changed while the form was open.
 */
export function changedFields<T extends object>(before: { [K in keyof T]?: unknown }, after: T): Changes<T> {
  const text = (v: unknown) => JSON.stringify(v === undefined || v === "" ? null : v);
  const out: Changes<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (text(before[key]) !== text(after[key])) out[key] = after[key] ?? null;
  }
  return out;
}
