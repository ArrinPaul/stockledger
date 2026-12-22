import { expect, test } from "@playwright/test";

test("a new person must tick the box for all policies before setup opens", async ({ page }) => {
  await page.goto("/demo/index.html?path=/&onboarding=1&policies=1");
  const gate = page.getByRole("dialog", { name: "Before you start" });
  await expect(gate).toBeVisible();
  const accept = gate.getByRole("button", { name: "Accept and continue" });
  await expect(accept).toBeDisabled();
  await expect(gate.getByRole("link")).toHaveCount(7);

  // It cannot be waved away.
  await page.keyboard.press("Escape");
  await expect(gate).toBeVisible();

  // A policy opens on top, and closing it keeps the tick.
  await gate.getByRole("checkbox").check();
  await gate.getByRole("link", { name: /Privacy Policy/ }).click();
  const policy = page.getByRole("dialog", { name: "Privacy Policy" });
  await expect(policy).toBeVisible();
  await page.keyboard.press("Tab");
  expect(await policy.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(policy).toBeHidden();
  await expect(gate.getByRole("checkbox")).toBeChecked();

  await accept.click();
  await expect(gate).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("someone who already accepted is not asked again", async ({ page }) => {
  await page.goto("/demo/index.html?path=/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
