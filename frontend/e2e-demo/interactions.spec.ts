import { expect, test } from "@playwright/test";

async function open(page: import("@playwright/test").Page, route: string) {
  await page.goto(`/demo/index.html?path=${route}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

test.describe("desktop interactions", () => {
  // Playwright requires an object pattern here, even an empty one.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

  test("deleting an item can be undone", async ({ page }) => {
    await open(page, "/items");
    const rows = page.locator("tbody tr");
    const before = await rows.count();
    await page.getByRole("button", { name: /delete/i }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(rows).toHaveCount(before - 1);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows).toHaveCount(before);
  });

  test("keyboard shortcuts: / searches, n adds, ? lists", async ({ page }) => {
    await open(page, "/items");
    await page.keyboard.press("/");
    await expect(page.locator("[data-search-input]")).toBeFocused();
    await page.locator("[data-search-input]").blur();
    await page.keyboard.press("n");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("?");
    await expect(page.getByText("Search this page")).toBeVisible();
  });

  test("dialog traps focus and gives it back", async ({ page }) => {
    await open(page, "/items");
    const add = page.getByRole("button", { name: "Add item" });
    await add.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(add).toBeFocused();
  });

  test("settings has its own sections", async ({ page }) => {
    await open(page, "/settings");
    await page.getByRole("button", { name: "Categories" }).click();
    await expect(page.getByRole("button", { name: "Categories" })).toHaveAttribute("aria-current", "page");
  });

  test("dashboard widgets reorder with the keyboard", async ({ page }) => {
    await open(page, "/");
    await page.getByRole("button", { name: "Customize" }).click();
    const order = () => page.locator("[data-widget-id]").evaluateAll((n) => n.map((e) => (e as HTMLElement).dataset.widgetId));
    const first = (await order())[0];
    await page.getByRole("button", { name: /drag to reorder/i }).first().focus();
    await page.keyboard.press("ArrowDown");
    expect((await order())[1]).toBe(first);
  });

  test("a new workspace shows the get-started checklist", async ({ page }) => {
    await page.goto("/demo/index.html?empty=1&path=/");
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible();
  });
});

test("phone menu opens as a drawer with focus inside and closes on Escape", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page, "/items");
  const opener = page.getByRole("button", { name: /open navigation menu/i });
  await opener.tap();
  await expect(page.getByRole("button", { name: /close navigation menu/i })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});
