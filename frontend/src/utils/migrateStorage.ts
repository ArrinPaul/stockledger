// The app used other names for these browser-storage keys before it was renamed. Copy each one across once, so
// nobody loses their language, theme, folded menu groups or selected organization. Must run before anything reads them.
const RENAMED: [string, string][] = [
  ["stockledger_locale", "stockwell_locale"],
  ["stockledger_nav_folded", "stockwell_nav_folded"],
  ["agrotech-theme", "stockwell-theme"],
  ["agrotech-theme-chosen", "stockwell-theme-chosen"],
  ["agrotech_current_org", "stockwell_current_org"],
];

export function migrateStorage(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">): void {
  try {
    for (const [from, to] of RENAMED) {
      const old = storage.getItem(from);
      if (old === null) continue;
      if (storage.getItem(to) === null) storage.setItem(to, old);
      storage.removeItem(from);
    }
  } catch {
    /* storage unavailable */
  }
}

if (typeof localStorage !== "undefined") migrateStorage(localStorage);
