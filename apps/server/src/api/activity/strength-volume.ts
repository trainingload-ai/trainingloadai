import type { Prisma } from '@prisma/client';
import {
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import { calendarDateInTimezone } from '@/timezone/athlete-timezone';
import { readyActivityWhere } from '@/utils/activity-ready-where';

type StrengthSet = {
  setType: string;
  loadType?: string;
  loadValue: number | null;
  loadUnit: string | null;
  completedReps: number | null;
};
type Session = {
  hashId: string;
  startTime: Date | null;
  strengthExercises: {
    exerciseCode: string | null;
    name: string;
    sets: StrengthSet[];
  }[];
};

export function setVolumeKg(set: StrengthSet) {
  const { loadType, loadUnit, loadValue, completedReps } = set;
  if (
    (loadType && loadType !== 'ABSOLUTE') ||
    loadValue == null ||
    loadValue < 0 ||
    completedReps == null ||
    completedReps < 0 ||
    !(loadUnit === 'KG' || loadUnit === 'LB')
  )
    return null;
  return loadValue * completedReps * (loadUnit === 'LB' ? 0.45359237 : 1);
}
function summarize(sets: StrengthSet[], sessions: number) {
  const weights = sets.map(setVolumeKg).filter((w): w is number => w != null);
  return {
    sessions,
    sets: sets.length,
    warmups: sets.filter((s) => s.setType === 'WARMUP').length,
    reps: sets.reduce((sum, s) => sum + (s.completedReps ?? 0), 0),
    missingReps: sets.filter((s) => s.completedReps == null).length,
    knownLoadSets: weights.length,
    volumeKg: weights.length
      ? Math.round(weights.reduce((a, b) => a + b, 0) * 100) / 100
      : null,
  };
}
export function strengthVolumes(
  rows: Session[],
  timezone: string,
  groupBy: 'week' | 'exercise',
  first: CalendarWeekStart,
) {
  const groups = new Map<string, Map<string, StrengthSet[]>>();
  const all: StrengthSet[] = [];
  const sessions = new Set<string>();
  for (const row of rows) {
    if (!row.startTime) continue;
    for (const exercise of row.strengthExercises) {
      if (!exercise.sets.length) continue;
      const group =
        groupBy === 'week'
          ? calendarWeekRange(
              calendarDateInTimezone(row.startTime, timezone),
              first,
            ).from
          : (exercise.exerciseCode ?? exercise.name);
      const perSession = groups.get(group) ?? new Map<string, StrengthSet[]>();
      perSession.set(row.hashId, [
        ...(perSession.get(row.hashId) ?? []),
        ...exercise.sets,
      ]);
      groups.set(group, perSession);
      all.push(...exercise.sets);
      sessions.add(row.hashId);
    }
  }
  const items = Array.from(groups, ([group, records]) => ({
    group,
    ...summarize([...records.values()].flat(), records.size),
  }));
  const evidence = Array.from(groups, ([group, records]) =>
    Array.from(records, ([activityId, sets]) => ({
      group,
      activityId,
      ...summarize(sets, 1),
    })),
  ).flat();
  return { totals: summarize(all, sessions.size), items, evidence };
}

export async function readStrength(
  db: Prisma.TransactionClient,
  userId: string,
  startTime: { gte: Date; lt: Date },
  timezone: string,
  groupBy: 'week' | 'exercise',
  exercise?: string,
) {
  const settings =
    groupBy === 'week'
      ? await db.userSetting.findUnique({
          where: {
            userId_category: { userId, category: 'CALENDAR_WEEK_START' },
          },
          select: { value: true },
        })
      : null;
  const filter: Prisma.ActivityStrengthExerciseWhereInput = exercise
    ? {
        OR: [
          { exerciseCode: exercise },
          { name: { equals: exercise, mode: 'insensitive' } },
        ],
      }
    : {};
  const rows = await db.activity.findMany({
    where: readyActivityWhere({
      userId,
      startTime,
      mergedIntoActivityId: null,
      strengthExercises: { some: filter },
    }),
    orderBy: [{ startTime: 'asc' }, { hashId: 'asc' }],
    select: {
      hashId: true,
      startTime: true,
      strengthExercises: {
        where: filter,
        orderBy: { orderIndex: 'asc' },
        select: {
          name: true,
          exerciseCode: true,
          sets: {
            orderBy: { setIndex: 'asc' },
            select: {
              setType: true,
              completedReps: true,
              loadType: true,
              loadValue: true,
              loadUnit: true,
            },
          },
        },
      },
    },
  });
  return strengthVolumes(
    rows,
    timezone,
    groupBy,
    settings?.value === 'sunday' ? 'sunday' : 'monday',
  );
}
