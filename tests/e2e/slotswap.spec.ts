import { expect, test } from "@playwright/test";

test.describe("SlotSwap E2E", () => {
  test("redirects unauthenticated visitors from protected routes to /login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  });

  test("renders public landing, login, and register with Google OAuth button", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/SlotSwap/i);

    await page.goto("/login");
    await expect(page.getByRole("link", { name: /continue with google/i })).toBeVisible();

    await page.goto("/register");
    await expect(page.getByRole("link", { name: /sign up with google/i })).toBeVisible();
  });

  test("student login, routine, requests/new, and 3-way swap page load", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "tanvir.hasan@northsouth.edu");
    await page.fill("#password", "AdminPassword123");
    await page.getByRole("button", { name: /^log in$/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/routine");
    await expect(
      page.getByText(/CSE327|CSE311|MAT216/i).filter({ visible: true }).first()
    ).toBeVisible();

    await page.goto("/requests/new");
    await expect(page.getByText(/Create swap request/i)).toBeVisible();

    await page.goto("/swaps/swap-star-3way");
    await expect(
      page.getByText(/CSE327/i).filter({ visible: true }).first()
    ).toBeVisible();
  });

  test("admin login and /admin/users reliability column", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", "nusrat.jahan@northsouth.edu");
    await page.fill("#password", "AdminPassword123");
    await page.getByRole("button", { name: /^log in$/i }).click();

    await expect(page).toHaveURL(/\/admin/);

    await page.goto("/admin/users");
    await expect(page.getByText(/100%/).first()).toBeVisible();
  });
});
