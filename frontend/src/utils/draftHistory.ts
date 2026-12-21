// Undo and redo for the dashboard draft. `present` is null until the first change (meaning "same as saved").

export interface History<T> {
  past: (T | null)[];
  present: T | null;
  future: (T | null)[];
}

const LIMIT = 50;

export const emptyHistory = <T,>(): History<T> => ({ past: [], present: null, future: [] });

/** A new change: the old state goes on the undo stack and redo is cleared. */
export function push<T>(h: History<T>, next: T | null): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] };
}

/** Change the present without a history step (used while dragging, after `mark`). */
export function replace<T>(h: History<T>, next: T | null): History<T> {
  return next === h.present ? h : { ...h, present: next };
}

/** Remember the current state as one undo step, without changing it. */
export function mark<T>(h: History<T>): History<T> {
  return { past: [...h.past, h.present].slice(-LIMIT), present: h.present, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  const previous = h.past[h.past.length - 1];
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  const [next, ...rest] = h.future;
  return { past: [...h.past, h.present], present: next, future: rest };
}
