import { useState, type FormEvent } from "react";
import { formatDate } from "../../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "convex/react";
import { Megaphone, Trash2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import ConfirmDialog from "../../components/ConfirmDialog";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { Button, Input, Select, Textarea } from "../../components/ui";
import { getFriendlyErrorMessage } from "../../utils/errors";

const TITLE_MAX = 120;
const BODY_MAX = 2000;

/** Settings, Announcements: post a message for the whole organization, or only its managers. */
export default function AnnouncementsSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const { addToast } = useToast();
  const list = useQuery(api.announcements.listAll, currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip");
  const create = useMutation(api.announcements.create);
  const remove = useMutation(api.announcements.remove);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [severity, setSeverity] = useState<"info" | "important">("info");
  const [audience, setAudience] = useState<"ALL" | "MANAGERS">("ALL");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setBusy(true);
    try {
      await create({ organizationId: currentOrgId, title, body, severity, audience, expiresInDays: days ? Number(days) : undefined });
      setTitle("");
      setBody("");
      setDays("");
      addToast(t("announcements.posted"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const [toDelete, setToDelete] = useState<NonNullable<typeof list>[number] | null>(null);

  async function del(id: NonNullable<typeof list>[number]["_id"]) {
    if (!currentOrgId) return;
    try {
      await remove({ organizationId: currentOrgId, id });
      addToast(t("announcements.deleted"), "info");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <div className="flex items-center gap-2">
          <Megaphone size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("announcements.title")}</h2>
        </div>
        <p className="mt-2 text-xs text-[var(--text-secondary)] max-w-2xl">{t("announcements.intro")}</p>
        {!isAdmin && <p className="mt-2 text-xs text-[var(--text-muted)]">{t("announcements.adminOnly")}</p>}
      </div>

      {isAdmin && (
        <form onSubmit={submit} className="card p-5 space-y-4 max-w-2xl">
          <Input label={t("announcements.titleLabel")} value={title} maxLength={TITLE_MAX} required onChange={(e) => setTitle(e.target.value)} />
          <Textarea label={t("announcements.bodyLabel")} value={body} maxLength={BODY_MAX} rows={4} onChange={(e) => setBody(e.target.value)} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label={t("announcements.severityLabel")} value={severity} onChange={(e) => setSeverity(e.target.value as "info" | "important")}>
              <option value="info">{t("announcements.info")}</option>
              <option value="important">{t("announcements.important")}</option>
            </Select>
            <Select label={t("announcements.audienceLabel")} value={audience} onChange={(e) => setAudience(e.target.value as "ALL" | "MANAGERS")}>
              <option value="ALL">{t("announcements.everyone")}</option>
              <option value="MANAGERS">{t("announcements.managersOnly")}</option>
            </Select>
            <Input label={t("announcements.expiresLabel")} type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} hint={t("announcements.expiresHint")} />
          </div>
          <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>
            {t("announcements.post")}
          </Button>
        </form>
      )}

      {isAdmin && (
        <ul className="card divide-y divide-[var(--border)]" aria-label={t("announcements.listLabel")}>
          {(list ?? []).length === 0 && <li className="p-4 text-xs text-[var(--text-muted)]">{t("announcements.none")}</li>}
          {(list ?? []).map((a) => (
            <li key={a._id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-[var(--text-primary)]">
                  {a.title}
                  {a.severity === "important" && <span className="ml-2 rounded bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-warning-text)]">{t("announcements.important")}</span>}
                  {a.expired && <span className="ml-2 text-[11px] text-[var(--text-muted)]">{t("announcements.expired")}</span>}
                </p>
                {a.body && <p className="mt-0.5 line-clamp-2 break-words text-xs text-[var(--text-secondary)]">{a.body}</p>}
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {a.audience === "ALL" ? t("announcements.everyone") : t("announcements.managersOnly")} · {formatDate(a.createdAt)}
                </p>
              </div>
              <button type="button" className="btn btn-ghost text-[var(--status-danger-text)]" onClick={() => setToDelete(a)} aria-label={t("announcements.deleteNamed", { name: a.title })}>
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) void del(toDelete._id);
          setToDelete(null);
        }}
        title={t("announcements.deleteNamed", { name: toDelete?.title ?? "" })}
        message={t("announcements.deleteMessage")}
      />
    </div>
  );
}
