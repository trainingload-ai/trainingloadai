import { expect, test } from "@playwright/test";
import { openCoachFixture } from "./fixtures/coach-page";

for (const theme of ["light", "dark"] as const)
  test(`${theme}: athlete state automation is governed by global AI consent without an independent switch`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(
      (value) => localStorage.setItem("theme", value),
      theme,
    );
    await openCoachFixture(page, undefined, { navigate: false });
    const settings: Record<string, string> = {
      UNIT_SYSTEM: "metric",
      ATHLETE_STATE_AUTO_ENABLED: "false",
    };
    const writes: string[] = [];
    await page.route("**/*", async (route) => {
      const path = new URL(route.request().url()).pathname.replace(
        /^\/api\/proxy/,
        "",
      );
      if (path === "/api/access/features")
        return route.fulfill({
          json: {
            schemaVersion: 1,
            features: Object.fromEntries(
              [
                "ai.coach",
                "ai.activityReview",
                "ai.periodReview",
                "ai.todaySuggestion",
                "ai.planAdvice",
              ].map((key) => [key, { allowed: true, reason: "GRANTED" }]),
            ),
          },
        });
      if (path === "/api/activities/timeline")
        return route.fulfill({
          json: { items: [], nextCursor: null, totalActivities: 0 },
        });
      if (path === "/api/v2/activities/feed")
        return route.fulfill({
          json: {
            items: [],
            externalActivityMirrors: [],
            nextPage: null,
            summary: {
              totalActivities: 0,
              totalDistance: 0,
              totalDuration: 0,
              totalLoad: 0,
              bySport: [],
            },
          },
        });
      if (path.includes("auto-update-config"))
        return route.fulfill({ json: { data: [] } });
      if (path === "/users/settings")
        return route.fulfill({ json: { data: settings } });
      if (path === "/users/settings/ATHLETE_STATE_AUTO_ENABLED") {
        writes.push(path);
        return route.fulfill({ status: 400, json: { message: "Retired setting" } });
      }
      return route.fallback();
    });
    const mobile = (testInfo.project.use.viewport?.width ?? 1440) < 768;
    await page.goto(mobile ? "/zh/me" : "/zh/account");
    await expect(
      page.getByText("自动评估运动员状态", { exact: true }),
    ).toHaveCount(0);
    expect(writes).toHaveLength(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  });
