import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Search } from "lucide-react";
import { Button, Card } from "../ui";
import { widgetDescription, widgetTitle, type WidgetDefinition } from "../../config/dashboardTemplates";

const CATEGORIES: WidgetDefinition["category"][] = ["Overview", "Charts", "Operations", "Alerts"];

/** Search and browse the widgets a person may add. Several of one kind are allowed. */
export default function AddWidgetPanel({
  catalog,
  onAdd,
  onClose,
}: {
  catalog: WidgetDefinition[];
  onAdd: (def: WidgetDefinition) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<WidgetDefinition["category"] | "all">("all");

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter(
      (d) =>
        (category === "all" || d.category === category) &&
        (!q || widgetTitle(d.type).toLowerCase().includes(q) || widgetDescription(d.type).toLowerCase().includes(q))
    );
  }, [catalog, query, category]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[12rem]">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("dashboard.searchWidgets")}
            aria-label={t("dashboard.searchWidgets")}
            className="input text-xs w-full pl-8 py-1.5"
          />
        </label>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("dashboard.widgetCategories")}>
          {(["all", ...CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${category === c ? "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"}`}
            >
              {c === "all" ? t("dashboard.categoryAll") : t(`dashboard.category.${c}`)}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">{t("dashboard.noWidgetsMatch")}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((d) => (
            <li key={d.type} className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text-primary)]">{widgetTitle(d.type)}</p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{widgetDescription(d.type)}</p>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={() => onAdd(d)} aria-label={t("dashboard.addNamed", { name: widgetTitle(d.type) })}>
                <Plus size={14} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
