import { useEffect, useState } from "react";
import { browserTimeZone, CURRENCIES, currencyFor, currencyLabel, timeZones } from "../utils/region";
import { formatDate } from "../utils/formatDate";
import SecondAdminCard from "./team/SecondAdminCard";
import { onboardingOpensAt } from "../utils/onboardingGate";
import { useTranslation } from "react-i18next";
import { useMutation } from "convex/react";
import { Check, LogOut } from "lucide-react";
import BrandMark from "../components/BrandMark";
import { api } from "../../../convex/_generated/api";
import { useAuth } from "../auth/authContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "../components/Toast";
import { Button, Input } from "../components/ui";
import { useApplyBranding } from "../hooks/useBranding";
import { getFriendlyErrorMessage } from "../utils/errors";
import { BRAND } from "../config/brand";
import TemplatesSection from "./team/TemplatesSection";
import ModulesSection from "./team/ModulesSection";
import BrandingSection from "./team/BrandingSection";

const STEP_KEY = "stockwell_setup_step";
const STEPS = ["workspace", "template", "modules", "branding", "finish"] as const;
type Step = (typeof STEPS)[number];

/** First-run setup for a new workspace. The app stays closed until an admin finishes it (see OnboardingGate). */
export default function OnboardingPage() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { addToast } = useToast();
  useApplyBranding(); // shows the chosen colour while it is picked
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const finish = useMutation(api.onboarding.completeOnboarding);
  // Kept in the browser, so a refresh or a break does not start over
  const [index, setIndex] = useState(() => {
    try {
      const [org, step] = (localStorage.getItem(STEP_KEY) ?? "").split(":");
      return org === currentOrgId ? Math.max(0, STEPS.indexOf(step as Step)) : 0;
    } catch {
      return 0;
    }
  });
  const [region, setRegion] = useState<{ currency?: string; timezone?: string }>({});
  const [name, setName] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [brandingUnsaved, setBrandingUnsaved] = useState(false);
  const step: Step = STEPS[index];
  const timezone = region.timezone ?? selectedOrganization?.timezone ?? browserTimeZone();
  const currency = region.currency ?? selectedOrganization?.currency ?? currencyFor(timezone);
  useEffect(() => {
    try {
      localStorage.setItem(STEP_KEY, `${currentOrgId}:${step}`);
    } catch {
      /* storage unavailable */
    }
  }, [currentOrgId, step]);
  const shownName = name ?? selectedOrganization?.name ?? "";

  async function next() {
    if (!currentOrgId) return;
    setBusy(true);
    try {
      if (step === "workspace") {
        await updateOrganization({ id: currentOrgId, currency, timezone, ...(name?.trim() ? { name: name.trim() } : {}) });
      }
      if (step === "finish") {
        await finish({ organizationId: currentOrgId });
        try {
          localStorage.removeItem(STEP_KEY);
        } catch {
          /* storage unavailable */
        }
        return; // the gate opens the app as soon as the workspace is marked done
      }
      setIndex((i) => Math.min(STEPS.length - 1, i + 1));
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--bg-primary)" }}>
      <header className="flex items-center justify-between gap-4 px-5 sm:px-8 h-16 border-b border-[var(--border)]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-md flex items-center justify-center" style={{ background: "var(--highlight)", color: "var(--ink)" }} aria-hidden="true">
            <BrandMark size={17} />
          </div>
          <span className="font-display font-semibold text-[var(--text-primary)]">{BRAND.name}</span>
        </div>
        <button type="button" onClick={() => void signOut()} className="btn btn-ghost text-xs inline-flex items-center gap-1.5">
          <LogOut size={14} aria-hidden="true" /> {t("common.signOut")}
        </button>
      </header>

      <div className="flex-1 mx-auto w-full max-w-5xl px-5 sm:px-8 py-8 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)] items-start">
        <nav aria-label={t("onboarding.stepsLabel")} className="min-w-0">
          <ol className="flex lg:flex-col gap-2 lg:gap-1 overflow-x-auto">
            {STEPS.map((s, i) => {
              const done = i < index;
              const active = i === index;
              return (
                <li key={s} aria-current={active ? "step" : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm shrink-0 ${active ? "bg-[var(--surface)] border border-[var(--border)] text-[var(--text-primary)] font-medium" : "text-[var(--text-secondary)]"}`}>
                  <span className={`h-6 w-6 shrink-0 rounded-full border flex items-center justify-center text-xs transition-colors duration-200 ${done ? "bg-[var(--accent)] border-[var(--accent)]" : active ? "border-[var(--text-primary)]" : "border-[var(--border)]"}`}>
                    {done ? <Check size={13} aria-hidden="true" /> : i + 1}
                  </span>
                  <span className={active ? "" : "hidden sm:inline"}>{t(`onboarding.steps.${s}.name`)}</span>
                </li>
              );
            })}
          </ol>
        </nav>

        <main key={step} className="min-w-0 space-y-6 step-in">
          <div>
            <p className="text-xs text-[var(--text-muted)]">{t("onboarding.stepOf", { n: index + 1, total: STEPS.length })}</p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl text-[var(--text-primary)]">{t(`onboarding.steps.${step}.title`)}</h1>
            <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-2xl">{t(`onboarding.steps.${step}.intro`)}</p>
          </div>

          {step === "workspace" && (
            <div className="max-w-xl space-y-4">
              <div className="card p-5 space-y-4">
                <Input label={t("onboarding.workspaceName")} value={shownName} maxLength={100} onChange={(e) => setName(e.target.value)} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <span>{t("onboarding.currency")}</span>
                    <select className="input w-full" value={currency} onChange={(e) => setRegion((r) => ({ ...r, currency: e.target.value }))}>
                      {CURRENCIES.map((c) => <option key={c} value={c}>{currencyLabel(c)}</option>)}
                    </select>
                  </label>
                  <label className="block min-w-0 space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
                    <span>{t("onboarding.timezone")}</span>
                    <select className="input w-full" value={timezone} onChange={(e) => setRegion((r) => ({ ...r, timezone: e.target.value }))}>
                      {timeZones(timezone).map((z) => <option key={z}>{z}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
                {(["comingUp", "finishNote", "teamWaits"] as const).map((k) => (
                  <li key={k} className="flex gap-2.5"><Check size={15} className="mt-0.5 shrink-0 text-[var(--status-success-text)]" aria-hidden="true" />{t(`onboarding.${k}`)}</li>
                ))}
              </ul>
            </div>
          )}
          {step === "template" && <TemplatesSection embedded />}
          {step === "modules" && <ModulesSection embedded />}
          {step === "branding" && <BrandingSection embedded onDirtyChange={setBrandingUnsaved} />}
          {step === "finish" && (
            <div className="card p-5 space-y-2 max-w-xl">
              <p className="text-sm text-[var(--text-primary)] font-medium">{shownName}</p>
              <p className="text-xs text-[var(--text-secondary)]">{t("onboarding.finishNote")}</p>
            </div>
          )}
          {step === "finish" && <SecondAdminCard />}

          {step === "branding" && brandingUnsaved && (
            <p role="status" className="text-xs rounded-md border border-[var(--border)] p-3 text-[var(--status-warning-text)]">{t("onboarding.unsavedBranding")}</p>
          )}
          <div className={`flex items-center justify-between gap-3 pt-2 ${step === "workspace" || step === "finish" ? "max-w-xl" : ""}`}>
            <Button type="button" variant="secondary" className={index === 0 ? "invisible" : ""} disabled={index === 0 || busy} onClick={() => setIndex((i) => Math.max(0, i - 1))}>
              {t("onboarding.back")}
            </Button>
            <div className="flex items-center gap-2">
              {(step === "template" || step === "modules" || step === "branding") && (
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setIndex((i) => i + 1)}>
                  {t("onboarding.skip")}
                </Button>
              )}
              <Button type="button" variant="primary" loading={busy} disabled={(step === "workspace" && !shownName.trim()) || (step === "branding" && brandingUnsaved)} onClick={next}>
                {step === "finish" ? t("onboarding.open") : t("onboarding.continue")}
              </Button>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Waiting screen for people who join a workspace whose admin has not finished setting it up. */
export function OnboardingWaiting() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const { selectedOrganization } = useOrganization();
  const opens = onboardingOpensAt(selectedOrganization);
  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: "var(--bg-primary)" }}>
      <div className="card p-8 max-w-md text-center space-y-3">
        <h1 className="font-display text-2xl text-[var(--text-primary)]">{t("onboarding.waitingTitle")}</h1>
        <p className="text-sm text-[var(--text-secondary)]">{t("onboarding.waitingBody")}</p>
        {opens !== null && <p className="text-xs text-[var(--text-muted)]">{t("onboarding.waitingOpens", { date: formatDate(opens) })}</p>}
        <Button type="button" variant="secondary" onClick={() => void signOut()}>{t("common.signOut")}</Button>
      </div>
    </div>
  );
}
