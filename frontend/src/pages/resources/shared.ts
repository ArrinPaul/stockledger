import type { ResourceType } from "../../types";

export const TYPE_COLORS: Record<ResourceType, string> = {
  FERTILIZER:
    "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
  PESTICIDE:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ",
  RAW_MATERIAL:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ",
  COMPONENT: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  PACKAGING: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  CONSUMABLE:
    "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
  EQUIPMENT: "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  ",
  REAGENT: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  OTHER: "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  ",
};

export type FormData = {
  name: string;
  type: ResourceType;
  stockQuantity: string;
  unitCost: string;
  minStockThreshold: string;
  reorderQuantity: string;
  supplierId: string;
};
