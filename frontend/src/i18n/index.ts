import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { hi } from "./locales/hi";

export const LOCALE_STORAGE_KEY = "stockwell_locale";

export type SupportedLocale = "en" | "hi";

const resources = {
  en: { translation: en },
  hi: { translation: hi },
};

function getInitialLocale(): SupportedLocale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "hi" || saved === "en") return saved;
  } catch {
    /* storage unavailable */
  }
  return "en";
}

// Screen readers and hyphenation follow the page's language
i18n.on("languageChanged", (lng) => {
  if (typeof document !== "undefined") document.documentElement.lang = lng;
});

i18n.use(initReactI18next).init({
  resources,
  lng: getInitialLocale(),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export function setAppLocale(locale: SupportedLocale) {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    /* storage unavailable */
  }
  void i18n.changeLanguage(locale);
}

/** The workspace's language, for people who have not picked one on this browser. */
export function applyWorkspaceLocale(locale: string | undefined) {
  if (!locale) return;
  try {
    if (localStorage.getItem(LOCALE_STORAGE_KEY)) return;
  } catch {
    /* storage unavailable */
  }
  const wanted: SupportedLocale = locale.startsWith("hi") ? "hi" : "en";
  if (i18n.language !== wanted) void i18n.changeLanguage(wanted);
}

export function formatNumber(value: number, locale?: string): string {
  const loc = locale || i18n.language || "en";
  return new Intl.NumberFormat(loc === "hi" ? "hi-IN" : "en-US").format(value);
}

/** One date style for the whole app: "22 Dec 2026" (or the Hindi equivalent), never the browser's M/D/YYYY. */
export function formatDate(value: number | string | Date, locale?: string): string {
  const loc = locale || i18n.language || "en";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(loc === "hi" ? "hi-IN" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d);
}

/** Date and time on the workspace's clock, so two people look at the same record and read the same time. */
export function formatDateTime(value: number, timeZone?: string, locale?: string): string {
  const file = locale === "sv-SE"; // the Swedish style is the ISO one
  const loc = file ? locale : (locale || i18n.language) === "hi" ? "hi-IN" : "en-GB";
  const style = { day: file ? "2-digit" : "numeric", month: file ? "2-digit" : "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" } as const;
  try {
    return new Intl.DateTimeFormat(loc, { ...style, timeZone: timeZone || undefined }).format(value);
  } catch {
    return new Intl.DateTimeFormat(loc, style).format(value); // a time zone this browser does not know
  }
}

/** "2026-12-25 16:55:57" on the workspace's clock, for files: a spreadsheet reads and sorts it in any language. */
export const sortableDateTime = (value: number, timeZone?: string) => formatDateTime(value, timeZone, "sv-SE");

/** A calendar day, such as an expiry date. It is stored as midnight UTC and must read the same in every time zone. */
export function formatDay(value: number, locale?: string): string {
  const loc = locale || i18n.language || "en";
  return new Intl.DateTimeFormat(loc === "hi" ? "hi-IN" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(value);
}

export function formatCurrency(value: number, currency = "USD", locale?: string): string {
  const loc = locale || i18n.language || "en";
  return new Intl.NumberFormat(loc === "hi" ? "hi-IN" : "en-US", {
    style: "currency",
    currency,
  }).format(value);
}

export default i18n;
