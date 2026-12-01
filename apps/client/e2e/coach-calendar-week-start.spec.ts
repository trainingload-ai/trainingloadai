import { expect, test } from "@playwright/test";
import { openCoachFixture } from "./fixtures/coach-page";
import { runRow, tool } from "./fixtures/coach-visual-states";

for (const surface of ["draft", "start", "generation"] as const) {
  test(`calendar week-start preference stays consistent in ${surface}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-11-15T22:30:00Z"));
    await page.addInitScript(() => {
      localStorage.setItem("trainingload:calendar-week-start", "sunday");
    });
    const title = `Week start ${surface}`;
    const draft = {
      title,
      periodWeeks: 1,
      qualityContract: { startDate: "2026-11-15" },
      workouts: [1, 2, 4, 6, 7].map((dayIndex) => ({
        weekIndex: 1,
        dayIndex,
        sessionIndex: 1,
        name: `Course ${dayIndex}`,
        sportType: "RUN",
        text: "work 30m pace z2",
      })),
    };
    const part =
      surface === "draft"
        ? tool("PresentCoachPlanDraft", draft)
        : surface === "start"
          ? tool("CoachDecisionDraft", {
              kind: "coach_decision_draft",
              decisionId: "week-start-decision",
              branchId: "week-start-branch",
              state: "PROPOSED",
              riskTier: "HIGH",
              decisionType: "PLAN_START",
              payload: {
                presentation: {
                  title,
                  summary: "Review dated courses",
                  mode: "START",
                  startDate: "2026-11-15",
                  calendarTimeZone: "Europe/Berlin",
                  calendarDraft: draft,
                  counts: {},
                  rows: [],
                  warnings: [],
                  facts: [],
                },
              },
            })
          : {
              type: "data-coach-plan-generation",
              data: {
                version: 1,
                assessmentId: "week-start-generation",
                startDate: "2026-11-15",
                calendarTimeZone: "Europe/Berlin",
                periodWeeks: 3,
                completedThroughWeek: 1,
                draft: { ...draft, periodWeeks: 3 },
              },
            };
    await openCoachFixture(
      page,
      [
        runRow({
          id: "week-start",
          title,
          category: "calendar",
          parts: [{ type: "text", text: title }, part],
        }),
      ],
      { readyText: title, calendarWeekStart: 'sunday' },
    );
    const mobile = page.getByTestId("coach-plan-draft-mobile-calendar");
    if (surface === "generation") {
      await page.getByRole("button", { name: "排课进度", exact: true }).click();
    } else if (surface === "draft") {
      await page
        .getByRole("button", { name: `${title} · 查看课表`, exact: true })
        .click();
    }
    await expect(mobile).toHaveCount(1);
    const preview = mobile.locator("..");
    const desktop = mobile.locator("+ div");
    const isMobile = await mobile.isVisible();
    await expect(
      preview.getByRole("button", { name: /Course 7.*2026-11-21/ }),
    ).toBeVisible();
    if (isMobile) {
      await expect(mobile.locator("time").first()).toHaveAttribute(
        "datetime",
        "2026-11-15",
      );
      await expect(mobile.locator("time").last()).toHaveAttribute(
        "datetime",
        "2026-11-21",
      );
    } else {
      await expect(desktop.locator(".sticky > div").nth(1)).toHaveText("日");
    }
    await page.screenshot({
      path: test.info().outputPath(`${surface}-sunday.png`),
    });
    await preview.getByRole("button", { name: /Course 4.*2026-11-18/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => {
      localStorage.setItem("trainingload:calendar-week-start", "monday");
      window.dispatchEvent(new Event("trainingload:calendar-week-start"));
    });
    await page.keyboard.press("Escape");
    await expect(
      preview.getByRole("button", { name: /Course 4.*2026-11-18/ }),
    ).toBeFocused();
    if (isMobile) {
      if (surface !== "generation") {
        await mobile
          .getByRole("button", { name: "第2周", exact: true })
          .click();
      }
      await expect(mobile.locator("time").first()).toHaveAttribute(
        "datetime",
        "2026-11-16",
      );
    } else {
      await expect(desktop.locator(".sticky > div").nth(1)).toHaveText("一");
    }
    await expect(
      preview.getByRole("button", { name: /Course 7.*2026-11-21/ }),
    ).toBeVisible();
    await expect(
      preview.getByRole("button", { name: /Course 4.*2026-11-18/ }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.coachStreamFixture.requests)).toBe(
      0,
    );
    expect(errors).toEqual([]);
  });
}
