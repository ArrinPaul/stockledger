import { useTranslation } from "react-i18next";
import { formatDate } from "../utils/formatDate";
import { useState, useCallback, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Bell, Megaphone, X, Check, AlertTriangle, Info, CheckCircle, XCircle, RefreshCw } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { usePermissions } from "../hooks/usePermissions";
import i18n from "../i18n";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "./Toast";
import { getFriendlyErrorMessage } from "../utils/errors";
import type { Id } from "../../../convex/_generated/dataModel";

interface ConvexAlert {
  _id: Id<"alerts">;
  _creationTime: number;
  type: string;
  title: string;
  message: string;
  severity: "info" | "warning" | "critical";
  entityType?: string;
  entityId?: string;
  read: boolean;
  createdAt?: number;
}

const ALERT_ICONS: Record<string, typeof Info> = {
  CAPACITY_WARNING: AlertTriangle,
  DEPLETION_ALERT: XCircle,
  ALLOCATION_COMPLETE: CheckCircle,
  CROP_STATUS_CHANGE: Info,
  EXPIRY_WARNING: AlertTriangle,
  OVERDUE_PO: AlertTriangle,
  SYSTEM_ALERT: AlertTriangle,
  AI_RECOMMENDATION: Info,
};

const SEVERITY_STYLES: Record<string, string> = {
  critical: "bg-[var(--status-danger-bg)] border-[var(--status-danger-border)] text-[var(--status-danger-text)]   ",
  warning: "bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--status-warning-text)]   ",
  info: "bg-[var(--status-info-bg)] border-[var(--status-info-border)] text-[var(--status-info-text)]   ",
  success: "bg-[var(--status-success-bg)] border-[var(--status-success-border)] text-[var(--status-success-text)]   ",
};

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const ago = new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto", style: "short" });
  if (diff < 3600000) return ago.format(-Math.max(0, Math.floor(diff / 60000)), "minute");
  if (diff < 86400000) return ago.format(-Math.floor(diff / 3600000), "hour");
  if (diff < 604800000) return ago.format(-Math.floor(diff / 86400000), "day");
  return formatDate(timestamp);
}

/** The page about the thing an alert is about. */
function alertPath(alert: ConvexAlert): string | null {
  switch (alert.entityType) {
    case "warehouse": return "/warehouses";
    case "resource":
    case "purchaseOrder": return "/resources"; // purchase orders open from there
    case "lot": return "/lots";
    case "allocation": return `/allocations/${alert.entityId}`;
    default: return null;
  }
}

