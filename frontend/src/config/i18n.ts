export type SupportedLocale = "en" | "hi";

const MESSAGES: Record<SupportedLocale, Record<string, string>> = {
  en: {
    "nav.dashboard": "Dashboard",
    "nav.warehouses": "Warehouses",
    "nav.items": "Inventory",
    "nav.resources": "Resources",
    "nav.allocations": "Allocations",
    "nav.team": "Team & Settings",
    "action.save": "Save",
    "action.cancel": "Cancel",
    "action.scan": "Scan",
    "action.export": "Export CSV",
    "action.labels": "Labels",
  },
  hi: {
    "nav.dashboard": "डैशबोर्ड",
    "nav.warehouses": "गोदाम",
    "nav.items": "इन्वेंटरी",
    "nav.resources": "संसाधन",
    "nav.allocations": "आवंटन",
    "nav.team": "टीम और सेटिंग्स",
    "action.save": "सहेजें",
    "action.cancel": "रद्द करें",
    "action.scan": "स्कैन",
    "action.export": "CSV निर्यात",
    "action.labels": "लेबल",
  },
};

export function t(locale: string | undefined, key: string): string {
  const lang: SupportedLocale = locale === "hi" ? "hi" : "en";
  return MESSAGES[lang][key] ?? MESSAGES.en[key] ?? key;
}

export function formatCurrency(
  amount: number,
  opts?: { currency?: string; locale?: string }
): string {
  const currency = opts?.currency ?? "USD";
  const locale = opts?.locale === "hi" ? "hi-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
