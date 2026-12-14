import { describe, expect, it } from "vitest";
import {
  buildDailyActualLoadMap,
  computeLinkedWeekMetrics,
  computeLinkedWorkoutMetrics,
  computeScheduledThroughDate,
  getNaturalWeekDateKeys,
  resolveLocalTodayDateKey,
  toLocalCalendarDateKey,
  type LinkedWorkoutMetricsInput,
} from "./linked-workout-metrics";

function makeWorkout(
  overrides: Partial<LinkedWorkoutMetricsInput> = {},
): LinkedWorkoutMetricsInput {
  return {
    id: "w-1",
    status: "PLANNED",
    scheduledDate: "2026-12-08",
    estimatedLoad: 60,
    links: [],
    ...overrides,
  };
}

describe("linked-workout-metrics", () => {
  const weekAnchor = "2026-12-09"; // Wednesday of 2026-12-07..2026-12-13

  it("excludes unlinked DONE workouts, secondary links, and unlinked records from completion and actual load", () => {
    const workouts: LinkedWorkoutMetricsInput[] = [
      // DONE with active PRIMARY link -> counts
      makeWorkout({
        id: "linked-done",
        status: "DONE",
        scheduledDate: "2026-12-07",
        estimatedLoad: 50,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 54 }],
      }),
      // DONE without any link -> planned only, NOT completed, actualLoad 0
      makeWorkout({
        id: "unlinked-done",
        status: "DONE",
        scheduledDate: "2026-12-08",
        estimatedLoad: 70,
        links: [],
      }),
      // DONE with only a SECONDARY link -> NOT completed, actualLoad 0
      makeWorkout({
        id: "secondary-only",
        status: "DONE",
        scheduledDate: "2026-12-09",
        estimatedLoad: 40,
        links: [{ role: "SECONDARY", unlinkedAt: null, actualLoad: 45 }],
      }),
      // DONE with a previously unlinked PRIMARY link -> NOT completed, actualLoad 0
      makeWorkout({
        id: "soft-unlinked",
        status: "DONE",
        scheduledDate: "2026-12-10",
        estimatedLoad: 65,
        links: [
          {
            role: "PRIMARY",
            unlinkedAt: "2026-12-10T10:00:00Z",
            actualLoad: 62,
          },
        ],
      }),
    ];

    const summary = computeLinkedWeekMetrics({
      workouts,
      anchorDateKey: weekAnchor,
      todayKey: "2026-12-11",
    });

    expect(summary.plannedCount).toBe(4);
    expect(summary.completedCount).toBe(1);
    expect(summary.completionRate).toBe(25);
    expect(summary.plannedLoad).toBe(225);
    expect(summary.actualLoad).toBe(54);
    expect(summary.byDate["2026-12-07"]).toEqual({
      dateKey: "2026-12-07",
      plannedCount: 1,
      completedCount: 1,
      plannedLoad: 50,
      actualLoad: 54,
    });
    expect(summary.byDate["2026-12-08"]).toEqual({
      dateKey: "2026-12-08",
      plannedCount: 1,
      completedCount: 0,
      plannedLoad: 70,
      actualLoad: 0,
    });
  });

  it("handles partial linking on a multi-session day and ignores MOVED or original snapshots", () => {
    const workouts: LinkedWorkoutMetricsInput[] = [
      makeWorkout({
        id: "am-run",
        status: "DONE",
        scheduledDate: "2026-12-08",
        estimatedLoad: 74,
        links: [
          { role: "SECONDARY", unlinkedAt: null, actualLoad: 99 },
          { role: "PRIMARY", unlinkedAt: null, actualLoad: 78 },
        ],
      }),
      makeWorkout({
        id: "pm-strength",
        status: "PLANNED",
        scheduledDate: "2026-12-08",
        estimatedLoad: 22,
        links: [],
      }),
      makeWorkout({
        id: "moved-ghost",
        status: "MOVED",
        scheduledDate: "2026-12-09",
        estimatedLoad: 80,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 80 }],
      }),
      makeWorkout({
        id: "original:w-1",
        status: "DONE",
        scheduledDate: "2026-12-09",
        estimatedLoad: 90,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 90 }],
      }),
    ];

    const summary = computeLinkedWeekMetrics({
      workouts,
      anchorDateKey: weekAnchor,
      todayKey: "2026-12-11",
    });

    expect(summary.plannedCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.completionRate).toBe(50);
    expect(summary.plannedLoad).toBe(96);
    expect(summary.actualLoad).toBe(78);
    expect(summary.byDate["2026-12-08"]).toEqual({
      dateKey: "2026-12-08",
      plannedCount: 2,
      completedCount: 1,
      plannedLoad: 96,
      actualLoad: 78,
    });
    expect(summary.byDate["2026-12-09"].plannedCount).toBe(0);
  });

  it("respects strict Monday-Sunday cross-week boundaries", () => {
    const dateKeys = getNaturalWeekDateKeys("2026-12-13"); // Sunday
    expect(dateKeys).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);

    const workouts: LinkedWorkoutMetricsInput[] = [
      // Previous Sunday (outside week)
      makeWorkout({
        id: "prev-sun",
        status: "DONE",
        scheduledDate: "2026-12-06",
        estimatedLoad: 100,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 110 }],
      }),
      // Monday (inside week)
      makeWorkout({
        id: "this-mon",
        status: "DONE",
        scheduledDate: "2026-12-07",
        estimatedLoad: 48,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 52 }],
      }),
      // Sunday (inside week)
      makeWorkout({
        id: "this-sun",
        status: "PLANNED",
        scheduledDate: "2026-12-13",
        estimatedLoad: 138,
        links: [],
      }),
      // Next Monday (outside week)
      makeWorkout({
        id: "next-mon",
        status: "DONE",
        scheduledDate: "2026-12-14",
        estimatedLoad: 42,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 44 }],
      }),
    ];

    const summary = computeLinkedWorkoutMetrics({
      workouts,
      dateKeys,
      todayKey: "2026-12-11",
    });

    expect(summary.plannedCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.plannedLoad).toBe(186);
    expect(summary.actualLoad).toBe(52);
    expect(summary.plannedLoadSoFar).toBe(48);
    expect(summary.actualLoadSoFar).toBe(52);
    expect(summary.paceReference).toBe("yesterday");
    expect(summary.paceDeltaPct).toBe(8);
  });

  it("resolves timestamps and todayKey according to user local timezone while preserving civil dates", () => {
    // 2026-12-06T23:30:00Z is Monday 2026-12-07 07:30 in Asia/Shanghai,
    // but Sunday 2026-12-06 15:30 in America/Los_Angeles.
    const instant = new Date("2026-12-06T23:30:00.000Z");
    expect(resolveLocalTodayDateKey("Asia/Shanghai", instant)).toBe(
      "2026-12-07",
    );
    expect(resolveLocalTodayDateKey("America/Los_Angeles", instant)).toBe(
      "2026-12-06",
    );

    // Date-only strings and Prisma @db.Date UTC-midnight values never shift backward.
    expect(toLocalCalendarDateKey("2026-12-07", "America/Los_Angeles")).toBe(
      "2026-12-07",
    );
    expect(
      toLocalCalendarDateKey("2026-12-07T00:00:00.000Z", "America/Los_Angeles"),
    ).toBe("2026-12-07");

    // Non-midnight timestamps resolve to the user's local calendar day.
    const timestampedWorkout = makeWorkout({
      id: "tz-boundary",
      status: "DONE",
      scheduledDate: "2026-12-06T23:30:00.000Z",
      estimatedLoad: 60,
      links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 64 }],
    });

    const shanghaiWeek = computeLinkedWeekMetrics({
      workouts: [timestampedWorkout],
      anchorDateKey: "2026-12-09", // Mon 12/07 .. Sun 12/13
      timeZone: "Asia/Shanghai",
    });
    expect(shanghaiWeek.plannedCount).toBe(1);
    expect(shanghaiWeek.completedCount).toBe(1);
    expect(shanghaiWeek.actualLoad).toBe(64);
    expect(shanghaiWeek.byDate["2026-12-07"].completedCount).toBe(1);

    const laWeek = computeLinkedWeekMetrics({
      workouts: [timestampedWorkout],
      anchorDateKey: "2026-12-09", // Mon 12/07 .. Sun 12/13
      timeZone: "America/Los_Angeles",
    });
    // In LA it falls on Sunday 2026-12-06 (previous week).
    expect(laWeek.plannedCount).toBe(0);
    expect(laWeek.completedCount).toBe(0);
    expect(laWeek.actualLoad).toBe(0);
  });

  it("includes today in pace reference when today already has linked load", () => {
    const workouts: LinkedWorkoutMetricsInput[] = [
      makeWorkout({
        id: "mon",
        status: "DONE",
        scheduledDate: "2026-12-07",
        estimatedLoad: 50,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 50 }],
      }),
      makeWorkout({
        id: "fri-today",
        status: "DONE",
        scheduledDate: "2026-12-11",
        estimatedLoad: 50,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 60 }],
      }),
      makeWorkout({
        id: "sun-future",
        status: "PLANNED",
        scheduledDate: "2026-12-13",
        estimatedLoad: 100,
        links: [],
      }),
    ];

    const summary = computeLinkedWeekMetrics({
      workouts,
      anchorDateKey: "2026-12-11",
      todayKey: "2026-12-11",
    });

    expect(summary.paceReference).toBe("today");
    expect(summary.plannedLoadSoFar).toBe(100);
    expect(summary.actualLoadSoFar).toBe(110);
    expect(summary.paceDeltaPct).toBe(10);
  });

  it("computes scheduledThroughDate as the max published date >= today", () => {
    const workouts: LinkedWorkoutMetricsInput[] = [
      makeWorkout({ id: "past", scheduledDate: "2026-12-09" }),
      makeWorkout({ id: "today", scheduledDate: "2026-12-11" }),
      makeWorkout({ id: "next-thu", scheduledDate: "2026-12-17" }),
      makeWorkout({ id: "moved-later", status: "MOVED", scheduledDate: "2026-12-25" }),
    ];

    expect(computeScheduledThroughDate(workouts, "2026-12-11")).toBe("2026-12-17");
    expect(computeScheduledThroughDate([workouts[0]], "2026-12-11")).toBeNull();
  });

  it("sums all activities (including unlinked free workouts) for actualLoad while keeping completion linked-only", () => {
    const workouts: LinkedWorkoutMetricsInput[] = [
      makeWorkout({
        id: "linked-done",
        status: "DONE",
        scheduledDate: "2026-12-07",
        estimatedLoad: 50,
        links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 54 }],
      }),
      makeWorkout({
        id: "unlinked-done",
        status: "DONE",
        scheduledDate: "2026-12-08",
        estimatedLoad: 70,
        links: [],
      }),
      makeWorkout({
        id: "planned-wed",
        status: "PLANNED",
        scheduledDate: "2026-12-09",
        estimatedLoad: 60,
        links: [],
      }),
    ];

    const summary = computeLinkedWeekMetrics({
      workouts,
      activities: [
        // Linked activity on Mon
        { startTime: "2026-12-07T08:00:00+08:00", load: 54 },
        // Unlinked free workout on Mon
        { startTime: "2026-12-07T18:30:00+08:00", load: 26 },
        // Unlinked free workout on Tue (no linked workout)
        { startTime: "2026-12-08T07:00:00+08:00", load: 40 },
        // Unlinked free workout on Thu (rest day with no planned workout)
        { dateKey: "2026-12-10", load: 35 },
        // Outside week -> ignored
        { dateKey: "2026-12-14", load: 100 },
      ],
      anchorDateKey: weekAnchor,
      todayKey: "2026-12-11",
      timeZone: "Asia/Shanghai",
    });

    // Completion count & rate remain strictly linked-only
    expect(summary.plannedCount).toBe(3);
    expect(summary.completedCount).toBe(1);
    expect(summary.completionRate).toBe(33);
    // Planned load unchanged
    expect(summary.plannedLoad).toBe(180);
    // Actual load includes ALL activities (54 + 26 + 40 + 35 = 155)
    expect(summary.actualLoad).toBe(155);
    expect(summary.byDate["2026-12-07"].actualLoad).toBe(80);
    expect(summary.byDate["2026-12-08"].actualLoad).toBe(40);
    expect(summary.byDate["2026-12-08"].completedCount).toBe(0);
    expect(summary.byDate["2026-12-10"].actualLoad).toBe(35);
    expect(summary.byDate["2026-12-10"].plannedCount).toBe(0);
    expect(summary.actualLoadSoFar).toBe(155);
  });

  it("supports pre-aggregated dailyActualLoadByDate map (e.g. PMC daily values)", () => {
    const map = buildDailyActualLoadMap(
      [
        { date: "2026-12-07", value: 62 },
        { date: "2026-12-09", value: 48 },
        { date: "2026-12-11", value: 30 },
      ],
      { timeZone: "Asia/Shanghai" },
    );

    const summary = computeLinkedWeekMetrics({
      workouts: [
        makeWorkout({
          id: "mon-done",
          status: "DONE",
          scheduledDate: "2026-12-07",
          estimatedLoad: 60,
          links: [{ role: "PRIMARY", unlinkedAt: null, actualLoad: 40 }],
        }),
        makeWorkout({
          id: "fri-planned",
          status: "PLANNED",
          scheduledDate: "2026-12-11",
          estimatedLoad: 50,
          links: [],
        }),
      ],
      dailyActualLoadByDate: map,
      anchorDateKey: weekAnchor,
      todayKey: "2026-12-11",
      timeZone: "Asia/Shanghai",
    });

    expect(summary.completedCount).toBe(1);
    expect(summary.plannedCount).toBe(2);
    expect(summary.plannedLoad).toBe(110);
    expect(summary.actualLoad).toBe(140);
    expect(summary.paceReference).toBe("today");
    expect(summary.actualLoadSoFar).toBe(140);
  });
});
