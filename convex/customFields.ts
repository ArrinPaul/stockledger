import { ConvexError, v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";

export const entityTypeValidator = v.union(
  v.literal("item"),
  v.literal("warehouse"),
  v.literal("supplier"),
  v.literal("lot"),
  v.literal("salesOrder"),
  v.literal("purchaseOrder"),
  v.literal("workOrder")
);

export type CustomFieldEntityType =
  | "item"
  | "warehouse"
  | "supplier"
  | "lot"
  | "salesOrder"
  | "purchaseOrder"
  | "workOrder";

export const referenceEntityTypeValidator = v.union(
  v.literal("item"),
  v.literal("warehouse"),
  v.literal("supplier"),
  v.literal("lot")
);

export const fieldTypeValidator = v.union(
  v.literal("text"),
  v.literal("longtext"),
  v.literal("number"),
  v.literal("currency"),
  v.literal("boolean"),
  v.literal("select"),
  v.literal("multiselect"),
  v.literal("date"),
  v.literal("reference")
);

export const customFieldValueValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.array(v.string())
);

export const customFieldValuesValidator = v.record(
  v.string(),
  customFieldValueValidator
);

export type CustomFieldValue = string | number | boolean | string[];
export type CustomFieldValues = Record<string, CustomFieldValue>;

const ENTITY_TABLE_MAP = {
  item: "items",
  warehouse: "warehouses",
  supplier: "suppliers",
  lot: "lots",
  salesOrder: "salesOrders",
  purchaseOrder: "purchaseOrders",
  workOrder: "workOrders",
} as const;

function normalizeKey(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function valuesEqual(a: CustomFieldValue | undefined, b: CustomFieldValue | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return false;
}

type FieldRules = Pick<Doc<"customFieldDefinitions">, "name" | "fieldType" | "options" | "min" | "max" | "pattern">;

/** "2027-02-31" parses in JavaScript (as 3 March), so the day has to come back unchanged. */
function isRealDay(val: string) {
  const day = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === val;
}

/** Refuses a filled-in value that does not fit its field. */
function checkValue(def: FieldRules, val: CustomFieldValue) {
  if (def.fieldType === "number" || def.fieldType === "currency") {
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new ConvexError(`Custom field "${def.name}" must be a valid number`);
    }
    if (def.min !== undefined && val < def.min) {
      throw new ConvexError(`Custom field "${def.name}" must be at least ${def.min}`);
    }
    if (def.max !== undefined && val > def.max) {
      throw new ConvexError(`Custom field "${def.name}" must be at most ${def.max}`);
    }
  } else if (def.fieldType === "boolean") {
    if (typeof val !== "boolean") {
      throw new ConvexError(`Custom field "${def.name}" must be a boolean`);
    }
  } else if (
    def.fieldType === "text" ||
    def.fieldType === "longtext" ||
    def.fieldType === "date" ||
    def.fieldType === "reference"
  ) {
    if (typeof val !== "string") {
      throw new ConvexError(`Custom field "${def.name}" must be text`);
    }
    if (def.fieldType === "date" && !isRealDay(val)) {
      throw new ConvexError(`Custom field "${def.name}" must be a date`);
    }
    if (def.min !== undefined && val.length < def.min) {
      throw new ConvexError(`Custom field "${def.name}" must be at least ${def.min} characters`);
    }
    if (def.max !== undefined && val.length > def.max) {
      throw new ConvexError(`Custom field "${def.name}" must be at most ${def.max} characters`);
    }
    if (def.pattern) {
      // Patterns saved before the safety check existed are still run, but only on bounded input.
      const re = new RegExp(def.pattern);
      if (val.length > MAX_TESTED_VALUE_LENGTH || !re.test(val)) {
        throw new ConvexError(`Custom field "${def.name}" does not match the required format`);
      }
    }
  } else if (def.fieldType === "select") {
    if (typeof val !== "string" || (def.options && !def.options.includes(val))) {
      throw new ConvexError(`Custom field "${def.name}" has an invalid option`);
    }
  } else if (def.fieldType === "multiselect") {
    if (
      !Array.isArray(val) ||
      val.some((item) => typeof item !== "string" || (def.options && !def.options.includes(item)))
    ) {
      throw new ConvexError(`Custom field "${def.name}" contains an invalid option`);
    }
  }
}

