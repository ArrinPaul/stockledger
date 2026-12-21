import { expect, test } from "@playwright/test";

async function open(page: import("@playwright/test").Page, route: string) {
  await page.goto(`/demo/index.html?path=${route}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

test.describe("desktop interactions", () => {
  // Playwright requires an object pattern here, even an empty one.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

  test("dashboard builder: drag reorders, undo restores, Quick setup can be added", async ({ page }) => {
    await open(page, "/");
    await page.getByRole("button", { name: "Customize" }).click();
    const order = () => page.$$eval("[data-widget-id]", (els) => els.map((e) => e.getAttribute("data-widget-id")));
    const before = await order();

    const grips = page.locator('[aria-label^="Drag to reorder"]');
    await grips.nth(1).scrollIntoViewIfNeeded();
    const from = (await grips.nth(1).boundingBox())!;
    const to = (await grips.nth(2).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y + 60, { steps: 15 });
    await page.mouse.up();
    expect(await order()).not.toEqual(before);

    await page.keyboard.press("Control+z");
    expect(await order()).toEqual(before);

    await page.getByRole("button", { name: "Add widget" }).click();
    await page.locator('button[aria-label="Add Quick setup"]').click();
    await expect(page.getByText("Shape the workspace to fit how you work")).toBeVisible();
  });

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

test.describe("onboarding", () => {
  test("a new workspace sees setup first, never the dashboard, until it is finished", async ({ page }) => {
    await page.goto("/demo/index.html?path=/&onboarding=1");
    await expect(page.getByRole("heading", { level: 1, name: "Name your workspace" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Dashboard" })).toHaveCount(0);

    // Typing the address of another page does not get around it
    await page.goto("/demo/index.html?path=/items&onboarding=1");
    await expect(page.getByRole("heading", { level: 1, name: "Name your workspace" })).toBeVisible();

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Pick a starting template" })).toBeVisible();
    await expect(page.getByText("Cold chain and perishables")).toBeVisible();
    await page.getByRole("button", { name: "Skip for now" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Choose what to use" })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Make it yours" })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "You are ready" })).toBeVisible();
    await page.getByRole("button", { name: "Open my dashboard" }).click();
    // The page that was asked for first opens now (the address was /items)
    await expect(page.getByRole("heading", { level: 1, name: "Inventory items" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "You are ready" })).toHaveCount(0);
  });
});

test.describe("sidebar groups", () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

  test("a group folds away and stays folded, but the group of the open page never hides", async ({ page }) => {
    await page.goto("/demo/index.html?path=/items");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link", { name: "Audit log" })).toBeVisible();
    await nav.getByRole("button", { name: "Intelligence" }).click();
    await expect(nav.getByRole("link", { name: "Audit log" })).toBeHidden();

    await page.reload();
    await expect(nav.getByRole("link", { name: "Audit log" })).toBeHidden(); // remembered

    await page.goto("/demo/index.html?path=/audit-log"); // the open page's group opens itself
    await expect(nav.getByRole("link", { name: "Audit log" })).toBeVisible();
  });
});

test("onboarding: an unsaved brand colour blocks Continue instead of being lost", async ({ page }) => {
  await page.goto("/demo/index.html?path=/&onboarding=1");
  for (const next of ["Continue", "Skip for now", "Continue"]) await page.getByRole("button", { name: next }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Make it yours" })).toBeVisible();
  await page.getByPlaceholder("#C8442B").fill("#2B6E57");
  await expect(page.getByRole("status").filter({ hasText: "not saved yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You are ready" })).toBeVisible();
});
