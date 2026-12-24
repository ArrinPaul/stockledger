import type { ItemStatus, CustomFieldValue } from "../../types";

export const STATUS_STYLE: Record<
  ItemStatus,
  { bg: string; text: string; border: string }
> = {
  PLANTED: {
    bg: "var(--accent-subtle)",
    text: "var(--accent-text)",
    border: "var(--border)",
  },
  GROWING: {
    bg: "var(--status-info-bg)",
    text: "var(--status-info-text)",
    border: "var(--status-info-border)",
  },
  HARVESTED: {
    bg: "var(--status-warning-bg)",
    text: "var(--status-warning-text)",
    border: "var(--status-warning-border)",
  },
  STORED: {
    bg: "var(--status-success-bg)",
    text: "var(--status-success-text)",
    border: "var(--status-success-border)",
  },
  INBOUND: {
    bg: "var(--accent-subtle)",
    text: "var(--accent-text)",
    border: "var(--border)",
  },
  IN_PROGRESS: {
    bg: "var(--status-info-bg)",
    text: "var(--status-info-text)",
    border: "var(--status-info-border)",
  },
  READY: {
    bg: "var(--status-warning-bg)",
    text: "var(--status-warning-text)",
    border: "var(--status-warning-border)",
  },
  DISPATCHED: {
    bg: "var(--status-info-bg)",
    text: "var(--status-info-text)",
    border: "var(--status-info-border)",
  },
  QA_HOLD: {
    bg: "var(--status-danger-bg)",
    text: "var(--status-danger-text)",
    border: "var(--status-danger-border)",
  },
};

export type FormData = {
  name: string;
  quantity: string;
  sku: string;
  category: string;
  categoryId: string;
  parentItemId: string;
  variantSize: string;
  variantColour: string;
  unit: string;
  baseUnitId: string;
  purchaseUnitId: string;
  salesUnitId: string;
  unitCost: string;
  customFields?: Record<string, CustomFieldValue>;
};

export interface CategoryOption {
  _id: string;
  name: string;
  parentId?: string;
}

export interface UnitOption {
  _id: string;
  name: string;
  symbol: string;
  baseUnitSymbol: string;
  conversionFactor: number;
}
