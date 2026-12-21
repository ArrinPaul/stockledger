import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/errors";

export interface UndoableChange {
  /** Makes the change. */
  apply: () => Promise<unknown>;
  /** Puts back what was there before. */
  revert: () => Promise<unknown>;
  /** Shown once the change is saved. */
  message: string;
}

/**
 * Saves a settings change and offers Undo in the toast. Undo offers Redo, and so on, as long as the
 * person keeps pressing. Errors become an error toast; the caller does not need its own try/catch.
 */
export function useUndoableChange() {
  const { t } = useTranslation();
  const { addToast } = useToast();

  const run = useCallback(
    async function step(change: UndoableChange): Promise<boolean> {
      try {
        await change.apply();
      } catch (err) {
        addToast(getFriendlyErrorMessage(err), "error");
        return false;
      }
      addToast(change.message, "success", {
        duration: 8000,
        action: {
          label: t("undoable.undo"),
          onClick: () => {
            void (async () => {
              try {
                await change.revert();
                addToast(t("undoable.undone"), "info", {
                  duration: 8000,
                  action: { label: t("undoable.redo"), onClick: () => void step(change) },
                });
              } catch (err) {
                addToast(getFriendlyErrorMessage(err), "error");
              }
            })();
          },
        },
      });
      return true;
    },
    [addToast, t],
  );

  return run;
}