/** A field whose own rules contradict each other would refuse every record, so it is refused when it is saved. */
function checkDefinition(def: FieldRules & { defaultValue?: CustomFieldValue }) {
  if (def.min !== undefined && def.max !== undefined && def.min > def.max) {
    throw new ConvexError("The minimum cannot be above the maximum");
  }
  const val = def.defaultValue;
  if (val === undefined || val === "" || (Array.isArray(val) && val.length === 0)) return;
  try {
    checkValue(def, val);
  } catch (e) {
    throw e instanceof ConvexError ? new ConvexError(`The default value does not fit. ${String(e.data)}`) : e;
  }
}

/** For "unique" fields: "dup" and " DUP " are the same value. */
const uniqueKey = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : JSON.stringify(v));

/** Refuses "unique" on a field whose saved values already repeat: those records could no longer be saved. */
async function checkNoDuplicates(ctx: QueryCtx, organizationId: Id<"organizations">, entityType: CustomFieldEntityType, key: string) {
  const seen = new Set<string>();
  for await (const d of ctx.db.query(ENTITY_TABLE_MAP[entityType]).withIndex("by_organization", (q) => q.eq("organizationId", organizationId))) {
    const value = d.customFields?.[key];
    if (value === undefined || value === "") continue;
    const k = uniqueKey(value);
    if (seen.has(k)) throw new ConvexError(`This field cannot be unique yet: more than one record has the value "${String(value)}"`);
    seen.add(k);
  }
}

/**
 * Validate customFields against org customFieldDefinitions for a given entityType.
 * Rejects unknown keys, wrong types, missing required fields, constraint violations,
 * unique collisions, and writes to archived fields.
 */
