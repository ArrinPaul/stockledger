import { test, expect } from "@playwright/test";

test.describe("Public Pages", () => {
  test("login page renders correctly", async ({ page }) => {
    await page.goto("/login");

    // Desktop layout (default 1280px viewport): brand panel + sign-in heading
    await expect(page.getByRole("heading", { name: /Capacity, stock, and orders in one ledger/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("Enter your account credentials to open your organization workspace.")).toBeVisible();

    // Form fields and recovery links
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    // The button stays clickable; the browser's required-field check stops an empty submit
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    await expect(page.getByLabel("Email")).toHaveAttribute("required", "");
    await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
  });

  test("sign-up page renders correctly", async ({ page }) => {
    await page.goto("/sign-up");

    await expect(page.getByRole("heading", { name: /Set up your warehouse workspace/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByLabel("Full name")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
  });

  test("sign-up blocks weak passwords before submitting", async ({ page }) => {
    await page.goto("/sign-up");
    await page.getByLabel("Full name").fill("Nina Field");
    await page.getByLabel("Email").fill("nina@example.test");
    await page.getByLabel("Password").fill("short1");
    await expect(page.getByText("Password is too weak.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
  });

  test("forgot-password and reset-password pages render", async ({ page }) => {
    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.goto("/reset-password");
    await expect(page.getByText(/reset link is incomplete|verification link/i)).toBeVisible();
    await page.goto("/verify-email");
    await expect(page.getByText(/verification link is incomplete|verification link/i)).toBeVisible();
  });

  test("email-change confirmation without a token shows an error, and /account requires sign-in", async ({ page }) => {
    await page.goto("/confirm-email-change");
    await expect(page.getByRole("heading", { name: "Confirm email change" })).toBeVisible();
    await expect(page.getByText(/link is incomplete|verification link/i)).toBeVisible();
    await page.goto("/account");
    await page.waitForURL("**/login**", { timeout: 15000 });
  });

  test("invitation page without a token shows an error", async ({ page }) => {
    await page.goto("/accept-invite");
    await expect(page.getByRole("heading", { name: "Team invitation" })).toBeVisible();
    await expect(page.getByText(/invitation link is incomplete/i)).toBeVisible();
  });

  test("404 page renders for unknown routes", async ({ page }) => {
    await page.goto("/this-page-does-not-exist");

    await expect(page.locator("text=404")).toBeVisible({ timeout: 10000 });
  });

  test("unauthorized page renders", async ({ page }) => {
    await page.goto("/unauthorized");

    await expect(page.locator("text=Access Denied")).toBeVisible({
      timeout: 10000,
    });
  });
});

test.describe("Auth Redirect", () => {
  test("shows the landing page with a sign-in link to unauthenticated users at /", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    const signIn = page.getByRole("link", { name: "Sign in" }).first();
    await expect(signIn).toBeVisible({ timeout: 15000 });
    await signIn.click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /warehouses to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/warehouses");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /crops to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/crops");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /resources to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/resources");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /allocations to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/allocations");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /ai-insights to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/ai-insights");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /reports to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/reports");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects from /audit-log to login when not authenticated", async ({
    page,
  }) => {
    await page.goto("/audit-log");
    await page.waitForURL("**/login**", { timeout: 15000 });
    await expect(page).toHaveURL(/\/login/);
  });
});
