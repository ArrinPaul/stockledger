import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect, useMemo, useId } from "react";
import { 
  Search, 
  X, 
  ChevronDown, 
  Calendar,
  Hash,
  Type,
  Tag,
  SlidersHorizontal
} from "lucide-react";
import { useDebounce } from "../hooks/useDebounce";

export interface SearchFilter {
  key: string;
  label: string;
  type: "text" | "select" | "number" | "date" | "dateRange" | "multiSelect";
  options?: { value: string; label: string }[];
  placeholder?: string;
  min?: number;
  max?: number;
}

export interface SearchBarProps {
  onSearch: (query: string) => void;
  onFilter?: (filters: Record<string, unknown>) => void;
  placeholder?: string;
  filters?: SearchFilter[];
  showFilterButton?: boolean;
  debounceMs?: number;
  delay?: number; // Backward compatibility
  className?: string;
  value?: string;
  autoFocus?: boolean;
}

const FILTER_ICONS = {
  text: Type,
  select: Tag,
  number: Hash,
  date: Calendar,
  dateRange: Calendar,
  multiSelect: Tag,
};

function toText(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function toStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((item): item is string => typeof item === "string") : [];
}

function toDateRange(v: unknown): { start: string; end: string } {
  if (typeof v !== "object" || v === null) return { start: "", end: "" };
  return {
    start: toText("start" in v ? v.start : undefined),
    end: toText("end" in v ? v.end : undefined),
  };
}

