import { expect, test } from "@playwright/test";
import { openCoachFixture } from "./fixtures/coach-page";

test.use({ timezoneId: "Asia/Shanghai" });

for (const width of [1440, 375]) {
  test(`schedule date pickers keep seven usable columns at ${width}px`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-11-20T02:00:00Z"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openCoachFixture(page, [], {
      navigate: false,
      membershipPlan: "FREE",
    });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const pathname = url.pathname.replace(/^\/api\/proxy/, "");
      const reply = (data: unknown) => route.fulfill({ json: { data } });
      if (pathname === "/plans/active") return reply(null);
      if (pathname === "/plans/scheduled-workouts")
        return reply({ inPlan: [], independent: [] });
      if (pathname === "/competition-events") return reply({ events: [] });
      if (pathname === "/plans/calendar/day-markers")
        return reply({ markers: [] });
      if (pathname === "/activities")
        return reply({ activities: [], total: 0 });
      if (pathname === "/pmc/data") return reply([]);
      return route.fallback();
    });
    await page.goto("/zh/calendar");
    await page
      .locator('[data-calendar-date="2026-11-25"]')
      .click({ button: "right", position: { x: 5, y: 6 } });
    await page.getByRole("menuitem", { name: "赛事", exact: true }).click();
    if (width < 768) await page.setViewportSize({ width, height: 812 });
    const dialog = page.getByRole("dialog", { name: "添加赛事", exact: true });
    await expect(dialog).toBeVisible();

    for (const [field, day] of [
      ["开始日期", "26"],
      ["结束日期", "27"],
    ] as const) {
      await dialog.getByLabel(field, { exact: true }).click();
      const popup = page.locator('[data-slot="popover-content"]');
      await expect(popup.getByRole("grid")).toBeVisible();
      await expect
        .poll(async () => (await popup.boundingBox())?.width ?? 0)
        .toBeGreaterThanOrEqual(248);
      const bounds = await popup.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(248);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      const cells = await popup
        .getByRole("gridcell")
        .getByRole("button")
        .evaluateAll((buttons) =>
          buttons.slice(0, 7).map((button) => {
            const rect = button.getBoundingClientRect();
            return { x: rect.x, width: rect.width, height: rect.height };
          }),
        );
      expect(cells).toHaveLength(7);
      for (const [index, cell] of cells.entries()) {
        expect(cell.width).toBeGreaterThanOrEqual(30);
        expect(cell.height).toBeGreaterThanOrEqual(30);
        if (index)
          expect(cell.x).toBeGreaterThanOrEqual(
            cells[index - 1].x + cells[index - 1].width - 1,
          );
      }
      await popup
        .getByRole("button", { name: new RegExp(`2026年11月${day}日`) })
        .click();
      await expect(popup).toHaveCount(0);
      await expect(dialog.getByLabel(field, { exact: true })).toContainText(
        `2026年11月${day}日`,
      );
    }
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}
