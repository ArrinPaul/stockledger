/**
 * White-label brand configuration.
 * Change this single file to rebrand the application name, tagline,
 * logo mark, and primary accent color.
 */
export const BRAND = {
  name: "Stockwell",
  shortName: "Stockwell",
  tagline: "Inventory software for small warehouses",
  /** Optional hex override for the primary accent color (defaults to CSS --color-accent). */
  accentColor: undefined as string | undefined,
  /** Optional dark-mode hex override for the primary accent color. */
  accentColorDark: undefined as string | undefined,
  supportEmail: "support@stockwell.local",
} as const;
