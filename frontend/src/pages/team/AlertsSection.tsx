import i18n, { formatDateTime } from "../../i18n";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Bell } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";
import AlertEmailCard from "./AlertEmailCard";

export default function AlertsSection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { canManage, isAdmin } = usePermissions();
  const alertRules = useQuery(
    api.alerts.listAlertRules,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const deliveries = useQuery(
    api.notifications.listNotificationDeliveries,
    currentOrgId && canManage ? { organizationId: currentOrgId } : "skip",
  );
  const upsertAlertRule = useMutation(api.alerts.upsertAlertRule);
  const { addToast } = useToast();
  const [ruleDrafts, setRuleDrafts] = useState<
    Record<string, { enabled?: boolean; threshold?: string }>
  >({});
  const [savingRule, setSavingRule] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      {isAdmin && <AlertEmailCard />}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell
              size={14}
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.alertRules")}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {canManage ? t("alertRules.managersOnly") : t("alertRules.readOnly")}
          </span>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {(
            [
              {
                type: "EXPIRY_WINDOW",
                get label() {
                  return i18n.t("team.expiryWindowDays");
                },
                defaultThreshold: 14,
              },
              {
                type: "OVERDUE_PO",
                get label() {
                  return i18n.t("team.overduePurchaseOrderDays");
                },
                defaultThreshold: 7,
              },
              {
                type: "LOW_STOCK",
                get label() {
                  return i18n.t("team.lowStockThreshold");
                },
                defaultThreshold: 50,
              },
              {
                type: "CAPACITY",
                get label() {
                  return i18n.t("team.capacityWarning");
                },
                defaultThreshold: 85,
              },
            ] as const
          ).map((def) => {
            const existing = alertRules?.find((r) => r.ruleType === def.type);
            const draft = ruleDrafts[def.type];
            const enabled = draft?.enabled ?? existing?.enabled ?? true;
            const thresholdStr =
              draft?.threshold ??
              String((def.type === "CAPACITY" ? selectedOrganization?.capacityWarningPct : undefined) ?? existing?.thresholdValue ?? def.defaultThreshold);
            return (
              <div
                key={def.type}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3 min-w-[200px]">
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={!canManage}
                    onChange={(e) =>
                      setRuleDrafts((p) => ({
                        ...p,
                        [def.type]: {
                          ...p[def.type],
                          enabled: e.target.checked,
                        },
                      }))
                    }
                    aria-label={`Enable ${def.label}`}
                  />
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">
                      {def.label}
                    </p>
                    <p className="max-w-sm text-[11px] text-[var(--text-muted)]">
                      {t(`alertRules.${def.type}`)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    step="any"
                    disabled={!canManage}
                    value={thresholdStr}
                    onChange={(e) =>
                      setRuleDrafts((p) => ({
                        ...p,
                        [def.type]: {
                          ...p[def.type],
                          threshold: e.target.value,
                        },
                      }))
                    }
                    className="input text-xs w-24 py-1"
                    aria-label={`${def.label} threshold`}
                  />
                  {canManage && (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={savingRule === def.type}
                      onClick={async () => {
                        if (!currentOrgId) return;
                        const val = Number(thresholdStr);
                        if (!Number.isFinite(val) || val <= 0) {
                          addToast(
                            t("team.thresholdMustBeGreaterThan"),
                            "error",
                          );
                          return;
                        }
                        setSavingRule(def.type);
                        try {
                          await upsertAlertRule({
                            organizationId: currentOrgId,
                            ruleType: def.type,
                            enabled,
                            thresholdValue: val,
                          });
                          addToast(
                            t("team.ruleSaved", { label: def.label }),
                            "success",
                          );
                        } catch (err) {
                          addToast(getFriendlyErrorMessage(err), "error");
                        } finally {
                          setSavingRule(null);
                        }
                      }}
                    >
                      {t("common.save")}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {deliveries && deliveries.length > 0 && (
        <div className="card overflow-hidden">
          <h2 className="px-5 py-3 border-b border-[var(--border)] text-xs font-semibold text-[var(--text-muted)]">
            {t("alertRules.recentEmails")}
          </h2>
          <ul className="divide-y divide-[var(--border)] max-h-72 overflow-y-auto">
            {deliveries.slice(0, 20).map((d) => (
              <li key={d._id} className="px-5 py-2.5 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0 break-words font-medium text-[var(--text-primary)]">{d.subject}</span>
                  <span style={{ color: `var(--status-${d.status === "SENT" ? "success" : d.status === "FAILED" ? "danger" : "warning"}-text)` }}>
                    {t(`alertRules.email_${d.status}`)}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] break-words">
                  {formatDateTime(d.createdAt)} · {d.recipient}
                  {d.error ? ` · ${d.error}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
