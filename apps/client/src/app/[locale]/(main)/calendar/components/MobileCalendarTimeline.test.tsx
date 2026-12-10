import dayjs from "dayjs";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { MobileCalendarTimeline } from "./MobileCalendarTimeline";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => vi.useRealTimers());

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({
    count,
    estimateSize,
  }: {
    count: number;
    estimateSize: () => number;
  }) => {
    const size = estimateSize();
    const visibleCount = Math.min(count, 20);
    return {
      getTotalSize: () => count * size,
      getVirtualItems: () =>
        Array.from({ length: visibleCount }, (_, index) => ({
          end: (index + 1) * size,
          index,
          key: index,
          lane: 0,
          size,
          start: index * size,
        })),
    };
  },
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string, values?: Record<string, number>) => {
    if (key === "MobileCalendarTimeline.durationMinutes")
      return `${values?.minutes} min`;
    if (key === "MobileCalendarTimeline.durationHours")
      return `${values?.hours} h`;
    if (key === "MobileCalendarTimeline.durationHoursMinutes")
      return `${values?.hours} h ${values?.minutes} min`;
    return key;
  },
}));

describe("MobileCalendarTimeline", () => {
  it("keeps the visible month in its side rail and opens the selected day", () => {
    const onSelectDate = vi.fn();
    const first = dayjs("2026-07-20");
    const second = dayjs("2026-08-01");

    render(
      <MobileCalendarTimeline
        days={[first, second]}
        selectedDate={first}
        onSelectDate={onSelectDate}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    const rows = screen.getAllByRole("button");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveClass("h-[90px]");
    expect(rows[0]).toHaveAttribute("data-tap-feedback", "false");
    expect(rows[0].children[0]).toHaveClass("border-b", "border-e", "border-divider");
    expect(rows[0].children[1]).toHaveClass("border-b", "border-divider");
    expect(screen.getByRole("group", { name: "Jul 2026" })).toHaveClass(
      "border-e",
      "border-divider",
    );
    expect(screen.getByRole("group", { name: "Jul 2026" })).toBeVisible();

    fireEvent.scroll(screen.getByTestId("calendar-agenda-scroll"), {
      target: { scrollTop: 90 },
    });
    expect(screen.getByRole("group", { name: "Aug 2026" })).toBeVisible();

    fireEvent.click(rows[1]);
    expect(onSelectDate).toHaveBeenCalledWith(second);
  });

  it.each([0, 23])(
    "marks the local current day at %i:30 even when another date is selected",
    (hour) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 6, 20, hour, 30));
      const days = [
        dayjs("2026-07-19"),
        dayjs("2026-07-20"),
        dayjs("2026-07-21"),
      ];
      render(
        <MobileCalendarTimeline
          days={days}
          selectedDate={days[2]}
          onSelectDate={vi.fn()}
          activitiesByDate={{}}
          workoutsByDate={{}}
          competitionEventsByDate={{}}
          tssByDate={{}}
        />,
      );
      expect(screen.getByRole("button", { current: "date" })).toHaveAttribute(
        "data-date",
        "2026-07-20",
      );
    },
  );

  it("requests more days when the timeline reaches either edge", () => {
    const onRequestEarlier = vi.fn();
    const onRequestLater = vi.fn();
    const first = dayjs("2026-07-20");
    const second = dayjs("2026-07-21");

    render(
      <MobileCalendarTimeline
        days={[first, second]}
        selectedDate={first}
        onRequestEarlier={onRequestEarlier}
        onRequestLater={onRequestLater}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    const scroller = screen.getByTestId("calendar-agenda-scroll");
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 180 },
      scrollHeight: { configurable: true, value: 720 },
    });

    fireEvent.scroll(scroller, { target: { scrollTop: 0 } });
    expect(onRequestEarlier).toHaveBeenCalledTimes(1);

    fireEvent.scroll(scroller, { target: { scrollTop: 540 } });
    expect(onRequestLater).toHaveBeenCalledTimes(1);
  });

  it("keeps the visible date in place when earlier days are prepended", () => {
    const onRequestEarlier = vi.fn();
    const first = dayjs("2026-07-20");
    const second = dayjs("2026-07-21");
    const earlier = dayjs("2026-07-19");
    const { rerender } = render(
      <MobileCalendarTimeline
        days={[first, second]}
        selectedDate={first}
        onRequestEarlier={onRequestEarlier}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    const scroller = screen.getByTestId("calendar-agenda-scroll");
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 180 },
      scrollHeight: {
        configurable: true,
        get: () => scroller.querySelectorAll("button").length * 90,
      },
    });
    fireEvent.scroll(scroller, { target: { scrollTop: 30 } });

    rerender(
      <MobileCalendarTimeline
        days={[earlier, first, second]}
        selectedDate={first}
        onRequestEarlier={onRequestEarlier}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    expect(scroller.scrollTop).toBe(120);
  });

  it("shows sport, distance, and duration in the top-left session summary", () => {
    const date = dayjs("2026-07-20");

    render(
      <MobileCalendarTimeline
        days={[date]}
        selectedDate={date}
        onSelectDate={vi.fn()}
        activitiesByDate={{
          "2026-07-20": [
            {
              id: 1,
              activityName: "Morning run",
              sportType: "RUN",
              distance: 10000,
              duration: 3600,
            },
          ],
        }}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{ "2026-07-20": 50 }}
      />,
    );

    expect(screen.queryByText("Morning run")).toBeNull();
    expect(
      screen.getByText("CalendarExperience.sportLabels.run · 10.0 km · 1 h"),
    ).toBeInTheDocument();
    expect(
      screen
        .getByText("CalendarExperience.sportLabels.run · 10.0 km · 1 h")
        .closest(".flex-wrap"),
    ).not.toBeNull();
    expect(
      screen.getByText("actualLoad").parentElement?.parentElement,
    ).toHaveClass("self-center");
    expect(screen.queryByText("TSS")).toBeNull();
  });

  it("shows three wrapping tags like mobile and counts every remaining session", () => {
    const date = dayjs("2026-11-03");
    const onSelectDate = vi.fn();
    render(
      <MobileCalendarTimeline
        days={[date]}
        selectedDate={date}
        onSelectDate={onSelectDate}
        activitiesByDate={{
          "2026-11-03": Array.from({ length: 17 }, (_, index) => ({
            id: index + 1,
            sportType: "RUN",
            distance: 16400 + index * 100,
            duration: 5200,
          })),
        }}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{ "2026-11-03": 1034 }}
      />,
    );

    const row = screen.getByRole("button");
    expect(row).toHaveStyle({ height: "90px" });
    expect(row).toHaveClass("overflow-hidden");
    expect(
      row.querySelectorAll('[data-slot="calendar-session-tag"]'),
    ).toHaveLength(3);
    expect(screen.getByText("+14")).toBeVisible();
    expect(screen.getByText("1034")).toBeVisible();
    fireEvent.click(screen.getByText("+14"));
    expect(onSelectDate).toHaveBeenCalledWith(date);
  });

  it("omits unsupported distance from a generic workout summary", () => {
    const date = dayjs("2026-07-20");

    render(
      <MobileCalendarTimeline
        days={[date]}
        selectedDate={date}
        onSelectDate={vi.fn()}
        activitiesByDate={{
          "2026-07-20": [
            {
              id: 1,
              sportType: "UNKNOWN",
              sportDefinitionCode: "OTHER",
              distance: 10000,
              duration: 1800,
            },
          ],
        }}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    expect(
      screen.getByText("CalendarExperience.sportLabels.other · 30 min"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/10\.0 km/)).not.toBeInTheDocument();
  });

  it("shows actual and planned load independently like the mobile agenda", () => {
    const date = dayjs("2026-07-20");

    render(
      <MobileCalendarTimeline
        days={[date]}
        selectedDate={date}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{
          "2026-07-20": [
            {
              id: "workout-load",
              sportType: "RUN",
              estimatedLoad: 62,
              summary: { durationSeconds: 1800 },
            } as unknown as PlanWorkout,
          ],
        }}
        competitionEventsByDate={{}}
        tssByDate={{ "2026-07-20": 41 }}
      />,
    );

    expect(screen.getByText("actualLoad")).toBeInTheDocument();
    expect(screen.getByText("41")).toBeInTheDocument();
    expect(screen.getByText("plannedLoad")).toBeInTheDocument();
    expect(screen.getByText("62")).toBeInTheDocument();
  });

  it("includes duration for planned workouts and target details for competitions", () => {
    const raceDate = dayjs("2026-07-20");
    const workoutDate = raceDate.add(1, "day");

    render(
      <MobileCalendarTimeline
        days={[raceDate, workoutDate]}
        selectedDate={raceDate}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{
          "2026-07-21": [
            {
              id: "workout-1",
              name: "Easy ride",
              sportType: "CYCLING",
              summary: { durationSeconds: 2700 },
            } as unknown as PlanWorkout,
          ],
        }}
        competitionEventsByDate={{
          "2026-07-20": [
            {
              id: "race-1",
              title: "City 10K",
              sportType: "RUN",
              distanceMeters: 10000,
              targetTimeSeconds: 5400,
            } as unknown as CompetitionEvent,
          ],
        }}
        tssByDate={{}}
      />,
    );

    expect(
      screen.getByText(
        "CalendarExperience.sportLabels.run · 10.0 km · 1 h 30 min",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("CalendarExperience.sportLabels.cycling · 45 min"),
    ).toBeInTheDocument();
  });

  it("only mounts the rows inside the virtual window", () => {
    const first = dayjs("2026-01-01");
    const days = Array.from({ length: 365 }, (_, index) =>
      first.add(index, "day"),
    );

    render(
      <MobileCalendarTimeline
        days={days}
        selectedDate={first}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{}}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );

    expect(screen.getAllByRole("button").length).toBeLessThan(days.length);
  });

  it("distinguishes strength from endurance even when its API sport is OTHER", () => {
    const date = dayjs("2026-12-05");
    render(
      <MobileCalendarTimeline
        days={[date]}
        selectedDate={date}
        onSelectDate={vi.fn()}
        activitiesByDate={{}}
        workoutsByDate={{
          "2026-12-05": [
            { id: "run", sportType: "RUN", summary: { durationSeconds: 1800 } },
            {
              id: "strength",
              sportType: "OTHER",
              structure: { kind: "STRENGTH" },
              summary: { durationSeconds: 300 },
            },
            {
              id: "strength-no-duration",
              sportType: "OTHER",
              sportDefinitionCode: "STRENGTH_TRAINING",
              summary: {},
            },
          ] as unknown as PlanWorkout[],
        }}
        competitionEventsByDate={{}}
        tssByDate={{}}
      />,
    );
    const run = screen.getByText("CalendarExperience.sportLabels.run · 30 min");
    const strength = screen.getByText(
      "SportCatalog.sports.STRENGTH_TRAINING · 5 min",
    );
    expect(run).toHaveClass(
      "bg-neutral-100/90",
      "text-foreground",
    );
    expect(strength).toHaveClass(
      "bg-neutral-100/90",
      "text-foreground",
    );
    expect(
      screen.getByText("SportCatalog.sports.STRENGTH_TRAINING"),
    ).toBeVisible();
    expect(
      screen.queryByText(/CalendarExperience.sportLabels.other/),
    ).toBeNull();
    expect(screen.queryByText("+1")).toBeNull();
    expect(run.parentElement).toHaveClass("flex-wrap");
  });

  it.each([
    { sportDefinitionCode: "STRENGTH_TRAINING" },
    { subSportType: "STRENGTH_TRAINING" },
  ])(
    "uses the strength name for a completed OTHER activity with %j",
    (identity) => {
      const date = dayjs("2026-12-05");
      render(
        <MobileCalendarTimeline
          days={[date]}
          selectedDate={date}
          onSelectDate={vi.fn()}
          activitiesByDate={{
            "2026-12-05": [
              { id: 1, sportType: "OTHER", ...identity, duration: 1800 },
            ],
          }}
          workoutsByDate={{}}
          competitionEventsByDate={{}}
          tssByDate={{}}
        />,
      );
      expect(
        screen.getByText("SportCatalog.sports.STRENGTH_TRAINING · 30 min"),
      ).toHaveClass("bg-palette-indigo-500/15", "text-foreground");
    },
  );
});


it("does not double-count the original version of a pending course in planned load", () => {
  const date = dayjs("2026-12-09");
  const course = { id: "run", sportType: "RUN", summary: { durationSeconds: 900 }, estimatedLoad: 20 } as PlanWorkout;
  render(<MobileCalendarTimeline days={[date]} selectedDate={date} onSelectDate={vi.fn()} activitiesByDate={{}} workoutsByDate={{ "2026-12-09": [{ ...course, id: "original:run", estimatedLoad: 40 }, course] }} proposalMarks={new Map([["original:run", { side: "before", number: 1, action: "move" }], ["run", { side: "after", number: 1, action: "move" }]])} competitionEventsByDate={{}} tssByDate={{}} />);
  expect(screen.getByText("20")).toBeInTheDocument();
  expect(screen.queryByText("60")).toBeNull();
});
