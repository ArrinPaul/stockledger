import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrganization } from "../contexts/OrganizationContext";
import { usePermissions } from "../hooks/usePermissions";
import { PageHeader, Tabs } from "../components/ui";
import MembersSection from "./team/MembersSection";
import AccessSection from "./team/AccessSection";
import GeneralSection from "./team/GeneralSection";
import TemplatesSection from "./team/TemplatesSection";
import ModulesSection from "./team/ModulesSection";
import UsageSection from "./team/UsageSection";
import AnnouncementsSection from "./team/AnnouncementsSection";
import BrandingSection from "./team/BrandingSection";
import RegionalSection from "./team/RegionalSection";
import TerminologySection from "./team/TerminologySection";
import CategoriesSection from "./team/CategoriesSection";
import UnitsSection from "./team/UnitsSection";
import CustomFieldsSection from "./team/CustomFieldsSection";
import AlertsSection from "./team/AlertsSection";
import IntegrationsSection from "./team/IntegrationsSection";

export default function TeamPage({
  mode = "team",
}: {
  mode?: "team" | "settings";
}) {
  const { t } = useTranslation();
  const { selectedOrganization } = useOrganization();
  const { role: myRole } = usePermissions();
  const [tab, setTab] = useState<
    | "members"
    | "access"
    | "general"
    | "templates"
    | "modules" | "usage"
    | "branding"
    | "announcements"
    | "regional"
    | "terminology"
    | "categories"
    | "units"
    | "fields"
    | "alerts"
    | "integrations"
  >(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    const settingsTabs = ["general", "templates", "modules", "branding", "announcements", "regional", "terminology", "categories", "units", "fields", "alerts", "integrations"];
    return mode === "settings" ? (wanted && settingsTabs.includes(wanted) ? (wanted as never) : "general") : "members";
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title={mode === "settings" ? t("nav.settings") : t("nav.team")}
        description={
          mode === "settings"
            ? t("settings.subtitle", {
                name: selectedOrganization?.name ?? "your organization",
              })
            : `Members of ${selectedOrganization?.name ?? "your organization"} — your role: ${myRole ? t(`roles.${myRole}`) : "…"}`
        }
      />

      {mode === "team" && (
        <Tabs
          ariaLabel={t("ui.teamSections")}
          value={tab}
          onChange={setTab}
          items={[
            { id: "members", label: t("team.tabMembers") },
            { id: "access", label: t("team.tabAccess") },
          ]}
        />
      )}

      {mode === "team" && tab === "members" && <MembersSection />}
      {mode === "team" && tab === "access" && <AccessSection />}

      {mode === "settings" && (
        <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
          <nav
            aria-label={t("settings.sections")}
            className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible md:sticky md:top-20 md:self-start"
          >
            <p className="hidden md:block px-3 pb-1 text-[11px] font-medium text-[var(--text-muted)]">{t("settings.groupWorkspace")}</p>
            <button
              type="button"
              onClick={() => setTab("general")}
              aria-current={tab === "general" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "general" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.general")}
            </button>
            <button
              type="button"
              onClick={() => setTab("templates")}
              aria-current={tab === "templates" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "templates" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.templates")}
            </button>
            <button
              type="button"
              onClick={() => setTab("modules")}
              aria-current={tab === "modules" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "modules" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.modules")}
            </button>
            <button
              type="button"
              onClick={() => setTab("branding")}
              aria-current={tab === "branding" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "branding" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.branding")}
            </button>
            <button
              type="button"
              onClick={() => setTab("announcements")}
              aria-current={tab === "announcements" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "announcements" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.announcements")}
            </button>
            <button
              type="button"
              onClick={() => setTab("usage")}
              aria-current={tab === "usage" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "usage" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.usage")}
            </button>
            <p className="hidden md:block px-3 pb-1 text-[11px] font-medium text-[var(--text-muted)] md:pt-4">{t("settings.groupInventory")}</p>
            <button
              type="button"
              onClick={() => setTab("regional")}
              aria-current={tab === "regional" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "regional" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.regional")}
            </button>
            <button
              type="button"
              onClick={() => setTab("terminology")}
              aria-current={tab === "terminology" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "terminology" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.terminology")}
            </button>
            <button
              type="button"
              onClick={() => setTab("categories")}
              aria-current={tab === "categories" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "categories" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.categories")}
            </button>
            <button
              type="button"
              onClick={() => setTab("units")}
              aria-current={tab === "units" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "units" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.units")}
            </button>
            <button
              type="button"
              onClick={() => setTab("fields")}
              aria-current={tab === "fields" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "fields" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.itemFields")}
            </button>
            <p className="hidden md:block px-3 pb-1 text-[11px] font-medium text-[var(--text-muted)] md:pt-4">{t("settings.groupAlerts")}</p>
            <button
              type="button"
              onClick={() => setTab("alerts")}
              aria-current={tab === "alerts" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "alerts" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.alerts")}
            </button>
            <button
              type="button"
              onClick={() => setTab("integrations")}
              aria-current={tab === "integrations" ? "page" : undefined}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${tab === "integrations" ? "bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)]" : "border border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"}`}
            >
              {t("settings.integrations")}
            </button>
          </nav>
          <div className="space-y-5 min-w-0">
            {tab === "general" && <GeneralSection key={`${selectedOrganization?.industry}-${selectedOrganization?.capacityWarningPct}-${selectedOrganization?.capacityCriticalPct}`} />}
            {tab === "templates" && <TemplatesSection />}
            {tab === "modules" && <ModulesSection />}
            {tab === "usage" && <UsageSection />}
            {tab === "branding" && <BrandingSection key={selectedOrganization?._id} />}
            {tab === "announcements" && <AnnouncementsSection />}
            {tab === "regional" && <RegionalSection key={`${selectedOrganization?.locale}-${selectedOrganization?.currency}-${selectedOrganization?.timezone}-${selectedOrganization?.valuationMethod}`} />}
            {tab === "terminology" && <TerminologySection key={JSON.stringify(selectedOrganization?.customDomainConfig ?? null)} />}
            {tab === "categories" && <CategoriesSection />}
            {tab === "units" && <UnitsSection />}
            {tab === "fields" && <CustomFieldsSection />}
            {tab === "alerts" && <AlertsSection />}
            {tab === "integrations" && <IntegrationsSection />}
          </div>
        </div>
      )}
    </div>
  );
}
