import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("an admin posts an announcement, everyone sees it on the dashboard, and dismissing hides it", async ({ page }) => {
  await page.goto("/demo/index.html?path=/");
  const banner = page.getByRole("alert").filter({ hasText: "Stocktake on Friday" });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Dismiss announcement" }).click();
  await expect(banner).toHaveCount(0);

  await page.goto("/demo/index.html?path=/settings&announce=0");
  await page.getByRole("button", { name: "Announcements", exact: true }).click();
  await expect(page.getByText("Nothing posted yet")).toBeVisible();
  await page.getByLabel("Title").fill("New dock hours");
  await page.getByLabel("Message").fill("Receiving runs 7 to 3 from Monday.");
  await page.getByRole("button", { name: "Post announcement" }).click();
  await expect(page.getByRole("list", { name: "Posted announcements" }).getByText("New dock hours")).toBeVisible();
  await page.getByRole("button", { name: "Delete New dock hours" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Nothing posted yet")).toBeVisible();
});

test("the bell counts an unread announcement, shows it, and clears when it is read", async ({ page }) => {
  await page.goto("/demo/index.html?path=/items");
  const bell = page.getByRole("button", { name: /Notifications, \d+ unread/ });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByText("Stocktake on Friday")).toBeVisible();
  await page.getByRole("button", { name: "Mark as read" }).first().click();
  await expect(page.getByRole("button", { name: /Notifications, \d+ unread/ })).toHaveCount(0);
});
