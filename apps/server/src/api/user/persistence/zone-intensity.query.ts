import { SportType, type UserFitnessMetricType } from '@prisma/client';
import {
  intensityThresholds,
  summarizeZoneIntensity,
  type IntensityMetric,
} from '@shared/zone-intensity';
import type { PrismaModelClient } from '@/prisma/prisma-db';
import { thresholdPaceToMetersPerSecond } from '../composed-user-profile';
import { excludeSystemCalculatedManualMirror } from '../fitness-metric-adoption';
import { selectEffectiveFitnessMetric } from '../fitness-metric-selection';

const metrics: Record<IntensityMetric, UserFitnessMetricType[]> = {
  HEART_RATE: ['AET_HR', 'LTHR', 'MAX_HR', 'RESTING_HR'],
  POWER: ['FTP', 'CP'],
  PACE: ['AET_PACE', 'TP', 'CS'],
};

type RecordedZone = {
  duration: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
  activity: { sportType: SportType | null; startTime: Date | null };
};

// A zone order can refer to different boundaries even within a single sport.
// Walk the metric history once, before the distribution groups rows by order.
export async function readZoneIntensity(
  db: PrismaModelClient<'userFitnessMetric'>,
  userId: string,
  metric: IntensityMetric,
  rows: RecordedZone[],
) {
  const active = rows.filter((row) => (row.duration ?? 0) !== 0);
  if (!active.length || active.some((row) => !row.activity?.startTime)) return;
  active.sort(
    (a, b) => a.activity.startTime!.getTime() - b.activity.startTime!.getTime(),
  );
  const sports = new Set(
    active.map((row) => row.activity.sportType ?? SportType.UNKNOWN),
  );
  // Only heart rate has an account-wide fallback. Power and speed need a sport.
  if (metric === 'HEART_RATE') sports.add(SportType.UNKNOWN);
  const history = await db.userFitnessMetric.findMany({
    where: excludeSystemCalculatedManualMirror({
      userId,
      sport: { in: [...sports] },
      type: { in: metrics[metric] },
      source: { in: ['MANUAL', 'AUTO'] },
      recordedAt: { lte: active[active.length - 1].activity.startTime! },
    }),
    select: {
      sport: true,
      type: true,
      source: true,
      value: true,
      value2: true,
      recordedAt: true,
    },
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
  });

  const current = new Map<string, (typeof history)[number]>();
  let cursor = 0;
  const cutoffs = new Map<SportType, ReturnType<typeof intensityThresholds>>();
  return summarizeZoneIntensity(active, ({ activity }) => {
    const sport = activity.sportType ?? SportType.UNKNOWN;
    while (
      cursor < history.length &&
      history[cursor].recordedAt <= activity.startTime!
    ) {
      const next = history[cursor++];
      const key = next.sport + ':' + next.type;
      const prev = current.get(key);
      const chosen = selectEffectiveFitnessMetric(
        prev ? [prev, next] : [next],
        next.type,
        next.sport,
      );
      if (chosen && chosen !== prev) {
        current.set(key, chosen);
        cutoffs.clear();
      }
    }
    if (!cutoffs.has(sport)) {
      const inputs: Partial<Record<UserFitnessMetricType, number>> = {};
      for (const type of metrics[metric]) {
        const entry =
          current.get(sport + ':' + type) ??
          (metric === 'HEART_RATE'
            ? current.get('UNKNOWN:' + type)
            : undefined);
        if (!entry) continue;
        inputs[type] =
          type === 'TP'
            ? thresholdPaceToMetersPerSecond(entry.value, entry.value2)
            : entry.value;
      }
      cutoffs.set(sport, intensityThresholds(metric, sport, inputs));
    }
    return cutoffs.get(sport) ?? null;
  });
}
