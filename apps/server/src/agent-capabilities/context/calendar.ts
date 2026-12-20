import type { PlanQueryService } from '@/api/plan/application/plan-query.service';
import {
  isWorkoutMutableByOrigin,
  normalizeWorkoutOrigin,
} from '@/api/plan/application/plan-workout-mutability.policy';
import { CapabilityNotFoundError } from '../capability.types';
import { calendarInput, calendarScopes, kinds, type Kind } from './contract';
import type { z } from 'zod';

type Data = Awaited<ReturnType<PlanQueryService['calendar']>>;
type Input = z.infer<typeof calendarInput>;
const date = (value?: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const link = (day: string | null) => (day ? '/calendar?date=' + day : null);
export const activityLink = (hash: string) => ({
  activityId: hash,
  link: '/activities/' + encodeURIComponent(hash),
});
export const omission = (section: string, scope: string) => ({
  section,
  reason: 'MISSING_SCOPE' as const,
  scope,
});

export function calendarAccess(input: Input, granted: readonly string[]) {
  const requested = input.itemId
    ? [input.itemId.split(':')[0] as Kind]
    : (input.kinds ?? kinds);
  const included = requested.filter((kind) =>
    granted.includes(calendarScopes[kind]),
  );
  const omitted = requested
    .filter((kind) => !included.includes(kind))
    .map((kind) => omission(kind, calendarScopes[kind]));
  return { included, omitted };
}
export function calendarInputScopes(
  input: Record<string, unknown>,
  granted: readonly string[],
) {
  const parsed = calendarInput.safeParse(input);
  if (!parsed.success) return [];
  const { included, omitted } = calendarAccess(parsed.data, granted);
  return included.length ? [] : [omitted[0].scope];
}

export function workoutRecord(w: NonNullable<Data['workouts']>[number]) {
  const {
    date,
    sessionIndex,
    name,
    sportType,
    status,
    plannedDurationSeconds,
    revision,
    poolLength,
    poolLengthUnit,
  } = w;
  const origin = normalizeWorkoutOrigin(
    (w as { origin?: string | null }).origin,
  );
  const sourceProvider =
    typeof (w as { sourceProvider?: unknown }).sourceProvider === 'string'
      ? (w as { sourceProvider: string }).sourceProvider
      : null;
  return {
    section: 'workout',
    itemId: (w.planId ? 'workout:' : 'independent:') + w.id,
    link: link(date),
    date,
    sessionIndex,
    name,
    sportType,
    status,
    plannedDurationSeconds,
    revision,
    origin,
    ...(sourceProvider ? { sourceProvider } : {}),
    readOnly: !isWorkoutMutableByOrigin(origin, 'EXTERNAL_AI'),
    poolLength,
    poolLengthUnit,
  };
}
export function markerRecords(markers: Data['markers']) {
  return (markers ?? []).map((m) => ({
    section: 'marker',
    itemId: 'marker:' + m.id,
    link: link(date(m.date)),
    date: date(m.date),
    type: m.type,
  }));
}
export function projectCalendar(data: Data, input: Input) {
  const { workouts, primary, competitions, markers } = data;
  const items: unknown[] = [];
  for (const w of workouts ?? []) {
    const header = workoutRecord(w);
    items.push(header);
    const { itemId } = header;
    for (const step of w.steps ?? [])
      items.push({ section: 'step', itemId, ...step });
    for (const exercise of w.strengthExercises ?? [])
      for (const group of exercise.setGroups)
        items.push({
          section: 'setGroup',
          itemId,
          exerciseIndex: exercise.orderIndex,
          exercise: exercise.name,
          ...group,
        });
  }
  for (const { id, startDate, endDate, ...event } of competitions ?? [])
    items.push({
      section: 'competition',
      itemId: 'competition:' + id,
      link: link(date(startDate)),
      startDate: date(startDate),
      endDate: date(endDate),
      ...event,
    });
  items.push(...markerRecords(markers));
  if (input.itemId && !items.length)
    throw new CapabilityNotFoundError('Calendar item not found.');
  const showPlan = !input.itemId && primary !== undefined;
  return {
    items,
    range: input.range,
    ...(showPlan
      ? {
          primary: primary
            ? {
                ...primary,
                startDate: date(primary.startDate),
                endDate: date(primary.endDate),
              }
            : null,
        }
      : {}),
    limitations: [
      ...(showPlan && !primary ? ['NO_PLAN'] : []),
      ...(!items.length ? ['NO_ITEMS'] : []),
    ],
  };
}
