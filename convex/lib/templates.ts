// Workspace templates: a whole starting setup as plain data. Pure data with no Convex imports, so the
// backend applies it (convex/templates.ts) and the Settings page previews the very same object.
//
// Applying a template only ADDS what is missing (categories, units, fields, alert rules) and sets the
// look (industry, terms, dashboard). Nothing is deleted. Fields are never "required", because an
// organization that already has items could not save them otherwise.

export type TemplateIndustry = "AGRICULTURE" | "GENERAL" | "RETAIL" | "MANUFACTURING" | "COLD_CHAIN";

export interface TemplateTerms {
  item?: string;
  items?: string;
  resource?: string;
  resources?: string;
  warehouse?: string;
  warehouses?: string;
  allocation?: string;
  allocations?: string;
}

export interface TemplateWidget {
  id: string;
  type: string;
  x: number;
  y: number;
  w: 1 | 2;
  h: number;
  /** Only a custom title is allowed in a shared setup. */
  config?: { title: string };
}

export interface TemplateField {
  name: string;
  key: string;
  fieldType: "text" | "longtext" | "number" | "currency" | "boolean" | "select" | "multiselect" | "date";
  options?: string[];
}

export interface TemplateUnit {
  name: string;
  symbol: string;
  baseUnitSymbol: string;
  conversionFactor: number;
}

export interface TemplateAlertRule {
  ruleType: "LOW_STOCK" | "EXPIRY_WINDOW" | "CAPACITY" | "OVERDUE_PO";
  thresholdValue: number;
}

import type { ModuleId } from "./modules";

export interface WorkspaceTemplate {
  id: string;
  name: string;
  description: string;
  industry: TemplateIndustry;
  terms?: TemplateTerms;
  dashboard: TemplateWidget[];
  /** Modules this template starts with. Applied only when the admin chooses to. */
  modules: ModuleId[];
  categories: string[];
  units: TemplateUnit[];
  customFields: TemplateField[];
  alertRules: TemplateAlertRule[];
}

const KPI: TemplateWidget = { id: "w-kpi", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 };
const AI: TemplateWidget = { id: "w-ai", type: "ai_recommendations", x: 0, y: 5, w: 2, h: 2 };

const KG = { name: "Kilogram", symbol: "kg", baseUnitSymbol: "kg", conversionFactor: 1 };
const GRAM = { name: "Gram", symbol: "g", baseUnitSymbol: "kg", conversionFactor: 0.001 };
const LITRE = { name: "Litre", symbol: "L", baseUnitSymbol: "L", conversionFactor: 1 };
const ML = { name: "Millilitre", symbol: "mL", baseUnitSymbol: "L", conversionFactor: 0.001 };
const PIECE = { name: "Piece", symbol: "pc", baseUnitSymbol: "pc", conversionFactor: 1 };
const DOZEN = { name: "Dozen", symbol: "dz", baseUnitSymbol: "pc", conversionFactor: 12 };
const BOX = { name: "Box", symbol: "box", baseUnitSymbol: "pc", conversionFactor: 1 };

