import { useEffect, useRef } from "react";

/**
 * Keyboard shortcut definitions for the application
 */
export const KEYBOARD_SHORTCUTS = {
  // Navigation
  "alt+d": { action: "navigate_dashboard" },
  "alt+w": { action: "navigate_warehouses" },
  "alt+c": { action: "navigate_items" },
  "alt+r": { action: "navigate_resources" },
  "alt+a": { action: "navigate_allocations" },
  "alt+i": { action: "navigate_ai_insights" },
  "alt+l": { action: "navigate_audit_log" },
  "alt+p": { action: "navigate_reports" },

  // Actions. Plain keys, so the browser's own Ctrl shortcuts keep working.
  "n": { action: "create_new" },
  "/": { action: "focus_search" },
  "?": { action: "show_shortcuts" },
  "escape": { action: "close_modal" },
} as const;

type ShortcutAction = (typeof KEYBOARD_SHORTCUTS)[keyof typeof KEYBOARD_SHORTCUTS]["action"];

/**
 * Hook for global keyboard shortcuts with focus management
 */
export function useGlobalKeyboardShortcuts(
  handlers: Partial<Record<ShortcutAction, () => void>>
) {
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when typing in inputs (unless it's Escape)
      const target = e.target as HTMLElement;
      const isInput = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
      if (isInput && e.key !== "Escape") return;
      if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && shortcutBlocked(e) && e.key !== "?") return;

      // Build key combo string
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push("ctrl");
      // Shift is already part of a printable key such as "?", so only name it for combos.
      if (e.shiftKey && e.key.length > 1) parts.push("shift");
      if (e.altKey) parts.push("alt");
      parts.push(e.key.toLowerCase());
      const combo = parts.join("+");

      const shortcut = KEYBOARD_SHORTCUTS[combo as keyof typeof KEYBOARD_SHORTCUTS];
      if (shortcut) {
        const handler = handlersRef.current[shortcut.action];
        if (handler) {
          e.preventDefault();
          e.stopPropagation();
          handler();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);
}

/** True when a plain key press should not trigger a shortcut (typing, a dialog is open, a modifier is held). */
function shortcutBlocked(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return true;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]'));
}

/** Run `handler` when `key` is pressed on this page, unless the user is typing or a dialog is open. */
export function usePageShortcut(key: string, handler: () => void, enabled = true) {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== key || shortcutBlocked(e)) return;
      e.preventDefault();
      ref.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [key, enabled]);
}

/**
 * Focus trap for modals and dialogs
 */
export function useFocusTrap(isActive: boolean) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActive || !containerRef.current) return;

    const container = containerRef.current;
    const focusableElements = container.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstFocusable = focusableElements[0] as HTMLElement;
    const lastFocusable = focusableElements[focusableElements.length - 1] as HTMLElement;

    // Focus first element
    firstFocusable?.focus();

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      if (e.shiftKey) {
        if (document.activeElement === firstFocusable) {
          e.preventDefault();
          lastFocusable?.focus();
        }
      } else {
        if (document.activeElement === lastFocusable) {
          e.preventDefault();
          firstFocusable?.focus();
        }
      }
    };

    container.addEventListener("keydown", handleTab);
    return () => container.removeEventListener("keydown", handleTab);
  }, [isActive]);

  return containerRef;
}
