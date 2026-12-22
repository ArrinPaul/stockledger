// Low-level auth client: talks to the Convex auth actions (convex/authApi.ts) and
// owns the token storage. Components use it through AuthProvider / useAuth.
//
// Storage: the refresh token and a copy of the current access token live in
// localStorage so all tabs share one session. (A browser-only app cannot use
// httpOnly cookies without a separate server; the refresh token is single-use and
// rotated, and replaying a used one revokes every session. Keep the CSP strict.)

import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import i18n from "../i18n";

const REFRESH_KEY = "sl_refresh_token";
const ACCESS_KEY = "sl_access_token";
const ACCESS_EXP_KEY = "sl_access_exp";
const CHANGE_EVENT = "sl-auth-change";
const EXPIRY_SKEW_MS = 60_000;

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string;
const http = new ConvexHttpClient(CONVEX_URL);

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode); the session just won't persist */
  }
}

function notify() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function hasSession(): boolean {
  return !!read(REFRESH_KEY);
}

function store(pair: TokenPair) {
  write(REFRESH_KEY, pair.refreshToken);
  write(ACCESS_KEY, pair.accessToken);
  write(ACCESS_EXP_KEY, String(Date.now() + pair.expiresIn * 1000));
  notify();
}

export function clearSession() {
  write(REFRESH_KEY, null);
  write(ACCESS_KEY, null);
  write(ACCESS_EXP_KEY, null);
  notify();
}

export function subscribeSession(callback: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === REFRESH_KEY) callback();
  };
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

function cachedAccessToken(): string | null {
  const token = read(ACCESS_KEY);
  const exp = Number(read(ACCESS_EXP_KEY));
  if (token && Number.isFinite(exp) && exp - Date.now() > EXPIRY_SKEW_MS) return token;
  return null;
}

export function errorMessage(err: unknown): string {
  const data = (err as { data?: unknown })?.data;
  if (typeof data === "string") return data.replace(/^[A-Z_]+:\s*/, "");
  return i18n.t("auth.generic");
}

export function errorCode(err: unknown): string | null {
  const data = (err as { data?: unknown })?.data;
  if (typeof data === "string") return data.match(/^([A-Z_]+):/)?.[1] ?? null;
  return null;
}

let inflight: Promise<string | null> | null = null;

async function refreshWithLock(): Promise<string | null> {
  const run = async (): Promise<string | null> => {
    // Another tab may have refreshed while we waited for the lock.
    const fresh = cachedAccessToken();
    if (fresh) return fresh;
    const refreshToken = read(REFRESH_KEY);
    if (!refreshToken) return null;
    try {
      const pair = await http.action(api.authApi.refresh, { refreshToken, userAgent: navigator.userAgent });
      store(pair);
      return pair.accessToken;
    } catch (err) {
      if (errorCode(err) === "SESSION_EXPIRED") clearSession();
      return null; // network errors keep the session; the next call retries
    }
  };
  // Refresh tokens are single-use, so two tabs must never refresh at the same time.
  if (typeof navigator !== "undefined" && "locks" in navigator) {
    return await navigator.locks.request("sl-auth-refresh", run);
  }
  return await run();
}

/** Used by ConvexProviderWithAuth. Returns null when signed out. */
export async function fetchAccessToken(forceRefresh: boolean): Promise<string | null> {
  if (!hasSession()) return null;
  if (!forceRefresh) {
    const cached = cachedAccessToken();
    if (cached) return cached;
  } else {
    write(ACCESS_EXP_KEY, "0");
  }
  inflight ??= refreshWithLock().finally(() => {
    inflight = null;
  });
  return await inflight;
}

export async function signIn(email: string, password: string) {
  const pair = await http.action(api.authApi.signIn, { email, password, userAgent: navigator.userAgent });
  store(pair);
}

export async function signUp(name: string, email: string, password: string, acceptedTerms: string) {
  return await http.action(api.authApi.signUp, { name, email, password, acceptedTerms });
}

export async function verifyEmail(token: string) {
  return await http.action(api.authApi.verifyEmail, { token });
}

export async function resendVerification(email: string) {
  return await http.action(api.authApi.resendVerification, { email });
}

export async function requestPasswordReset(email: string) {
  return await http.action(api.authApi.requestPasswordReset, { email });
}

export async function resetPassword(token: string, newPassword: string) {
  return await http.action(api.authApi.resetPassword, { token, newPassword });
}

export async function signOut() {
  const refreshToken = read(REFRESH_KEY);
  clearSession();
  if (refreshToken) {
    try {
      await http.action(api.authApi.signOut, { refreshToken });
    } catch {
      /* already signed out locally; the server session expires on its own */
    }
  }
}

export async function changePassword(currentPassword: string, newPassword: string) {
  const token = await fetchAccessToken(false);
  if (!token) throw new Error("Not signed in");
  const authed = new ConvexHttpClient(CONVEX_URL);
  authed.setAuth(token);
  await authed.action(api.authApi.changePassword, { currentPassword, newPassword });
  await signOut(); // every session was revoked server-side
}

/** Runs a signed-in action with a fresh access token. */
async function authedAction<A extends FunctionReference<"action", "public">>(
  ref: A,
  args: FunctionArgs<A>
): Promise<FunctionReturnType<A>> {
  const token = await fetchAccessToken(false);
  if (!token) throw new Error("Not signed in");
  const authed = new ConvexHttpClient(CONVEX_URL);
  authed.setAuth(token);
  return await authed.action(ref, args);
}

export interface AccountSession {
  id: string;
  userAgent: string | null;
  lastActiveAt: number;
  current: boolean;
}

export async function listSessions(): Promise<AccountSession[]> {
  const sessions = await authedAction(api.authApi.listSessions, { refreshToken: read(REFRESH_KEY) ?? undefined });
  return sessions as AccountSession[];
}

export async function revokeSession(sessionId: string) {
  await authedAction(api.authApi.revokeSessionById, { sessionId: sessionId as Id<"authSessions"> });
}

export async function signOutEverywhere() {
  await authedAction(api.authApi.signOutEverywhere, {});
  clearSession();
}

export async function requestEmailChange(newEmail: string, password: string) {
  await authedAction(api.authApi.requestEmailChange, { newEmail, password });
}

export async function confirmEmailChange(token: string) {
  await http.action(api.authApi.confirmEmailChange, { token });
  clearSession(); // the server revoked every session
}

// --- Team invitations -------------------------------------------------------

const PENDING_INVITE_KEY = "sl_pending_invite";

/** The invite token to resume after the user signs in or signs up, if any. */
export function getPendingInvite(): string | null {
  return read(PENDING_INVITE_KEY);
}

export function setPendingInvite(token: string | null) {
  write(PENDING_INVITE_KEY, token);
}

export interface InvitePreview {
  email: string;
  role: "ADMIN" | "MANAGER" | "OPERATOR";
  organizationName: string;
}

export async function previewInvite(token: string): Promise<InvitePreview> {
  return (await http.action(api.invites.previewInvite, { token })) as InvitePreview;
}

export async function acceptInvite(token: string) {
  await authedAction(api.invites.acceptInvite, { token });
  setPendingInvite(null);
}
