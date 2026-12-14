import { describe, expect, it } from "vitest";
import type { Activity } from "@/api/activities";
import type { PlanWorkout, PlanWorkoutLink } from "@/api/plans";
import {
  groupCalendarDaySessions,
  workoutSessionMetrics,
} from "./calendar-workout-session";
import { summarizeCalendarWeek } from "./calendar-week-summary";

const activity = {
  id: 42,
  hashId: "actual",
  duration: 3360,
  distance: 5000,
  load: 50,
} as Activity;
const other = {
  id: 43,
  hashId: "swim",
  duration: 600,
  distance: 1000,
} as Activity;
const link = {
  activityId: 42,
  role: "PRIMARY",
  unlinkedAt: null,
  activity: { hashId: "actual", title: "Actual strength" },
  actualLoad: 55,
} as PlanWorkoutLink;
const workout = {
  id: "course",
  links: [link],
  status: "DONE",
  estimatedLoad: 60,
  summary: { kind: "FREEFORM", durationSeconds: 3300 },
  structure: { kind: "FREEFORM", version: 1, text: "Easy" },
} as PlanWorkout;

describe("calendar linked sessions", () => {
  it("orders courses by completion state while preserving order within a state", () => {
    const courses = [
      { ...workout, id: "planned-run", sportType: "RUN", status: "PLANNED", links: [] },
      { ...workout, id: "done-swim", sportType: "SWIM", status: "DONE", links: [] },
      { ...workout, id: "moved", status: "MOVED", links: [] },
      { ...workout, id: "active", status: "IN_PROGRESS", links: [] },
      { ...workout, id: "done-run", sportType: "RUN", status: "DONE", links: [link] },
      { ...workout, id: "planned-swim", sportType: "SWIM", status: "PLANNED", links: [] },
    ] as PlanWorkout[];
    const original = courses.map(({ id }) => id);
    const result = groupCalendarDaySessions(courses, [other, activity]);
    expect(result.sessions.map(({ workout }) => workout.id)).toEqual([
      "done-swim", "done-run", "active", "planned-run", "planned-swim", "moved",
    ]);
    expect(courses.map(({ id }) => id)).toEqual(original);
    expect(result.sessions[1].activity).toBe(activity);
    expect(result.standaloneActivities).toEqual([other]);
  });

  it("folds the explicit primary record and retains unrelated activity order", () => {
    const result = groupCalendarDaySessions([workout], [other, activity]);
    expect(result.sessions).toEqual([{ workout, activity }]);
    expect(result.standaloneActivities).toEqual([other]);
  });
  it.each([
    { ...link, role: "SECONDARY" },
    { ...link, unlinkedAt: "2026-12-08" },
  ])("does not fold secondary or removed links", (inactive) => {
    expect(
      groupCalendarDaySessions(
        [{ ...workout, links: [inactive as PlanWorkoutLink] }],
        [activity],
      ).standaloneActivities,
    ).toEqual([activity]);
  });
  it("does not guess links by name or status and can match a hash when numeric IDs are absent", () => {
    expect(
      groupCalendarDaySessions([{ ...workout, links: [] }], [activity])
        .standaloneActivities,
    ).toEqual([activity]);
    expect(
      groupCalendarDaySessions(
        [{ ...workout, links: [{ ...link, activity: null }] }],
        [{ activityName: "Unidentified" } as Activity],
      ).standaloneActivities,
    ).toHaveLength(1);
    const hashOnly = { ...activity, id: undefined };
    expect(
      groupCalendarDaySessions([workout], [hashOnly]).sessions[0].activity,
    ).toBe(hashOnly);
  });
  it("leaves cross-day activity on its actual day and never folds one record twice", () => {
    expect(
      groupCalendarDaySessions([workout], []).sessions[0].activity,
    ).toBeUndefined();
    expect(
      groupCalendarDaySessions([], [activity]).standaloneActivities,
    ).toEqual([activity]);
    const grouped = groupCalendarDaySessions(
      [workout, { ...workout, id: "duplicate" }],
      [activity],
    );
    expect(grouped.sessions.filter((session) => session.activity)).toHaveLength(
      1,
    );
  });
  it("does not change source totals when the calendar combines display cards", () => {
    const dates = ["2026-12-07"];
    const activities = { [dates[0]]: [activity, other] };
    const workouts = { [dates[0]]: [workout] };
    const before = summarizeCalendarWeek(dates, activities, workouts, {});
    groupCalendarDaySessions(workouts[dates[0]], activities[dates[0]]);
    expect(summarizeCalendarWeek(dates, activities, workouts, {})).toEqual(
      before,
    );
    expect(before.totalDurationSec).toBe(3960);
    expect(before.completedCount).toBe(1);
    expect(before.totalLoad).toBe(50);
  });
  it("keeps missing measurements unknown and preserves real zeroes and primary actual load", () => {
    expect(workoutSessionMetrics({ ...workout, links: [] })).toMatchObject({
      duration: { actual: null, planned: 3300 },
      load: { actual: null },
    });
    expect(workoutSessionMetrics(workout, activity).load.actual).toBe(55);
    expect(
      workoutSessionMetrics(workout, {
        ...activity,
        duration: 0,
        distance: undefined,
      }),
    ).toMatchObject({ duration: { actual: 0 }, distance: { actual: null } });
  });
});

it("uses the same duration fallback for list and detail API shapes", () => {
  expect(
    workoutSessionMetrics(workout, { elapsedTime: 1800 } as Activity).duration
      .actual,
  ).toBe(1800);
  expect(
    workoutSessionMetrics(workout, {
      duration: 4000,
      timerTime: 3600,
      elapsedTime: 4200,
    } as Activity & { timerTime: number }).duration.actual,
  ).toBe(3600);
});
