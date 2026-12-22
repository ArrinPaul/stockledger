export type Role = "ADMIN" | "MANAGER" | "OPERATOR";
export type IndustryProfile = "AGRICULTURE" | "GENERAL" | "RETAIL" | "MANUFACTURING" | "COLD_CHAIN";
export type ItemStatus =
  | "PLANTED"
  | "GROWING"
  | "HARVESTED"
  | "STORED"
  | "INBOUND"
  | "IN_PROGRESS"
  | "READY"
  | "DISPATCHED"
  | "QA_HOLD";
export type ResourceType =
  | "FERTILIZER"
  | "PESTICIDE"
  | "RAW_MATERIAL"
  | "COMPONENT"
  | "PACKAGING"
  | "CONSUMABLE"
  | "EQUIPMENT"
  | "REAGENT"
  | "OTHER";
export type SuggestionSeverity = "info" | "warning" | "critical";
export type SuggestionType = "OPTIMIZATION" | "DEPLETION_WARNING" | "RECOMMENDATION" | "FORECAST";

export interface User {
  _id: string;
  email: string;
  name: string;
  role: Role;
  organizationId?: string;
  createdAt: number;
}

export interface CustomDomainConfig {
  terms?: Partial<{
    item: string;
    items: string;
    resource: string;
    resources: string;
    warehouse: string;
    warehouses: string;
    allocation: string;
    allocations: string;
  }>;
  statusLabels?: Record<string, string>;
  resourceTypeLabels?: Record<string, string>;
}

export interface Organization {
  _id: string;
  name: string;
  industry?: IndustryProfile;
  capacityWarningPct?: number;
  capacityCriticalPct?: number;
  locale?: string;
  currency?: string;
  timezone?: string;
  valuationMethod?: "FIFO" | "FEFO" | "WEIGHTED_AVG";
  customDomainConfig?: CustomDomainConfig;
  createdAt: number;
}

export type CustomFieldEntityType =
  | "item"
  | "warehouse"
  | "supplier"
  | "lot"
  | "salesOrder"
  | "purchaseOrder"
  | "workOrder";

export type CustomFieldType =
  | "text"
  | "longtext"
  | "number"
  | "currency"
  | "boolean"
  | "select"
  | "multiselect"
  | "date"
  | "reference";

export type CustomFieldValue = string | number | boolean | string[];

export interface CustomFieldDef {
  _id: string;
  entityType?: CustomFieldEntityType;
  name: string;
  key: string;
  fieldType: CustomFieldType;
  options?: string[];
  referenceEntityType?: "item" | "warehouse" | "supplier" | "lot";
  required: boolean;
  defaultValue?: CustomFieldValue;
  unique?: boolean;
  min?: number;
  max?: number;
  pattern?: string;
  showInList?: boolean;
  searchable?: boolean;
  archived?: boolean;
  version?: number;
  category?: string;
}

export interface Warehouse {
  _id: string;
  name: string;
  location: string;
  totalCapacity: number;
  usedCapacity: number;
  customFields?: Record<string, CustomFieldValue>;
  organizationId: string;
  createdAt: number;
}

export interface Item {
  _id: string;
  name: string;
  sku?: string;
  barcode?: string;
  category?: string;
  categoryId?: string;
  parentItemId?: string;
  variantAttributes?: Record<string, string>;
  unit?: string;
  baseUnitId?: string;
  purchaseUnitId?: string;
  salesUnitId?: string;
  unitCost?: number;
  quantity: number;
  status: ItemStatus;
  customFields?: Record<string, CustomFieldValue>;
  organizationId: string;
  createdAt: number;
}

export interface Resource {
  _id: string;
  name: string;
  type: ResourceType;
  barcode?: string;
  stockQuantity: number;
  unit?: string;
  baseUnitId?: string;
  purchaseUnitId?: string;
  salesUnitId?: string;
  unitCost?: number;
  minStockThreshold?: number;
  reorderQuantity?: number;
  supplierId?: string;
  organizationId: string;
}

export interface ItemResource {
  _id: string;
  itemId?: string;
  resourceId: string;
  requiredQuantity: number;
}

export interface Allocation {
  _id: string;
  itemId?: string;
  warehouseId: string;
  allocatedQuantity: number;
  batchNumber?: string;
  expiresAt?: number;
  binId?: string;
  createdBy: string;
  organizationId: string;
  createdAt: number;
  itemName?: string;
  warehouseName?: string;
  createdByName?: string;
}

export interface AuditLog {
  _id: string;
  action: string;
  entityType: string;
  entityId: string;
  performedBy: string;
  performedByName?: string;
  timestamp: number;
  /** What the action recorded, for example a name or a field change */
  details?: unknown;
}

export interface Suggestion {
  type: SuggestionType;
  title: string;
  message: string;
  severity: SuggestionSeverity;
  data?: Record<string, unknown>;
}
