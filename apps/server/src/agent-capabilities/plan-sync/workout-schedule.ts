import { CapabilityInputError } from '../capability.types';

export type ScheduledWorkout = {
  id: string;
  name: string | null;
  notes?: string | null;
  plan?: { sourceType?: string | null } | null;
};

// The calendar stores date-only UTC values. Plan mutations use one-based
// coordinates relative to the start, including edits that move a workout.
export function planPosition(start: Date | undefined, scheduledDate: string) {
  const offset = start
    ? (Date.parse(scheduledDate) - start.getTime()) / 86_400_000
    : -1;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new CapabilityInputError(
      'Check the plan start date before rescheduling this workout.',
    );
  }
  return { weekIndex: Math.floor(offset / 7) + 1, dayIndex: (offset % 7) + 1 };
}

// A later item in the same batch must see a successful insert or move.
export function rememberWorkout(
  byDate: Map<string, ScheduledWorkout[]>,
  date: string,
  workout: ScheduledWorkout,
) {
  if (workout.id) {
    for (const [key, rows] of byDate) {
      byDate.set(
        key,
        rows.filter((row) => row.id !== workout.id),
      );
    }
  }
  byDate.set(date, [...(byDate.get(date) ?? []), workout]);
}