export default function SearchBar({
  onSearch,
  onFilter,
  placeholder: placeholderProp,
  filters = [],
  showFilterButton = true,
  debounceMs,
  delay = 300, // Backward compatibility
  className = "",
  value = "",
  autoFocus = false,
}: SearchBarProps) {
  const { t } = useTranslation();
  const placeholder = placeholderProp ?? t("ui.searchPlaceholder");
  const [searchValue, setSearchValue] = useState(value);
  const [showFilters, setShowFilters] = useState(false);
  const [filterValues, setFilterValues] = useState<Record<string, unknown>>({});
  
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  
  // Use debounceMs if provided, otherwise fall back to delay for backward compatibility
  const effectiveDelay = debounceMs ?? delay;
  const debouncedSearch = useDebounce(searchValue, effectiveDelay);

  // Auto-focus on mount
  useEffect(() => {
    if (autoFocus && searchRef.current) {
      searchRef.current.focus();
    }
  }, [autoFocus]);

  // Handle search with debouncing
  // Only when the text changes. Pages pass a new function on every redraw, and calling that one each time
  // sent them back to page 1.
  const latestOnSearch = useRef(onSearch);
  useEffect(() => {
    latestOnSearch.current = onSearch;
  });
  useEffect(() => {
    latestOnSearch.current(debouncedSearch);
  }, [debouncedSearch]);

  // Handle external value changes (adjust state during render, no effect needed)
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setSearchValue(value);
  }

  // Count active filters
  const activeFiltersCount = useMemo(
    () =>
      Object.values(filterValues).filter((v) => {
        if (Array.isArray(v)) return v.length > 0;
        return v !== "" && v !== null && v !== undefined;
      }).length,
    [filterValues]
  );

  // Close filters when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filtersRef.current && !filtersRef.current.contains(event.target as Node)) {
        setShowFilters(false);
      }
    };

    if (showFilters) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showFilters]);

  const handleFilterChange = (key: string, value: unknown) => {
    const newFilterValues = { ...filterValues, [key]: value };
    
    // Remove empty values
    if (value === "" || value === null || value === undefined || 
        (Array.isArray(value) && value.length === 0)) {
      delete newFilterValues[key];
    }
    
    setFilterValues(newFilterValues);
    onFilter?.(newFilterValues);
  };

  const clearAllFilters = () => {
    setFilterValues({});
    onFilter?.({});
  };

  const clearSearch = () => {
    setSearchValue("");
    onSearch("");
  };

  const renderFilterInput = (filter: SearchFilter) => {
    const value = filterValues[filter.key];
    const Icon = FILTER_ICONS[filter.type];
    const fid = `${uid}-${filter.key}`;
    
    switch (filter.type) {
      case "text":
        return (
          <div className="space-y-2">
            <label htmlFor={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" />
              {filter.label}
            </label>
            <input
              type="text"
              id={fid}
              value={toText(value)}
              onChange={(e) => handleFilterChange(filter.key, e.target.value)}
              placeholder={filter.placeholder}
              className="input"
            />
          </div>
        );
      
      case "select":
        return (
          <div className="space-y-2">
            <label htmlFor={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" />
              {filter.label}
            </label>
            <select
              id={fid}
              value={toText(value)}
              onChange={(e) => handleFilterChange(filter.key, e.target.value)}
              className="input"
            >
              <option value="">{t("common.all")}</option>
              {filter.options?.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        );
      
      case "multiSelect": {
        const selectedValues = toStringArray(value);
        return (
          <div className="space-y-2">
            <span id={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" />
              {filter.label}
            </span>
            <div role="group" aria-labelledby={fid} className="space-y-1 max-h-32 overflow-y-auto">
              {filter.options?.map((option) => (
                <label key={option.value} className="flex items-center gap-2 p-1">
                  <input
                    type="checkbox"
                    checked={selectedValues.includes(option.value)}
                    onChange={(e) => {
                      let newValues = [...selectedValues];
                      if (e.target.checked) {
                        newValues.push(option.value);
                      } else {
                        newValues = newValues.filter(v => v !== option.value);
                      }
                      handleFilterChange(filter.key, newValues);
                    }}
                    className="rounded text-[var(--status-info-text)] focus:ring-[var(--border-focus)]"
                  />
                  <span className="text-sm">{option.label}</span>
                </label>
              ))}
            </div>
          </div>
        );
      }
      
      case "number":
        return (
          <div className="space-y-2">
            <label htmlFor={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" />
              {filter.label}
            </label>
            <input
              type="number"
              id={fid}
              value={toText(value)}
              onChange={(e) => handleFilterChange(filter.key, e.target.value)}
              placeholder={filter.placeholder}
              min={filter.min}
              max={filter.max}
              className="input"
            />
          </div>
        );
      
      case "date":
        return (
          <div className="space-y-2">
            <label htmlFor={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" />
              {filter.label}
            </label>
            <input
              type="date"
              id={fid}
              value={toText(value)}
              onChange={(e) => handleFilterChange(filter.key, e.target.value)}
              className="input"
            />
          </div>
        );
      
      case "dateRange": {
        const dateRange = toDateRange(value);
        return (
          <div className="space-y-2">
            <span id={fid} className="block text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              <Icon size={14} className="inline mr-1" aria-hidden="true" />
              {filter.label}
            </span>
            <div role="group" aria-labelledby={fid} className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={dateRange.start || ""}
                onChange={(e) => handleFilterChange(filter.key, { ...dateRange, start: e.target.value })}
                aria-label={`${filter.label} from`}
                className="input"
              />
              <input
                type="date"
                value={dateRange.end || ""}
                onChange={(e) => handleFilterChange(filter.key, { ...dateRange, end: e.target.value })}
                aria-label={`${filter.label} to`}
                className="input"
              />
            </div>
          </div>
        );
      }
      
      default:
        return null;
    }
  };

  return (
    <div className={`relative w-full sm:w-[22rem] ${className}`}>
      {/* Main Search Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={18} className="text-[var(--text-muted)]" aria-hidden="true" />
          </div>
          <input
            ref={searchRef}
            data-search-input="true"
            type="text"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="input pl-10 pr-10 py-2"
          />
          {searchValue && (
            <button
              type="button"
              aria-label={t("common.clearSearch")}
              onClick={clearSearch}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Filter Button */}
        {showFilterButton && filters.length > 0 && (
          <button
            type="button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters(!showFilters)}
            className={`relative flex items-center gap-2 px-4 py-2 border rounded-lg transition-colors ${
 showFilters || activeFiltersCount > 0
                ? "border-[var(--status-info-border)] bg-[var(--status-info-bg)]  text-[var(--status-info-text)] "
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
            }`}
          >
            <SlidersHorizontal size={18} />
            <span>{t("common.filters")}</span>
            {activeFiltersCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-[11px] font-mono rounded-sm bg-[var(--accent)] text-[var(--on-accent)]">
                {activeFiltersCount}
              </span>
            )}
            <ChevronDown size={14} className={`transition-transform ${showFilters ? "rotate-180" : ""}`} />
          </button>
        )}
      </div>

      {/* Filters Panel */}
      {showFilters && filters.length > 0 && (
        <div
          ref={filtersRef}
          className="absolute top-full left-0 right-0 mt-2 rounded-lg shadow-lg p-4 z-20"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-medium" style={{ color: "var(--text-primary)" }}>{t("common.filters")}</h3>
            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-sm text-[var(--status-danger-text)] hover:underline"
              >
                {t("common.clearAll")} ({activeFiltersCount})
              </button>
            )}
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filters.map((filter) => (
              <div key={filter.key}>
                {renderFilterInput(filter)}
              </div>
            ))}
          </div>
          
          <div className="flex justify-end mt-4 pt-4" style={{ borderTop: "1px solid var(--border)" }}>
            <button
              type="button"
              onClick={() => setShowFilters(false)}
              className="px-4 py-2 bg-[var(--accent)] text-[var(--on-accent)] rounded-lg hover:bg-[var(--accent-hover)] transition-colors"
            >
              {t("common.applyFilters")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