export const WORKSPACE_TEMPLATES: WorkspaceTemplate[] = [
  {
    id: "general",
    name: "General warehouse",
    description: "A neutral start for any stock: items, supplies, orders and a balanced dashboard.",
    industry: "GENERAL",
    dashboard: [
      KPI,
      { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-pie", type: "item_pie_chart", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-orders", type: "open_orders", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "salesOrders", "workOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Raw materials", "Finished goods", "Packaging", "Spare parts"],
    units: [PIECE, BOX, KG],
    customFields: [{ name: "Supplier code", key: "supplier_code", fieldType: "text" }],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 20 },
      { ruleType: "CAPACITY", thresholdValue: 85 },
      { ruleType: "OVERDUE_PO", thresholdValue: 7 },
    ],
  },
  {
    id: "agriculture",
    name: "Agriculture and agribusiness",
    description: "Crops from planting to storage, silos and cold stores, fertilizer and pesticide supplies.",
    industry: "AGRICULTURE",
    dashboard: [
      KPI,
      { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-pie", type: "item_pie_chart", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-res", type: "resource_stock_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-exp", type: "expiring_lots", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "salesOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Grains", "Pulses", "Vegetables", "Fruit", "Oilseeds", "Fertilizer", "Pesticide"],
    units: [KG, { name: "Quintal", symbol: "qtl", baseUnitSymbol: "kg", conversionFactor: 100 }, { name: "Tonne", symbol: "t", baseUnitSymbol: "kg", conversionFactor: 1000 }, LITRE],
    customFields: [
      { name: "Variety", key: "variety", fieldType: "text" },
      { name: "Harvest date", key: "harvest_date", fieldType: "date" },
      { name: "Moisture level", key: "moisture_level", fieldType: "number" },
      { name: "Grade", key: "grade", fieldType: "select", options: ["A", "B", "C"] },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 20 },
      { ruleType: "EXPIRY_WINDOW", thresholdValue: 30 },
      { ruleType: "CAPACITY", thresholdValue: 85 },
    ],
  },
  {
    id: "retail",
    name: "Retail and distribution",
    description: "Products, customer orders and fast restocking, with open orders front and centre.",
    industry: "RETAIL",
    terms: { item: "Product", items: "Products" },
    dashboard: [
      KPI,
      { id: "w-orders", type: "open_orders", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["salesOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Apparel", "Electronics", "Home", "Grocery", "Accessories"],
    units: [PIECE, DOZEN, BOX],
    customFields: [
      { name: "Brand", key: "brand", fieldType: "text" },
      { name: "Barcode", key: "barcode", fieldType: "text" },
      { name: "Season", key: "season", fieldType: "select", options: ["All year", "Summer", "Winter", "Festive"] },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 15 },
      { ruleType: "OVERDUE_PO", thresholdValue: 5 },
    ],
  },
  {
    id: "manufacturing",
    name: "Manufacturing",
    description: "Raw materials, work in progress and finished goods, with supply levels and work orders in view.",
    industry: "MANUFACTURING",
    terms: { item: "Product", items: "Products", resource: "Material", resources: "Materials" },
    dashboard: [
      KPI,
      { id: "w-res", type: "resource_stock_chart", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-wh", type: "warehouse_util_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-orders", type: "open_orders", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "salesOrders", "workOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Raw material", "Work in progress", "Finished goods", "Consumables", "Tooling"],
    units: [PIECE, KG, LITRE, { name: "Metre", symbol: "m", baseUnitSymbol: "m", conversionFactor: 1 }],
    customFields: [
      { name: "Part number", key: "part_number", fieldType: "text" },
      { name: "Revision", key: "revision", fieldType: "text" },
      { name: "Quality checked", key: "quality_checked", fieldType: "boolean" },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 25 },
      { ruleType: "OVERDUE_PO", thresholdValue: 7 },
      { ruleType: "CAPACITY", thresholdValue: 90 },
    ],
  },
  {
    id: "cold-chain",
    name: "Cold chain and perishables",
    description: "Temperature-sensitive stock with expiry dates, cold rooms and lot tracking.",
    industry: "COLD_CHAIN",
    dashboard: [
      KPI,
      { id: "w-exp", type: "expiring_lots", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-wh", type: "warehouse_util_chart", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-pie", type: "item_pie_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "salesOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Dairy", "Frozen", "Chilled", "Produce", "Meat and fish"],
    units: [KG, PIECE, LITRE, BOX],
    customFields: [
      { name: "Storage temperature", key: "storage_temperature", fieldType: "select", options: ["Frozen (-18 C)", "Chilled (2 to 8 C)", "Cool (8 to 15 C)"] },
      { name: "Best before", key: "best_before", fieldType: "date" },
    ],
    alertRules: [
      { ruleType: "EXPIRY_WINDOW", thresholdValue: 14 },
      { ruleType: "LOW_STOCK", thresholdValue: 20 },
      { ruleType: "CAPACITY", thresholdValue: 85 },
    ],
  },
  {
    id: "pharmacy",
    name: "Pharmacy and clinic",
    description: "Medicines and consumables with batches, expiry tracking and early low-stock warnings.",
    industry: "GENERAL",
    terms: { item: "Medicine", items: "Medicines", resource: "Consumable", resources: "Consumables", warehouse: "Store", warehouses: "Stores" },
    dashboard: [
      KPI,
      { id: "w-exp", type: "expiring_lots", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-orders", type: "open_orders", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-feed", type: "activity_feed", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "cycleCounts", "aiInsights"],
    categories: ["Tablets and capsules", "Syrups", "Injectables", "Ointments", "Surgical", "Consumables"],
    units: [PIECE, BOX, ML, GRAM],
    customFields: [
      { name: "Drug schedule", key: "drug_schedule", fieldType: "select", options: ["OTC", "Schedule H", "Schedule H1", "Schedule X"] },
      { name: "Manufacturer", key: "manufacturer", fieldType: "text" },
      { name: "Needs cold storage", key: "needs_cold_storage", fieldType: "boolean" },
    ],
    alertRules: [
      { ruleType: "EXPIRY_WINDOW", thresholdValue: 60 },
      { ruleType: "LOW_STOCK", thresholdValue: 30 },
    ],
  },
  {
    id: "restaurant",
    name: "Restaurant and cloud kitchen",
    description: "Ingredients with short shelf lives, par levels and waste, with expiry and low stock up front.",
    industry: "GENERAL",
    terms: { item: "Ingredient", items: "Ingredients", resource: "Supply", resources: "Supplies", warehouse: "Store room", warehouses: "Store rooms" },
    dashboard: [
      KPI,
      { id: "w-exp", type: "expiring_lots", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-res", type: "resource_stock_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["lots", "cycleCounts", "aiInsights"],
    categories: ["Produce", "Dairy", "Meat and fish", "Dry goods", "Spices", "Beverages", "Packaging"],
    units: [KG, GRAM, LITRE, ML, PIECE],
    customFields: [
      { name: "Par level", key: "par_level", fieldType: "number" },
      { name: "Storage", key: "storage", fieldType: "select", options: ["Dry store", "Chiller", "Freezer"] },
      { name: "Preferred supplier", key: "preferred_supplier", fieldType: "text" },
    ],
    alertRules: [
      { ruleType: "EXPIRY_WINDOW", thresholdValue: 3 },
      { ruleType: "LOW_STOCK", thresholdValue: 10 },
    ],
  },
  {
    id: "garage",
    name: "Spare-parts garage",
    description: "Parts, consumables and suppliers, with work orders and open orders in view.",
    industry: "GENERAL",
    terms: { item: "Part", items: "Parts", resource: "Consumable", resources: "Consumables", warehouse: "Parts room", warehouses: "Parts rooms" },
    dashboard: [
      KPI,
      { id: "w-low", type: "low_stock_watchlist", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-orders", type: "open_orders", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-res", type: "resource_stock_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-feed", type: "activity_feed", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["salesOrders", "workOrders", "cycleCounts", "aiInsights"],
    categories: ["Engine", "Brakes", "Tyres and wheels", "Electrical", "Filters and fluids", "Body"],
    units: [PIECE, BOX, LITRE],
    customFields: [
      { name: "Part number", key: "part_number", fieldType: "text" },
      { name: "Vehicle make", key: "vehicle_make", fieldType: "text" },
      { name: "Returnable core", key: "returnable_core", fieldType: "boolean" },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 5 },
      { ruleType: "OVERDUE_PO", thresholdValue: 7 },
    ],
  },
  {
    id: "construction",
    name: "Construction site store",
    description: "Materials and tools issued to crews and returned, with a record of who took what.",
    industry: "GENERAL",
    terms: { item: "Material", items: "Materials", resource: "Tool", resources: "Tools", warehouse: "Site store", warehouses: "Site stores", allocation: "Issue", allocations: "Issues" },
    dashboard: [
      KPI,
      { id: "w-low", type: "low_stock_watchlist", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-wh", type: "warehouse_util_chart", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-feed", type: "activity_feed", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["workOrders", "cycleCounts", "aiInsights"],
    categories: ["Cement and concrete", "Steel and rebar", "Timber", "Electrical", "Plumbing", "Hand and power tools", "Safety gear"],
    units: [PIECE, KG, { name: "Tonne", symbol: "t", baseUnitSymbol: "kg", conversionFactor: 1000 }, { name: "Bag", symbol: "bag", baseUnitSymbol: "pc", conversionFactor: 1 }, { name: "Metre", symbol: "m", baseUnitSymbol: "m", conversionFactor: 1 }],
    customFields: [
      { name: "Project or site", key: "project_site", fieldType: "text" },
      { name: "Issued to", key: "issued_to", fieldType: "text" },
      { name: "Must be returned", key: "must_be_returned", fieldType: "boolean" },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 10 },
      { ruleType: "CAPACITY", thresholdValue: 90 },
    ],
  },
  {
    id: "office-supplies",
    name: "School, lab or office supplies",
    description: "Simple consumables in one store room: paper, stationery, cleaning and lab supplies.",
    industry: "GENERAL",
    terms: { item: "Supply", items: "Supplies", warehouse: "Store room", warehouses: "Store rooms" },
    dashboard: [
      KPI,
      { id: "w-low", type: "low_stock_watchlist", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-pie", type: "item_pie_chart", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 0, y: 3, w: 2, h: 2 },
    ],
    modules: ["cycleCounts", "aiInsights"],
    categories: ["Stationery", "Paper", "Lab consumables", "Cleaning", "Printer ink and toner", "Furniture"],
    units: [PIECE, BOX, { name: "Ream", symbol: "ream", baseUnitSymbol: "pc", conversionFactor: 500 }, LITRE],
    customFields: [
      { name: "Department", key: "department", fieldType: "text" },
      { name: "Reorder contact", key: "reorder_contact", fieldType: "text" },
    ],
    alertRules: [{ ruleType: "LOW_STOCK", thresholdValue: 10 }],
  },
  {
    id: "ecommerce",
    name: "E-commerce seller",
    description: "Products sold on several channels, with open orders, returns to inspect and a small warehouse.",
    industry: "RETAIL",
    terms: { item: "Product", items: "Products" },
    dashboard: [
      KPI,
      { id: "w-orders", type: "open_orders", x: 0, y: 1, w: 1, h: 2 },
      { id: "w-low", type: "low_stock_watchlist", x: 1, y: 1, w: 1, h: 2 },
      { id: "w-alloc", type: "allocation_history_chart", x: 0, y: 3, w: 1, h: 2 },
      { id: "w-wh", type: "warehouse_util_chart", x: 1, y: 3, w: 1, h: 2 },
      AI,
    ],
    modules: ["salesOrders", "cycleCounts", "aiInsights", "webhooks"],
    categories: ["Fashion", "Electronics", "Home and kitchen", "Beauty", "Books and media", "Returns to inspect"],
    units: [PIECE, BOX],
    customFields: [
      { name: "Sales channels", key: "sales_channels", fieldType: "multiselect", options: ["Own website", "Amazon", "Flipkart", "Marketplace", "Social"] },
      { name: "Barcode", key: "barcode", fieldType: "text" },
      { name: "Return window (days)", key: "return_window_days", fieldType: "number" },
    ],
    alertRules: [
      { ruleType: "LOW_STOCK", thresholdValue: 10 },
      { ruleType: "OVERDUE_PO", thresholdValue: 5 },
    ],
  },
];

export function getTemplate(id: string): WorkspaceTemplate | undefined {
  return WORKSPACE_TEMPLATES.find((t) => t.id === id);
}

/** A brand colour that suits each template. Offered, never forced: the admin ticks a box to use it. */
export const TEMPLATE_COLOURS: Record<string, string> = {
  general: "#2B6E57",
  agriculture: "#4F7A28",
  retail: "#C8442B",
  manufacturing: "#2F5D8A",
  "cold-chain": "#2A7F8E",
  pharmacy: "#6B5B95",
  restaurant: "#B5532A",
  garage: "#36506B",
  construction: "#B7791F",
  "office-supplies": "#A0527C",
  ecommerce: "#D9822B",
};
