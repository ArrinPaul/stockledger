import { expect, test, type Page } from "@playwright/test";

const PAGES = [
  "/", "/warehouses", "/items", "/resources", "/allocations", "/lots", "/sales-orders",
  "/cycle-counts", "/work-orders", "/ai-insights", "/audit-log", "/reports", "/team",
  "/settings", "/custom-fields", "/privacy-policy", "/cookie-policy", "/data-processing-agreement", "/subprocessors",
];

async function open(page: Page, route: string, theme: "light" | "dark" = "light") {
  await page.addInitScript((t) => localStorage.setItem("stockwell-theme", t), theme);
  await page.goto(`/demo/index.html?path=${route}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

for (const route of PAGES) {
  for (const theme of ["light", "dark"] as const) {
    test(`${route} (${theme}): fits the screen and renders without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

      await open(page, route, theme);
      await page.waitForTimeout(500); // let charts and lazy chunks settle

      // No sideways scrolling: the most common sign of a broken layout.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, "page is wider than the screen").toBeLessThanOrEqual(1);

      // Every visible page lays out inside the main column.
      const main = await page.locator("main").boundingBox();
      expect(main).not.toBeNull();
      expect(main!.width).toBeGreaterThan(280);

      expect(errors, errors.join("\n")).toEqual([]);
    });
  }
}

test("phones show tables as labelled cards", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone layout only");
  await open(page, "/resources");
  const cell = page.locator("tbody td").nth(1);
  await expect(cell).toHaveCSS("display", "flex");
  const thead = await page.locator("thead").first().boundingBox();
  expect(thead?.width ?? 0).toBeLessThanOrEqual(1); // header row is visually hidden
});

test("desktop shows the full sidebar; phones hide it behind a menu", async ({ page, isMobile }) => {
  await open(page, "/items");
  const sidebar = page.getByRole("navigation", { name: /sidebar/i }).or(page.locator("aside").last());
  if (isMobile) {
    await expect(page.getByRole("button", { name: /open navigation menu/i })).toBeVisible();
  } else {
    await expect(sidebar).toBeVisible();
    const box = await sidebar.boundingBox();
    expect(box!.width).toBeGreaterThan(200);
  }
});
