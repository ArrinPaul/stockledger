import { expect, test } from "@playwright/test";

test("count a warehouse on a phone: one line at a time, blind, then review and submit", async ({ page }) => {
  await page.goto("/demo/index.html?path=/cycle-counts/cc1/count");
  await expect(page.getByRole("heading", { name: "Counting Bay A" })).toBeVisible();
  await expect(page.getByText("0 of 3 counted").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bearing 6204" })).toBeVisible();
  await expect(page.getByText("420")).toHaveCount(0); // the expected quantity is never shown while counting

  for (const label of ["One less", "One more", "Save and next"]) {
    const box = await page.getByRole("button", { name: label }).boundingBox();
    expect(box!.height, label).toBeGreaterThanOrEqual(44);
  }

  await page.getByLabel("Counted quantity").fill("418");
  await page.getByRole("button", { name: "Save and next" }).click();
  await expect(page.getByRole("heading", { name: "Hydraulic hose 2m" })).toBeVisible();
  await page.getByRole("button", { name: "One more" }).click();
  await page.getByRole("button", { name: "One more" }).click();
  await expect(page.getByLabel("Counted quantity")).toHaveValue("2");
  await page.getByRole("button", { name: "Save and next" }).click();
  await page.getByLabel("Counted quantity").fill("-4");
  await expect(page.getByRole("button", { name: "Save and next" })).toBeDisabled();
  await page.getByLabel("Counted quantity").fill("319");
  await page.getByRole("button", { name: "Save and next" }).click();

  await expect(page.getByRole("heading", { name: "Review your count" })).toBeVisible();
  const list = page.getByRole("list", { name: "Review your count" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list).toContainText("418");
  await page.getByRole("button", { name: "Submit count" }).click();
  await expect(page).toHaveURL(/cycle-counts$/);
});
