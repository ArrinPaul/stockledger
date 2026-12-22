import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("the expiry page shows lots soonest first and says which to use first", async ({ page }) => {
  await page.goto("/demo/index.html?path=/expiry");
  await expect(page.getByRole("heading", { name: "Expiry and first out" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Lots by how soon they expire" }).getByRole("listitem")).toHaveCount(4);
  await expect(page.getByText("2 active lots have no expiry date and are not listed.")).toBeVisible();
  const rows = page.getByRole("row");
  await expect(rows.nth(1)).toContainText("Remove from stock");
  await expect(rows.nth(2)).toContainText("Use first");
  await expect(page.getByRole("link", { name: "Expiry", exact: true })).toBeVisible();
});
