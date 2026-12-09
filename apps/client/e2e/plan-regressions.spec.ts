import { expect, test } from "@playwright/test";
import { openCoachFixture } from "./fixtures/coach-page";

test("retired /plan route redirects to home and hides the Plan navigation entry", async ({
  page,
}) => {
  await openCoachFixture(page, undefined, { navigate: false });
  await page.goto("/zh/plan", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/zh\/?$/);
  await expect(page.getByRole("link", { name: "计划", exact: true })).toHaveCount(0);
});

test("retired /en/plan route redirects to English home", async ({ page }) => {
  await openCoachFixture(page, undefined, { navigate: false });
  await page.goto("/en/plan", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.getByRole("link", { name: "Plan", exact: true })).toHaveCount(0);
});
