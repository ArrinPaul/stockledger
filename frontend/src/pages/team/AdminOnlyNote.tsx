import { useTranslation } from "react-i18next";

/** Shown instead of a form only admins can use, so the page is not simply empty. */
export default function AdminOnlyNote() {
  const { t } = useTranslation();
  return <p className="card p-5 text-sm text-[var(--text-secondary)]">{t("team.adminOnly")}</p>;
}
