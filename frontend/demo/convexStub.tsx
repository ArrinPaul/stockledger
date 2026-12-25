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
const state = { onboarded: !new URLSearchParams(window.location.search).has("onboarding"), // ?policies=1 shows the pop-up that asks a new person to accept the policies.
  accepted: !new URLSearchParams(window.location.search).has("policies"),
  modules: undefined as string[] | undefined, version: 0 };
type DemoAnnouncement = { _id: string; title: string; body: string; severity: "info" | "important"; audience: "ALL" | "MANAGERS"; createdAt: number; expiresAt: number | null; read: boolean };
// ?announce=0 starts with none posted
const announcements: DemoAnnouncement[] = new URLSearchParams(window.location.search).get("announce") === "0" ? [] : [
  { _id: "an1", title: "Stocktake on Friday", body: "Bay B closes at noon so the count can finish before the evening dispatch.", severity: "important", audience: "ALL", createdAt: Date.now() - 3_600_000, expiresAt: null, read: false },
];
const listeners = new Set<() => void>();
const bump = () => { state.version++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useQuery(ref: unknown, args?: unknown): unknown {
  useSyncExternalStore(subscribe, () => state.version);
  if (args === "skip") return undefined;
  const name = getFunctionName(ref as never);
  if (name === "announcements:listForMe") return announcements;
  if (name === "announcements:listAll") return announcements.map((a) => ({ ...a, expired: false }));
  if (name === "templates:getTemplateState") return null; // no template applied yet
  if (name === "branding:getBranding") return { brandColor: BRAND ? `#${BRAND.replace("#", "")}` : null, defaultTheme: null, logoUrl: null };
  if (name in byFunction) {
    let value = byFunction[name];
    if (name === "auth:getCurrentUser" && !state.accepted) value = { ...(value as object), policiesAcceptedVersion: undefined };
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
  return async (args?: { modules?: string[]; id?: string; lineId?: string; countedQuantity?: number; title?: string; body?: string; severity?: "info" | "important"; audience?: "ALL" | "MANAGERS" }) => {
    const name = ref ? getFunctionName(ref as never) : "";
    if (name === "auth:acceptPolicies") { state.accepted = true; bump(); }
    if (name === "onboarding:completeOnboarding") { state.onboarded = true; bump(); }
    if (name === "purchaseOrders:createReorderDrafts") return { created: 2, remaining: 0, bySupplier: [{ supplierId: "s1", supplierName: "Kaveri Industrial", count: 1 }, { supplierId: null, supplierName: null, count: 1 }] };
    if (name === "cycleCounts:saveCountLine" || name === "cycleCounts:submitCycleCount") {
      const list = byFunction["cycleCounts:listCycleCounts"] as { _id: string; status: string }[];
      const lines = byFunction["cycleCounts:listCountLines"] as { _id: string; countedQuantity?: number }[];
      const a = args as { id?: string; lineId?: string; countedQuantity?: number };
      const cc = list.find((c) => c._id === a.id);
      if (name.endsWith("saveCountLine")) { const l = lines.find((x) => x._id === a.lineId); if (l) l.countedQuantity = a.countedQuantity; }
      if (cc && name.endsWith("submitCycleCount")) cc.status = "SUBMITTED";
      bump();
    }
    if (name === "announcements:create" && args?.title) {
      announcements.unshift({ _id: `an${Date.now()}`, title: args.title, body: args.body ?? "", severity: args.severity ?? "info", audience: args.audience ?? "ALL", createdAt: Date.now(), expiresAt: null, read: false });
      bump();
    }
    if (name === "announcements:markRead") { for (const a of announcements) if (!args?.id || a._id === args.id) a.read = true; bump(); }
    if (name === "announcements:remove") { const i = announcements.findIndex((a) => a._id === args?.id); if (i >= 0) announcements.splice(i, 1); bump(); }
    if (name === "modules:setEnabledModules" && args?.modules) { state.modules = args.modules; bump(); }
    return null;
  };
}
export function useAction() { return async () => null; }
export function useConvex() { return { query: async () => ({ rows: [], nextCursor: null, tables: [] }) }; }
export function useConvexAuth() { return { isLoading: false, isAuthenticated: true }; }
export function ConvexProviderWithAuth({ children }: { children: ReactNode }) { return <>{children}</>; }
export class ConvexReactClient {}
