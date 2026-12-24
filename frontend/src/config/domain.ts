import type { ItemStatus, CustomDomainConfig, IndustryProfile, ResourceType } from "../types";
import i18n from "../i18n";

// Hindi for the built-in default names. Names an admin typed themselves are never translated.
const HI: Record<string, string> = {
  "Allocation": "आवंटन", "Allocations": "आवंटन", "Lot allocation": "लॉट आवंटन", "Lot allocations": "लॉट आवंटन",
  "Reservation": "आरक्षण", "Reservations": "आरक्षण", "Work allocation": "कार्य आवंटन", "Work allocations": "कार्य आवंटन",
  "Assembly / good": "असेंबली / माल", "Batch / lot": "बैच / लॉट", "Crop": "फ़सल", "Crops": "फ़सलें", "Item": "वस्तु",
  "Inventory items": "इन्वेंट्री वस्तुएँ", "Product / SKU": "उत्पाद / SKU", "Products & sKUs": "उत्पाद और SKU",
  "Batches & lots": "बैच और लॉट", "Goods & assemblies": "माल और असेंबली",
  "Material": "सामग्री", "Materials & components": "सामग्री और पुर्ज़े", "Reagent / supply": "अभिकर्मक / आपूर्ति",
  "Reagents & supplies": "अभिकर्मक और आपूर्ति", "Resource": "संसाधन", "Resources": "संसाधन", "Supply": "आपूर्ति",
  "Supplies": "आपूर्तियाँ", "Packaging & supplies": "पैकेजिंग और आपूर्ति",
  "Cold facility": "कोल्ड सुविधा", "Cold facilities": "कोल्ड सुविधाएँ", "Facility / store": "सुविधा / भंडार",
  "Facilities & stores": "सुविधाएँ और भंडार", "Fulfillment center": "फ़ुलफ़िलमेंट सेंटर", "Fulfillment centers": "फ़ुलफ़िलमेंट सेंटर",
  "Warehouse": "गोदाम", "Warehouses": "गोदाम",
  "Dispatched": "भेजा गया", "Shipped": "भेजा गया", "Growing": "उग रहा", "Harvested": "कटाई हुई", "Inbound": "आने वाला",
  "In progress": "जारी", "Planted": "बोया गया", "QA hold": "QA होल्ड", "Ready": "तैयार", "Stored": "भंडारित", "Cold storage": "कोल्ड स्टोरेज",
  "Planned": "नियोजित", "Received": "प्राप्त", "Receiving": "प्राप्त हो रहा", "In production": "उत्पादन में",
  "Processing": "प्रक्रिया में", "Inspection": "निरीक्षण", "Quarantine": "क्वारंटीन", "Released": "जारी किया गया", "Sellable": "बिक्री योग्य",
  "Component": "पुर्ज़ा", "Consumable": "उपभोग्य", "Lab consumable": "प्रयोगशाला उपभोग्य", "Shipping consumable": "शिपिंग उपभोग्य",
  "Equipment": "उपकरण", "Handling equipment": "हैंडलिंग उपकरण", "Monitoring equipment": "निगरानी उपकरण",
  "Tooling / equipment": "टूलिंग / उपकरण", "Fertilizer": "उर्वरक", "Pesticide": "कीटनाशक", "Other": "अन्य",
  "Insulated packaging": "इंसुलेटेड पैकेजिंग", "Packaging": "पैकेजिंग", "Raw material": "कच्चा माल", "Raw Material": "कच्चा माल", "Reagent": "अभिकर्मक",
  "Agriculture & agribusiness": "कृषि और कृषि-व्यवसाय", "Cold chain & pharma": "कोल्ड चेन और फ़ार्मा",
  "General logistics & warehousing": "सामान्य लॉजिस्टिक्स और भंडारण", "Manufacturing & assembly": "विनिर्माण और असेंबली",
  "Retail & e-Commerce": "रिटेल और ई-कॉमर्स",
};
const inHindi = () => (i18n.language ?? "").startsWith("hi");
const hi = (s: string) => (inHindi() ? (HI[s] ?? s) : s);

export interface StatusOption {
  value: ItemStatus;
  label: string;
  tone: "accent" | "info" | "warning" | "success" | "danger";
}

export interface ResourceTypeOption {
  value: ResourceType;
  label: string;
}

export interface DomainConfig {
  id: IndustryProfile;
  label: string;
  description: string;
  terms: {
    item: string;
    items: string;
    resource: string;
    resources: string;
    warehouse: string;
    warehouses: string;
    allocation: string;
    allocations: string;
  };
  statuses: StatusOption[];
  resourceTypes: ResourceTypeOption[];
}

