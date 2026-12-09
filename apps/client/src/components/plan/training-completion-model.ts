import dayjs from "dayjs";
import { naturalWeekStart } from "@/lib/rolling-plan";

type CompletionWorkout = {
  scheduledDateKey: string | null;
  status: string;
  displayKind?: string;
};

export function buildTrainingCompletion(
  workouts: readonly CompletionWorkout[],
  todayKey: string,
) {
  const visible = workouts.filter(
    (workout) =>
      workout.scheduledDateKey &&
      workout.status !== "MOVED" &&
      workout.displayKind !== "moved",
  );
  const day = (date: string) => {
    const scheduled = visible.filter(
      (workout) => workout.scheduledDateKey === date,
    );
    return {
      date,
      scheduled: scheduled.length,
      completed: scheduled.filter((workout) => workout.status === "DONE")
        .length,
    };
  };
  const weekStart = naturalWeekStart(todayKey);
  const week = Array.from({ length: 7 }, (_, index) =>
    day(dayjs(weekStart).add(index, "day").format("YYYY-MM-DD")),
  );
  const recent = Array.from({ length: 28 }, (_, index) =>
    day(
      dayjs(todayKey)
        .subtract(27 - index, "day")
        .format("YYYY-MM-DD"),
    ),
  );
  const due = week.filter((entry) => entry.date <= todayKey);
  const dueCount = due.reduce((sum, entry) => sum + entry.scheduled, 0);
  const dueCompleted = due.reduce((sum, entry) => sum + entry.completed, 0);
  return {
    week,
    recent,
    scheduled: week.reduce((sum, entry) => sum + entry.scheduled, 0),
    completed: week.reduce((sum, entry) => sum + entry.completed, 0),
    dueCount,
    dueCompleted,
    completionPercent: dueCount
      ? Math.round((dueCompleted / dueCount) * 100)
      : null,
    recentCompleted: recent.reduce((sum, entry) => sum + entry.completed, 0),
    recentTrainingDays: recent.filter((entry) => entry.completed > 0).length,
  };
}
