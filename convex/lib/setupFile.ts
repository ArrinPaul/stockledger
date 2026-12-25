// A shared setup is a JSON file: plain data in the shape of a workspace template. It is read here, strictly:
// unknown keys are refused, every list and text has a limit, and nothing in it is ever run. Pure (no Convex
// imports) so the Settings page can check a file before sending it, using the same rules as the server.

import { MODULE_IDS, type ModuleId } from "./modules";
import type { TemplateAlertRule, TemplateField, TemplateTerms, TemplateUnit, TemplateWidget, WorkspaceTemplate } from "./templates";

export const SETUP_FORMAT = "stockwell-setup";
/** Files exported before the rename still load. */
const LEGACY_SETUP_FORMAT = "stockledger-setup";
export const SETUP_VERSION = 1;
export const SETUP_MAX_BYTES = 128 * 1024;
/** Export stops with a message above these, so nothing is left out silently. */
export const SETUP_LIMITS = { categories: 500, units: 200, customFields: 100 };

const INDUSTRIES = ["AGRICULTURE", "GENERAL", "RETAIL", "MANUFACTURING", "COLD_CHAIN"] as const;
const FIELD_TYPES = ["text", "longtext", "number", "currency", "boolean", "select", "multiselect", "date"] as const;
const RULE_TYPES = ["LOW_STOCK", "EXPIRY_WINDOW", "CAPACITY", "OVERDUE_PO"] as const;
const TERM_KEYS = ["item", "items", "resource", "resources", "warehouse", "warehouses", "allocation", "allocations"] as const;
const TOP_KEYS = ["format", "version", "name", "description", "industry", "terms", "dashboard", "modules", "categories", "units", "customFields", "alertRules"];

export type ParsedSetup = { ok: true; template: WorkspaceTemplate } | { ok: false; error: string };

class Bad extends Error {}
const fail = (msg: string): never => {
  throw new Bad(msg);
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function onlyKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) fail(`${where}: "${k}" is not allowed in a setup file`);
}

function text(v: unknown, where: string, max: number, min = 1): string {
  if (typeof v !== "string") return fail(`${where} must be text`);
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(s)) fail(`${where} has hidden characters`);
  if (s.length < min || s.length > max) fail(`${where} must be ${min === 0 ? "at most" : `${min} to`} ${max} characters`);
  return s;
}

function list(v: unknown, where: string, max: number): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return fail(`${where} must be a list`);
  if (v.length > max) fail(`${where} can have at most ${max} entries`);
  return v;
}

