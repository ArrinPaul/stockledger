import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import type { ModuleId } from "../../../convex/lib/modules";
import { useModules } from "../hooks/useModules";

/** Sends people home when they open a page of a module their organization has switched off (old bookmarks, typed links). */
export default function ModuleRoute({ module, children }: { module: ModuleId; children: ReactNode }) {
  const { isEnabled } = useModules();
  return isEnabled(module) ? <>{children}</> : <Navigate to="/" replace />;
}
