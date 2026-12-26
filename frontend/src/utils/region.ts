import i18n from "../i18n";

export { CURRENCIES } from "../../../convex/lib/currencies";

/** The time zone of this browser. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** A first guess for a new workspace; setup shows it and it can be changed. */
export function currencyFor(timeZone: string): string {
  if (/^Asia\/(Kolkata|Calcutta)$/.test(timeZone)) return "INR";
  return timeZone === "Europe/London" ? "GBP" : "USD";
}

/** Every time zone the browser knows. UTC and the saved one are added: browsers leave some names out of their list. */
export function timeZones(saved?: string): string[] {
  return [...new Set(["UTC", "Asia/Kolkata", ...(saved ? [saved] : []), ...Intl.supportedValuesOf("timeZone")])];
}

/** "INR – Indian Rupee", in the language of the page. */
export function currencyLabel(code: string): string {
  const name = new Intl.DisplayNames([i18n.language || "en"], { type: "currency" }).of(code);
  return name && name !== code ? `${code} – ${name}` : code;
}
