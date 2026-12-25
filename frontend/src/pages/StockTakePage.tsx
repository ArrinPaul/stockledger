import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { Check, ChevronLeft, Minus, Plus } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/errors";
import { Button } from "../components/ui";

interface Line {
  _id: Id<"cycleCountLines">;
  entityType: "item" | "resource";
  entityId: string;
  countedQuantity?: number;
  reason?: string;
  name: string | null;
  lot: string | null;
  bin: string | null;
}

/** One line at a time, big targets, and the expected quantity stays hidden so the count is honest. */
function CountStep({
  line, name, position, total, onSave, onSkip, onBack,
}: {
  line: Line; name: string; position: number; total: number;
  onSave: (value: number) => Promise<void>; onSkip: () => void; onBack: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(line.countedQuantity === undefined ? "" : String(line.countedQuantity));
  const [busy, setBusy] = useState(false);
  const n = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(n) && n >= 0;
  const bump = (d: number) => setValue(String(Math.max(0, (valid ? n : 0) + d)));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-[var(--text-muted)]">{t("stockTake.position", { current: position, total })}</p>
        <h2 className="mt-1 font-display text-3xl text-[var(--text-primary)]">{name}</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">{line.entityType === "item" ? t("stockTake.item") : t("stockTake.supply")}</p>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => bump(-1)} aria-label={t("stockTake.minusOne")} className="btn btn-secondary h-16 w-16 shrink-0 justify-center">
          <Minus size={24} aria-hidden="true" />
        </button>
        <input
          aria-label={t("stockTake.counted")}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="input h-16 min-w-0 flex-1 text-center text-4xl tabular-nums"
        />
        <button type="button" onClick={() => bump(1)} aria-label={t("stockTake.plusOne")} className="btn btn-secondary h-16 w-16 shrink-0 justify-center">
          <Plus size={24} aria-hidden="true" />
        </button>
      </div>
      <Button
        type="button"
        variant="primary"
        loading={busy}
        disabled={!valid}
        className="h-14 w-full justify-center text-base"
        onClick={async () => { setBusy(true); try { await onSave(n); } finally { setBusy(false); } }}
      >
        {t("stockTake.saveNext")}
      </Button>
      <div className="flex justify-between">
        <Button type="button" variant="secondary" className="h-12" onClick={onBack} disabled={position === 1}>
          <ChevronLeft size={16} aria-hidden="true" /> {t("stockTake.back")}
        </Button>
        <Button type="button" variant="secondary" className="h-12" onClick={onSkip}>{t("stockTake.skip")}</Button>
      </div>
    </div>
  );
}

export default function StockTakePage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentOrgId } = useOrganization();
  const { addToast } = useToast();
  const counts = useQuery(api.cycleCounts.listCycleCounts, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const saveLine = useMutation(api.cycleCounts.saveCountLine);
  const submit = useMutation(api.cycleCounts.submitCycleCount);
  const lines: Line[] | undefined = useQuery(api.cycleCounts.listCountLines, counts?.some((c) => c._id === id) ? { id: id as Id<"cycleCounts"> } : "skip");
  const [index, setIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (counts === undefined) return null;
  const count = counts.find((c) => c._id === id);
  if (!count || count.status !== "OPEN") {
    return (
      <div className="card mx-auto max-w-md p-6 text-center space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">{t("stockTake.notOpen")}</p>
        <Link to="/cycle-counts" className="btn btn-secondary inline-flex">{t("stockTake.backToCounts")}</Link>
      </div>
    );
  }

  if (lines === undefined) return null;
  const nameOf = (l: Line) =>
    [l.name ?? t("stockTake.unknown"), l.lot, l.bin].filter(Boolean).join(" · ");
  const counted = lines.filter((l) => l.countedQuantity !== undefined).length;
  const firstUncounted = lines.findIndex((l) => l.countedQuantity === undefined);
  const current = index ?? (firstUncounted === -1 ? lines.length : firstUncounted);
  const inReview = current >= lines.length;

  async function save(line: Line, value: number) {
    try {
      await saveLine({ id: count!._id, lineId: line._id, countedQuantity: value });
      setIndex(Math.min(current + 1, lines!.length));
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  async function finish() {
    setSubmitting(true);
    try {
      await submit({ id: count!._id, counts: lines!.map((l) => ({ lineId: l._id, countedQuantity: l.countedQuantity ?? 0, reason: l.reason })) });
      addToast(t("stockTake.submitted"), "success");
      navigate("/cycle-counts");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <Link to="/cycle-counts" className="text-xs text-[var(--text-muted)] hover:underline">{t("stockTake.backToCounts")}</Link>
        <h1 className="mt-1 font-display text-2xl text-[var(--text-primary)]">{t("stockTake.title", { warehouse: count.warehouseName })}</h1>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={lines.length}
          aria-valuenow={counted}
          aria-label={t("stockTake.progress", { counted, total: lines.length })}
          className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-hover)]"
        >
          <div className="h-full bg-[var(--accent)] transition-[width]" style={{ width: `${lines.length ? (counted / lines.length) * 100 : 0}%` }} />
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">{t("stockTake.progress", { counted, total: lines.length })}</p>
      </div>

      {!inReview ? (
        <CountStep
          key={lines[current]._id}
          line={lines[current]}
          name={nameOf(lines[current])}
          position={current + 1}
          total={lines.length}
          onSave={(v) => save(lines[current], v)}
          onSkip={() => setIndex(Math.min(current + 1, lines.length))}
          onBack={() => setIndex(Math.max(0, current - 1))}
        />
      ) : (
        <div className="space-y-4">
          <h2 className="font-display text-xl text-[var(--text-primary)]">{t("stockTake.review")}</h2>
          <ul className="card divide-y divide-[var(--border)]" aria-label={t("stockTake.review")}>
            {lines.map((l, i) => (
              <li key={l._id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <span className="min-w-0 truncate text-[var(--text-primary)]">{nameOf(l)}</span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{l.countedQuantity ?? t("stockTake.notCounted")}</span>
                  <button type="button" className="btn btn-ghost h-10 px-3 text-xs" onClick={() => setIndex(i)} aria-label={t("stockTake.editNamed", { name: nameOf(l) })}>{t("stockTake.edit")}</button>
                </span>
              </li>
            ))}
          </ul>
          <Button type="button" variant="primary" loading={submitting} disabled={counted < lines.length} className="h-14 w-full justify-center text-base" onClick={() => void finish()}>
            <Check size={18} aria-hidden="true" /> {t("stockTake.submit")}
          </Button>
          {counted < lines.length && <p className="text-xs text-[var(--text-muted)]">{t("stockTake.needAll")}</p>}
        </div>
      )}
    </div>
  );
}
