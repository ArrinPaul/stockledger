// Writes design/palette.json into the app and marketing stylesheets.
//   node scripts/sync-palette.mjs           write the files
//   node scripts/sync-palette.mjs --check   exit 1 if any file differs (used by `npm run verify`)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const palette = JSON.parse(readFileSync(join(root, "design/palette.json"), "utf8"));
const check = process.argv.includes("--check");

// css variable -> palette key
const appMap = {
  "--bg-primary": "paper", "--surface": "surface", "--ink": "ink",
  "--text-primary": "ink", "--text-secondary": "textSecondary", "--text-muted": "muted",
  "--border": "border", "--border-strong": "borderStrong", "--edge": "edge",
  "--highlight": "highlight", "--brand-500": "red", "--brand-600": "red",
};
const siteMap = {
  "--paper": "paper", "--paper2": "surface", "--ink": "ink", "--muted": "muted",
  "--rule": "border", "--line": "border", "--dash": "borderStrong", "--soft": "textSecondary",
  "--edge": "edge", "--red": "red", "--hl": "highlight",
};

/** Replace the value of each variable inside the block that starts at `startMarker` and ends at `endMarker`. */
function setBlock(text, startMarker, endMarker, map, colours, label) {
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error(`${label}: block "${startMarker}" not found`);
  const end = text.indexOf(endMarker, start + startMarker.length);
  let block = text.slice(start, end);
  for (const [name, key] of Object.entries(map)) {
    // Names come from the maps above (letters, digits and hyphens), so they need no regex escaping.
    const re = new RegExp(`(${name}\\s*:\\s*)[^;}]+`);
    if (!re.test(block)) {
      // A theme block may leave a variable out only when it would equal the light value it inherits.
      if (colours !== palette.light && colours[key] === palette.light[key]) continue;
      throw new Error(`${label}: ${name} not found in "${startMarker}"`);
    }
    block = block.replace(re, `$1${colours[key]}`);
  }
  return text.slice(0, start) + block + text.slice(end);
}

const files = [
  {
    path: "frontend/src/index.css",
    edit: (t) => {
      t = setBlock(t, "\n:root {", "\n}", appMap, palette.light, "app light");
      return setBlock(t, "\n.dark {", "\n}", appMap, palette.dark, "app dark");
    },
  },
  {
    path: "marketing-site/site.css",
    edit: (t) => {
      t = setBlock(t, ":root{", "}", siteMap, palette.light, "site light");
      return setBlock(t, "html[data-theme=dark]{", "}", siteMap, palette.dark, "site dark");
    },
  },
];

let drift = false;
for (const f of files) {
  const full = join(root, f.path);
  const before = readFileSync(full, "utf8");
  const after = f.edit(before);
  if (after === before) continue;
  if (check) {
    drift = true;
    console.error(`palette drift: ${f.path} does not match design/palette.json`);
  } else {
    writeFileSync(full, after);
    console.log(`updated ${f.path}`);
  }
}
if (check) {
  if (drift) {
    console.error("Run `npm run palette` to sync, then commit.");
    process.exit(1);
  }
  console.log("palette check passed: the app and the marketing site match design/palette.json.");
}
