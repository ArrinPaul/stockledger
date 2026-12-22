import type { Page } from "@playwright/test";

export const E2E_EMAIL = process.env.E2E_TEST_EMAIL;
export const E2E_PASSWORD = process.env.E2E_TEST_PASSWORD;
export const HAS_E2E_ACCOUNT = !!E2E_EMAIL && !!E2E_PASSWORD;

/**
 * Signs in through the real sign-in form. Needs a verified account on the
 * deployment the app points at (E2E_TEST_EMAIL / E2E_TEST_PASSWORD).
 * Returns false when no test account is configured.
 */
export async function signInWithForm(page: Page): Promise<boolean> {
  if (!E2E_EMAIL || !E2E_PASSWORD) return false;
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_EMAIL);
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("/", { timeout: 20000 });
  // An account that has not accepted the current policies is asked to first.
  const gate = page.getByRole("dialog", { name: "Before you start" });
  if (await gate.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await gate.getByRole("checkbox").check();
    await gate.getByRole("button", { name: "Accept and continue" }).click();
    await gate.waitFor({ state: "hidden" });
  }
  return true;
}