export const INDUSTRY_PRESETS: Record<IndustryProfile, DomainConfig> = {
  AGRICULTURE: {
    id: "AGRICULTURE",
    label: "Agriculture & agribusiness",
    description: "Track crops from planting to harvest, silos/cold storage, fertilizers, and pesticides.",
    terms: {
      item: "Crop",
      items: "Crops",
      resource: "Resource",
      resources: "Resources",
      warehouse: "Warehouse",
      warehouses: "Warehouses",
      allocation: "Allocation",
      allocations: "Allocations",
    },
    statuses: [
      { value: "PLANTED", label: "Planted", tone: "accent" },
      { value: "GROWING", label: "Growing", tone: "info" },
      { value: "HARVESTED", label: "Harvested", tone: "warning" },
      { value: "STORED", label: "Stored", tone: "success" },
    ],
    resourceTypes: [
      { value: "FERTILIZER", label: "Fertilizer" },
      { value: "PESTICIDE", label: "Pesticide" },
      { value: "PACKAGING", label: "Packaging" },
      { value: "EQUIPMENT", label: "Equipment" },
      { value: "OTHER", label: "Other" },
    ],
  },
  GENERAL: {
    id: "GENERAL",
    label: "General logistics & warehousing",
    description: "Universal inventory items, multi-warehouse capacity, supplies, and stock allocations.",
    terms: {
      item: "Item",
      items: "Inventory items",
      resource: "Supply",
      resources: "Supplies",
      warehouse: "Warehouse",
      warehouses: "Warehouses",
      allocation: "Allocation",
      allocations: "Allocations",
    },
    statuses: [
      { value: "INBOUND", label: "Inbound", tone: "accent" },
      { value: "IN_PROGRESS", label: "Processing", tone: "info" },
      { value: "READY", label: "Ready", tone: "warning" },
      { value: "STORED", label: "Stored", tone: "success" },
      { value: "DISPATCHED", label: "Dispatched", tone: "info" },
      { value: "QA_HOLD", label: "QA hold", tone: "danger" },
    ],
    resourceTypes: [
      { value: "PACKAGING", label: "Packaging" },
      { value: "CONSUMABLE", label: "Consumable" },
      { value: "RAW_MATERIAL", label: "Raw material" },
      { value: "EQUIPMENT", label: "Equipment" },
      { value: "OTHER", label: "Other" },
    ],
  },
  RETAIL: {
    id: "RETAIL",
    label: "Retail & e-Commerce",
    description: "Manage SKUs, fulfillment centers, packaging supplies, and order stock reservations.",
    terms: {
      item: "Product / SKU",
      items: "Products & sKUs",
      resource: "Supply",
      resources: "Packaging & supplies",
      warehouse: "Fulfillment center",
      warehouses: "Fulfillment centers",
      allocation: "Reservation",
      allocations: "Reservations",
    },
    statuses: [
      { value: "INBOUND", label: "Receiving", tone: "accent" },
      { value: "QA_HOLD", label: "Inspection", tone: "danger" },
      { value: "READY", label: "Sellable", tone: "success" },
      { value: "STORED", label: "Backstock", tone: "info" },
      { value: "DISPATCHED", label: "Shipped", tone: "warning" },
    ],
    resourceTypes: [
      { value: "PACKAGING", label: "Packaging" },
      { value: "CONSUMABLE", label: "Shipping consumable" },
      { value: "EQUIPMENT", label: "Handling equipment" },
      { value: "OTHER", label: "Other" },
    ],
  },
  MANUFACTURING: {
    id: "MANUFACTURING",
    label: "Manufacturing & assembly",
    description: "Track finished goods, bill-of-materials components, raw materials, and plant storage.",
    terms: {
      item: "Assembly / good",
      items: "Goods & assemblies",
      resource: "Material",
      resources: "Materials & components",
      warehouse: "Facility / store",
      warehouses: "Facilities & stores",
      allocation: "Work allocation",
      allocations: "Work allocations",
    },
    statuses: [
      { value: "INBOUND", label: "Planned", tone: "accent" },
      { value: "IN_PROGRESS", label: "In production", tone: "info" },
      { value: "QA_HOLD", label: "QA hold", tone: "danger" },
      { value: "READY", label: "Finished", tone: "warning" },
      { value: "STORED", label: "Warehouse", tone: "success" },
    ],
    resourceTypes: [
      { value: "RAW_MATERIAL", label: "Raw material" },
      { value: "COMPONENT", label: "Component" },
      { value: "CONSUMABLE", label: "Consumable" },
      { value: "PACKAGING", label: "Packaging" },
      { value: "EQUIPMENT", label: "Tooling / equipment" },
    ],
  },
  COLD_CHAIN: {
    id: "COLD_CHAIN",
    label: "Cold chain & pharma",
    description: "Manage temperature-sensitive batches, reagents, quarantine holds, and cold facilities.",
    terms: {
      item: "Batch / lot",
      items: "Batches & lots",
      resource: "Reagent / supply",
      resources: "Reagents & supplies",
      warehouse: "Cold facility",
      warehouses: "Cold facilities",
      allocation: "Lot allocation",
      allocations: "Lot allocations",
    },
    statuses: [
      { value: "INBOUND", label: "Received", tone: "accent" },
      { value: "QA_HOLD", label: "Quarantine", tone: "danger" },
      { value: "READY", label: "Released", tone: "success" },
      { value: "STORED", label: "Cold storage", tone: "info" },
      { value: "DISPATCHED", label: "Dispatched", tone: "warning" },
    ],
    resourceTypes: [
      { value: "REAGENT", label: "Reagent" },
      { value: "PACKAGING", label: "Insulated packaging" },
      { value: "CONSUMABLE", label: "Lab consumable" },
      { value: "EQUIPMENT", label: "Monitoring equipment" },
      { value: "OTHER", label: "Other" },
    ],
  },
};

