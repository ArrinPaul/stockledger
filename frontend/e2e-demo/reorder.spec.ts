import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("one button drafts an order for every low item and says how many", async ({ page }) => {
  await page.goto("/demo/index.html?path=/resources");
  await page.getByRole("button", { name: /Actions|More/ }).first().click().catch(() => {});
  await page.getByRole("menuitem", { name: "Purchase orders" }).click().catch(async () => { await page.getByText("Purchase orders", { exact: true }).first().click(); });
  const draft = page.getByRole("button", { name: "Draft orders for all 2 low items" });
  await expect(draft).toBeVisible();
  await draft.click();
  await expect(page.getByText("Drafted 2 orders (2 supplier groups). Review them below.")).toBeVisible();
});
