import { expect, test } from "@playwright/test";

test.describe("VEILORA sandbox end-to-end", () => {
  test("landing page renders and links to the live mode preview", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your financial operations");
    await expect(page.getByRole("link", { name: "Live on BSC testnet" })).toBeVisible();
    await page.getByRole("link", { name: "Live on BSC testnet" }).click();
    await expect(page).toHaveURL(/\/live$/);
    await expect(page.getByRole("heading", { name: /Live Mode — BNB Smart Chain Testnet/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect wallet" }).first()).toBeVisible();
  });

  test("demo sign-in, payroll validate + encrypt, and persistence across reload", async ({ page }) => {
    await page.goto("/signin?next=%2Fcommand");
    await page.getByRole("button", { name: /Elena Marsh/ }).click();
    await expect(page).toHaveURL(/\/command$/);
    await expect(page.getByText("Command Center").first()).toBeVisible();

    await page.goto("/payroll");
    await expect(page.getByRole("heading", { name: "Payroll Studio" })).toBeVisible();

    // Validate the seeded December draft batch, then encrypt its inputs.
    const validateBtn = page.getByRole("button", { name: "Validate", exact: true });
    await expect(validateBtn).toBeVisible();
    await validateBtn.click();
    const encryptBtn = page.getByRole("button", { name: /Encrypt inputs/ });
    await expect(encryptBtn).toBeVisible();
    await encryptBtn.click();
    await expect(page.getByText("Encrypted policy evaluation", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("SATISFIED").first()).toBeVisible();

    // The locked state persists across a reload (versioned v2 localStorage schema).
    await page.reload();
    await expect(page.getByRole("button", { name: /Request approval/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/aggregate band sealed/i).first()).toBeVisible();
  });

  test("role-based access control blocks contributors from treasury and allows the owner", async ({ page }) => {
    await page.goto("/signin?next=%2Fcommand");
    await page.getByRole("button", { name: /Tunde Adeyemi/ }).click();
    await expect(page).toHaveURL(/\/command$/);
    await page.goto("/treasury");
    await expect(page.getByRole("heading", { name: /outside your role/i })).toBeVisible();
    await expect(page.getByText(/You are acting as/)).toContainText("Tunde Adeyemi");

    // Sign out and sign in as the owner: treasury is reachable.
    await page.evaluate(() => window.localStorage.removeItem("veilora.auth.v1"));
    await page.goto("/signin?next=%2Ftreasury");
    await page.getByRole("button", { name: /Elena Marsh/ }).click();
    await expect(page).toHaveURL(/\/treasury$/);
    await expect(page.getByRole("heading", { name: /Veil Treasury/i }).first()).toBeVisible();
  });
});
