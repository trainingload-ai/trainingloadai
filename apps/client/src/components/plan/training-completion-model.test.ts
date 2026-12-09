import { describe, expect, it } from "vitest";
import { buildTrainingCompletion } from "./training-completion-model";

describe("training completion", () => {
  it("excludes future sessions from the completion rate while retaining the weekly schedule", () => {
    const result = buildTrainingCompletion(
      [
        { scheduledDateKey: "2026-12-07", status: "DONE" },
        { scheduledDateKey: "2026-12-08", status: "PLANNED" },
        { scheduledDateKey: "2026-12-10", status: "PLANNED" },
        { scheduledDateKey: "2026-12-13", status: "PLANNED" },
      ],
      "2026-12-08",
    );
    expect(result.scheduled).toBe(4);
    expect(result.completed).toBe(1);
    expect(result.dueCount).toBe(2);
    expect(result.completionPercent).toBe(50);
  });

  it("keeps a missing completion rate distinct from zero percent", () => {
    const result = buildTrainingCompletion(
      [{ scheduledDateKey: "2026-12-10", status: "PLANNED" }],
      "2026-12-08",
    );
    expect(result.completionPercent).toBeNull();
    expect(result.dueCount).toBe(0);
    expect(result.recentCompleted).toBe(0);
  });

  it("counts multiple completed sessions per day without counting moved originals or undated templates", () => {
    const result = buildTrainingCompletion(
      [
        { scheduledDateKey: "2026-11-11", status: "DONE" },
        { scheduledDateKey: "2026-11-11", status: "DONE" },
        { scheduledDateKey: "2026-11-10", status: "DONE" },
        { scheduledDateKey: "2026-12-07", status: "DONE" },
        {
          scheduledDateKey: "2026-12-07",
          status: "SKIPPED",
          displayKind: "moved",
        },
        { scheduledDateKey: null, status: "DONE" },
      ],
      "2026-12-08",
    );
    expect(result.recent).toHaveLength(28);
    expect(result.recentCompleted).toBe(3);
    expect(result.recentTrainingDays).toBe(2);
    expect(result.scheduled).toBe(1);
    expect(result.completionPercent).toBe(100);
  });
});