/** Reads a setup file's text. Never throws; returns the first problem found in plain words. */
export function parseSetup(raw: string, knownWidgetTypes: readonly string[]): ParsedSetup {
  try {
    if (raw.length > SETUP_MAX_BYTES) fail("The file is too large");
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return fail("The file is not valid JSON");
    }
    if (!isObject(data)) return fail("The file must hold one JSON object");
    onlyKeys(data, TOP_KEYS, "setup");
    if (data.format !== SETUP_FORMAT && data.format !== LEGACY_SETUP_FORMAT) fail("This is not a Stockwell setup file");
    if (data.version !== SETUP_VERSION) fail("This setup file has a version this app cannot read");

    const industry = data.industry;
    if (typeof industry !== "string" || !(INDUSTRIES as readonly string[]).includes(industry)) fail("industry is not one of the known profiles");

    let terms: TemplateTerms | undefined;
    if (data.terms !== undefined) {
      if (!isObject(data.terms)) fail("terms must be an object");
      const t = data.terms as Record<string, unknown>;
      onlyKeys(t, TERM_KEYS, "terms");
      terms = {};
      for (const k of TERM_KEYS) if (t[k] !== undefined) terms[k] = text(t[k], `terms.${k}`, 40);
    }

    const dashboard: TemplateWidget[] = list(data.dashboard, "dashboard", 30).map((w, i) => {
      if (!isObject(w)) return fail(`dashboard[${i}] must be an object`);
      onlyKeys(w, ["id", "type", "x", "y", "w", "h", "config"], `dashboard[${i}]`);
      const type = text(w.type, `dashboard[${i}].type`, 40);
      if (!knownWidgetTypes.includes(type)) fail(`dashboard[${i}] uses an unknown widget "${type}"`);
      const num = (k: string, lo: number, hi: number) => {
        const n = w[k];
        if (typeof n !== "number" || !Number.isInteger(n) || n < lo || n > hi) fail(`dashboard[${i}].${k} must be a whole number from ${lo} to ${hi}`);
        return n as number;
      };
      const out: TemplateWidget = { id: text(w.id, `dashboard[${i}].id`, 60), type, x: num("x", 0, 1), y: num("y", 0, 100), w: num("w", 1, 2) as 1 | 2, h: num("h", 1, 4) };
      if (w.config !== undefined) {
        if (!isObject(w.config)) fail(`dashboard[${i}].config must be an object`);
        const c = w.config as Record<string, unknown>;
        onlyKeys(c, ["title"], `dashboard[${i}].config`);
        if (c.title !== undefined) out.config = { title: text(c.title, `dashboard[${i}].config.title`, 60) };
      }
      return out;
    });
    if (new Set(dashboard.map((w) => w.id)).size !== dashboard.length) fail("dashboard has two widgets with the same id");

    // A file that does not mention modules means "all of them", never "none"
    const modules: ModuleId[] =
      data.modules === undefined
        ? [...MODULE_IDS]
        : list(data.modules, "modules", MODULE_IDS.length).map((m) => {
            if (typeof m !== "string" || !(MODULE_IDS as readonly string[]).includes(m)) return fail(`modules: "${String(m)}" is not a known module`);
            return m as ModuleId;
          });

    const categories = list(data.categories, "categories", SETUP_LIMITS.categories).map((c, i) => text(c, `categories[${i}]`, 80));

    const units: TemplateUnit[] = list(data.units, "units", SETUP_LIMITS.units).map((u, i) => {
      if (!isObject(u)) return fail(`units[${i}] must be an object`);
      onlyKeys(u, ["name", "symbol", "baseUnitSymbol", "conversionFactor"], `units[${i}]`);
      const f = u.conversionFactor;
      if (typeof f !== "number" || !Number.isFinite(f) || f <= 0 || f > 1e9) fail(`units[${i}].conversionFactor must be a positive number`);
      return { name: text(u.name, `units[${i}].name`, 60), symbol: text(u.symbol, `units[${i}].symbol`, 12), baseUnitSymbol: text(u.baseUnitSymbol, `units[${i}].baseUnitSymbol`, 12), conversionFactor: f as number };
    });

    const customFields: TemplateField[] = list(data.customFields, "customFields", SETUP_LIMITS.customFields).map((f, i) => {
      if (!isObject(f)) return fail(`customFields[${i}] must be an object`);
      onlyKeys(f, ["name", "key", "fieldType", "options"], `customFields[${i}]`);
      const key = text(f.key, `customFields[${i}].key`, 80);
      if (!/^[a-z0-9][a-z0-9_]*$/.test(key)) fail(`customFields[${i}].key must be lowercase letters, numbers and underscores`);
      const fieldType = f.fieldType;
      if (typeof fieldType !== "string" || !(FIELD_TYPES as readonly string[]).includes(fieldType)) fail(`customFields[${i}].fieldType is not supported`);
      const out: TemplateField = { name: text(f.name, `customFields[${i}].name`, 80), key, fieldType: fieldType as TemplateField["fieldType"] };
      if (fieldType === "select" || fieldType === "multiselect") {
        const options = list(f.options, `customFields[${i}].options`, 200).map((o, j) => text(o, `customFields[${i}].options[${j}]`, 200));
        if (options.length === 0) fail(`customFields[${i}] needs at least one option`);
        out.options = options;
      } else if (f.options !== undefined) {
        fail(`customFields[${i}].options only belongs on select fields`);
      }
      return out;
    });
    if (new Set(customFields.map((f) => f.key)).size !== customFields.length) fail("customFields has two fields with the same key");

    const alertRules: TemplateAlertRule[] = list(data.alertRules, "alertRules", RULE_TYPES.length).map((r, i) => {
      if (!isObject(r)) return fail(`alertRules[${i}] must be an object`);
      onlyKeys(r, ["ruleType", "thresholdValue"], `alertRules[${i}]`);
      const ruleType = r.ruleType;
      if (typeof ruleType !== "string" || !(RULE_TYPES as readonly string[]).includes(ruleType)) fail(`alertRules[${i}].ruleType is not supported`);
      const th = r.thresholdValue;
      if (typeof th !== "number" || !Number.isFinite(th) || th < 0 || th > 100000) fail(`alertRules[${i}].thresholdValue must be a number from 0 to 100000`);
      return { ruleType: ruleType as TemplateAlertRule["ruleType"], thresholdValue: th as number };
    });

    return {
      ok: true,
      template: {
        id: "imported",
        name: data.name === undefined ? "Imported setup" : text(data.name, "name", 60),
        description: data.description === undefined ? "" : text(data.description, "description", 200, 0),
        industry: industry as WorkspaceTemplate["industry"],
        terms,
        dashboard,
        modules,
        categories,
        units,
        customFields,
        alertRules,
      },
    };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message };
    throw e;
  }
}