export function getDomainConfig(industry?: IndustryProfile, custom?: CustomDomainConfig): DomainConfig {
  const base = INDUSTRY_PRESETS[industry ?? "GENERAL"] ?? INDUSTRY_PRESETS.GENERAL;
  const t = base.terms;
  return {
    ...base,
    label: hi(base.label),
    terms: {
      item: custom?.terms?.item?.trim() || hi(t.item),
      items: custom?.terms?.items?.trim() || hi(t.items),
      resource: custom?.terms?.resource?.trim() || hi(t.resource),
      resources: custom?.terms?.resources?.trim() || hi(t.resources),
      warehouse: custom?.terms?.warehouse?.trim() || hi(t.warehouse),
      warehouses: custom?.terms?.warehouses?.trim() || hi(t.warehouses),
      allocation: custom?.terms?.allocation?.trim() || hi(t.allocation),
      allocations: custom?.terms?.allocations?.trim() || hi(t.allocations),
    },
    statuses: base.statuses.map((s) => ({
      ...s,
      label: custom?.statusLabels?.[s.value]?.trim() || hi(s.label),
    })),
    resourceTypes: base.resourceTypes.map((r) => ({
      ...r,
      label: custom?.resourceTypeLabels?.[r.value]?.trim() || hi(r.label),
    })),
  };
}

const ALL_STATUS_LABELS: Record<ItemStatus, StatusOption> = {
  PLANTED: { value: "PLANTED", label: "Planted", tone: "accent" },
  GROWING: { value: "GROWING", label: "Growing", tone: "info" },
  HARVESTED: { value: "HARVESTED", label: "Harvested", tone: "warning" },
  STORED: { value: "STORED", label: "Stored", tone: "success" },
  INBOUND: { value: "INBOUND", label: "Inbound", tone: "accent" },
  IN_PROGRESS: { value: "IN_PROGRESS", label: "In progress", tone: "info" },
  READY: { value: "READY", label: "Ready", tone: "warning" },
  DISPATCHED: { value: "DISPATCHED", label: "Dispatched", tone: "info" },
  QA_HOLD: { value: "QA_HOLD", label: "QA hold", tone: "danger" },
};

export function getStatusMeta(status: ItemStatus, industry?: IndustryProfile): StatusOption {
  const cfg = getDomainConfig(industry);
  return cfg.statuses.find((s) => s.value === status) ?? (ALL_STATUS_LABELS[status] ? { ...ALL_STATUS_LABELS[status], label: hi(ALL_STATUS_LABELS[status].label) } : { value: status, label: status, tone: "info" as const });
}

const ALL_RESOURCE_LABELS: Record<ResourceType, string> = {
  FERTILIZER: "Fertilizer",
  PESTICIDE: "Pesticide",
  RAW_MATERIAL: "Raw Material",
  COMPONENT: "Component",
  PACKAGING: "Packaging",
  CONSUMABLE: "Consumable",
  EQUIPMENT: "Equipment",
  REAGENT: "Reagent",
  OTHER: "Other",
};

export function getResourceTypeLabel(type: ResourceType, industry?: IndustryProfile): string {
  const cfg = getDomainConfig(industry);
  return cfg.resourceTypes.find((r) => r.value === type)?.label ?? hi(ALL_RESOURCE_LABELS[type] ?? type);
}
