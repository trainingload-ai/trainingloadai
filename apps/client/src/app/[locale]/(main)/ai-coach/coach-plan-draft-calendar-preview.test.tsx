import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

import type { CoachPlanDraft } from "@/lib/coach-plan-draft";
import { saveCalendarWeekStart } from "@/lib/calendar-week-start";
import { CoachPlanGenerationCalendar } from "./coach-plan-generation-calendar";
import { CoachPlanDraftCalendarPreview } from "./coach-plan-draft-calendar-preview";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
vi.mock("./use-coach-workout-previews", () => ({
  useCoachWorkoutPreviews: (draft: unknown) => draft,
}));

vi.mock("next-intl", () => ({
  useTranslations:
    () => (key: string, values?: Record<string, string | number>) =>
      values ? `${key} ${Object.values(values).join(" ")}` : key,
}));

vi.mock("@/lib/browser-sanitize-html", () => ({
  sanitizeHtmlForBrowser: async (value: string) => value,
}));

vi.mock("@/components/workout/WorkoutPlanChart", () => ({
  WorkoutPlanChart: () => <div data-testid="intensity-chart" />,
}));

vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => null,
}));

vi.mock("./coach-plan-draft-workout-dialog", () => ({
  CoachPlanDraftWorkoutDialog: ({
    open,
    workouts,
  }: {
    open: boolean;
    workouts: Array<{ name?: string }>;
  }) =>
    open ? (
      <div data-testid="workout-dialog-selection">
        {workouts.map((workout) => workout.name).join(",")}
      </div>
    ) : null,
}));

