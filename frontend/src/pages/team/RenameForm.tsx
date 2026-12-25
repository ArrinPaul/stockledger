import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../components/Toast";
import { Button } from "../../components/ui";
import { getFriendlyErrorMessage } from "../../utils/errors";

/** One list row turned into a name box. */
export default function RenameForm({ name, maxLength, onSave, onDone }: { name: string; maxLength: number; onSave: (name: string) => Promise<unknown>; onDone: () => void }) {
  const { t } = useTranslation();
  const { addToast } = useToast();
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="px-5 py-2.5 flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (value.trim() === name) return onDone();
        setSaving(true);
        try {
          await onSave(value.trim());
          onDone();
        } catch (err) {
          addToast(getFriendlyErrorMessage(err), "error");
          setSaving(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onDone();
      }}
    >
      <input autoFocus required maxLength={maxLength} value={value} onChange={(e) => setValue(e.target.value)} className="input text-xs flex-1 min-w-40" aria-label={`${t("team.rename")}: ${name}`} />
      <Button type="submit" variant="secondary" size="sm" loading={saving}>
        {t("team.rename")}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onDone}>
        {t("common.cancel")}
      </Button>
    </form>
  );
}
