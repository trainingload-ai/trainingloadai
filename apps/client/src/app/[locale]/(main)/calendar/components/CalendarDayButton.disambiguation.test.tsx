import React from "react";
import dayjs from "dayjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import type { Activity } from "@/api/activities";
import DayCell from "./DayCell";
import type { PlanWorkout } from "@/api/plans";
import { CalendarDayButton } from "./CalendarDayButton";
import { MobileCalendarDayContent } from "./MobileCalendarSessionCards";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: vi.fn() }),
}));

vi.mock("@/components/activities/map-thumbnail", () => ({
  MapThumbnail: () => <div data-testid="map-thumbnail" />,
}));

afterEach(() => {
  cleanup();
});

function renderDayButton(activities: Activity[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <CalendarDayButton
          date={dayjs("2026-12-20")}
          isPast={false}
          isToday={false}
          isSelected={false}
          onSelect={vi.fn()}
          activities={activities}
          planWorkouts={[]}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("Calendar same-day duplicate title time disambiguation", () => {
  it("shows the time in the legacy cell only for duplicate standalone titles", () => {
    const run: Activity = {
      id: 1, hashId: "one", sportType: "RUN", activityName: "Trail",
      titleSource: "USER_CUSTOM", startTime: "2026-12-20T12:15:00",
    };
    const second = { ...run, id: 2, hashId: "two", startTime: "2026-12-20T13:30:00" };
    const cell = (planWorkouts: PlanWorkout[]) => (
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <DayCell date={dayjs("2026-12-20")} isToday={false} isPast
          activities={[run, second]} planWorkouts={planWorkouts} />
      </NextIntlClientProvider>
    );
    const view = render(cell([]));
    expect(screen.getByRole("link")).toHaveTextContent("12:15");
    view.rerender(cell([{
      id: "workout", sportType: "RUN", name: "Tempo",
      links: [{ role: "PRIMARY", activityId: 2, unlinkedAt: null }],
    } as PlanWorkout]));
    expect(screen.getByRole("link")).not.toHaveTextContent("12:15");
  });

  it("prepends local HH:mm inline only when 2+ same-day standalone activities share the same displayTitle", () => {
    const { container } = renderDayButton([
      {
        id: 1,
        hashId: "run-1",
        activityName: "Evening Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-20T11:08:00.000Z", // 19:08 Asia/Shanghai
        timezone: "Asia/Shanghai",
        duration: 1080,
        distance: 1160,
      },
      {
        id: 2,
        hashId: "run-2",
        activityName: "Evening Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-20T12:15:00.000Z", // 20:15 Asia/Shanghai
        timezone: "Asia/Shanghai",
        duration: 1800,
        distance: 4200,
      },
      {
        id: 3,
        hashId: "ride-1",
        activityName: "Morning Ride",
        titleSource: "AUTO",
        sportType: "CYCLING",
        startTime: "2026-12-20T00:30:00.000Z", // 08:30 Asia/Shanghai
        timezone: "Asia/Shanghai",
        duration: 3600,
      },
    ]);

    const run1 = container.querySelector('[data-calendar-activity="run-1"]');
    const run2 = container.querySelector('[data-calendar-activity="run-2"]');
    const ride1 = container.querySelector('[data-calendar-activity="ride-1"]');

    expect(
      run1?.querySelector("[data-calendar-activity-disambiguation-time]"),
    ).toHaveTextContent("19:08");
    expect(
      run2?.querySelector("[data-calendar-activity-disambiguation-time]"),
    ).toHaveTextContent("20:15");
    expect(
      ride1?.querySelector("[data-calendar-activity-disambiguation-time]"),
    ).toBeNull();
  });

  it("omits disambiguation timestamps for single or distinctly titled activities", () => {
    const { container } = renderDayButton([
      {
        id: 10,
        hashId: "morning-run",
        activityName: "Morning Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-20T00:30:00.000Z",
        timezone: "Asia/Shanghai",
      },
      {
        id: 11,
        hashId: "evening-run",
        activityName: "Evening Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-20T11:08:00.000Z",
        timezone: "Asia/Shanghai",
      },
    ]);

    expect(
      container.querySelectorAll("[data-calendar-activity-disambiguation-time]"),
    ).toHaveLength(0);
  });

  it("formats midnight 00:xx accurately using the activity timezone", () => {
    const { container } = renderDayButton([
      {
        id: 20,
        hashId: "midnight-1",
        activityName: "Night Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-19T16:05:00.000Z", // 00:05 Asia/Shanghai
        timezone: "Asia/Shanghai",
      },
      {
        id: 21,
        hashId: "midnight-2",
        activityName: "Night Run",
        titleSource: "AUTO",
        sportType: "RUN",
        startTime: "2026-12-19T16:45:00.000Z", // 00:45 Asia/Shanghai
        timezone: "Asia/Shanghai",
      },
    ]);

    const times = Array.from(
      container.querySelectorAll("[data-calendar-activity-disambiguation-time]"),
    ).map((el) => el.textContent);
    expect(times).toEqual(["00:05", "00:45"]);
  });

  it("applies the same duplicate-title disambiguation in MobileCalendarDayContent", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <MobileCalendarDayContent
          activities={[
            {
              id: 31,
              hashId: "m-run-1",
              activityName: "Evening Run",
              titleSource: "AUTO",
              sportType: "RUN",
              startTime: "2026-12-20T11:08:00.000Z",
              timezone: "Asia/Shanghai",
            },
            {
              id: 32,
              hashId: "m-run-2",
              activityName: "Evening Run",
              titleSource: "AUTO",
              sportType: "RUN",
              startTime: "2026-12-20T12:15:00.000Z",
              timezone: "Asia/Shanghai",
            },
          ]}
          events={[]}
          workouts={[]}
          onActivityPress={vi.fn()}
          onEventPress={vi.fn()}
          onWorkoutPress={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("19:08")).toBeVisible();
    expect(screen.getByText("20:15")).toBeVisible();
  });
});
