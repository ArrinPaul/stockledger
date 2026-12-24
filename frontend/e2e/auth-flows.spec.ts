import { test, expect } from "@playwright/test";
import { mockConvexActions } from "./helpers/mockConvex";

// These specs drive the real UI against a mocked Convex HTTP API, so they run anywhere
// (CI, no deployment, no email provider). They check what the forms send and how they react.
// The live round trip (real hashing, JWTs, email delivery) is covered by the convex-test suite
// and by the authenticated specs when E2E_TEST_EMAIL / E2E_TEST_PASSWORD are set.

const STRONG = "Tractor-4-field";

test.describe("Sign-up and email verification", () => {
  test("sign-up sends the details and tells the user to check their email", async ({ page }) => {
    const calls = await mockConvexActions(page, { "authApi:signUp": () => ({ value: { status: "verification_sent" } }) });
    await page.goto("/sign-up");
    await page.getByLabel("Full name").fill("Nina Field");
    await page.getByLabel("Email").fill("nina@example.test");
    await page.getByLabel("Password").fill(STRONG);
    await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
    await page.getByRole("checkbox", { name: /Terms of Service/ }).check();
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expect(page.getByText(/we sent a verification link to nina@example.test/)).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ path: "authApi:signUp", args: { email: "nina@example.test", name: "Nina Field", password: STRONG, acceptedTerms: expect.any(String) } });
    expect(page.url()).not.toContain(STRONG);
  });

  test("the verification link is submitted exactly once and confirms the email", async ({ page }) => {
    const calls = await mockConvexActions(page, { "authApi:verifyEmail": () => ({ value: { ok: true } }) });
    await page.goto("/verify-email?token=abc123");
    await expect(page.getByText("Email verified. You can sign in now.")).toBeVisible();
    expect(calls.filter((c) => c.path === "authApi:verifyEmail")).toEqual([
      { path: "authApi:verifyEmail", args: { token: "abc123" } },
    ]);
  });

  test("an expired verification link shows the server's reason", async ({ page }) => {
    await mockConvexActions(page, { "authApi:verifyEmail": () => ({ error: "This verification link is invalid or has expired." }) });
    await page.goto("/verify-email?token=old");
    await expect(page.getByRole("alert")).toContainText("invalid or has expired");
  });
});

test.describe("Sign-in", () => {
  test("an unverified account is offered a new verification email", async ({ page }) => {
    const calls = await mockConvexActions(page, {
      "authApi:signIn": () => ({ error: "EMAIL_NOT_VERIFIED: Verify your email address before signing in." }),
      "authApi:resendVerification": () => ({ value: { ok: true } }),
    });
    await page.goto("/login");
    await page.getByLabel("Email").fill("nina@example.test");
    await page.getByLabel("Password").fill(STRONG);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByRole("alert")).toContainText("Verify your email address");
    await page.getByRole("button", { name: "Resend verification email" }).click();
    await expect(page.getByText("If that account needs verification, a new link is on its way.")).toBeVisible();
    expect(calls.map((c) => c.path)).toEqual(["authApi:signIn", "authApi:resendVerification"]);
  });

  test("a wrong password shows the generic message and stays on the sign-in page", async ({ page }) => {
    await mockConvexActions(page, { "authApi:signIn": () => ({ error: "Invalid email or password." }) });
    await page.goto("/login");
    await page.getByLabel("Email").fill("nina@example.test");
    await page.getByLabel("Password").fill("Wrong-pass-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => localStorage.getItem("sl_refresh_token"))).toBeNull();
  });

  test("an unexpected server failure shows the translated generic message", async ({ page }) => {
    await page.route("**/api/action", (route) => route.fulfill({ status: 500, body: "boom" }));
    await page.goto("/login");
    await page.getByLabel("Email").fill("nina@example.test");
    await page.getByLabel("Password").fill(STRONG);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Something went wrong. Please try again.");
  });
});