export default function ConvexNotificationPanel() {
  const { t } = useTranslation();
  const { selectedOrganization } = useOrganization();
  const [isOpen, setIsOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const { addToast } = useToast();
  const { canManage } = usePermissions();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, panelRef);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setIsOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen]);

  // Real-time Convex queries
  const alerts = useQuery(
    api.alerts.listAlerts,
    selectedOrganization ? { organizationId: selectedOrganization._id, limit: 50 } : "skip"
  );
  const unreadCount = useQuery(
    api.alerts.getUnreadCount,
    selectedOrganization ? { organizationId: selectedOrganization._id } : "skip"
  );

  // Announcements from an admin sit at the top of the panel and count toward the badge
  const announcements = useQuery(
    api.announcements.listForMe,
    selectedOrganization ? { organizationId: selectedOrganization._id } : "skip"
  );
  const markAnnouncementRead = useMutation(api.announcements.markRead);
  const unreadAnnouncements = (announcements ?? []).filter((a) => !a.read);

  // Mutations
  const markAsRead = useMutation(api.alerts.markAsRead);
  const markAllAsRead = useMutation(api.alerts.markAllAsRead);
  const dismissAlert = useMutation(api.alerts.dismissAlert);

  const scanAlerts = useMutation(api.alerts.scanAlerts);

  const attempt = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      addToast(getFriendlyErrorMessage(e), "error");
    }
  }, [addToast]);

  const handleMarkAsRead = useCallback((id: Id<"alerts">) => attempt(() => markAsRead({ id })), [attempt, markAsRead]);
  const handleDismiss = useCallback((id: Id<"alerts">) => {
    panelRef.current?.focus(); // the button is about to go; without this the keyboard starts at the top of the page
    return attempt(() => dismissAlert({ id }));
  }, [attempt, dismissAlert]);

  const handleMarkAllAsRead = useCallback(() => {
    if (!selectedOrganization) return;
    return attempt(async () => {
      await markAllAsRead({ organizationId: selectedOrganization._id });
      await markAnnouncementRead({ organizationId: selectedOrganization._id });
    });
  }, [attempt, markAllAsRead, markAnnouncementRead, selectedOrganization]);

  const handleScan = useCallback(async () => {
    if (!selectedOrganization) return;
    setScanning(true);
    try {
      const created = await scanAlerts({ organizationId: selectedOrganization._id });
      addToast(created > 0 ? t("notifications.found", { count: created }) : t("notifications.foundNone"), created > 0 ? "warning" : "success");
    } catch (e) {
      addToast(getFriendlyErrorMessage(e), "error");
    } finally {
      setScanning(false);
    }
  }, [addToast, scanAlerts, selectedOrganization, t]);

  const displayCount = (unreadCount ?? 0) + unreadAnnouncements.length;
  const alertList: ConvexAlert[] = (alerts ?? []) as ConvexAlert[];

  return (
    <div className="relative">
      {/* Bell Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="relative p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] rounded-md transition-colors"
        aria-label={displayCount > 0 ? t("notifications.bellUnread", { count: displayCount }) : t("notifications.notifications")}
      >
        <Bell size={18} aria-hidden="true" />
        {displayCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 text-white text-[10px] font-mono rounded-full h-4 min-w-[16px] px-1 flex items-center justify-center font-semibold"
            style={{ background: "var(--status-danger-text)" }}
          >
            {displayCount > 9 ? "9+" : displayCount}
          </span>
        )}
      </button>

      {/* Panel */}
      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} aria-hidden="true" />
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t("notifications.notifications")}
            tabIndex={-1}
            className="fixed inset-x-2 top-14 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] card z-50 max-h-[min(480px,75vh)] overflow-hidden flex flex-col"
            style={{ boxShadow: "var(--shadow-lg)" }}
          >
            {/* Header */}
            <div className="px-4 py-3 flex items-center justify-between flex-shrink-0" style={{ borderBottom: "1px solid var(--border)" }}>
              <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                {t("notifications.notifications")}
                {displayCount > 0 && (
                  <span
                    className="text-xs px-2 py-0.5 rounded-sm border font-mono"
                    style={{
                      background: "var(--status-danger-bg)",
                      color: "var(--status-danger-text)",
                      borderColor: "var(--status-danger-border)",
                    }}
                  >
                    {t("notifications.newCount", { count: displayCount })}
                  </span>
                )}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleScan}
                  disabled={scanning}
                  className="p-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded disabled:opacity-50"
                  title={t("notifications.checkNow")}
                  aria-label={t("notifications.checkAlerts")}
                >
                  <RefreshCw size={14} className={scanning ? "animate-spin" : ""} />
                </button>
                {displayCount > 0 && (
                  <button
                    onClick={handleMarkAllAsRead}
                    className="text-xs text-[var(--status-info-text)] hover:underline"
                  >
                    {t("notifications.markAllRead")}
                  </button>
                )}
              </div>
            </div>

            {/* Alert List */}
            <div className="flex-1 overflow-y-auto">
              {(announcements ?? []).map((a) => (
                <div
                  key={a._id}
                  className={`px-4 py-3 flex items-start gap-3 ${a.read ? "" : "bg-[var(--status-info-bg)]"}`}
                  style={{ borderBottom: "1px solid var(--border)" }}
                >
                  <div className="flex-shrink-0 p-1.5 rounded-lg" style={{ color: a.severity === "important" ? "var(--status-warning-text)" : "var(--accent)" }}>
                    <Megaphone size={14} aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-medium break-words" style={{ color: "var(--text-primary)" }}>{a.title}</h4>
                    {a.body && <p className="text-xs mt-0.5 line-clamp-3 whitespace-pre-line break-words" style={{ color: "var(--text-muted)" }}>{a.body}</p>}
                  </div>
                  {!a.read && selectedOrganization && (
                    <button
                      type="button"
                      onClick={() => void attempt(() => markAnnouncementRead({ organizationId: selectedOrganization._id, id: a._id }))}
                      className="p-2.5 text-[var(--status-success-text)] hover:bg-[var(--status-success-bg)] rounded"
                      title={t("notifications.markRead")}
                      aria-label={t("notifications.markRead")}
                    >
                      <Check size={12} />
                    </button>
                  )}
                </div>
              ))}
              {alertList.length === 0 && (announcements ?? []).length === 0 ? (
                <div className="p-8 text-center" style={{ color: "var(--text-muted)" }}>
                  <Bell size={28} className="mx-auto mb-2 opacity-30" />
                  <p className="text-sm font-medium">{t("notifications.allClear")}</p>
                  <p className="text-xs mt-1">{t("notifications.none")}</p>
                </div>
              ) : (
                alertList.map((alert) => {
                  const IconComponent = ALERT_ICONS[alert.type] || Info;
                  const severityStyle = SEVERITY_STYLES[alert.severity] || SEVERITY_STYLES.info;

                  const path = alertPath(alert);

                  return (
                    <div
                      key={alert._id}
                      className={`px-4 py-3 last:border-b-0 transition-colors ${alert.read ? "" : "bg-[var(--status-info-bg)]"}`}
                      style={{ borderBottom: "1px solid var(--border)" }}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`flex-shrink-0 p-1.5 rounded-lg ${severityStyle}`}>
                          <IconComponent size={14} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="min-w-0 text-sm font-medium break-words" style={{ color: "var(--text-primary)" }}>
                              {path ? (
                                <Link
                                  to={path}
                                  className="hover:underline"
                                  onClick={() => {
                                    setIsOpen(false);
                                    if (!alert.read) void handleMarkAsRead(alert._id);
                                  }}
                                >
                                  {alert.title}
                                </Link>
                              ) : (
                                alert.title
                              )}
                            </h4>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {!alert.read && (
                                <button
                                  onClick={() => handleMarkAsRead(alert._id)}
                                  className="p-2.5 text-[var(--status-success-text)] hover:bg-[var(--status-success-bg)] rounded"
                                  title={t("notifications.markRead")}
                                  aria-label={t("notifications.markRead")}
                                >
                                  <Check size={14} aria-hidden="true" />
                                </button>
                              )}
                              {canManage && (
                                <button
                                  onClick={() => handleDismiss(alert._id)}
                                  className="p-2.5 text-[var(--text-muted)] hover:text-[var(--status-warning-text)] hover:bg-[var(--status-warning-bg)] rounded"
                                  title={t("notifications.dismissHelp")}
                                  aria-label={t("notifications.dismiss")}
                                >
                                  <X size={14} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs mt-0.5 line-clamp-3 break-words" style={{ color: "var(--text-muted)" }}>
                            {alert.message}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${severityStyle}`}>
                              {t(`dashboard.severity_${alert.severity}`)}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] ">
                              {formatRelativeTime(alert.createdAt ?? alert._creationTime)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
