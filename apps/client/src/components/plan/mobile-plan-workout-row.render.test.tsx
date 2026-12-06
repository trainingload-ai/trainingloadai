import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlanWorkout } from "@/api/plans";
import { MobilePlanWorkoutRow } from "./mobile-plan-workout-row";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

const workout = {
  id: "endurance", planId: "plan", dayOffset: 0, weekIndex: 1,
  dayIndex: 1, sessionIndex: 1, scheduledDate: "2026-12-05",
  name: "Easy run", text: "work 30m", sportType: "RUN",
  structureKind: "ENDURANCE", dslVersion: 1,
  structure: { kind: "ENDURANCE", version: 1, blocks: [
    { type: "work", steps: [{ duration: 1800, stepKind: "WORK" }] },
  ] },
  summary: { kind: "ENDURANCE", durationSeconds: 1800, stepCount: 1, hardSession: false },
  status: "PLANNED",
} satisfies PlanWorkout;

describe("MobilePlanWorkoutRow chart visibility", () => {
  it.each(["Rest day", "Not generated", "No sessions"])("does not invent a chart for %s", (emptyTitle) => {
    render(<MobilePlanWorkoutRow workout={null} emptyTitle={emptyTitle} emptyDetail="No planned training" showDateBlock={false} />);
    expect(screen.getByText(emptyTitle)).toBeVisible();
    expect(screen.queryByTestId("workout-mini-chart")).toBeNull();
  });

  it("retains the real endurance preview", () => {
    render(<MobilePlanWorkoutRow workout={workout} emptyTitle="Rest day" emptyDetail="" showDateBlock={false} />);
    expect(screen.getByTestId("workout-mini-chart")).toBeVisible();
  });

  it("respects explicit chart suppression for real workouts", () => {
    render(<MobilePlanWorkoutRow workout={workout} emptyTitle="Rest day" emptyDetail="" showChart={false} />);
    expect(screen.queryByTestId("workout-mini-chart")).toBeNull();
  });
});
