import type { Prisma, SportType, UserFitnessMetricType } from '@prisma/client';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { excludeSystemCalculatedManualMirror } from '../user/fitness-metric-adoption';
import { thresholdPaceToMetersPerSecond } from '../user/composed-user-profile';
import { addCalendarDays } from '@shared/plan-calendar';
type Db = Prisma.TransactionClient;
type Boundaries = { gte: Date; lt: Date };
type Target = { type: 'DISTANCE' | 'TIME'; value: number };
type Track = {
  sport: SportType;
  metric: UserFitnessMetricType;
  source: 'MANUAL' | 'AUTO' | 'ESTIMATED';
  range: { from: string; through: string };
};

// AUTO uses observation instants. Manual and estimated points store civil date labels.
export async function readFitnessTrack(
  db: Db,
  userId: string,
  { sport, metric, source, range }: Track,
  period: Boundaries,
) {
  const recordedAt =
    source === 'AUTO'
      ? period
      : {
          gte: new Date(range.from),
          lt: new Date(addCalendarDays(range.through, 1)),
        };
  const rows = await db.userFitnessMetric.findMany({
    where: excludeSystemCalculatedManualMirror({
      userId,
      type: metric,
      sport: metric === 'VO2_MAX' ? 'UNKNOWN' : sport,
      source,
      recordedAt,
    }),
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      recordedAt: true,
      value: true,
      value2: true,
      originProvider: true,
      changeSource: true,
    },
  });
  return rows.map(
    ({ id, recordedAt, value, value2, originProvider, changeSource }) => ({
      pointId: id,
      recordedAt,
      value:
        metric === 'TP'
          ? (thresholdPaceToMetersPerSecond(value, value2) ?? null)
          : value,
      secondaryValue: metric === 'TP' ? null : value2,
      provider: originProvider,
      changeSource,
    }),
  );
}

export async function readPersonalBests(
  db: Db,
  userId: string,
  sport: SportType,
  startTime: Boundaries,
  targets: Target[],
) {
  const rows = await db.activityPerformanceTT.findMany({
    where: {
      sport,
      OR: targets.map((t) => ({
        targetScaleType: t.type,
        targetScaleValue: t.value,
      })),
      activity: readyActivityWhere({
        userId,
        mergedIntoActivityId: null,
        startTime,
      }),
    },
    select: {
      targetScaleType: true,
      targetScaleValue: true,
      resultTimeSec: true,
      resultDistanceM: true,
      coverageRatio: true,
      activity: { select: { hashId: true, startTime: true } },
    },
    orderBy: { id: 'asc' },
  });
  return targets.map((target) => {
    const time = target.type === 'TIME';
    const entries = rows
      .filter(
        (r) =>
          r.targetScaleType === target.type &&
          r.targetScaleValue === target.value,
      )
      .flatMap((row) => {
        const result = time ? row.resultDistanceM : row.resultTimeSec;
        return result != null && Number.isFinite(result) && result > 0
          ? [{ row, result }]
          : [];
      });
    const best = entries.sort((a, b) =>
      time ? b.result - a.result : a.result - b.result,
    )[0];
    const distanceMeters = best ? (time ? best.result : target.value) : null;
    const timeSeconds = best ? (time ? target.value : best.result) : null;
    const paceBaseMeters = sport === 'SWIM' ? 100 : 1000;
    return {
      target,
      activityId: best?.row.activity.hashId ?? null,
      observedAt: best?.row.activity.startTime ?? null,
      distanceMeters,
      timeSeconds,
      paceBaseMeters,
      paceSeconds:
        distanceMeters && timeSeconds
          ? (timeSeconds * paceBaseMeters) / distanceMeters
          : null,
      coverageRatio: best?.row.coverageRatio ?? null,
    };
  });
}

export function readAnalysisSource(db: Db, userId: string, hashId: string) {
  return db.activity.findFirst({
    where: readyActivityWhere({ userId, hashId, mergedIntoActivityId: null }),
    select: {
      id: true,
      sampleSec: true,
      startTime: true,
      timerTime: true,
      elapsedTime: true,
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
    },
  });
}