test.describe("Password reset", () => {
  test("forgot-password gives the same confirmation and sends only the email", async ({ page }) => {
    const calls = await mockConvexActions(page, { "authApi:requestPasswordReset": () => ({ value: { ok: true } }) });
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill("nobody@example.test");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/If an account exists for nobody@example.test/)).toBeVisible();
    expect(calls).toEqual([{ path: "authApi:requestPasswordReset", args: { email: "nobody@example.test" } }]);
  });

  test("reset-password rejects a mismatch locally, then submits the token and new password", async ({ page }) => {
    const calls = await mockConvexActions(page, { "authApi:resetPassword": () => ({ value: { ok: true } }) });
    await page.goto("/reset-password?token=tok-1");
    const [password, confirm] = [page.locator('input[autocomplete="new-password"]').nth(0), page.locator('input[autocomplete="new-password"]').nth(1)];
    await password.fill(STRONG);
    await confirm.fill("Different-pass-9");
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Update password" })).toBeDisabled();
    expect(calls).toHaveLength(0);

    await confirm.fill(STRONG);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.getByText("Password updated. You can sign in with it now.")).toBeVisible();
    expect(calls).toEqual([{ path: "authApi:resetPassword", args: { token: "tok-1", newPassword: STRONG } }]);
  });
});

test.describe("Team invitation link", () => {
  const preview = { email: "ines@example.test", role: "MANAGER", organizationName: "Acme Foods" };

  test("a signed-out invitee sees the invite, can sign in or sign up, and the link is remembered", async ({ page }) => {
    await mockConvexActions(page, { "invites:previewInvite": () => ({ value: preview }) });
    await page.goto("/accept-invite?token=inv-1");
    await expect(page.getByText("You were invited to join Acme Foods as Manager.")).toBeVisible();
    await expect(page.getByText(/This invitation is for ines@example.test/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in to accept" })).toHaveAttribute("href", "/login");
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/sign-up?email=ines%40example.test");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("sl_pending_invite"))).toBe("inv-1");

    await page.getByRole("link", { name: "Create an account" }).click();
    await expect(page.getByLabel("Email")).toHaveValue("ines@example.test");
  });

  test("a signed-in person is not held on the invitation page", async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("sl_access_token", "a");
      localStorage.setItem("sl_refresh_token", "r");
      localStorage.setItem("sl_access_exp", String(Date.now() + 600_000));
      localStorage.setItem("sl_pending_invite", "inv-1");
    });
    await mockConvexActions(page, { "invites:previewInvite": () => ({ value: preview }) });
    await page.goto("/accept-invite?token=inv-1");
    await expect(page.getByRole("button", { name: "Use a different account" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open my workspace" })).toHaveAttribute("href", "/");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("sl_pending_invite"))).toBeNull();
  });

  test("an invalid invitation shows the reason and forgets the token", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("sl_pending_invite", "stale"));
    await mockConvexActions(page, { "invites:previewInvite": () => ({ error: "This invitation is invalid or has expired." }) });
    await page.goto("/accept-invite?token=stale");
    await expect(page.getByRole("alert")).toContainText("invalid or has expired");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("sl_pending_invite"))).toBeNull();
  });
});

test.describe("Email change confirmation", () => {
  test("confirms once and tells the user to sign in again", async ({ page }) => {
    const calls = await mockConvexActions(page, { "authApi:confirmEmailChange": () => ({ value: { ok: true } }) });
    await page.goto("/confirm-email-change?token=chg-1");
    await expect(page.getByText(/Your email address was changed/)).toBeVisible();
    expect(calls).toEqual([{ path: "authApi:confirmEmailChange", args: { token: "chg-1" } }]);
  });

  test("a used or expired link shows an error", async ({ page }) => {
    await mockConvexActions(page, { "authApi:confirmEmailChange": () => ({ error: "This confirmation link is invalid or has expired." }) });
    await page.goto("/confirm-email-change?token=used");
    await expect(page.getByRole("alert")).toContainText("invalid or has expired");
  });
});

test.describe("Language", () => {
  test("a saved Hindi preference translates the sign-in page", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("stockwell_locale", "hi"));
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "साइन इन करें" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
  });
});