export async function validateCustomFields(
  ctx: QueryCtx,
  organizationId: Id<"organizations">,
  entityType: CustomFieldEntityType,
  values: CustomFieldValues | undefined,
  opts?: {
    category?: string;
    excludeId?: string;
    existingValues?: CustomFieldValues;
  }
): Promise<CustomFieldValues | undefined> {
  const defs = await ctx.db
    .query("customFieldDefinitions")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .collect();

  const applicable = defs.filter((d) => {
    const defEntity = (d.entityType ?? "item") as CustomFieldEntityType;
    if (defEntity !== entityType) return false;
    if (entityType === "item") {
      return !d.category || (opts?.category && d.category.toLowerCase() === opts.category.toLowerCase());
    }
    return true;
  });

  const defByKey = new Map(applicable.map((d) => [d.key, d]));
  const sanitized: CustomFieldValues = values ? { ...values } : {};

  // Reject unknown keys or writes to archived definitions
  for (const key of Object.keys(sanitized)) {
    const def = defByKey.get(key);
    if (!def) {
      if (opts?.existingValues && key in opts.existingValues && valuesEqual(sanitized[key], opts.existingValues[key])) {
        continue;
      }
      throw new ConvexError(`Unknown custom field "${key}"`);
    }
    if (def.archived) {
      if (opts?.existingValues && valuesEqual(sanitized[key], opts.existingValues[key])) {
        continue;
      }
      throw new ConvexError(`Custom field "${def.name}" is archived and cannot be modified`);
    }
  }

  for (const def of applicable) {
    if (def.archived) continue;

    let val = sanitized[def.key];
    if (val === undefined && def.defaultValue !== undefined && !opts?.existingValues) {
      val = def.defaultValue;
      sanitized[def.key] = val;
    }

    const isEmpty =
      val === undefined ||
      val === "" ||
      (Array.isArray(val) && val.length === 0);

    if (def.required && isEmpty) {
      throw new ConvexError(`Custom field "${def.name}" is required`);
    }
    if (isEmpty) {
      delete sanitized[def.key];
      continue;
    }

    checkValue(def, val as CustomFieldValue);

    if (def.unique) {
      const table = ENTITY_TABLE_MAP[entityType];
      // Streams the rows and stops at the first match. A real fix needs a lookup table keyed by value;
      // until then this is still linear in the number of records of that type.
      let collision = false;
      for await (const d of ctx.db
        .query(table)
        .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))) {
        if (
          d._id !== opts?.excludeId &&
          d.customFields &&
          uniqueKey(d.customFields[def.key]) === uniqueKey(val)
        ) {
          collision = true;
          break;
        }
      }
      if (collision) {
        throw new ConvexError(`Custom field "${def.name}" must be unique`);
      }
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

const MAX_PATTERN_LENGTH = 200;
const MAX_TESTED_VALUE_LENGTH = 2000;

/**
 * Admins write these patterns and every save runs them on user text, so a pattern like (a+)+$ could
 * freeze the server on a short input ("catastrophic backtracking"). JavaScript regular expressions
 * cannot be given a time limit, so unsafe shapes are refused when the pattern is saved: a quantified
 * group that itself contains a quantifier or an alternation, and back-references. Returns an error
 * message, or null if the pattern is accepted.
 */
export function patternProblem(pattern: string): string | null {
  if (pattern.length > MAX_PATTERN_LENGTH) return `Pattern must be at most ${MAX_PATTERN_LENGTH} characters`;
  try {
    new RegExp(pattern);
  } catch {
    return "Invalid regular expression pattern";
  }
  const noEscapes = pattern.replace(/\\./g, "x"); // so \( \+ and similar are not read as syntax
  if (/\\[1-9]|\\k</.test(pattern)) return "Back-references are not allowed in patterns";
  if (/\([^()]*[+*{][^()]*\)\s*[+*{]/.test(noEscapes)) return "Pattern is too complex: a repeated group cannot contain a repeat";
  if (/\([^()]*\|[^()]*\)\s*[+*{]/.test(noEscapes)) return "Pattern is too complex: a repeated group cannot contain alternatives";
  return null;
}

/** Backwards-compatible wrapper for item custom field validation. */
export async function validateItemCustomFields(
  ctx: QueryCtx,
  organizationId: Id<"organizations">,
  category: string | undefined,
  values: CustomFieldValues | undefined,
  opts?: { excludeId?: string; existingValues?: CustomFieldValues }
): Promise<CustomFieldValues | undefined> {
  return await validateCustomFields(ctx, organizationId, "item", values, {
    category,
    excludeId: opts?.excludeId,
    existingValues: opts?.existingValues,
  });
}

export const listCustomFields = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    entityType: v.optional(entityTypeValidator),
    category: v.optional(v.string()),
    includeArchived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    let defs = await ctx.db
      .query("customFieldDefinitions")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    if (!args.includeArchived) {
      defs = defs.filter((d) => !d.archived);
    }
    if (args.entityType) {
      defs = defs.filter((d) => (d.entityType ?? "item") === args.entityType);
    }
    if (args.category) {
      const cat = args.category.toLowerCase();
      defs = defs.filter((d) => !d.category || d.category.toLowerCase() === cat);
    }
    return defs;
  },
});

export const createCustomField = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    entityType: v.optional(entityTypeValidator),
    name: v.string(),
    key: v.optional(v.string()),
    fieldType: fieldTypeValidator,
    options: v.optional(v.array(v.string())),
    referenceEntityType: v.optional(referenceEntityTypeValidator),
    required: v.boolean(),
    defaultValue: v.optional(customFieldValueValidator),
    unique: v.optional(v.boolean()),
    min: v.optional(v.number()),
    max: v.optional(v.number()),
    pattern: v.optional(v.string()),
    showInList: v.optional(v.boolean()),
    searchable: v.optional(v.boolean()),
    category: v.optional(v.string()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const entityType: CustomFieldEntityType = args.entityType ?? "item";
    const name = args.name.trim();
    if (!name || name.length > 80) {
      throw new ConvexError("Field name must be 1–80 characters");
    }
    let key = normalizeKey(args.key || name);
    if (!key) throw new ConvexError("Field key must contain letters or numbers");

    const withKey = async (k: string) =>
      (
        await ctx.db
          .query("customFieldDefinitions")
          .withIndex("by_org_key", (q) => q.eq("organizationId", args.organizationId).eq("key", k))
          .collect()
      ).find((d) => (d.entityType ?? "item") === entityType);
    let same = await withKey(key);
    if (same && !same.archived) {
      throw new ConvexError(`A custom field with key "${key}" already exists for ${entityType}`);
    }
    // A removed field of the same kind comes back with its values; one of another kind keeps its key, because
    // its old values are still on the records, and the new field gets the next free one.
    if (same && same.fieldType !== args.fieldType) {
      const base = key;
      for (let n = 2; same; n++) {
        key = `${base}_${n}`;
        same = await withKey(key);
      }
    }

    const isSelect = args.fieldType === "select" || args.fieldType === "multiselect";
    const options = isSelect
      ? (args.options ?? []).map((o) => o.trim()).filter(Boolean)
      : undefined;
    if (isSelect && (!options || options.length === 0)) {
      throw new ConvexError("Select fields require at least one option");
    }

    if (args.pattern) {
      const problem = patternProblem(args.pattern);
      if (problem) throw new ConvexError(problem);
    }

    const now = Date.now();
    const definition = {
      name,
      fieldType: args.fieldType,
      options,
      referenceEntityType: args.fieldType === "reference" ? args.referenceEntityType ?? "item" : undefined,
      required: args.required,
      defaultValue: args.defaultValue,
      unique: args.unique,
      min: args.min,
      max: args.max,
      pattern: args.pattern?.trim() || undefined,
      showInList: args.showInList,
      searchable: args.searchable,
      archived: false,
      category: entityType === "item" ? args.category?.trim() || undefined : undefined,
      updatedAt: now,
    };
    checkDefinition(definition);
    if (same && args.unique) await checkNoDuplicates(ctx, args.organizationId, entityType, key);
    let id: Id<"customFieldDefinitions">;
    if (same) {
      id = same._id;
      await ctx.db.patch(id, { ...definition, version: (same.version ?? 1) + 1 });
    } else {
      id = await ctx.db.insert("customFieldDefinitions", {
        organizationId: args.organizationId,
        entityType,
        key,
        ...definition,
        version: 1,
        createdAt: now,
      });
    }
    await logAudit(ctx, {
      action: "CREATE_CUSTOM_FIELD",
      entityType: "customField",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { entityType, name, key, fieldType: args.fieldType, category: args.category },
    });
    return id;
  },
});

