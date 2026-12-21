/** Days a new workspace waits for its admin to finish first-run setup before the app opens for everyone. */
export const ONBOARDING_GRACE_DAYS = 3;
const DAY = 86_400_000;

interface GateOrg { onboardingStatus?: "PENDING" | "DONE"; _creationTime?: number }

/** When the app opens for members even if setup is unfinished, or null if this workspace is not waiting (or its age is unknown). */
export function onboardingOpensAt(org: GateOrg | undefined): number | null {
  if (!org || org.onboardingStatus !== "PENDING" || typeof org._creationTime !== "number") return null;
  return org._creationTime + ONBOARDING_GRACE_DAYS * DAY;
}

/** True while the first-run setup should still hold the app back. */
export function isOnboardingBlocking(org: GateOrg | undefined, now: number): boolean {
  if (org?.onboardingStatus !== "PENDING") return false;
  const opens = onboardingOpensAt(org);
  return opens === null || now < opens;
}
