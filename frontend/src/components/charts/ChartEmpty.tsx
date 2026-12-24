import { useTranslation } from "react-i18next";

export default function ChartEmpty() {
  const { t } = useTranslation();
  return <p className="py-12 text-center text-xs text-[var(--text-muted)]">{t("charts.empty")}</p>;
}
