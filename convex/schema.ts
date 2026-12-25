import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { industryValidator, itemStatusValidator, resourceTypeValidator } from "./lib/domain";

export default defineSchema({
  // Users table - accounts of the custom auth system (convex/authApi.ts)
  users: defineTable({
    // Legacy Clerk subject. Kept optional so existing documents stay valid; no longer used for sign-in.
    clerkId: v.optional(v.string()),
    email: v.string(),
    // Custom auth. Users migrated from Clerk have no passwordHash until they use "Forgot password".
    passwordHash: v.optional(v.string()),
    emailVerifiedAt: v.optional(v.number()),
    failedLoginCount: v.optional(v.number()),
    lockedUntil: v.optional(v.number()),
    // Every session ended at this moment (new password, signed out everywhere): access tokens from before it are refused.
    signedOutAt: v.optional(v.number()),
    name: v.optional(v.string()),
    // Which Terms/Privacy version the person agreed to at sign-up, and when (see convex/lib/legal.ts).
    termsAcceptedVersion: v.optional(v.string()),
    termsAcceptedAt: v.optional(v.number()),
    // The pop-up on first entry: the person ticked the box for every policy. Asked again when the version changes.
    policiesAcceptedVersion: v.optional(v.string()),
    policiesAcceptedAt: v.optional(v.number()),
    role: v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR")),
    customRoleId: v.optional(v.id("customRoles")), // retired: custom roles were removed, kept so old rows still validate
    organizationId: v.optional(v.id("organizations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_organization", ["organizationId"]),

  // Refresh-token sessions for the custom auth system. Only a SHA-256 hash of the token is stored.
  authSessions: defineTable({
    userId: v.id("users"),
    refreshTokenHash: v.string(),
    userAgent: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["refreshTokenHash"])
    .index("by_user", ["userId"])
    .index("by_expires", ["expiresAt"]),

  // Email invitations into an organization. Only a SHA-256 hash of the emailed token is stored.
  orgInvites: defineTable({
    organizationId: v.id("organizations"),
    email: v.string(),
    role: v.union(v.literal("ADMIN"), v.literal("MANAGER"), v.literal("OPERATOR")),
    tokenHash: v.string(),
    invitedBy: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_token_hash", ["tokenHash"])
    .index("by_org_email", ["organizationId", "email"]),

  // One-time tokens for email verification and password reset (hash only).
  authTokens: defineTable({
    userId: v.id("users"),
    type: v.union(v.literal("VERIFY_EMAIL"), v.literal("RESET_PASSWORD"), v.literal("CHANGE_EMAIL")),
    tokenHash: v.string(),
    // CHANGE_EMAIL only: the address the account moves to once the link is opened.
    newEmail: v.optional(v.string()),
    // No longer written or read; kept so links stored before this changed stay valid rows until cleanup.
    passwordHash: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_user_type", ["userId", "type"])
    .index("by_expires", ["expiresAt"]),

  // Organizations table
  organizations: defineTable({
    name: v.string(),
    industry: v.optional(industryValidator),
    capacityWarningPct: v.optional(v.number()),
    capacityCriticalPct: v.optional(v.number()),
    valuationMethod: v.optional(
      v.union(v.literal("FIFO"), v.literal("FEFO"), v.literal("WEIGHTED_AVG"))
    ),
    locale: v.optional(v.string()),
    currency: v.optional(v.string()),
    timezone: v.optional(v.string()),
    notificationEmail: v.optional(v.string()),
    emailNotificationsEnabled: v.optional(v.boolean()),
    /** Opt-in Monday summary email, sent to the same address as alert emails. */
    weeklyDigestEnabled: v.optional(v.boolean()),
    retentionDays: v.optional(v.number()),
    // Branding: logo file in Convex storage, brand colour (#RRGGBB), default theme for people who have not chosen
    logoStorageId: v.optional(v.id("_storage")),
    brandColor: v.optional(v.string()),
    defaultTheme: v.optional(v.union(v.literal("light"), v.literal("dark"))),
    // New workspaces start PENDING and must finish onboarding. Missing means DONE (workspaces that existed before onboarding).
    onboardingStatus: v.optional(v.union(v.literal("PENDING"), v.literal("DONE"))),
    // Optional modules that are switched on. Missing means all of them (see convex/lib/modules.ts).
    enabledModules: v.optional(v.array(v.string())),
    customDomainConfig: v.optional(
      v.object({
        terms: v.optional(
          v.object({
            item: v.optional(v.string()),
            items: v.optional(v.string()),
            resource: v.optional(v.string()),
            resources: v.optional(v.string()),
            warehouse: v.optional(v.string()),
            warehouses: v.optional(v.string()),
            allocation: v.optional(v.string()),
            allocations: v.optional(v.string()),
          })
        ),
        statusLabels: v.optional(v.record(v.string(), v.string())),
        resourceTypeLabels: v.optional(v.record(v.string(), v.string())),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }),

  // Suppliers table
  suppliers: defineTable({
    name: v.string(),
    contactEmail: v.optional(v.string()),
    phone: v.optional(v.string()),
    leadTimeDays: v.optional(v.number()),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"]),

  // Storage bins / zones inside warehouses
  storageBins: defineTable({
    warehouseId: v.id("warehouses"),
    code: v.string(),
    zone: v.optional(v.string()),
    capacity: v.optional(v.number()),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_warehouse", ["warehouseId"]),

  // Warehouses table
  warehouses: defineTable({
    name: v.string(),
    location: v.string(),
    totalCapacity: v.number(),
    usedCapacity: v.number(),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    deletedAt: v.optional(v.number()),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"]),

  // Inventory items table (primary universal table)
  items: defineTable({
    name: v.string(),
    sku: v.optional(v.string()),
    barcode: v.optional(v.string()), // no longer used; kept so records saved with one stay valid
    category: v.optional(v.string()),
    unit: v.optional(v.string()),
    unitCost: v.optional(v.number()),
    quantity: v.number(),
    status: itemStatusValidator,
    categoryId: v.optional(v.id("itemCategories")),
    parentItemId: v.optional(v.id("items")),
    variantAttributes: v.optional(v.record(v.string(), v.string())),
    baseUnitId: v.optional(v.id("unitDefinitions")),
    purchaseUnitId: v.optional(v.id("unitDefinitions")),
    salesUnitId: v.optional(v.id("unitDefinitions")),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    deletedAt: v.optional(v.number()),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["status"])
    .index("by_category", ["categoryId"])
    .index("by_sku", ["organizationId", "sku"])
    .index("by_parent_item", ["parentItemId"]),

  // Resources / Supplies table
  resources: defineTable({
    name: v.string(),
    type: resourceTypeValidator,
    barcode: v.optional(v.string()), // no longer used; kept so records saved with one stay valid
    stockQuantity: v.number(),
    unit: v.optional(v.string()),
    unitCost: v.optional(v.number()),
    minStockThreshold: v.optional(v.number()),
    reorderQuantity: v.optional(v.number()),
    supplierId: v.optional(v.id("suppliers")),
    deletedAt: v.optional(v.number()),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_type", ["type"]),

  // Item-Resource linking table (BOM / required supplies)
  itemResources: defineTable({
    organizationId: v.optional(v.id("organizations")),
    itemId: v.id("items"),
    resourceId: v.id("resources"),
    requiredQuantity: v.number(),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_item", ["itemId"])
    .index("by_resource", ["resourceId"]),

  // Allocations table
  allocations: defineTable({
    itemId: v.optional(v.id("items")),
    lotId: v.optional(v.id("lots")),
    warehouseId: v.id("warehouses"),
    allocatedQuantity: v.number(),
    batchNumber: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    binId: v.optional(v.id("storageBins")),
    createdBy: v.id("users"),
    organizationId: v.id("organizations"),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_created", ["organizationId", "createdAt"])
    .index("by_warehouse", ["warehouseId"])
    .index("by_item", ["itemId"])
    .index("by_lot", ["lotId"])
    .index("by_bin", ["binId"]),

  // Warehouse-to-warehouse transfer orders
  transfers: defineTable({
    organizationId: v.id("organizations"),
    itemId: v.optional(v.id("items")),
    fromWarehouseId: v.id("warehouses"),
    toWarehouseId: v.id("warehouses"),
    toBinId: v.optional(v.id("storageBins")),
    quantity: v.number(),
    status: v.union(v.literal("IN_TRANSIT"), v.literal("RECEIVED"), v.literal("CANCELLED")),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    createdBy: v.id("users"),
    receivedBy: v.optional(v.id("users")),
    // What was taken out of the source allocations (lot, batch, expiry, bin), so the stock keeps
    // its identity when received or when the transfer is cancelled. Missing on older transfers.
    slices: v.optional(
      v.array(
        v.object({
          lotId: v.optional(v.id("lots")),
          batchNumber: v.optional(v.string()),
          expiresAt: v.optional(v.number()),
          binId: v.optional(v.id("storageBins")),
          quantity: v.number(),
        })
      )
    ),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["organizationId", "status"]),

  // Audit logs table
  auditLogs: defineTable({
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    performedBy: v.id("users"),
    organizationId: v.id("organizations"),
    details: v.optional(v.any()),
    timestamp: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_user", ["performedBy"]),

  // Resource usage history table (for tracking and predictions)
  resourceUsageHistory: defineTable({
    resourceId: v.id("resources"),
    quantityUsed: v.number(),
    allocationId: v.id("allocations"),
    itemId: v.optional(v.id("items")),
    organizationId: v.id("organizations"),
    timestamp: v.number(),
    // Allocation size when this row was written. Lets a later partial transfer or shipment
    // return only the matching share of supplies on deallocation. Missing on older rows.
    forQuantity: v.optional(v.number()),
  })
    .index("by_resource", ["resourceId"])
    .index("by_organization", ["organizationId"])
    .index("by_allocation", ["allocationId"])
    .index("by_timestamp", ["timestamp"]),

  // Messages an admin posts for the whole organization (or its managers). Each person's read state is kept apart.
  announcements: defineTable({
    organizationId: v.id("organizations"),
    title: v.string(),
    body: v.string(),
    severity: v.union(v.literal("info"), v.literal("important")),
    audience: v.union(v.literal("ALL"), v.literal("MANAGERS")),
    createdBy: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
  }).index("by_organization", ["organizationId", "createdAt"]),

  announcementReads: defineTable({
    organizationId: v.id("organizations"),
    announcementId: v.id("announcements"),
    userId: v.id("users"),
    readAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_user", ["userId", "announcementId"])
    .index("by_announcement", ["announcementId"]),

  // Push notifications / alerts table  
  alerts: defineTable({
    organizationId: v.id("organizations"),
    userId: v.optional(v.id("users")),
    type: v.union(
      v.literal("CAPACITY_WARNING"),
      v.literal("DEPLETION_ALERT"),
      v.literal("ALLOCATION_COMPLETE"),
      v.literal("ITEM_STATUS_CHANGE"),
      v.literal("CROP_STATUS_CHANGE"),
      v.literal("EXPIRY_WARNING"),
      v.literal("OVERDUE_PO"),
      v.literal("SYSTEM_ALERT"),
      v.literal("AI_RECOMMENDATION")
    ),
    title: v.string(),
    message: v.string(),
    severity: v.union(v.literal("info"), v.literal("warning"), v.literal("critical")),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    read: v.boolean(),
    dismissed: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_user", ["userId"])
    .index("by_entity", ["entityId"])
    .index("by_read", ["organizationId", "read"]),

  // Purchase orders for resource replenishment
  purchaseOrders: defineTable({
    organizationId: v.id("organizations"),
    resourceId: v.id("resources"),
    supplierId: v.optional(v.id("suppliers")),
    quantity: v.number(),
    receivedQuantity: v.optional(v.number()),
    unitCost: v.optional(v.number()),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("ORDERED"),
      v.literal("PARTIALLY_RECEIVED"),
      v.literal("RECEIVED"),
      v.literal("CANCELLED")
    ),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    createdBy: v.id("users"),
    receivedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    orderedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["organizationId", "status"]),

  // Messages from the public marketing-site contact form. Global (no organization:
  // the sender is not signed in), so it is on the tenancy allowlist.
  contactMessages: defineTable({
    name: v.string(),
    email: v.string(),
    kind: v.optional(v.string()),
    message: v.string(),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  // Errors reported by the browser (see errorReports.ts). Global, like contactMessages: the
  // reporter may not be signed in, and no user or organization data is stored in a report.
  errorReports: defineTable({
    fingerprint: v.string(),
    message: v.string(),
    stack: v.optional(v.string()),
    route: v.string(),
    source: v.string(),
    userAgent: v.optional(v.string()),
    release: v.optional(v.string()),
    count: v.number(),
    firstSeen: v.number(),
    lastSeen: v.number(),
    lastEmailedAt: v.optional(v.number()),
  })
    .index("by_fingerprint", ["fingerprint"])
    .index("by_last_seen", ["lastSeen"]),

  // Rate limiting table
  // Running counts for the large tables that have a limit (see lib/usageLimits.ts).
  usageCounters: defineTable({
    organizationId: v.id("organizations"),
    key: v.string(),
    count: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_key", ["organizationId", "key"]),

  rateLimits: defineTable({
    key: v.string(),
    attempts: v.number(),
    windowStart: v.number(),
    windowEnd: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_window_end", ["windowEnd"]),

  // Stock movement ledger (source of truth for inventory deltas)
  stockMovements: defineTable({
    organizationId: v.id("organizations"),
    entityType: v.union(v.literal("crop"), v.literal("item"), v.literal("resource")),
    entityId: v.string(),
    warehouseId: v.optional(v.id("warehouses")),
    binId: v.optional(v.id("storageBins")),
    type: v.union(
      v.literal("IN"),
      v.literal("OUT"),
      v.literal("TRANSFER_OUT"),
      v.literal("TRANSFER_IN"),
      v.literal("ADJUST")
    ),
    delta: v.number(),
    balanceAfter: v.number(),
    reason: v.string(),
    referenceType: v.optional(v.string()),
    referenceId: v.optional(v.string()),
    performedBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_warehouse", ["warehouseId"]),

  // Org-defined custom fields per entity type (and optional item category)
  customFieldDefinitions: defineTable({
    organizationId: v.id("organizations"),
    entityType: v.optional(
      v.union(
        v.literal("item"),
        v.literal("warehouse"),
        v.literal("supplier"),
        v.literal("lot"),
        v.literal("salesOrder"),
        v.literal("purchaseOrder"),
        v.literal("workOrder")
      )
    ),
    name: v.string(),
    key: v.string(),
    fieldType: v.union(
      v.literal("text"),
      v.literal("longtext"),
      v.literal("number"),
      v.literal("currency"),
      v.literal("boolean"),
      v.literal("select"),
      v.literal("multiselect"),
      v.literal("date"),
      v.literal("reference")
    ),
    options: v.optional(v.array(v.string())),
    referenceEntityType: v.optional(
      v.union(
        v.literal("item"),
        v.literal("warehouse"),
        v.literal("supplier"),
        v.literal("lot")
      )
    ),
    required: v.boolean(),
    defaultValue: v.optional(v.union(v.string(), v.number(), v.boolean(), v.array(v.string()))),
    unique: v.optional(v.boolean()),
    min: v.optional(v.number()),
    max: v.optional(v.number()),
    pattern: v.optional(v.string()),
    showInList: v.optional(v.boolean()),
    searchable: v.optional(v.boolean()),
    archived: v.optional(v.boolean()),
    version: v.optional(v.number()),
    category: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_key", ["organizationId", "key"])
    .index("by_org_entity", ["organizationId", "entityType"]),

  // Hierarchical item categories
  itemCategories: defineTable({
    organizationId: v.id("organizations"),
    name: v.string(),
    parentId: v.optional(v.id("itemCategories")),
    description: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_parent", ["parentId"]),

  // Units of measure with base-unit conversion factors
  unitDefinitions: defineTable({
    organizationId: v.id("organizations"),
    name: v.string(),
    symbol: v.string(),
    baseUnitSymbol: v.string(),
    conversionFactor: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_symbol", ["organizationId", "symbol"]),

  // First-class lots / batches & serial numbers
  lots: defineTable({
    organizationId: v.id("organizations"),
    itemId: v.id("items"),
    lotNumber: v.string(),
    serialNumbers: v.optional(v.array(v.string())),
    quantity: v.number(),
    status: v.union(
      v.literal("ACTIVE"),
      v.literal("QA_HOLD"),
      v.literal("RECALLED"),
      v.literal("EXPIRED")
    ),
    expiresAt: v.optional(v.number()),
    warehouseId: v.optional(v.id("warehouses")),
    binId: v.optional(v.id("storageBins")),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_item", ["itemId"])
    .index("by_org_lot", ["organizationId", "lotNumber"]),

  // Configurable alert rules per organization
  alertRules: defineTable({
    organizationId: v.id("organizations"),
    ruleType: v.union(
      v.literal("LOW_STOCK"),
      v.literal("EXPIRY_WINDOW"),
      v.literal("CAPACITY"),
      v.literal("OVERDUE_PO")
    ),
    enabled: v.boolean(),
    thresholdValue: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_type", ["organizationId", "ruleType"]),

  // Outbound sales / customer orders
  salesOrders: defineTable({
    organizationId: v.id("organizations"),
    orderNumber: v.string(),
    customerName: v.string(),
    customerEmail: v.optional(v.string()),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("RESERVED"),
      v.literal("PICKED"),
      v.literal("SHIPPED"),
      v.literal("CANCELLED")
    ),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    createdBy: v.id("users"),
    shippedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    shippedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["organizationId", "status"])
    .index("by_org_number", ["organizationId", "orderNumber"]),

  salesOrderLines: defineTable({
    organizationId: v.id("organizations"),
    salesOrderId: v.id("salesOrders"),
    itemId: v.id("items"),
    warehouseId: v.id("warehouses"),
    binId: v.optional(v.id("storageBins")),
    lotId: v.optional(v.id("lots")),
    quantity: v.number(),
    pickedQuantity: v.number(),
    held: v.optional(v.boolean()), // true while the order is reserved or picked
  })
    .index("by_order", ["salesOrderId"])
    .index("by_held", ["itemId", "warehouseId", "held"])
    .index("by_organization", ["organizationId"]),

  // Which lots went out with which sales order, so a recall can name the customers.
  lotShipments: defineTable({
    organizationId: v.id("organizations"),
    lotId: v.id("lots"),
    salesOrderId: v.id("salesOrders"),
    warehouseId: v.id("warehouses"),
    quantity: v.number(),
    shippedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_lot", ["lotId"]),

  // Cycle counts & stock adjustments with approval
  cycleCounts: defineTable({
    organizationId: v.id("organizations"),
    warehouseId: v.id("warehouses"),
    status: v.union(
      v.literal("OPEN"),
      v.literal("SUBMITTED"),
      v.literal("APPROVED"),
      v.literal("REJECTED")
    ),
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    submittedBy: v.optional(v.id("users")),
    reviewedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    reviewedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["organizationId", "status"])
    .index("by_warehouse", ["warehouseId"]),

  cycleCountLines: defineTable({
    organizationId: v.id("organizations"),
    cycleCountId: v.id("cycleCounts"),
    entityType: v.union(v.literal("item"), v.literal("resource")),
    entityId: v.string(),
    // Items are counted per lot, batch and bin, so the correction lands where the difference is.
    lotId: v.optional(v.id("lots")),
    batchNumber: v.optional(v.string()),
    binId: v.optional(v.id("storageBins")),
    expectedQuantity: v.number(),
    countedQuantity: v.optional(v.number()),
    variance: v.optional(v.number()),
    reason: v.optional(v.string()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_cycle_count", ["cycleCountId"]),

  // Historical supplier pricing captured on PO receipts
  supplierPriceHistory: defineTable({
    organizationId: v.id("organizations"),
    supplierId: v.optional(v.id("suppliers")), // missing when the order named none; the price still counts for valuation
    resourceId: v.id("resources"),
    purchaseOrderId: v.id("purchaseOrders"),
    unitCost: v.number(),
    quantity: v.number(),
    recordedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_supplier_resource", ["supplierId", "resourceId"])
    .index("by_resource", ["resourceId"]),

  // Manufacturing work orders (using itemResources as BOM)
  workOrders: defineTable({
    organizationId: v.id("organizations"),
    orderNumber: v.string(),
    outputItemId: v.id("items"),
    targetQuantity: v.number(),
    producedQuantity: v.optional(v.number()),
    warehouseId: v.optional(v.id("warehouses")),
    status: v.union(
      v.literal("PLANNED"),
      v.literal("IN_PROGRESS"),
      v.literal("COMPLETED"),
      v.literal("CANCELLED")
    ),
    notes: v.optional(v.string()),
    customFields: v.optional(
      v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.array(v.string())))
    ),
    // Supplies taken when the order started, so a cancel returns exactly these amounts.
    consumed: v.optional(v.array(v.object({ resourceId: v.id("resources"), quantity: v.number() }))),
    createdBy: v.id("users"),
    completedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_organization", ["organizationId"])
    .index("by_status", ["organizationId", "status"])
    .index("by_org_number", ["organizationId", "orderNumber"]),

  // Public API keys (SHA-256 hashed; raw key shown once on creation)
  apiKeys: defineTable({
    organizationId: v.id("organizations"),
    name: v.string(),
    keyPrefix: v.string(),
    keyHash: v.string(),
    scopes: v.array(v.string()),
    revokedAt: v.optional(v.number()),
    // Keys made before expiry existed have none and keep working until revoked.
    expiresAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_key_hash", ["keyHash"]),

  // Outgoing webhooks
  webhooks: defineTable({
    organizationId: v.id("organizations"),
    url: v.string(),
    events: v.array(v.string()),
    secret: v.string(),
    enabled: v.boolean(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"]),

  // Custom RBAC roles per organization
  customRoles: defineTable({
    organizationId: v.id("organizations"),
    name: v.string(),
    permissions: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"]),

  // Per-warehouse user access control
  warehousePermissions: defineTable({
    organizationId: v.id("organizations"),
    userId: v.id("users"),
    warehouseId: v.id("warehouses"),
    canRead: v.boolean(),
    canWrite: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_user_warehouse", ["userId", "warehouseId"]),

  // Outbound email / push notification delivery log
  notificationDeliveries: defineTable({
    organizationId: v.id("organizations"),
    alertId: v.optional(v.id("alerts")),
    channel: v.union(v.literal("email"), v.literal("push")),
    recipient: v.string(),
    subject: v.string(),
    status: v.union(v.literal("SENT"), v.literal("SKIPPED"), v.literal("FAILED")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_organization", ["organizationId"]),

  // Configurable dashboard layouts (org default, role, user)
  // One row per template application: what the look was before, so it can be put back
  templateApplications: defineTable({
    organizationId: v.id("organizations"),
    templateId: v.string(),
    appliedBy: v.id("users"),
    appliedAt: v.number(),
    replacedDashboard: v.boolean(),
    previous: v.object({
      industry: v.optional(industryValidator),
      customDomainConfig: v.optional(v.any()),
      hadDashboard: v.boolean(),
      dashboard: v.optional(v.any()),
      modulesReplaced: v.optional(v.boolean()),
      enabledModules: v.optional(v.array(v.string())),
    }),
    // What the template set, so undo leaves alone what was changed after it. Missing on older rows.
    applied: v.optional(
      v.object({
        industry: v.optional(industryValidator),
        terms: v.optional(v.any()),
        enabledModules: v.optional(v.array(v.string())),
        dashboardVersion: v.optional(v.number()),
      })
    ),
    added: v.object({ categories: v.number(), units: v.number(), fields: v.number(), rules: v.number() }),
    revertedAt: v.optional(v.number()),
  }).index("by_organization", ["organizationId"]),

  dashboardLayouts: defineTable({
    organizationId: v.id("organizations"),
    scope: v.union(v.literal("org"), v.literal("role"), v.literal("user")),
    scopeId: v.optional(v.string()),
    templateId: v.optional(v.string()),
    widgets: v.array(
      v.object({
        id: v.string(),
        type: v.string(),
        x: v.number(),
        y: v.number(),
        w: v.number(),
        h: v.number(),
        config: v.optional(v.any()),
      })
    ),
    version: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_scope", ["organizationId", "scope", "scopeId"]),

  // Saved list views (filters, columns, sort) per user with org sharing
  savedViews: defineTable({
    organizationId: v.id("organizations"),
    userId: v.id("users"),
    entity: v.string(),
    name: v.string(),
    filters: v.optional(v.any()),
    columns: v.optional(v.array(v.string())),
    sort: v.optional(
      v.object({
        field: v.string(),
        direction: v.union(v.literal("asc"), v.literal("desc")),
      })
    ),
    shared: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_organization", ["organizationId"])
    .index("by_org_entity", ["organizationId", "entity"]),
});
