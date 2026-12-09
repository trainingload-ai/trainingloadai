import { describe, expect, it } from "vitest";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import {
  formatCalendarSummaryDistance,
  formatCalendarSummaryDuration,
  summarizeCalendarWeek,
} from "./calendar-week-summary";

const dates = ["2026-12-07", "2026-12-08"];
const planned = (durationSeconds: number | null, blocks: unknown[] = []) =>
  ({
    sportType: "RUN",
    estimatedLoad: 60,
    summary: { kind: "ENDURANCE", durationSeconds },
    structure: { kind: "ENDURANCE", version: 1, blocks },
  }) as PlanWorkout;
const distanceBlock = (value: number, unit: string) => ({
  type: "work",
  steps: [{ duration: 0, durationMeta: { kind: "DISTANCE", value, unit } }],
});

describe("calendar weekly actual and planned metrics", () => {
  it("aggregates both sides within the week and counts repeated distance prescriptions", () => {
    const summary = summarizeCalendarWeek(
      dates,
      {
        [dates[0]]: [
          {
            sportType: "RUN",
            timerTime: 3600,
            duration: 4000,
            distance: 8000,
          } as Activity,
        ],
        [dates[1]]: [{ sportType: "SWIM", elapsedTime: 3180, distance: 2000 }],
        "2026-12-09": [{ duration: 9000, distance: 99999 }],
      },
      {
        [dates[0]]: [
          planned(3600, [
            distanceBlock(2, "KILOMETERS"),
            {
              type: "repeat",
              count: 3,
              children: [
                distanceBlock(1000, "METERS"),
                distanceBlock(200, "METERS"),
              ],
            },
          ]),
        ],
        [dates[1]]: [planned(5460, [distanceBlock(2, "KILOMETERS")])],
      },
      { [dates[0]]: 50, [dates[1]]: 31 },
    );
    expect(summary).toMatchObject({
      totalLoad: 81,
      plannedLoad: 120,
      completedCount: 2,
      plannedCount: 2,
      totalDurationSec: 6780,
      plannedDurationSec: 9060,
      totalDistanceMeters: 10000,
      plannedDistanceMeters: 7600,
    });
    expect(formatCalendarSummaryDuration(summary.totalDurationSec)).toBe(
      "1h53m",
    );
    expect(formatCalendarSummaryDuration(summary.plannedDurationSec)).toBe(
      "2h31m",
    );
    expect(formatCalendarSummaryDistance(summary.plannedDistanceMeters)).toBe(
      "7.6 km",
    );
  });

  it("keeps unavailable planned targets unknown instead of presenting partial totals", () => {
    const summary = summarizeCalendarWeek(
      dates,
      {},
      {
        [dates[0]]: [
          planned(2700),
          planned(null, [distanceBlock(5, "KILOMETERS")]),
        ],
      },
    );
    expect(summary.plannedDurationSec).toBeNull();
    expect(summary.plannedDistanceMeters).toBeNull();
    expect(formatCalendarSummaryDuration(summary.plannedDurationSec)).toBe("—");
    expect(formatCalendarSummaryDistance(summary.plannedDistanceMeters)).toBe(
      "—",
    );
  });

  it("does not invalidate distance totals for strength sessions without a distance target", () => {
    const strength = {
      ...planned(1800),
      structure: { kind: "STRENGTH", version: 1, exercises: [] },
    } as PlanWorkout;
    const summary = summarizeCalendarWeek(
      dates,
      {},
      {
        [dates[0]]: [strength, planned(2700, [distanceBlock(5, "KILOMETERS")])],
      },
    );
    expect(summary.plannedDistanceMeters).toBe(5000);
    expect(summary.plannedDurationSec).toBe(4500);
  });

  it("keeps empty weeks and invalid actual values finite, and rounds hour boundaries correctly", () => {
    const summary = summarizeCalendarWeek(
      dates,
      { [dates[0]]: [{ duration: NaN, distance: -50 }] },
      {},
      { [dates[0]]: Infinity },
    );
    expect(summary.totalDurationSec).toBe(0);
    expect(summary.totalDistanceMeters).toBe(0);
    expect(summary.totalLoad).toBe(0);
    expect(formatCalendarSummaryDuration(3599)).toBe("1h0m");
    expect(formatCalendarSummaryDistance(0)).toBe("0 km");
  });
});
