import dayjs from "dayjs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MobileCalendarMonthPanel } from "./MobileCalendarMonthPanel";
import { generateCalendarWeeks } from "./utils";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations:
    (namespace?: string) => (key: string, values?: { sport?: string }) => {
      if (namespace !== "ActivityTitle") return key;
      if (key === "sports.run") return "Running";
      if (key === "periods.evening") return `Evening ${values?.sport}`;
      return key;
    },
}));

describe("MobileCalendarMonthPanel", () => {
  it("keeps date selection inside the month panel", () => {
    const currentMonth = dayjs("2026-07-01");
    const onSelectDate = vi.fn();
    render(
      <MobileCalendarMonthPanel
        currentMonth={currentMonth}
        weeks={generateCalendarWeeks(currentMonth, "en")}
        selectedDate={dayjs("2026-07-21")}
        onSelectDate={onSelectDate}
        onNavigateMonth={vi.fn()}
        onSelectActivity={vi.fn()}
        onSelectCompetition={vi.fn()}
        onSelectWorkout={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    const dayButton = screen.getByRole("button", { name: "22" });
    expect(dayButton).toHaveAttribute("data-tap-feedback", "false");
    const grid = dayButton.closest("[data-calendar-date-grid]");
    expect(grid).toHaveClass("divide-y", "divide-divider");
    expect(grid?.children).toHaveLength(6);
    expect(grid?.previousElementSibling).toHaveClass("border-b", "border-divider");
    fireEvent.click(dayButton);
    expect(onSelectDate).toHaveBeenCalledWith(
      expect.objectContaining({ $D: 22 }),
    );
    expect(screen.getAllByText("noSchedule").length).toBeGreaterThan(0);
    expect(
      screen.getByText("MobileCalendarTimeline.selectDateHint"),
    ).toBeInTheDocument();
  });

  it("shows visible semantic markers and the selected day's mobile cards", () => {
    const currentMonth = dayjs("2026-07-01");
    const activity = {
      id: 9,
      hashId: "activity-nine",
      activityName: "Evening Run",
      sportType: "RUN",
      startTime: "2026-07-18T18:00:00.000Z",
    };
    const { container } = render(
      <MobileCalendarMonthPanel
        currentMonth={currentMonth}
        weeks={generateCalendarWeeks(currentMonth, "en")}
        selectedDate={dayjs("2026-07-18")}
        onSelectDate={vi.fn()}
        onNavigateMonth={vi.fn()}
        onSelectActivity={vi.fn()}
        onSelectCompetition={vi.fn()}
        onSelectWorkout={vi.fn()}
        activitiesByDate={{ "2026-07-18": [activity] }}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    expect(screen.getByText("dayContent")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Evening Running/i }),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-calendar-marker="activity"]'),
    ).toHaveStyle({ backgroundColor: "#6366f1" });
  });

  it("shows both actual and planned load for the selected day", () => {
    const currentMonth = dayjs("2026-07-01");
    render(
      <MobileCalendarMonthPanel
        currentMonth={currentMonth}
        weeks={generateCalendarWeeks(currentMonth, "en")}
        selectedDate={dayjs("2026-07-18")}
        onSelectDate={vi.fn()}
        onNavigateMonth={vi.fn()}
        onSelectActivity={vi.fn()}
        onSelectCompetition={vi.fn()}
        onSelectWorkout={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{
          "2026-07-18": [
            {
              id: "planned-load",
              sportType: "RUN",
              estimatedLoad: 58,
              summary: { durationSeconds: 1800 },
              structure: { kind: "ENDURANCE", version: 1, blocks: [] },
              status: "PLANNED",
            } as never,
          ],
        }}
        competitionEventsByDate={{}}
        tssByDate={{ "2026-07-18": 35 }}
      />,
    );

    expect(screen.getByText("actualLoad")).toBeInTheDocument();
    expect(screen.getByText("35")).toBeInTheDocument();
    expect(screen.getAllByText("plannedLoad").length).toBeGreaterThan(0);
    expect(screen.getAllByText("58").length).toBeGreaterThan(0);
  });

  it("does not show plan lifecycle markers in the month grid", () => {
    const currentMonth = dayjs("2026-07-01");
    const startOfWeek = dayjs("2026-08-01");
    const props = {
      currentMonth,
      weeks: generateCalendarWeeks(currentMonth, "en"),
      range: { startOfWeek, end: dayjs("2026-08-07") },
      onSelectDate: vi.fn(),
      onNavigateMonth: vi.fn(),
      onSelectActivity: vi.fn(),
      onSelectCompetition: vi.fn(),
      onSelectWorkout: vi.fn(),
      activitiesByDate: {},
      workoutsByDate: {},
      competitionEventsByDate: {},
      tssByDate: {},
    };
    const { container, rerender } = render(
      <MobileCalendarMonthPanel {...props} selectedDate={currentMonth} />,
    );
    const start = container.querySelector('[data-calendar-date="2026-08-01"]');
    expect(start).not.toHaveAccessibleDescription();
    expect(start).toHaveClass("text-muted-foreground/50");
    const bands = container.querySelectorAll('[data-calendar-plan-band]');
    expect(bands).toHaveLength(0);

    rerender(<MobileCalendarMonthPanel {...props} selectedDate={startOfWeek} />);
    expect(start).not.toHaveAccessibleDescription();
    expect(start).toHaveAttribute("aria-pressed", "true");
  });
});
