import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("an item page lists what happened to it, newest first", async ({ page }) => {
  await page.goto("/demo/index.html?path=/items/i0");
  const feed = page.getByRole("list", { name: "Activity" });
  await expect(feed).toBeVisible();
  const rows = feed.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Update item");
  await expect(rows.last()).toContainText("Create item");
});
