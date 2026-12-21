import type { Prisma, SportType } from '@prisma/client';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveReviewPeriod, accountZone } from '@/timezone/training-period';

type Db = Prisma.TransactionClient;
const summary = {
  activityName: true,
  titleSource: true,
  startTime: true,
  timezone: true,
  sportType: true,
  sportDefinitionCode: true,
  timerTime: true,
  elapsedTime: true,
  distance: true,
  planWorkoutLinks: {
    where: { unlinkedAt: null, role: 'PRIMARY' },
    orderBy: { linkedAt: 'desc' },
    take: 1,
    select: {
      planWorkout: {
        select: { id: true, planId: true, name: true },
      },
    },
  },
} satisfies Prisma.ActivitySelect;
export async function findActivities(
  db: Db,
  userId: string,
  options: {
    range: { from: string; through: string };
    asOf: Date;
    sport?: SportType;
    query?: string;
    sort?: 'newest' | 'oldest' | 'longest';
  },
) {
  const { sport, query, sort, asOf, range } = options;
  const timezone = await accountZone(db, userId, asOf);
  const period = resolveReviewPeriod(range, timezone, 'monday', asOf);
  const activities = await db.activity.findMany({
    where: readyActivityWhere({
      userId,
      startTime: period.current,
      ...(sport ? { sportType: sport } : {}),
      ...(query
        ? {
            activityName: {
              contains: query.replace(/[\\%_]/g, '\\$&'),
              mode: 'insensitive',
            },
          }
        : {}),
    }),
    orderBy: [
      { startTime: sort === 'oldest' ? 'asc' : 'desc' },
      { hashId: 'asc' },
    ],
    select: { hashId: true, ...summary },
  });
  if (sort === 'longest')
    activities.sort(
      (a, b) =>
        (b.timerTime ?? b.elapsedTime ?? -1) -
        (a.timerTime ?? a.elapsedTime ?? -1),
    );
  return { timezone, activities };
}

export function inspectActivity(
  db: Db,
  userId: string,
  hashId: string,
  sections: ('summary' | 'laps' | 'zones' | 'strength' | 'windows')[],
) {
  return db.activity.findFirst({
    where: readyActivityWhere({ userId, hashId }),
    select: {
      id: true,
      hashId: true,
      activitySources: {
        where: { userId, isActive: true },
        orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
        take: 1,
        select: { sourceKind: true, provider: true },
      },
      parquetFiles: {
        where: { type: 'record', pointCount: { gt: 0 } },
        select: { pointCount: true },
        take: 1,
      },
      ...(sections.includes('summary')
        ? {
            ...summary,
            endTime: true,
            avgPower: true,
            avgHeartRate: true,
            avgSpeed: true,
            poolLength: true,
            poolLengthUnit: true,
          }
        : {}),
      ...(sections.includes('laps')
        ? {
            laps: {
              orderBy: [{ index: 'asc' }, { id: 'asc' }],
              select: {
                index: true,
                startTime: true,
                distance: true,
                timerTime: true,
                elapsedTime: true,
                avgPower: true,
                avgHeartRate: true,
              },
            },
          }
        : {}),
      ...(sections.includes('zones')
        ? {
            activityZones: {
              orderBy: [{ zoneType: 'asc' }, { order: 'asc' }, { id: 'asc' }],
              select: {
                zoneType: true,
                order: true,
                name: true,
                min: true,
                max: true,
                duration: true,
                percent: true,
              },
            },
          }
        : {}),
      ...(sections.includes('strength')
        ? {
            strengthExercises: {
              orderBy: { orderIndex: 'asc' },
              select: {
                orderIndex: true,
                name: true,
                sets: {
                  orderBy: { setIndex: 'asc' },
                  select: {
                    setIndex: true,
                    setType: true,
                    completedReps: true,
                    completedDurationSeconds: true,
                    restAfterSeconds: true,
                    loadType: true,
                    loadValue: true,
                    loadUnit: true,
                    bodyweightOffsetDirection: true,
                    actualRpe: true,
                    actualRir: true,
                    source: true,
                  },
                },
              },
            },
          }
        : {}),
    },
  });
}
