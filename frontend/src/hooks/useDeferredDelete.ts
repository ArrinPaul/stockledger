import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/Toast";

const UNDO_WINDOW_MS = 7000;

interface Pending {
  ids: string[];
  timer: ReturnType<typeof setTimeout>;
  run: (id: string) => Promise<string | null | undefined | void>;
}

/**
 * Delete with a way back. The rows disappear at once and a toast offers Undo for a
 * few seconds; only then are the deletes sent. Leaving the page sends them straight
 * away, so a delete is never silently dropped.
 */
export function useDeferredDelete() {
  const { t } = useTranslation();
  const { addToast } = useToast();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const pending = useRef(new Map<number, Pending>());
  const next = useRef(0);

  const unhide = useCallback((ids: string[]) => {
    setHidden((prev) => {
      const s = new Set(prev);
      ids.forEach((id) => s.delete(id));
      return s;
    });
  }, []);

  const commit = useCallback(
    async (key: number) => {
      const p = pending.current.get(key);
      if (!p) return;
      pending.current.delete(key);
      clearTimeout(p.timer);
      const failed: string[] = [];
      let firstError: string | undefined;
      for (const id of p.ids) {
        const err = await p.run(id);
        if (err) {
          failed.push(id);
          firstError ??= err;
        }
      }
      if (failed.length > 0) {
        unhide(failed);
        addToast(firstError ?? t("common.undo.failed"), "error");
      }
    },
    [addToast, t, unhide]
  );

  /** Hide `ids` now, delete them with `run` unless the user presses Undo. */
  const deleteWithUndo = useCallback(
    async (opts: {
      ids: string[];
      run: (id: string) => Promise<string | null | undefined | void>;
      /** Asked first, so a row that cannot be deleted stays and says why at once. */
      check?: (id: string) => Promise<string | null | undefined | void>;
    }) => {
      if (opts.check) {
        const problems = await Promise.all(opts.ids.map(opts.check));
        const first = problems.find(Boolean);
        if (first) addToast(first, "error");
        opts = { ...opts, ids: opts.ids.filter((_, i) => !problems[i]) };
        if (opts.ids.length === 0) return;
      }
      const key = next.current++;
      setHidden((prev) => new Set([...prev, ...opts.ids]));
      const timer = setTimeout(() => void commit(key), UNDO_WINDOW_MS);
      pending.current.set(key, { ids: opts.ids, timer, run: opts.run });
      addToast(t("common.undo.deleting", { count: opts.ids.length }), "info", {
        duration: UNDO_WINDOW_MS,
        action: {
          label: t("common.undo.label"),
          onClick: () => {
            const p = pending.current.get(key);
            if (!p) return;
            clearTimeout(p.timer);
            pending.current.delete(key);
            unhide(p.ids);
          },
        },
      });
    },
    [addToast, commit, t, unhide]
  );

  // Leaving the page (or closing the tab) sends anything still waiting.
  useEffect(() => {
    const map = pending.current;
    const flush = () => map.forEach((_p, key) => void commit(key));
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [commit]);

  return useMemo(() => ({ hidden, deleteWithUndo }), [hidden, deleteWithUndo]);
}
