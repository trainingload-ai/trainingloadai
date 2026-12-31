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
  PACE: ['AET_PACE', 'TP', 'CS', 'VO2_MAX'],
};

type RecordedZone = {
  duration: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
  activity: { sportType: SportType | null; startTime: Date | null };
};

type HistoryRow = {
  sport: SportType;
  type: UserFitnessMetricType;
  source: string;
  value: number;
  value2: number | null;
  recordedAt: Date;
  createdAt?: Date | null;
};

function supportsIntensitySport(
  metric: IntensityMetric,
  sport: SportType,
): boolean {
  if (metric === 'HEART_RATE') return true;
  if (metric === 'POWER') {
    return sport === SportType.CYCLING || sport === SportType.RUN;
  }
  return sport === SportType.RUN || sport === SportType.SWIM;
}

function normalizeMetricRow(row: HistoryRow): HistoryRow | null {
  if (row.type !== 'TP') return row;
  const speedMps = thresholdPaceToMetersPerSecond(row.value, row.value2);
  if (speedMps === undefined) return null;
  return { ...row, value: speedMps, value2: null };
}

function applyMetricRow(
  current: Map<string, HistoryRow>,
  rawRow: HistoryRow,
): boolean {
  const next = normalizeMetricRow(rawRow);
  if (!next) return false;
  const key = next.sport + ':' + next.type;
  const prev = current.get(key);
  const chosen = selectEffectiveFitnessMetric(
    prev ? [prev, next] : [next],
    next.type,
    next.sport,
  );
  if (chosen && chosen !== prev) {
    current.set(key, chosen);
    return true;
  }
  return false;
}

function buildInputsForSport(
  current: Map<string, HistoryRow>,
  metric: IntensityMetric,
  sport: SportType,
): Partial<Record<UserFitnessMetricType, number>> {
  const inputs: Partial<Record<UserFitnessMetricType, number>> = {};
  for (const type of metrics[metric]) {
    const entry =
      metric === 'HEART_RATE' || type === 'VO2_MAX'
        ? (current.get(sport + ':' + type) ?? current.get('UNKNOWN:' + type))
        : current.get(sport + ':' + type);
    if (!entry) continue;
    inputs[type] = entry.value;
  }
  return inputs;
}

const HISTORY_SELECT = {
  sport: true,
  type: true,
  source: true,
  value: true,
  value2: true,
  recordedAt: true,
  createdAt: true,
} as const;

function validStartTime(row: RecordedZone): Date | null {
  const start = row.activity?.startTime;
  return start instanceof Date && Number.isFinite(start.getTime())
    ? start
    : null;
}

// A zone order can refer to different boundaries even within a single sport.
// Walk the metric history once, before the distribution groups rows by order.
export async function readZoneIntensity(
  db: PrismaModelClient<'userFitnessMetric'>,
  userId: string,
  metric: IntensityMetric,
  rows: RecordedZone[],
) {
  const active = rows.filter((row) => (row.duration ?? 0) !== 0);
  if (!active.length) return;
  const dated: RecordedZone[] = [];
  const undated: RecordedZone[] = [];
  for (const row of active) {
    if (validStartTime(row)) dated.push(row);
    else undated.push(row);
  }
  if (!dated.length) return;
  dated.sort(
    (a, b) => validStartTime(a)!.getTime() - validStartTime(b)!.getTime(),
  );
  const activeSports = new Set(
    dated.map((row) => row.activity.sportType ?? SportType.UNKNOWN),
  );
  const querySports = new Set(activeSports);
  // Heart rate and account-wide VO2_MAX (Daniels pace fallback) read UNKNOWN.
  if (metric === 'HEART_RATE' || metric === 'PACE') {
    querySports.add(SportType.UNKNOWN);
  }
  const lastStartTime = validStartTime(dated[dated.length - 1])!;
  const history = (await db.userFitnessMetric.findMany({
    where: excludeSystemCalculatedManualMirror({
      userId,
      sport: { in: [...querySports] },
      type: { in: metrics[metric] },
      source: { in: ['MANUAL', 'AUTO'] },
      recordedAt: { lte: lastStartTime },
    }),
    select: HISTORY_SELECT,
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
  })) as HistoryRow[];

  // Pre-scan to capture the earliest valid threshold per sport so early
  // activities preceding the first recorded metric do not wipe the whole window.
  const scanCurrent = new Map<string, HistoryRow>();
  const earliestBySport = new Map<
    SportType,
    NonNullable<ReturnType<typeof intensityThresholds>>
  >();
  const captureEarliest = (sportsToCheck: Iterable<SportType>) => {
    for (const sport of sportsToCheck) {
      if (earliestBySport.has(sport) || !supportsIntensitySport(metric, sport)) {
        continue;
      }
      const computed = intensityThresholds(
        metric,
        sport,
        buildInputsForSport(scanCurrent, metric, sport),
      );
      if (computed) earliestBySport.set(sport, computed);
    }
  };
  for (const row of history) {
    if (applyMetricRow(scanCurrent, row)) {
      captureEarliest(activeSports);
    }
  }

  const missingSports = [...activeSports].filter(
    (sport) =>
      supportsIntensitySport(metric, sport) && !earliestBySport.has(sport),
  );
  if (missingSports.length > 0) {
    const backfillSports = new Set(missingSports);
    if (metric === 'HEART_RATE' || metric === 'PACE') {
      backfillSports.add(SportType.UNKNOWN);
    }
    const laterHistory = (await db.userFitnessMetric.findMany({
      where: excludeSystemCalculatedManualMirror({
        userId,
        sport: { in: [...backfillSports] },
        type: { in: metrics[metric] },
        source: { in: ['MANUAL', 'AUTO'] },
        recordedAt: { gt: lastStartTime },
      }),
      select: HISTORY_SELECT,
      orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    })) as HistoryRow[];
    for (const row of laterHistory) {
      if (row.recordedAt <= lastStartTime) continue;
      if (applyMetricRow(scanCurrent, row)) {
        captureEarliest(missingSports);
      }
      if (missingSports.every((sport) => earliestBySport.has(sport))) break;
    }
  }

  const current = new Map<string, HistoryRow>();
  let cursor = 0;
  const cutoffs = new Map<SportType, ReturnType<typeof intensityThresholds>>();
  // Pass undated rows through so summarizeZoneIntensity counts them as
  // unclassified for coverage gating and totalSeconds conservation.
  return summarizeZoneIntensity([...dated, ...undated], (row) => {
    const startTime = validStartTime(row);
    if (!startTime) return null;
    const sport = row.activity.sportType ?? SportType.UNKNOWN;
    while (cursor < history.length && history[cursor].recordedAt <= startTime) {
      if (applyMetricRow(current, history[cursor++])) {
        cutoffs.clear();
      }
    }
    if (!cutoffs.has(sport)) {
      cutoffs.set(
        sport,
        intensityThresholds(
          metric,
          sport,
          buildInputsForSport(current, metric, sport),
        ),
      );
    }
    return cutoffs.get(sport) ?? earliestBySport.get(sport) ?? null;
  });
}