export const updateCustomField = orgMutation({
  args: {
    id: v.id("customFieldDefinitions"),
    name: v.optional(v.string()),
    options: v.optional(v.array(v.string())),
    required: v.optional(v.boolean()),
    defaultValue: v.optional(customFieldValueValidator),
    unique: v.optional(v.boolean()),
    min: v.optional(v.number()),
    max: v.optional(v.number()),
    pattern: v.optional(v.string()),
    showInList: v.optional(v.boolean()),
    searchable: v.optional(v.boolean()),
    archived: v.optional(v.boolean()),
    category: v.optional(v.string()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("customFieldDefinitions", args.id, "Custom field");
    const updates: Record<string, unknown> = {
      updatedAt: Date.now(),
      version: (doc.version ?? 1) + 1,
    };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name || name.length > 80) throw new ConvexError("Field name must be 1–80 characters");
      updates.name = name;
    }
    if (args.options !== undefined && (doc.fieldType === "select" || doc.fieldType === "multiselect")) {
      const options = args.options.map((o) => o.trim()).filter(Boolean);
      if (options.length === 0) throw new ConvexError("Select fields require at least one option");
      updates.options = options;
    }
    if (args.pattern !== undefined) {
      if (args.pattern) {
        const problem = patternProblem(args.pattern);
        if (problem) throw new ConvexError(problem);
      }
      updates.pattern = args.pattern.trim() || undefined;
    }
    if (args.required !== undefined) updates.required = args.required;
    if (args.defaultValue !== undefined) updates.defaultValue = args.defaultValue;
    if (args.unique !== undefined) updates.unique = args.unique;
    if (args.min !== undefined) updates.min = args.min;
    if (args.max !== undefined) updates.max = args.max;
    if (args.showInList !== undefined) updates.showInList = args.showInList;
    if (args.searchable !== undefined) updates.searchable = args.searchable;
    if (args.archived !== undefined) updates.archived = args.archived;
    if (args.category !== undefined) updates.category = args.category.trim() || undefined;

    const next = { ...doc, ...updates } as Doc<"customFieldDefinitions">;
    checkDefinition(next);
    if (next.unique && !next.archived && (!doc.unique || doc.archived)) {
      await checkNoDuplicates(ctx, doc.organizationId, doc.entityType ?? "item", doc.key);
    }
    await ctx.db.patch(args.id, updates);
    await logAudit(ctx, {
      action: "UPDATE_CUSTOM_FIELD",
      entityType: "customField",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: updates,
    });
    return args.id;
  },
});

export const archiveCustomField = orgMutation({
  args: { id: v.id("customFieldDefinitions") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("customFieldDefinitions", args.id, "Custom field");
    await ctx.db.patch(args.id, {
      archived: true,
      version: (doc.version ?? 1) + 1,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, {
      action: "ARCHIVE_CUSTOM_FIELD",
      entityType: "customField",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name, key: doc.key },
    });
    return args.id;
  },
});

/** Soft-archives the custom field definition to preserve existing document data. */
export const deleteCustomField = orgMutation({
  args: { id: v.id("customFieldDefinitions") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("customFieldDefinitions", args.id, "Custom field");
    await ctx.db.patch(args.id, {
      archived: true,
      version: (doc.version ?? 1) + 1,
      updatedAt: Date.now(),
    });
    await logAudit(ctx, {
      action: "ARCHIVE_CUSTOM_FIELD",
      entityType: "customField",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { name: doc.name, key: doc.key },
    });
    return args.id;
  },
});
