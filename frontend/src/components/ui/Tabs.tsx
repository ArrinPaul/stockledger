import type { ReactNode } from "react";

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = "Sections",
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
        const at = tabs.indexOf(e.target as HTMLButtonElement);
        const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
        if (at < 0 || to === null) return;
        e.preventDefault();
        const next = (to + tabs.length) % tabs.length;
        tabs[next].focus();
        onChange(items[next].id);
      }}
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]"
    >
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
 selected
                ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent"
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
