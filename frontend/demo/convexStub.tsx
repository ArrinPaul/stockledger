// Stand-in for "convex/react" in demo mode: queries return fixtures, mutations do nothing.
import { useSyncExternalStore, type ReactNode } from "react";
import { getFunctionName } from "convex/server";
import { byFunction } from "./fixtures";

const EMPTY = new URLSearchParams(window.location.search).has("empty");
// ?modules=lots,webhooks shows an organization where only those optional modules are switched on (?modules= for none).
// ?brand=C8442B shows an organization with that brand colour.
const BRAND = new URLSearchParams(window.location.search).get("brand");
const MODULES = new URLSearchParams(window.location.search).get("modules");

// ?onboarding=1 shows a brand-new workspace that has not finished first-run setup. Finishing it (and module
// switches made on the way) are kept in this small store so the screens react like the real app.
const state = { onboarded: !new URLSearchParams(window.location.search).has("onboarding"), modules: undefined as string[] | undefined, version: 0 };
const listeners = new Set<() => void>();
const bump = () => { state.version++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useQuery(ref: unknown, args?: unknown): unknown {
  useSyncExternalStore(subscribe, () => state.version);
  if (args === "skip") return undefined;
  const name = getFunctionName(ref as never);
  if (name === "templates:getTemplateState") return null; // no template applied yet
  if (name === "branding:getBranding") return { brandColor: BRAND ? `#${BRAND.replace("#", "")}` : null, defaultTheme: null, logoUrl: null };
  if (name in byFunction) {
    let value = byFunction[name];
    if (name === "organizations:listOrganizations" && Array.isArray(value)) {
      const modules = state.modules ?? (MODULES !== null ? MODULES.split(",").filter(Boolean) : undefined);
      value = value.map((o) => ({ ...(o as object), ...(modules ? { enabledModules: modules } : {}), onboardingStatus: state.onboarded ? "DONE" : "PENDING" }));
    }
    // ?empty=1 shows a brand-new workspace: every list is empty, accounts and the organization stay.
    if (EMPTY && Array.isArray(value) && name !== "organizations:listOrganizations" && name !== "users:listUsers") return [];
    return value;
  }
  return [];
}
export function useMutation(ref?: unknown) {
  return async (args?: { modules?: string[] }) => {
    const name = ref ? getFunctionName(ref as never) : "";
    if (name === "onboarding:completeOnboarding") { state.onboarded = true; bump(); }
    if (name === "modules:setEnabledModules" && args?.modules) { state.modules = args.modules; bump(); }
    return null;
  };
}
export function useAction() { return async () => null; }
export function useConvex() { return { query: async () => ({ rows: [], nextCursor: null, tables: [] }) }; }
export function useConvexAuth() { return { isLoading: false, isAuthenticated: true }; }
export function ConvexProviderWithAuth({ children }: { children: ReactNode }) { return <>{children}</>; }
export class ConvexReactClient {}
