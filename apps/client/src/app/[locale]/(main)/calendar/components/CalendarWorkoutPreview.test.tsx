import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanWorkout } from "@/api/plans";
import { CalendarWorkoutPreview } from "./CalendarWorkoutPreview";

const localeState = vi.hoisted(() => ({ locale: "en" }));

vi.mock("next-intl", () => ({
  useLocale: () => localeState.locale,
  useTranslations: () => (key: string, values?: { count: number }) =>
    key === "moreExercises" ? `+ ${values?.count} more exercises` : key,
}));
vi.mock("@/components/plan/mobile-plan-workout-row", () => ({
  WorkoutMiniChart: () => <div data-testid="workout-chart" />,
}));
afterEach(cleanup);

const workout = {
  id: "run-one",
  sportType: "RUN",
  notes: "Keep your effort conversational.\nFinish with a relaxed cooldown.",
  estimatedLoad: 44,
  summary: {
    kind: "ENDURANCE",
    durationSeconds: 2700,
    stepCount: 1,
    hardSession: false,
  },
  structure: {
    kind: "ENDURANCE",
    version: 1,
    blocks: [
      {
        type: "work",
        steps: [
          {
            duration: 2700,
            durationMeta: { kind: "DISTANCE", value: 8, unit: "KILOMETERS" },
          },
        ],
      },
    ],
  },
} as PlanWorkout;

describe("calendar card density", () => {
  it.each(["expanded", "medium", "compact"] as const)(
    "keeps title and all metrics in %s cards",
    (density) => {
      render(
        <CalendarWorkoutPreview
          workout={workout}
          title="Easy run"
          density={density}
        />,
      );
      expect(screen.getByText("Easy run")).toBeVisible();
      expect(document.querySelector("[data-workout-origin]")).toBeNull();
      expect(screen.getByText("45m")).toBeVisible();
      expect(screen.getByText("8.00km")).toBeVisible();
      expect(screen.getByText("44 Load")).toBeVisible();
      const desc = screen.queryByText(/Keep your effort conversational/);
      expect(desc).toBe(
        density === "expanded"
          ? screen.getByText(/Keep your effort conversational/)
          : null,
      );
      if (desc) {
        expect(desc.className.split(/\s+/)).not.toContain("hidden");
        expect(desc.className).toContain("@max-");
      }
      const chart = screen.queryByTestId("workout-chart");
      expect(chart).toBe(
        density === "compact" ? null : screen.getByTestId("workout-chart"),
      );
      if (chart?.parentElement) {
        expect(chart.parentElement.className.split(/\s+/)).not.toContain("hidden");
        expect(chart.parentElement.className).toContain("@max-");
      }
    },
  );

  it("previews at most three strength exercises and keeps the full list in the inspector", () => {
    const strength = {
      ...workout,
      structure: {
        kind: "STRENGTH",
        version: 1,
        exercises: [
          { name: "Squat" },
          { name: "Row" },
          { name: "Lunge" },
          { name: "Calf raise" },
        ],
      },
    } as PlanWorkout;
    const { rerender } = render(
      <CalendarWorkoutPreview
        workout={strength}
        title="Strength"
        density="expanded"
      />,
    );
    expect(screen.getByText("· Squat")).toBeVisible();
    expect(screen.getByText("· Lunge")).toBeVisible();
    expect(screen.queryByText("· Calf raise")).not.toBeInTheDocument();
    expect(screen.getByText("+ 1 more exercises")).toBeVisible();
    rerender(
      <CalendarWorkoutPreview
        workout={strength}
        title="Strength"
        density="medium"
      />,
    );
    expect(screen.queryByText("· Calf raise")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Keep your effort conversational/),
    ).not.toBeInTheDocument();
  });

  it("displays localized load unit in Chinese instead of TSS", () => {
    localeState.locale = "zh";
    try {
      render(
        <CalendarWorkoutPreview
          workout={workout}
          title="轻松跑"
          density="expanded"
        />,
      );
      expect(screen.getByText("44 负荷")).toBeVisible();
      expect(screen.queryByText("44 TSS")).not.toBeInTheDocument();
    } finally {
      localeState.locale = "en";
    }
  });

  it("keeps a single labeled spark beside the duration on read-only AI workouts", () => {
    const externalWorkout = {
      ...workout,
      origin: "EXTERNAL_AI",
    } as PlanWorkout;
    const { container } = render(
      <CalendarWorkoutPreview
        workout={externalWorkout}
        title="AI Tempo"
        density="expanded"
        draggable
      />,
    );
    const badge = screen.getByRole("img", {
      name: "workoutOrigin.externalAiTooltip",
    });
    expect(badge).toHaveAttribute("data-workout-origin", "EXTERNAL_AI");
    expect(badge.querySelectorAll("svg")).toHaveLength(1);
    expect(badge).toHaveTextContent(/^$/);
    expect(badge.parentElement).toBe(screen.getByText("45m").parentElement);
    expect(container.querySelector(".cursor-grab")).toBeNull();
  });

  it("keeps the source accessible without a chart or planned metrics", () => {
    render(
      <CalendarWorkoutPreview
        workout={{
          ...workout,
          origin: "THIRD_PARTY",
          structureKind: "FREEFORM",
          structure: { kind: "FREEFORM", version: 1, text: "Easy" },
          summary: { kind: "FREEFORM", durationSeconds: null, hardSession: null },
          estimatedLoad: null,
        }}
        title="Imported workout"
      />,
    );
    expect(screen.queryByTestId("workout-chart")).toBeNull();
    expect(
      screen.getByRole("img", { name: "workoutOrigin.thirdPartyTooltip" }),
    ).toBeVisible();
  });

  it("keeps the third-party logo and provider tooltip outside the compact header", () => {
    const intervalsWorkout = {
      ...workout,
      origin: "THIRD_PARTY",
      sourceProvider: "intervals_icu",
    } as PlanWorkout;
    const { container } = render(
      <CalendarWorkoutPreview
        workout={intervalsWorkout}
        title="Intervals Sweetspot"
        density="compact"
        draggable
      />,
    );
    const titleEl = container.querySelector("[data-calendar-workout-title]");
    const badge = screen.getByRole("img", {
      name: "workoutOrigin.thirdPartyTooltipFromProvider",
    });
    expect(badge).toHaveAttribute("data-workout-origin", "THIRD_PARTY");
    expect(badge).toHaveAttribute(
      "data-workout-source-provider",
      "intervals_icu",
    );
    expect(titleEl?.parentElement).not.toContainElement(badge);
    expect(badge.querySelector("svg")).toBeNull();
    expect(
      badge.querySelector('[data-provider-logo="intervals_icu"]'),
    ).toBeTruthy();
    expect(container.querySelector(".cursor-grab")).toBeNull();
  });
});
