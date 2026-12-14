import { describe, expect, it } from "vitest";
import type { Activity } from "@/api/activities";
import type { PlanWorkout, PlanWorkoutLink } from "@/api/plans";
import {
  formatCalendarSummaryDistance,
  formatCalendarSummaryDuration,
  summarizeCalendarWeek,
} from "./calendar-week-summary";

const dates = ["2026-12-07", "2026-12-08"];
const planned = (
  durationSeconds: number | null,
  blocks: unknown[] = [],
  overrides: Partial<PlanWorkout> = {},
) =>
  ({
    sportType: "RUN",
    status: "PLANNED",
    estimatedLoad: 60,
    summary: { kind: "ENDURANCE", durationSeconds },
    structure: { kind: "ENDURANCE", version: 1, blocks },
    links: [],
    ...overrides,
  }) as PlanWorkout;
const distanceBlock = (value: number, unit: string) => ({
  type: "work",
  steps: [{ duration: 0, durationMeta: { kind: "DISTANCE", value, unit } }],
});

describe("calendar weekly actual and planned metrics", () => {
  it("aggregates all-activity load and linked completion within the week while keeping duration/distance totals", () => {
    const summary = summarizeCalendarWeek(
      dates,
      {
        [dates[0]]: [
          {
            sportType: "RUN",
            timerTime: 3600,
            duration: 4000,
            distance: 8000,
            load: 50,
          } as Activity,
        ],
        [dates[1]]: [{ sportType: "SWIM", elapsedTime: 3180, distance: 2000, load: 31 }],
        "2026-12-09": [{ duration: 9000, distance: 99999, load: 999 }],
      },
      {
        [dates[0]]: [
          planned(
            3600,
            [
              distanceBlock(2, "KILOMETERS"),
              {
                type: "repeat",
                count: 3,
                children: [
                  distanceBlock(1000, "METERS"),
                  distanceBlock(200, "METERS"),
                ],
              },
            ],
            {
              status: "DONE",
              links: [
                {
                  role: "PRIMARY",
                  unlinkedAt: null,
                  actualLoad: 50,
                } as PlanWorkoutLink,
              ],
            },
          ),
        ],
        [dates[1]]: [
          planned(5460, [distanceBlock(2, "KILOMETERS")], {
            status: "DONE",
            links: [
              {
                role: "PRIMARY",
                unlinkedAt: null,
                actualLoad: 31,
              } as PlanWorkoutLink,
            ],
          }),
        ],
      },
      { [dates[0]]: 62, [dates[1]]: 31, "2026-12-09": 999 },
    );
    expect(summary).toMatchObject({
      totalLoad: 93,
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

  it("counts unlinked activity load while still excluding unlinked DONE workouts from completion", () => {
    const summary = summarizeCalendarWeek(
      dates,
      {
        [dates[0]]: [
          { sportType: "RUN", duration: 1800, distance: 5000, load: 45 } as Activity,
        ],
      },
      {
        [dates[0]]: [planned(1800, [], { status: "DONE", links: [] })],
      },
      { [dates[0]]: 88 },
    );
    expect(summary.totalLoad).toBe(88);
    expect(summary.completedCount).toBe(0);
    expect(summary.plannedCount).toBe(1);
    expect(summary.plannedLoad).toBe(60);

    const fromActivities = summarizeCalendarWeek(
      dates,
      {
        [dates[0]]: [
          { sportType: "RUN", duration: 1800, distance: 5000, load: 45 } as Activity,
        ],
      },
      {
        [dates[0]]: [planned(1800, [], { status: "DONE", links: [] })],
      },
    );
    expect(fromActivities.totalLoad).toBe(45);
    expect(fromActivities.completedCount).toBe(0);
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
