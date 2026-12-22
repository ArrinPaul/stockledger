import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("the weekly summary option only works once alert emails are on", async ({ page }) => {
  await page.goto("/demo/index.html?path=/settings");
  await page.getByRole("button", { name: "Alert rules", exact: true }).click();
  const digest = page.getByLabel("Also send a weekly summary every Monday");
  await expect(digest).toBeDisabled();
  await page.getByLabel("Send an email for each new alert").check();
  await expect(digest).toBeEnabled();
});
