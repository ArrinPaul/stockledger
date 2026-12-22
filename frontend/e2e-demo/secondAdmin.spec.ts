import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("the last setup step asks for a second admin and lets you promote a member", async ({ page }) => {
  await page.goto("/demo/index.html?path=/&onboarding=1");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Add a second admin" })).toBeVisible();
  await expect(page.getByText("You are the only admin.")).toBeVisible();
  const promote = page.getByRole("button", { name: "Make Ravi Nair an admin" });
  await expect(promote).toBeVisible();
  await promote.click();
  await expect(page.getByRole("button", { name: "Open my dashboard" })).toBeVisible();
});
