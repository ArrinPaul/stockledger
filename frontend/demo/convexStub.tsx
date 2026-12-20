// Stand-in for "convex/react" in demo mode: queries return fixtures, mutations do nothing.
import type { ReactNode } from "react";
import { getFunctionName } from "convex/server";
import { byFunction } from "./fixtures";

const EMPTY = new URLSearchParams(window.location.search).has("empty");

export function useQuery(ref: unknown, args?: unknown): unknown {
  if (args === "skip") return undefined;
  const name = getFunctionName(ref as never);
  if (name in byFunction) {
    const value = byFunction[name];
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
