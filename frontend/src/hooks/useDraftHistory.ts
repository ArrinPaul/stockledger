import { useCallback, useState } from "react";
import { emptyHistory, mark, push, redo, replace, undo, type History } from "../utils/draftHistory";

type Next<T> = T | null | ((prev: T | null) => T | null);

/** A draft that can be undone and redone. `draft` stays null until the first change. */
export function useDraftHistory<T>() {
  const [h, setH] = useState<History<T>>(emptyHistory<T>);
  const set = useCallback((next: Next<T>, opts?: { track?: boolean }) => {
    setH((cur) => {
      const value = typeof next === "function" ? (next as (p: T | null) => T | null)(cur.present) : next;
      return opts?.track === false ? replace(cur, value) : push(cur, value);
    });
  }, []);
  return {
    draft: h.present,
    set,
    mark: useCallback(() => setH((cur) => mark(cur)), []),
    undo: useCallback(() => setH((cur) => undo(cur)), []),
    redo: useCallback(() => setH((cur) => redo(cur)), []),
    reset: useCallback(() => setH(emptyHistory<T>()), []),
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
  };
}
