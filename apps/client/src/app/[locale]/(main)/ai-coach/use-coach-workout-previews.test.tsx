import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  parseWorkoutDefinitions,
  type ResolvedWorkoutDefinition,
} from "@/api/workout";
import type { CoachPlanDraft } from "@/lib/coach-plan-draft";
import { useCoachWorkoutPreviews } from "./use-coach-workout-previews";

vi.mock("@/api/workout", () => ({ parseWorkoutDefinitions: vi.fn() }));
const parse = vi.mocked(parseWorkoutDefinitions);
const workout = (text: string, weekIndex = 1) => ({
  weekIndex,
  dayIndex: 1,
  sportType: "RUN",
  text,
});
const draft = (workouts: CoachPlanDraft["workouts"]): CoachPlanDraft => ({
  title: "Preview",
  periodWeeks: 44,
  workouts,
});
const resolved = (text: string) =>
  ({
    kind: "ENDURANCE",
    structure: { kind: "ENDURANCE", version: 1, blocks: [] },
    text,
    summary: { kind: "ENDURANCE" },
    warnings: [],
    version: 1,
  }) as unknown as ResolvedWorkoutDefinition;

describe("generation workout previews", () => {
  it("deduplicates identical text and only parses new courses as weeks arrive, even during a pending request", async () => {
    let finish!: (value: ResolvedWorkoutDefinition[]) => void;
    parse.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    parse.mockImplementation(async (inputs) =>
      inputs.map((input) =>
        resolved(input.source === "TEXT" ? input.text : ""),
      ),
    );
    const original = draft([workout("work 30m"), workout("work 30m", 2)]);
    const { result, rerender } = renderHook(
      ({ value }) => useCoachWorkoutPreviews(value),
      { initialProps: { value: original } },
    );
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0][0]).toHaveLength(1);
    rerender({ value: draft([...original.workouts, workout("work 40m", 3)]) });
    await act(async () => finish([resolved("work 30m")]));
    await waitFor(() =>
      expect(result.current.workouts[2].structure).toBeDefined(),
    );
    expect(parse).toHaveBeenCalledTimes(2);
    expect(parse.mock.calls[1][0]).toEqual([
      { kind: "ENDURANCE", version: 1, source: "TEXT", text: "work 40m" },
    ]);
    expect(original.workouts[0]).not.toHaveProperty("structure");
  });

  it("uses bounded batches and keeps readable courses after parse failures without a retry loop", async () => {
    parse.mockReset().mockRejectedValue(new Error("unavailable"));
    const value = draft(
      Array.from({ length: 12 }, (_, index) => workout(`work ${index + 20}m`)),
    );
    const { result, rerender } = renderHook(
      ({ value }) => useCoachWorkoutPreviews(value),
      { initialProps: { value } },
    );
    await waitFor(() => expect(parse).toHaveBeenCalledTimes(2));
    expect(parse.mock.calls.map(([batch]) => batch.length)).toEqual([10, 2]);
    rerender({ value: { ...value } });
    expect(result.current.workouts).toEqual(value.workouts);
    expect(parse).toHaveBeenCalledTimes(2);
  });
});
