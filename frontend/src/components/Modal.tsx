import { useTranslation } from "react-i18next";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";

interface ModalProps {
  open: boolean;
  /** Leave out only when the person has to answer: then there is no close button, Escape or click outside. */
  onClose?: () => void;
  title: string;
  children: ReactNode;
  /** For long text, such as a policy. */
  wide?: boolean;
}

export default function Modal({ open, onClose, title, children, wide }: ModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, panelRef);
  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (open) {
      const before = document.body.style.overflow; // another pop-up may still be open underneath
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = before; };
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center animate-fade-in" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      {/* Backdrop with blur */}
      <div
        className="fixed inset-0"
        style={{
          background: "rgba(0, 0, 0, 0.5)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
        }}
        onClick={onClose}
        aria-hidden="true"
      />
      {/* Modal panel */}
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative w-full ${wide ? "max-w-3xl" : "max-w-lg"} mx-4 max-h-[90vh] overflow-y-auto animate-scale-in`}
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "var(--shadow-lg)",
        }}
      >
        <div
          className="sticky top-0 z-10 flex items-center justify-between px-6 py-4"
          style={{ background: "var(--surface)", borderBottom: "1px solid var(--border)" }}
        >
          <h2
            id={titleId}
            className="font-display"
            style={{
              fontSize: "1.125rem",
              fontWeight: 700,
              color: "var(--text-primary)",
              letterSpacing: "-0.02em",
            }}
          >
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost group"
              style={{
                padding: "0.5rem",
                borderRadius: "0.625rem",
                color: "var(--text-muted)",
                transition: "all var(--duration-fast) var(--ease-out)",
              }}
              aria-label={t("common.closeDialog")}
            >
              <X size={18} className="group-hover:rotate-90 transition-transform duration-200" />
            </button>
          )}
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
