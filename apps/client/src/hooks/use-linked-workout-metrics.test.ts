import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLinkedWorkoutMetrics } from "./use-linked-workout-metrics";

describe("useLinkedWorkoutMetrics", () => {
  it("computes linked-only metrics for the anchor natural week using user timezone", () => {
    const { result } = renderHook(() =>
      useLinkedWorkoutMetrics({
        workouts: [
          {
            id: "w-1",
            status: "DONE",
            scheduledDate: "2026-12-07",
            estimatedLoad: 50,
            links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 55 }],
          },
          {
            id: "w-2",
            status: "DONE",
            scheduledDate: "2026-12-08",
            estimatedLoad: 60,
            links: [],
          },
        ],
        anchorDateKey: "2026-12-09",
        todayKey: "2026-12-11",
        timeZone: "Asia/Shanghai",
      }),
    );

    expect(result.current.todayKey).toBe("2026-12-11");
    expect(result.current.timeZone).toBe("Asia/Shanghai");
    expect(result.current.metrics.plannedCount).toBe(2);
    expect(result.current.metrics.completedCount).toBe(1);
    expect(result.current.metrics.completionRate).toBe(50);
    expect(result.current.metrics.plannedLoad).toBe(110);
    expect(result.current.metrics.actualLoad).toBe(55);
  });

  it("uses all activities load when activities or dailyActualLoadByDate is supplied", () => {
    const { result } = renderHook(() =>
      useLinkedWorkoutMetrics({
        workouts: [
          {
            id: "w-1",
            status: "DONE",
            scheduledDate: "2026-12-07",
            estimatedLoad: 50,
            links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 55 }],
          },
          {
            id: "w-2",
            status: "DONE",
            scheduledDate: "2026-12-08",
            estimatedLoad: 60,
            links: [],
          },
        ],
        activities: [
          { dateKey: "2026-12-07", load: 55 },
          { dateKey: "2026-12-08", load: 45 },
          { dateKey: "2026-12-09", load: 30 },
        ],
        anchorDateKey: "2026-12-09",
        todayKey: "2026-12-11",
        timeZone: "Asia/Shanghai",
      }),
    );

    expect(result.current.metrics.plannedCount).toBe(2);
    expect(result.current.metrics.completedCount).toBe(1);
    expect(result.current.metrics.completionRate).toBe(50);
    expect(result.current.metrics.plannedLoad).toBe(110);
    expect(result.current.metrics.actualLoad).toBe(130);
  });
});
