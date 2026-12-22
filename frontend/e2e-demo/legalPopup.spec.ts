import { expect, test } from "@playwright/test";

test("a policy opens over the sign-up form and closing it keeps what was typed", async ({ page }) => {
  await page.goto("/demo/index.html?path=/sign-up&signedout=1");
  await page.getByLabel("Full name").fill("Nina Field");
  await page.getByText("I agree to the").getByRole("link", { name: "Terms of Service" }).click();
  const dialog = page.getByRole("dialog", { name: "Terms of Service" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/terms-of-service$/);
  await expect(page.locator("label", { hasText: "I agree" }).locator("input")).not.toBeChecked(); // reading the terms is not agreeing to them

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByLabel("Full name")).toHaveValue("Nina Field");
});

test("a policy address opened directly shows it over the landing page", async ({ page }) => {
  await page.goto("/demo/index.html?path=/privacy-policy&signedout=1");
  const dialog = page.getByRole("dialog", { name: "Privacy Policy" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /close/i }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/home$/);
});
