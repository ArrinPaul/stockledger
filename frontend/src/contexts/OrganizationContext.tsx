import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { applyWorkspaceLocale } from "../i18n";
import type { Id } from "../../../convex/_generated/dataModel";
import type { CustomDomainConfig, IndustryProfile } from "../types";

interface OrgSummary {
  _id: Id<"organizations">;
  name: string;
  industry?: IndustryProfile;
  capacityWarningPct?: number;
  capacityCriticalPct?: number;
  locale?: string;
  currency?: string;
  timezone?: string;
  valuationMethod?: "FIFO" | "FEFO" | "WEIGHTED_AVG";
  customDomainConfig?: CustomDomainConfig;
  notificationEmail?: string;
  emailNotificationsEnabled?: boolean;
  weeklyDigestEnabled?: boolean;
  enabledModules?: string[];
  /** PENDING until an admin finishes first-run setup. Missing means done (older workspaces). */
  onboardingStatus?: "PENDING" | "DONE";
  _creationTime?: number;
}

interface OrganizationContextType {
  currentOrgId: Id<"organizations"> | null;
  setCurrentOrgId: (id: Id<"organizations"> | null) => void;
  organizations: OrgSummary[] | undefined;
  isLoading: boolean;
  selectedOrganization: OrgSummary | undefined;
}

const OrganizationContext = createContext<OrganizationContextType | null>(null);

export function useOrganization() {
  const ctx = useContext(OrganizationContext);
  if (!ctx) throw new Error("useOrganization must be used within OrganizationProvider");
  return ctx;
}

const STORAGE_KEY = "stockwell_current_org";

export function OrganizationProvider({ children }: { children: ReactNode }) {
  const [storedOrgId, setStoredOrgId] = useState<Id<"organizations"> | null>(() => {
    try {
      return (localStorage.getItem(STORAGE_KEY) as Id<"organizations"> | null) || null;
    } catch {
      return null;
    }
  });

  // Organizations the signed-in user belongs to
  const organizations = useQuery(api.organizations.listOrganizations);
  const isLoading = organizations === undefined;

  // Only ever use an organization the user actually belongs to. A stale id in
  // localStorage (another account on this browser, deleted org) falls back to
  // the first available organization instead of breaking every query.
  const currentOrgId: Id<"organizations"> | null = useMemo(() => {
    if (!organizations || organizations.length === 0) return null;
    if (storedOrgId && organizations.some((o) => o._id === storedOrgId)) return storedOrgId;
    return organizations[0]._id;
  }, [organizations, storedOrgId]);

  useEffect(() => {
    if (!currentOrgId) return;
    try {
      localStorage.setItem(STORAGE_KEY, currentOrgId);
    } catch {
      /* storage unavailable */
    }
  }, [currentOrgId]);

  const setCurrentOrgId = useCallback((id: Id<"organizations"> | null) => setStoredOrgId(id), []);

  const selectedOrganization = organizations?.find((o) => o._id === currentOrgId);
  const locale = selectedOrganization?.locale;
  useEffect(() => applyWorkspaceLocale(locale), [locale]);

  return (
    <OrganizationContext.Provider value={{ currentOrgId, setCurrentOrgId, organizations, isLoading, selectedOrganization }}>
      {children}
    </OrganizationContext.Provider>
  );
}
