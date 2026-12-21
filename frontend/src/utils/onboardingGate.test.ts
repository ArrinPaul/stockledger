import { describe, expect, it } from "vitest";
import { isOnboardingBlocking, onboardingOpensAt, ONBOARDING_GRACE_DAYS } from "./onboardingGate";

const DAY = 86_400_000;
describe("onboarding gate", () => {
  it("never blocks a finished or older workspace", () => {
    expect(isOnboardingBlocking({ onboardingStatus: "DONE", _creationTime: 0 }, 99 * DAY)).toBe(false);
    expect(isOnboardingBlocking({}, 0)).toBe(false);
    expect(isOnboardingBlocking(undefined, 0)).toBe(false);
  });
  it("blocks a pending workspace until the grace period ends, then opens", () => {
    const org = { onboardingStatus: "PENDING" as const, _creationTime: 1000 };
    expect(isOnboardingBlocking(org, 1000 + DAY)).toBe(true);
    expect(isOnboardingBlocking(org, 1000 + ONBOARDING_GRACE_DAYS * DAY - 1)).toBe(true);
    expect(isOnboardingBlocking(org, 1000 + ONBOARDING_GRACE_DAYS * DAY)).toBe(false);
    expect(onboardingOpensAt(org)).toBe(1000 + ONBOARDING_GRACE_DAYS * DAY);
  });
  it("keeps blocking when the age is unknown", () => {
    expect(isOnboardingBlocking({ onboardingStatus: "PENDING" }, 5 * DAY)).toBe(true);
    expect(onboardingOpensAt({ onboardingStatus: "PENDING" })).toBeNull();
  });
});
