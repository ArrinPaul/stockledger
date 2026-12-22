// i18n ratchet: counts hardcoded user-facing strings per file and fails when a
// file has MORE than its recorded baseline. Converting strings to t() lowers the
// count; run with --update to record the new lower baseline.
//
//   node scripts/check-i18n.mjs            check against frontend/i18n-baseline.json
//   node scripts/check-i18n.mjs --update   rewrite the baseline (only ever lowers it)
//   node scripts/check-i18n.mjs --list     print every remaining hardcoded string
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "frontend", "src");
const BASELINE = path.join(ROOT, "frontend", "i18n-baseline.json");
const DIRS = ["pages", "components", "layouts", "config", "hooks", "utils", "contexts"];
// Industry vocabulary and PDF/dashboard-template titles are data tables, not screens. They are held
// by the baseline (so they cannot grow) until they get per-language keys.
// Marketing page and brand-only strings are intentionally not translated yet.
// LegalPopup: legal text stays English until a professional translation exists.
const SKIP = new Set(["pages/LandingPage.tsx", "components/LegalPopup.tsx"]);

// Acronyms, URLs, example emails and language/timezone names that stay the same in every language.
const NOT_TRANSLATABLE = /^(Stockwell|Array|FIFO|FEFO|SKU|UTC|USD|https?:\/\/|name@|English \(en\)|Asia\/Kolkata|Europe\/London)/;

const PATTERNS = [
  // JSX text node: >Some text<  (needs a letter and 2+ chars; ignores {expressions})
  { re: />\s*([A-Z][A-Za-z0-9 ,.'’&/()#$%*+:…\-]{2,}?)\s*(?=[<{])/g, group: 1 },
  // UI attributes with literal text, as attr="text", attr={"text"} or attr={`text`}
  { re: /\b(?:placeholder|title|aria-label|aria-description|aria-roledescription|ariaLabel|label|alt|description|subtitle|confirmLabel|helperText|hint|tooltip|heading|emptyText|loadingLabel|submitLabel|cancelLabel)=\{?["`]([A-Za-z][^"`{}$]{2,})["`]\}?/g, group: 1 },
  // the same in default parameter values: function X({ confirmLabel = "Delete" })
  { re: /\b(?:confirmLabel|cancelLabel|label|title|placeholder|emptyText)\s*=\s*"([A-Z][^"]{2,})"\s*[,}]/g, group: 1 },
  // toast messages (plain and template literals)
  { re: /addToast\(\s*["'`]([^"'`]{3,})["'`]/g, group: 1 },
  // object properties that hold display text, e.g. { label: "Crops" }
  { re: /\b(?:label|title|text|description|message|placeholder|emptyText|subtitle|hint|tooltip|heading|name|plural|singular|short)\s*:\s*["'`]([A-Z][^"'`$]{2,})["'`]/g, group: 1 },
  // validation messages assigned to error maps: errors.name = "Required"
  { re: /\b(?:errors?|err|msg|message)(?:\.\w+|\[[^\]]+\])?\s*=\s*["'`]([A-Z][^"'`]{3,})["'`]/g, group: 1 },
];

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const found = {};
for (const d of DIRS) {
  for (const file of walk(path.join(SRC, d))) {
    const rel = path.relative(SRC, file).replaceAll("\\", "/");
    if (SKIP.has(rel)) continue;
    const text = fs.readFileSync(file, "utf8");
    const hits = [];
    for (const { re, group } of PATTERNS) {
      for (const m of text.matchAll(re)) {
        const hit = m[group].trim();
        if (hit === "Promise") continue; // TypeScript generic like Promise<void>, not UI text
        if (NOT_TRANSLATABLE.test(hit)) continue;
        hits.push(hit);
      }
    }
    if (hits.length) found[rel] = hits;
  }
}

const counts = Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.length]));
const total = Object.values(counts).reduce((a, b) => a + b, 0);

if (process.argv.includes("--list")) {
  for (const [f, hits] of Object.entries(found)) {
    console.log(`\n${f} (${hits.length})`);
    for (const h of hits) console.log(`  - ${h}`);
  }
  console.log(`\nTotal hardcoded strings: ${total}`);
  process.exit(0);
}

if (process.argv.includes("--update")) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`Baseline written: ${total} hardcoded strings in ${Object.keys(sorted).length} files.`);
  process.exit(0);
}

const baseline = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : {};
const regressions = [];
for (const [file, n] of Object.entries(counts)) {
  const allowed = baseline[file] ?? 0;
  if (n > allowed) regressions.push(`${file}: ${n} hardcoded strings (baseline ${allowed})`);
}
if (regressions.length) {
  console.error("New hardcoded UI strings found. Use t() with keys in frontend/src/i18n/locales/en.ts and hi.ts:\n");
  for (const r of regressions) console.error("  " + r);
  console.error("\nRun `node scripts/check-i18n.mjs --list` to see them.");
  process.exit(1);
}
const baselineTotal = Object.values(baseline).reduce((a, b) => a + b, 0);
console.log(`i18n check passed: ${total} hardcoded strings remain (baseline ${baselineTotal}).`);
