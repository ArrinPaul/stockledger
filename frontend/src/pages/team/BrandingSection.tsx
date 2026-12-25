import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "convex/react";
import { Palette, Upload, Trash2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import {
  BRAND_BACKGROUNDS, brandContrast, buttonShade, isHexColor, LOGO_MAX_BYTES, LOGO_TYPES, readableOn, type BrandTheme,
} from "../../../../convex/lib/branding";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useBranding } from "../../hooks/useBranding";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { useToast } from "../../components/Toast";
import { Button } from "../../components/ui";
import { getFriendlyErrorMessage } from "../../utils/errors";

type ThemeChoice = "" | BrandTheme;

/** Ready colours to pick from; any other colour can still be typed or chosen with the picker. */
const BRAND_PRESETS = ["#2B6E57", "#4F7A28", "#C8442B", "#B7791F", "#2F5D8A", "#2A7F8E", "#6B5B95", "#8A3B5C"];

/** Settings, Branding: logo, brand colour and default theme for the whole organization. */
export default function BrandingSection({ embedded = false, onDirtyChange }: { embedded?: boolean; onDirtyChange?: (dirty: boolean) => void } = {}) {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const { addToast } = useToast();
  const undoable = useUndoableChange();
  const saved = useBranding();
  const makeUploadUrl = useMutation(api.branding.generateLogoUploadUrl);
  const save = useMutation(api.branding.setBranding);
  const fileRef = useRef<HTMLInputElement>(null);

  // What the admin has typed but not saved yet; anything not touched shows the saved value.
  const [draft, setDraft] = useState<{ color?: string; theme?: ThemeChoice }>({});
  const color = draft.color ?? saved?.brandColor ?? "";
  const theme: ThemeChoice = draft.theme ?? saved?.defaultTheme ?? "";
  const setColor = (c: string) => setDraft((d) => ({ ...d, color: c }));
  const setTheme = (th: ThemeChoice) => setDraft((d) => ({ ...d, theme: th }));
  const [busy, setBusy] = useState(false);

  const valid = color === "" || isHexColor(color);
  const dirty = (color || null) !== (saved?.brandColor ?? null) || (theme || null) !== (saved?.defaultTheme ?? null);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const saveLook = () =>
    run(async () => {
      if (!currentOrgId) return;
      const prev = { brandColor: saved?.brandColor ?? null, defaultTheme: saved?.defaultTheme ?? null };
      const nextValues = { brandColor: color ? color.toUpperCase() : null, defaultTheme: theme || null };
      await undoable({
        apply: () => save({ organizationId: currentOrgId, ...nextValues }),
        revert: () => save({ organizationId: currentOrgId, ...prev }),
        message: t("branding.saved"),
      });
      setDraft({});
    });

  const uploadLogo = (file: File) =>
    run(async () => {
      if (!currentOrgId) return;
      if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return void addToast(t("branding.logoBadType"), "error");
      if (file.size > LOGO_MAX_BYTES) return void addToast(t("branding.logoTooBig"), "error");
      // A renamed text file also calls itself an image; only the browser opening it proves it is one
      const picture = await createImageBitmap(file).catch(() => null);
      if (!picture) return void addToast(t("branding.logoBadType"), "error");
      picture.close();
      const url = await makeUploadUrl({ organizationId: currentOrgId });
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error(t("branding.uploadFailed"));
      const { storageId } = (await res.json()) as { storageId: never };
      const out = await save({ organizationId: currentOrgId, logoStorageId: storageId });
      addToast(out.ok ? t("branding.logoSaved") : out.error === "too_big" ? t("branding.logoTooBig") : t("branding.logoBadType"), out.ok ? "success" : "error");
    });

  const removeLogo = () =>
    run(async () => {
      if (!currentOrgId) return;
      await save({ organizationId: currentOrgId, logoStorageId: null });
      addToast(t("branding.logoRemoved"), "success");
    });

  return (
    <div className="space-y-5">
      {!embedded && <div className="card p-5">
        <div className="flex items-center gap-2">
          <Palette size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("branding.title")}</h2>
        </div>
        <p className="mt-2 text-xs text-[var(--text-secondary)] max-w-2xl">{t("branding.intro")}</p>
        {!isAdmin && <p className="mt-2 text-xs text-[var(--text-muted)]">{t("branding.adminOnly")}</p>}
      </div>}

      <div className="card p-5 space-y-3">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{t("branding.logo")}</h3>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-[var(--border)] bg-white">
            {saved?.logoUrl ? (
              <img src={saved.logoUrl} alt={t("branding.logoAlt")} className="max-h-full max-w-full object-contain p-1" />
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">{t("branding.noLogo")}</span>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-xs text-[var(--text-secondary)]">{t("branding.logoHint")}</p>
            <div className="flex gap-2">
              <input
                ref={fileRef}
                type="file"
                accept={LOGO_TYPES.join(",")}
                className="sr-only"
                aria-label={t("branding.uploadLogo")}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void uploadLogo(f);
                }}
              />
              <Button type="button" variant="secondary" size="sm" disabled={!isAdmin || busy} onClick={() => fileRef.current?.click()}>
                <Upload size={13} aria-hidden="true" /> {t("branding.uploadLogo")}
              </Button>
              {saved?.logoUrl && (
                <Button type="button" variant="ghost" size="sm" disabled={!isAdmin || busy} onClick={removeLogo}>
                  <Trash2 size={13} aria-hidden="true" /> {t("branding.removeLogo")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{t("branding.color")}</h3>
        <p className="text-xs text-[var(--text-secondary)] max-w-2xl">{t("branding.colorHint")}</p>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("branding.presets")}>
          {BRAND_PRESETS.map((hex) => (
            <button
              key={hex}
              type="button"
              disabled={!isAdmin}
              onClick={() => setColor(hex)}
              aria-label={hex}
              aria-pressed={color.toUpperCase() === hex}
              title={hex}
              className={`h-7 w-7 rounded-full border-2 ${color.toUpperCase() === hex ? "border-[var(--text-primary)]" : "border-transparent"}`}
              style={{ background: hex }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="color"
            value={isHexColor(color) ? color : "#C8442B"}
            onChange={(e) => setColor(e.target.value.toUpperCase())}
            disabled={!isAdmin}
            aria-label={t("branding.pickColor")}
            className="h-9 w-12 cursor-pointer rounded border border-[var(--border)] bg-transparent p-0.5"
          />
          <input
            type="text"
            value={color}
            onChange={(e) => setColor(e.target.value.trim())}
            placeholder="#C8442B"
            maxLength={7}
            disabled={!isAdmin}
            aria-label={t("branding.hexLabel")}
            aria-invalid={!valid}
            className="input w-28 font-mono text-xs"
          />
          {color && (
            <Button type="button" variant="ghost" size="sm" disabled={!isAdmin} onClick={() => setColor("")}>
              {t("branding.useDefaultColor")}
            </Button>
          )}
        </div>
        {!valid && <p className="text-xs text-[var(--status-danger-text)]">{t("branding.colorInvalid")}</p>}

        {isHexColor(color) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {(["light", "dark"] as const).map((th) => {
              const used = buttonShade(color, th);
              const ratio = brandContrast(used)[th];
              return (
                <div key={th} className="rounded-lg border border-[var(--border)] p-3" style={{ background: BRAND_BACKGROUNDS[th] }}>
                  <p className="text-[11px]" style={{ color: th === "light" ? "#3F3B30" : "#D6D0C2" }}>
                    {th === "light" ? t("branding.lightPage") : t("branding.darkPage")}
                  </p>
                  <span
                    className="mt-2 inline-block rounded-lg px-3 py-1.5 text-xs font-medium"
                    style={{ background: used, color: readableOn(used) }}
                  >
                    {t("branding.sampleButton")}
                  </span>
                  <p className="mt-2 text-[11px]" style={{ color: th === "light" ? "#3F3B30" : "#D6D0C2" }}>
                    {t("branding.contrast", { ratio: ratio.toFixed(1) })}
                    {used.toUpperCase() !== color.toUpperCase() && ` · ${t("branding.adjusted")}`}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card p-5 space-y-3">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{t("branding.theme")}</h3>
        <p className="text-xs text-[var(--text-secondary)]">{t("branding.themeHint")}</p>
        <select
          value={theme}
          onChange={(e) => setTheme(e.target.value as ThemeChoice)}
          disabled={!isAdmin}
          aria-label={t("branding.theme")}
          className="input text-xs w-64"
        >
          <option value="">{t("branding.themeDevice")}</option>
          <option value="light">{t("branding.themeLight")}</option>
          <option value="dark">{t("branding.themeDark")}</option>
        </select>
      </div>

      <div className="flex justify-end">
        <Button type="button" variant="primary" loading={busy} disabled={!isAdmin || !dirty || !valid} onClick={saveLook}>
          {t("branding.save")}
        </Button>
      </div>
    </div>
  );
}
