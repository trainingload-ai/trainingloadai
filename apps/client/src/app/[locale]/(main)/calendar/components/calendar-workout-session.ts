import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { getWorkoutPlannedDistanceMeters } from "@/lib/workout-display-utils";

const WORKOUT_STATUS_ORDER: Partial<Record<PlanWorkout["status"], number>> = {
  DONE: 0,
  IN_PROGRESS: 1,
  PLANNED: 2,
  MOVED: 3,
};

export function compareCalendarWorkoutStatus(a: PlanWorkout, b: PlanWorkout) {
  return (WORKOUT_STATUS_ORDER[a.status] ?? 4) - (WORKOUT_STATUS_ORDER[b.status] ?? 4);
}

export function primaryWorkoutActivity(workout: PlanWorkout) {
  return workout.links?.find(
    (link) => link.role === "PRIMARY" && !link.unlinkedAt,
  );
}

export function isPrimaryWorkoutActivity(
  workout: PlanWorkout,
  activity: Activity,
) {
  const link = primaryWorkoutActivity(workout);
  return Boolean(
    link &&
    ((activity.id != null && activity.id === link.activityId) ||
      (Boolean(link.activity?.hashId) &&
        activity.hashId === link.activity?.hashId)),
  );
}

/** Fold only explicitly linked records supplied for the same calendar day. */
export function groupCalendarDaySessions(
  workouts: PlanWorkout[],
  activities: Activity[],
) {
  const folded = new Set<Activity>();
  const sessions = workouts.map((workout) => {
    const activity = activities.find(
      (item) => !folded.has(item) && isPrimaryWorkoutActivity(workout, item),
    );
    if (activity) folded.add(activity);
    return { workout, activity };
  });
  return {
    sessions: sessions.toSorted(
      (a, b) => compareCalendarWorkoutStatus(a.workout, b.workout),
    ),
    standaloneActivities: activities.filter((item) => !folded.has(item)),
  };
}

function measured(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

export function workoutSessionMetrics(
  workout: PlanWorkout,
  activity?: Activity,
) {
  const link = primaryWorkoutActivity(workout);
  return {
    duration: {
      planned: measured(workout.summary?.durationSeconds),
      actual: activity
        ? measured(
            (activity as Activity & { timerTime?: number }).timerTime ??
              activity.duration ??
              activity.elapsedTime,
          )
        : null,
    },
    distance: {
      planned: measured(getWorkoutPlannedDistanceMeters(workout)),
      actual: activity ? measured(activity.distance) : null,
    },
    load: {
      planned: measured(workout.estimatedLoad),
      actual: link ? measured(link.actualLoad ?? activity?.load) : null,
    },
  };
}
