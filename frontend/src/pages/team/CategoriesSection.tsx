import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Pencil, SlidersHorizontal, Trash2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";
import ConfirmDialog from "../../components/ConfirmDialog";
import RenameForm from "./RenameForm";

export default function CategoriesSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const categories = useQuery(
    api.itemCategories.listCategories,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const createCategory = useMutation(api.itemCategories.createCategory);
  const deleteCategory = useMutation(api.itemCategories.deleteCategory);
  const updateCategory = useMutation(api.itemCategories.updateCategory);
  const { addToast } = useToast();
  const [editing, setEditing] = useState<Id<"itemCategories">>();
  const [removing, setRemoving] = useState<{ _id: Id<"itemCategories">; name: string }>();
  const [catName, setCatName] = useState("");
  const [catParentId, setCatParentId] = useState("");
  const [creatingCat, setCreatingCat] = useState(false);

  return (
    <div className="space-y-5">
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              size={14}
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.itemCategories")}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {t("team.categoryCount", { count: categories?.length ?? 0 })}
          </span>
        </div>
        {isAdmin && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!currentOrgId || !catName.trim()) return;
              setCreatingCat(true);
              try {
                await createCategory({
                  organizationId: currentOrgId,
                  name: catName.trim(),
                  parentId: catParentId
                    ? (catParentId as Id<"itemCategories">)
                    : undefined,
                });
                setCatName("");
                setCatParentId("");
                addToast(t("team.categoryCreated"), "success");
              } catch (err) {
                addToast(getFriendlyErrorMessage(err), "error");
              } finally {
                setCreatingCat(false);
              }
            }}
            className="p-4 border-b border-[var(--border)] flex flex-wrap items-end gap-2.5"
          >
            <input
              type="text"
              required
              value={catName}
              maxLength={80}
              onChange={(e) => setCatName(e.target.value)}
              placeholder={t("team.categoryNameEGElectronics")}
              className="input text-xs w-48"
              aria-label={t("team.categoryName")}
            />
            <select
              value={catParentId}
              onChange={(e) => setCatParentId(e.target.value)}
              className="input text-xs w-44"
              aria-label={t("team.parentCategory")}
            >
              <option value="">{t("team.topLevelCategory")}</option>
              {(categories ?? []).map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary" loading={creatingCat}>
              {t("team.addCategory")}
            </Button>
          </form>
        )}
        {categories && categories.length > 0 && (
          <div className="divide-y divide-[var(--border)]">
            {categories.map((c) => {
              if (editing === c._id) {
                return (
                  <RenameForm
                    key={c._id}
                    name={c.name}
                    maxLength={80}
                    onSave={(name) => updateCategory({ id: c._id, name })}
                    onDone={() => setEditing(undefined)}
                  />
                );
              }
              const parentName = c.parentId
                ? categories.find((p) => p._id === c.parentId)?.name
                : undefined;
              return (
                <div
                  key={c._id}
                  className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      {c.name}
                    </span>
                    {parentName && (
                      <span className="text-[var(--text-muted)]">
                        {t("team.underParent", { name: parentName })}
                      </span>
                    )}
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditing(c._id)}
                        aria-label={`${t("team.rename")}: ${c.name}`}
                        className="text-[var(--text-secondary)] hover:underline flex items-center gap-1"
                      >
                        <Pencil size={12} aria-hidden="true" /> {t("team.rename")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving(c)}
                        aria-label={`${t("warehouses.remove")}: ${c.name}`}
                        className="text-[var(--status-danger-text)] hover:underline flex items-center gap-1"
                      >
                        <Trash2 size={12} aria-hidden="true" /> {t("warehouses.remove")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={removing !== undefined}
        title={t("team.removeNamed", { name: removing?.name ?? "" })}
        message={t("team.removeCategoryBody")}
        confirmLabel={t("warehouses.remove")}
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          if (!removing) return;
          setRemoving(undefined);
          deleteCategory({ id: removing._id })
            .then(() => addToast(t("team.categoryRemoved"), "info"))
            .catch((err) => addToast(getFriendlyErrorMessage(err), "error"));
        }}
      />
    </div>
  );
}
