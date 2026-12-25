import { ConvexError } from "convex/values";
import { isValidEmail } from "./password";

const LONG: Record<string, number> = { notes: 2000, description: 2000, body: 5000, details: 5000, setup: 200_000 };
const DEFAULT_MAX = 500;
const FIRST_DAY = Date.UTC(2000, 0, 1);
const LAST_DAY = Date.UTC(2100, 0, 1);
const EMAIL_FIELDS = new Set(["customerEmail", "contactEmail"]);

/**
 * Checked for every change before its own rules run, so no function can store a text of any length, a date that is
 * clearly wrong, or a contact address that is not one. Functions with tighter limits still check those themselves.
 */
export function checkArgs(value: unknown, key = "", max = DEFAULT_MAX): void {
  if (typeof value === "string") {
    if (value.length > max) throw new ConvexError(`${label(key)} is too long: at most ${max} characters are allowed.`);
    if (EMAIL_FIELDS.has(key) && value.trim() && !isValidEmail(value.trim().toLowerCase())) throw new ConvexError("Enter a valid email address, or leave it empty.");
  } else if (typeof value === "number") {
    if (key === "expiresAt" && (value < FIRST_DAY || value >= LAST_DAY)) throw new ConvexError("Choose an expiry date between 2000 and 2100.");
  } else if (Array.isArray(value)) {
    for (const v of value) checkArgs(v, key, max);
  } else if (value && typeof value === "object") {
    // a custom field may be a long text, whatever its key is called
    for (const [k, v] of Object.entries(value)) checkArgs(v, k, key === "customFields" ? 2000 : (LONG[k] ?? DEFAULT_MAX));
  }
}

/** "customerName" becomes "Customer name". */
function label(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : "The text";
}
