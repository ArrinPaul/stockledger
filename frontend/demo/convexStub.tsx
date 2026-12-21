// Stand-in for "convex/react" in demo mode: queries return fixtures, mutations do nothing.
import type { ReactNode } from "react";
import { getFunctionName } from "convex/server";
import { byFunction } from "./fixtures";

const EMPTY = new URLSearchParams(window.location.search).has("empty");
// ?modules=lots,webhooks shows an organization where only those optional modules are switched on (?modules= for none).
// ?brand=C8442B shows an organization with that brand colour.
const BRAND = new URLSearchParams(window.location.search).get("brand");
const MODULES = new URLSearchParams(window.location.search).get("modules");

export function useQuery(ref: unknown, args?: unknown): unknown {
  if (args === "skip") return undefined;
  const name = getFunctionName(ref as never);
  if (name === "templates:getTemplateState") return null; // no template applied yet
  if (name === "branding:getBranding") return { brandColor: BRAND ? `#${BRAND.replace("#", "")}` : null, defaultTheme: null, logoUrl: null };
  if (name in byFunction) {
    let value = byFunction[name];
    if (MODULES !== null && name === "organizations:listOrganizations" && Array.isArray(value)) {
      value = value.map((o) => ({ ...(o as object), enabledModules: MODULES.split(",").filter(Boolean) }));
    }
    // ?empty=1 shows a brand-new workspace: every list is empty, accounts and the organization stay.
    if (EMPTY && Array.isArray(value) && name !== "organizations:listOrganizations" && name !== "users:listUsers") return [];
    return value;
  }
  return [];
}
export function useMutation() { return async () => null; }
export function useAction() { return async () => null; }
export function useConvex() { return { query: async () => ({ rows: [], nextCursor: null, tables: [] }) }; }
export function useConvexAuth() { return { isLoading: false, isAuthenticated: true }; }
export function ConvexProviderWithAuth({ children }: { children: ReactNode }) { return <>{children}</>; }
export class ConvexReactClient {}