const draft: CoachPlanDraft = {
  title: "Mixed Friday",
  periodWeeks: 1,
  workouts: [
    {
      weekIndex: 1,
      dayIndex: 5,
      sessionIndex: 1,
      name: "Easy run",
      sportType: "RUN",
      text: "work 30m pace z2",
    },
    {
      weekIndex: 1,
      dayIndex: 5,
      sessionIndex: 2,
      name: "Strength B",
      sportType: "UNKNOWN",
      structureKind: "STRENGTH",
      text: "duration 40m\nexercise squat { work 3x10 open }",
      notes: "完整力量训练说明很长，不应显示在空间有限的日历预览格子里。",
      summary: {
        kind: "STRENGTH",
        durationSeconds: 2400,
        durationSource: "EXPLICIT",
        plannedSessionRpe: 6,
        exerciseCount: 5,
        warmupSetCount: 0,
        workingSetCount: 15,
        totalRepsMin: 150,
        totalRepsMax: 150,
        timedSetSeconds: 0,
        volumeLoadKg: null,
        volumeLoadLb: null,
        loadConfidence: "LOW",
        hardSession: false,
        lowerBodyLoad: "MEDIUM",
        upperBodyLoad: "MEDIUM",
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("CoachPlanDraftCalendarPreview workout selection", () => {
  it("keeps the browsed date on a round trip without selecting a workout", () => {
    render(
      <CoachPlanDraftCalendarPreview draft={draft} startDate="2026-11-15" />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    fireEvent.click(
      within(mobile).getByRole("button", { name: "weekLabel 2" }),
    );
    for (const preference of ["sunday", "monday"] as const) {
      act(() => saveCalendarWeekStart(preference));
      expect(within(mobile).getByText("2026-11-19")).toBeInTheDocument();
    }
  });

  it.each([undefined, 1])(
    "selects the second same-day course with omitted or duplicate session index %s",
    (sessionIndex) => {
      render(
        <CoachPlanDraftCalendarPreview
          draft={{
            ...draft,
            workouts: draft.workouts.map((workout) => ({
              ...workout,
              sessionIndex,
            })),
          }}
          startDate="2026-11-16"
        />,
      );
      const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
      fireEvent.click(
        within(mobile).getByRole("button", { name: /Strength B/ }),
      );
      expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
        "Strength B",
      );
      act(() => saveCalendarWeekStart("sunday"));
      expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
        "Strength B",
      );
      expect(
        screen.getByTestId("workout-dialog-selection"),
      ).not.toHaveTextContent("Easy run");
    },
  );
  it("inherits the saved Sunday preference for a dated plan preview", () => {
    saveCalendarWeekStart("sunday");
    render(
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-15"
        calendarTimeZone="Europe/Berlin"
      />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    expect(within(mobile).getByText("2026-11-21")).toBeInTheDocument();
    expect(
      within(mobile).getByRole("button", { name: /Easy run.*2026-11-19/ }),
    ).toBeInTheDocument();
  });

  it("keeps the selected workout and browsed date when the saved week start changes", () => {
    render(
      <CoachPlanDraftCalendarPreview draft={draft} startDate="2026-11-15" />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    fireEvent.click(
      within(mobile).getByRole("button", { name: "weekLabel 2" }),
    );
    fireEvent.click(within(mobile).getByRole("button", { name: /Strength B/ }));
    act(() => saveCalendarWeekStart("sunday"));
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Strength B",
    );
    expect(
      within(mobile).getByRole("button", { name: /Strength B.*2026-11-19/ }),
    ).toHaveAttribute("aria-pressed", "true");
    act(() => saveCalendarWeekStart("monday"));
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Strength B",
    );
    expect(
      within(mobile).getByRole("button", { name: /Strength B.*2026-11-19/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("follows the latest accepted course after regrouping a generation preview", () => {
    const generation = {
      version: 1 as const,
      assessmentId: "week-start-test",
      startDate: "2026-11-30",
      periodWeeks: 3,
      completedThroughWeek: 1,
      draft: {
        title: "Generating plan",
        periodWeeks: 3,
        workouts: [{ ...draft.workouts[0], dayIndex: 7, name: "Sunday run" }],
      },
    };
    render(
      <CoachPlanGenerationCalendar generation={generation} status="running" />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    expect(
      within(mobile).getByRole("button", { name: /Sunday run.*2026-12-06/ }),
    ).toBeInTheDocument();
    act(() => saveCalendarWeekStart("sunday"));
    expect(
      within(mobile).getByRole("button", { name: /Sunday run.*2026-12-06/ }),
    ).toBeInTheDocument();
    expect(
      within(mobile).getByRole("button", { name: "weekLabel 2" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    ["sunday", 1, "2026-11-15", "2026-11-15"],
    ["monday", 7, "2026-11-21", "2026-11-15"],
    ["sunday", 3, "2026-11-17", "2026-11-15"],
  ] as const)(
    "honors an explicit week-start override over %s",
    (preference, firstDayOfWeek, lastDate, firstDate) => {
      saveCalendarWeekStart(preference);
      render(
        <CoachPlanDraftCalendarPreview
          draft={draft}
          startDate="2026-11-15"
          firstDayOfWeek={firstDayOfWeek}
        />,
      );
      const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
      const dates = [...mobile.querySelectorAll("time")].map(
        (date) => date.dateTime,
      );
      expect(dates[0]).toBe(firstDate);
      expect(dates.at(-1)).toBe(lastDate);
      act(() =>
        saveCalendarWeekStart(preference === "sunday" ? "monday" : "sunday"),
      );
      expect(
        [...mobile.querySelectorAll("time")].map((date) => date.dateTime),
      ).toEqual(dates);
    },
  );

  it.each(["Europe/Berlin", "Asia/Shanghai"])(
    "keeps dated courses and Wednesday/Friday conflicts in %s",
    (calendarTimeZone) => {
      const datedDraft = {
        ...draft,
        workouts: [1, 2, 4, 6, 7].map((dayIndex) => ({
          ...draft.workouts[0],
          dayIndex,
          name: `Course ${dayIndex}`,
        })),
      };
      const { container } = render(
        <CoachPlanDraftCalendarPreview
          draft={datedDraft}
          startDate="2026-11-15"
          calendarTimeZone={calendarTimeZone}
          scheduleConstraints={{
            version: 1,
            revision: 1,
            calendarTimeZone,
            fixedRestWeekdays: [3, 5],
            unavailableDates: [],
            availableDateOverrides: [],
            effectiveFrom: "2026-11-15",
            confirmation: {
              source: "USER",
              reference: "synthetic-week-start-test",
            },
          }}
        />,
      );
      const desktop = within(
        screen.getByTestId("coach-plan-draft-mobile-calendar")
          .nextElementSibling as HTMLElement,
      );
      for (const preference of ["monday", "sunday", "monday"] as const) {
        act(() => saveCalendarWeekStart(preference));
        for (const [day, date] of [
          [1, "2026-11-15"],
          [2, "2026-11-16"],
          [4, "2026-11-18"],
          [6, "2026-11-20"],
          [7, "2026-11-21"],
        ] as const) {
          expect(
            desktop.getByRole("button", {
              name: new RegExp(`Course ${day}.*${date}`),
            }),
          ).toBeInTheDocument();
          const cell = within(desktop.getByText(date).parentElement!);
          expect(cell.queryByText("scheduleConflict") !== null).toBe(
            day === 4 || day === 6,
          );
        }
        expect(
          container.querySelectorAll("[data-workout-key]").length,
        ).toBeGreaterThanOrEqual(5);
      }
    },
  );

  it("hydrates a saved Sunday layout without changing a controlled workout selection", async () => {
    saveCalendarWeekStart("sunday");
    const onChange = vi.fn();
    const preview = (
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-15"
        workoutSelection={{ key: "1-5-2", onChange }}
      />
    );
    const container = document.createElement("div");
    container.innerHTML = renderToString(preview);
    document.body.append(container);
    const recoverableError = vi.fn();
    const root = hydrateRoot(container, preview, {
      onRecoverableError: recoverableError,
    });
    try {
      await act(async () => {});
      const mobile = within(container).getByTestId(
        "coach-plan-draft-mobile-calendar",
      );
      expect(within(mobile).getByText("2026-11-21")).toBeInTheDocument();
      expect(
        within(container).getByTestId("workout-dialog-selection"),
      ).toHaveTextContent("Strength B");
      expect(onChange).not.toHaveBeenCalled();
      expect(recoverableError).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
  it("keeps the browsed week until following resumes, and charts blocks-only courses in a narrow Web panel", () => {
    const onBrowse = vi.fn();
    const growing = {
      ...draft,
      periodWeeks: 5,
      workouts: Array.from({ length: 4 }, (_, week) => ({
        ...draft.workouts[0],
        weekIndex: week + 1,
        dayIndex: 1,
        blocks: [{ type: "work", steps: [{ duration: 1800, power: 0.6 }] }],
      })),
    };
    const { rerender } = render(
      <CoachPlanDraftCalendarPreview
        draft={growing}
        startDate="2026-11-30"
        completedThroughWeek={3}
        generationPresentation={{
          running: true,
          motionPaused: false,
          following: true,
          onBrowse,
        }}
      />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    expect(within(mobile).getByTestId("intensity-chart")).toBeVisible();
    fireEvent.click(
      within(mobile).getByRole("button", { name: "weekLabel 1" }),
    );
    expect(onBrowse).toHaveBeenCalledOnce();
    rerender(
      <CoachPlanDraftCalendarPreview
        draft={growing}
        startDate="2026-11-30"
        completedThroughWeek={4}
        generationPresentation={{
          running: true,
          motionPaused: false,
          following: false,
          onBrowse,
        }}
      />,
    );
    expect(within(mobile).getByText("2026-11-30")).toBeVisible();
    rerender(
      <CoachPlanDraftCalendarPreview
        draft={growing}
        startDate="2026-11-30"
        completedThroughWeek={4}
        generationPresentation={{
          running: true,
          motionPaused: false,
          following: true,
          onBrowse,
        }}
      />,
    );
    expect(within(mobile).getByText("2026-12-21")).toBeVisible();
  });
  it("shows pending skeletons and reveals only newly accepted days, with a static pause option", () => {
    const partial = { ...draft, periodWeeks: 2 };
    const { container, rerender } = render(
      <CoachPlanDraftCalendarPreview
        draft={partial}
        startDate="2026-11-30"
        completedThroughWeek={1}
        generationPresentation={{ running: true, motionPaused: false }}
      />,
    );
    expect(
      container.querySelectorAll('[data-slot="skeleton"]').length,
    ).toBeGreaterThan(0);
    expect(container.querySelector("[data-day-enter]")).toBeNull();
    rerender(
      <CoachPlanDraftCalendarPreview
        draft={partial}
        startDate="2026-11-30"
        completedThroughWeek={1}
        generationPresentation={{ running: true, motionPaused: true }}
      />,
    );
    expect(container.querySelector('[data-slot="skeleton"]')).toHaveClass(
      "animate-none",
    );
    rerender(
      <CoachPlanDraftCalendarPreview
        draft={partial}
        startDate="2026-11-30"
        completedThroughWeek={2}
        generationPresentation={{ running: true, motionPaused: false }}
      />,
    );
    expect(
      container.querySelectorAll("[data-day-enter]").length,
    ).toBeGreaterThanOrEqual(7);
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
  it("bounds a continuous partial-week START preview without inventing rest days after Sunday", () => {
    render(
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-18"
        calendarTimeZone="Asia/Shanghai"
        windowOnly
        generationWindow={{ from: "2026-11-18", through: "2026-11-22" }}
      />,
    );
    expect(screen.getByText("coverageLabel")).toBeInTheDocument();
    expect(screen.queryByText("2026-11-23")).not.toBeInTheDocument();
    expect(screen.queryByText("2026-11-24")).not.toBeInTheDocument();
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    expect(within(mobile).getByText("2026-11-18")).toBeInTheDocument();
    expect(within(mobile).getByText("2026-11-22")).toBeInTheDocument();
  });
  it("projects a Sunday start into two natural weeks and keeps the selected workout identity", () => {
    render(
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-22"
        calendarTimeZone="Asia/Shanghai"
      />,
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    expect(within(mobile).getByText("2026-11-22")).toBeInTheDocument();
    expect(within(mobile).queryByText("2026-11-21")).not.toBeInTheDocument();
    expect(
      within(mobile).queryByRole("button", { name: /Easy run/ }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText("weekLabel 1")).toHaveLength(2);
    expect(screen.getAllByText("weekLabel 2")).toHaveLength(2);
    fireEvent.click(
      within(mobile).getByRole("button", { name: "weekLabel 2" }),
    );
    const workout = within(mobile).getByRole("button", {
      name: /Easy run · S1/,
    });
    expect(workout).toHaveAccessibleName(/2026-11-26/);
    fireEvent.click(workout);
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Easy run",
    );
  });

  it("opens the exact workout pressed instead of the whole day", () => {
    render(<CoachPlanDraftCalendarPreview draft={draft} />);

    const mobileCalendar = screen.getByTestId(
      "coach-plan-draft-mobile-calendar",
    );
    const easyRun = within(mobileCalendar).getByRole("button", {
      name: "Easy run · S1",
    });
    const strength = within(mobileCalendar).getByRole("button", {
      name: "Strength B · S2",
    });

    expect(easyRun).toHaveAttribute("aria-pressed", "false");
    expect(strength).toHaveAttribute("aria-pressed", "false");
    expect(strength).toHaveClass(
      "touch-manipulation",
      "active:scale-[0.985]",
      "active:bg-neutral-200",
    );
    expect(strength).toHaveTextContent("exerciseCount 5 · workingSetCount 15");
    expect(strength).not.toHaveTextContent("title ·");
    expect(strength).not.toHaveTextContent("完整力量训练说明很长");

    fireEvent.click(easyRun);
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Easy run",
    );
    expect(
      screen.getByTestId("workout-dialog-selection"),
    ).not.toHaveTextContent("Strength B");

    fireEvent.click(strength);
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Strength B",
    );
    expect(
      screen.getByTestId("workout-dialog-selection"),
    ).not.toHaveTextContent("Easy run");
  });

  it("restores an embedded workout by its plan position across calendar layouts", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-22"
        workoutSelection={{ key: "1-5-2", onChange }}
      />,
    );
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Strength B",
    );
    rerender(
      <CoachPlanDraftCalendarPreview
        draft={draft}
        startDate="2026-11-22"
        firstDayOfWeek={7}
        variant="embedded"
        workoutSelection={{ key: "1-5-2", onChange }}
      />,
    );
    expect(screen.getByTestId("workout-dialog-selection")).toHaveTextContent(
      "Strength B",
    );
    const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
    fireEvent.click(
      within(mobile).getByRole("button", { name: /Easy run · S1/ }),
    );
    expect(onChange).toHaveBeenCalledWith("1-5-1");
  });
});

it("shows a growing read-only calendar, retains accepted courses after failure without pending labels", () => {
  const generation = {
    version: 1 as const,
    assessmentId: "a",
    startDate: "2026-11-30",
    periodWeeks: 44,
    completedThroughWeek: 0,
    draft: { title: "Plan", periodWeeks: 44, workouts: [] },
  };
  const { rerender } = render(
    <CoachPlanGenerationCalendar generation={generation} status="running" />,
  );
  expect(screen.queryByText("pending")).toBeNull();
  const accepted = {
    ...generation,
    completedThroughWeek: 1,
    draft: {
      ...generation.draft,
      workouts: [
        {
          weekIndex: 1,
          dayIndex: 1,
          text: "work 30m",
          name: "Accepted run",
          sportType: "RUN",
        },
      ],
    },
  };
  rerender(
    <CoachPlanGenerationCalendar generation={accepted} status="failed" />,
  );
  expect(
    within(screen.getByTestId("coach-plan-draft-mobile-calendar")).getAllByText(
      "Accepted run",
    ).length,
  ).toBeGreaterThan(0);
  expect(screen.getByRole("status").textContent).toBe("paused 2");
  expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
});

it("keeps accepted courses visible for a midweek start before the next natural week", () => {
  const generation = {
    version: 1 as const,
    assessmentId: "a",
    startDate: "2026-11-18",
    periodWeeks: 44,
    completedThroughWeek: 1,
    draft: {
      title: "Plan",
      periodWeeks: 44,
      workouts: [
        {
          weekIndex: 1,
          dayIndex: 1,
          text: "work 30m",
          name: "Wednesday accepted run",
          sportType: "RUN",
        },
      ],
    },
  };
  render(
    <CoachPlanGenerationCalendar generation={generation} status="failed" />,
  );
  const mobile = screen.getByTestId("coach-plan-draft-mobile-calendar");
  expect(
    within(mobile).getAllByText("Wednesday accepted run").length,
  ).toBeGreaterThan(0);
  expect(within(mobile).getByText("2026-11-18")).toBeInTheDocument();
});
