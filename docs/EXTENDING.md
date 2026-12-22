# Extending Stockwell Without Code (Metadata-Driven Custom Fields)

Stockwell uses a metadata-driven custom field architecture inspired by Odoo Studio, ERPNext Customize Form, and Salesforce Custom Fields.

## 1. Why Convex Schema Cannot Be Edited at Runtime

Convex schemas (`convex/schema.ts`) are **compiled and deployed as code** — there is no runtime `CREATE TABLE` or `ALTER TABLE` API. This is intentional: Convex validates every document write against the deployed schema at the database boundary and generates end-to-end TypeScript types (`convex/_generated/dataModel.d.ts`) from it.

To give organization admins no-code extensibility without sacrificing type safety or tenant isolation:
1. **`customFieldDefinitions`** stores per-organization, per-entity field metadata (`entityType`, `key`, `name`, `fieldType`, `options`, `referenceEntityType`, `required`, `defaultValue`, `unique`, `min`, `max`, `pattern`, `showInList`, `searchable`, `archived`, `version`).
2. **Entity tables** (`items`, `warehouses`, `suppliers`, `lots`, `salesOrders`, `purchaseOrders`, `workOrders`) each carry an optional validated `customFields` record (`Record<string, string | number | boolean | string[]>`).
3. **Server-side validation** (`validateCustomFields` in `convex/customFields.ts`) runs inside every create/update mutation using the caller's `orgQuery`/`orgMutation` context.

## 2. Supported Entities & Field Types

- **Entities:** `item`, `warehouse`, `supplier`, `lot`, `salesOrder`, `purchaseOrder`, `workOrder`
- **Field Types:**
  - `text` — single-line text (supports `min`/`max` length, `pattern` regex, `unique`)
  - `longtext` — multi-line text
  - `number` — finite number (supports `min`/`max`, `unique`)
  - `currency` — numeric monetary amount (supports `min`/`max`)
  - `boolean` — checkbox / true-false
  - `select` — single choice from `options[]`
  - `multiselect` — multiple choices (`string[]`) from `options[]`
  - `date` — ISO date string (`YYYY-MM-DD`)
  - `reference` — ID reference to another entity (`item`, `warehouse`, `supplier`, `lot`)

## 3. Lifecycle & Versioning

- **Soft-archive instead of delete:** Archiving a field sets `archived: true` and increments `version`. Existing documents keep their historical values for auditability, while new writes or modifications to archived fields are rejected server-side.
- **Unknown keys rejected:** Any `customFields` key not matching an active definition for that `entityType` (and `category` for `item`) is rejected by `validateCustomFields`.
- **Legacy compatibility:** Existing `customFieldDefinitions` rows without `entityType` automatically default to `"item"`.
