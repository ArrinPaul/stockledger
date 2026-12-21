import { expect, test } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "desktop only"));

test("a widget can be given a colour and the choice shows in edit mode", async ({ page }) => {
  await page.goto("/demo/index.html?path=/");
  await page.getByRole("button", { name: "Customize" }).click();
  const first = page.locator("[data-widget-id]").first();
  await first.getByRole("button", { name: "Widget colour" }).click();
  await first.getByRole("button", { name: "Blue" }).click();
  await expect(first).toHaveAttribute("style", /--chart-1: #2F5D8A/i);
  await first.getByRole("button", { name: "Default" }).click();
  await expect(first).not.toHaveAttribute("style", /--chart-1/);
});

test("brand colour presets fill the colour box, and templates offer their own colour", async ({ page }) => {
  await page.goto("/demo/index.html?path=/settings");
  await page.getByRole("button", { name: "Branding", exact: true }).click();
  await page.getByRole("button", { name: "#2F5D8A" }).click();
  await expect(page.getByLabel("Colour as text, for example #C8442B", { exact: false }).or(page.getByPlaceholder("#C8442B"))).toHaveValue("#2F5D8A");

  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: "Preview" }).nth(4).click();
  await expect(page.getByText("Also use this template's brand colour")).toBeVisible();
  await expect(page.getByText("#2A7F8E")).toBeVisible();
});

test("a module switch can be undone and redone from the toast", async ({ page }) => {
  await page.goto("/demo/index.html?path=/settings");
  await page.getByRole("button", { name: "Modules", exact: true }).click();
  const sw = page.getByRole("switch").first();
  await expect(sw).toBeChecked();
  await sw.click();
  await expect(sw).not.toBeChecked();
  await expect(page.getByText(/is now off/)).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(sw).toBeChecked();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(sw).not.toBeChecked();
});
