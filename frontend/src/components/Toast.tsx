import { useState, useCallback, createContext, useContext, type ReactNode } from "react";
import i18n from "../i18n";
import { CheckCircle, AlertTriangle, XCircle, Info, X } from "lucide-react";

type ToastType = "success" | "error" | "warning" | "info";

export interface ToastOptions {
  /** A button shown in the toast, for example Undo. The toast closes when it is clicked. */
  action?: { label: string; onClick: () => void };
  /** How long the toast stays, in milliseconds (default 4000). */
  duration?: number;
}

interface Toast {
  id: number;
  message: string;
  type: ToastType;
  action?: ToastOptions["action"];
}

const ToastContext = createContext<{ addToast: (message: string, type: ToastType, options?: ToastOptions) => void }>({ addToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

const icons: Record<ToastType, typeof Info> = { success: CheckCircle, error: XCircle, warning: AlertTriangle, info: Info };

const toastStyles: Record<ToastType, { bg: string; border: string; text: string; icon: string }> = {
  success: {
    bg: "var(--status-success-bg)",
    border: "var(--status-success-border)",
    text: "var(--text-primary)",
    icon: "var(--status-success-text)",
  },
  error: {
    bg: "var(--status-danger-bg)",
    border: "var(--status-danger-border)",
    text: "var(--text-primary)",
    icon: "var(--status-danger-text)",
  },
  warning: {
    bg: "var(--status-warning-bg)",
    border: "var(--status-warning-border)",
    text: "var(--text-primary)",
    icon: "var(--status-warning-text)",
  },
  info: {
    bg: "var(--status-info-bg)",
    border: "var(--status-info-border)",
    text: "var(--text-primary)",
    icon: "var(--status-info-text)",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType, options?: ToastOptions) => {
    const toastId = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id: toastId, message, type, action: options?.action }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== toastId)), options?.duration ?? 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div role="status" aria-live="polite" className="fixed bottom-5 right-5 z-50 flex max-w-[calc(100vw-2.5rem)] flex-col gap-2.5">
        {toasts.map((t) => {
          const Icon = icons[t.type];
          const s = toastStyles[t.type];
          return (
            <div
              key={t.id}
              className="animate-slide-in"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.625rem",
                padding: "0.75rem 1rem",
                borderRadius: "var(--radius-lg)",
                border: `1px solid ${s.border}`,
                background: s.bg,
                backdropFilter: "blur(16px) saturate(180%)",
                WebkitBackdropFilter: "blur(16px) saturate(180%)",
                boxShadow: "var(--shadow-lg)",
                color: s.text,
                fontSize: "0.875rem",
                fontFamily: "var(--font-body)",
                fontWeight: 500,
                minWidth: "min(280px, 100%)",
                maxWidth: "420px",
              }}
            >
              <Icon size={18} style={{ color: s.icon, flexShrink: 0 }} aria-hidden="true" />
              <span role={t.type === "error" ? "alert" : undefined} style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    t.action?.onClick();
                    setToasts((prev) => prev.filter((x) => x.id !== t.id));
                  }}
                  className="btn btn-secondary px-2.5 py-1 text-xs"
                >
                  {t.action.label}
                </button>
              )}
              <button
                type="button"
                aria-label={i18n.t("common.close")}
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                style={{
                  color: "var(--text-muted)",
                  padding: "0.125rem",
                  borderRadius: "var(--radius-sm)",
                  transition: "color var(--duration-fast) var(--ease-out)",
                  cursor: "pointer",
                  background: "none",
                  border: "none",
                  display: "flex",
                  alignItems: "center",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-primary)")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
              >
                <X size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
