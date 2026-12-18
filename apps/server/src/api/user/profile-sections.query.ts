import type { Prisma, UserFitnessMetricType } from '@prisma/client';
import { resolveUserDefaultSwimPool } from '@shared/swim-pool';
import {
  parsePreferredSportsCsv,
  thresholdPaceToMetersPerSecond,
} from './composed-user-profile';
import { excludeSystemCalculatedManualMirror } from './fitness-metric-adoption';
import { selectEffectiveFitnessMetric } from './fitness-metric-selection';

type Db = Prisma.TransactionClient;
type Sport = 'RUN' | 'CYCLING' | 'SWIM' | 'STRENGTH';

async function poolSettings(db: Db, userId: string) {
  const rows = await db.userSetting.findMany({
    where: {
      userId,
      category: {
        in: ['SWIM_POOL_LENGTH', 'SWIM_POOL_LENGTH_UNIT', 'UNIT_SYSTEM'],
      },
    },
    select: { category: true, value: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
  const settings = new Map(rows.map((r) => [r.category, r.value]));
  const pool = resolveUserDefaultSwimPool({
    unitSystem: settings.get('UNIT_SYSTEM'),
    swimPoolLength: settings.get('SWIM_POOL_LENGTH'),
    swimPoolLengthUnit: settings.get('SWIM_POOL_LENGTH_UNIT'),
  });
  return {
    ...pool,
    updatedAt:
      rows.find((r) => r.category.startsWith('SWIM_POOL'))?.updatedAt ?? null,
  };
}

const thresholdUnits = {
  CP: 'W',
  FTP: 'W',
  LTHR: 'bpm',
  MAX_HR: 'bpm',
  TP: 'm/s',
  CS: 'm/s',
} as const;
async function thresholds(db: Db, userId: string, asOf: Date, sports: Sport[]) {
  const types = Object.keys(thresholdUnits) as (keyof typeof thresholdUnits)[];
  const rows = await db.userFitnessMetric.findMany({
    where: excludeSystemCalculatedManualMirror({
      userId,
      sport: { in: [...sports, 'UNKNOWN'] },
      type: { in: types },
      source: { in: ['MANUAL', 'AUTO', 'ESTIMATED'] },
      recordedAt: { lte: asOf },
    } satisfies Prisma.UserFitnessMetricWhereInput),
    orderBy: [{ recordedAt: 'desc' }, { id: 'asc' }],
    distinct: ['sport', 'type', 'source'],
    select: {
      sport: true,
      type: true,
      source: true,
      value: true,
      value2: true,
      recordedAt: true,
      changeSource: true,
      originProvider: true,
    },
  });
  return sports.map((sport) => {
    const candidates = rows.filter(
      (r) =>
        (r.sport === sport || r.sport === 'UNKNOWN') &&
        !(
          r.sport === 'RUN' &&
          r.source === 'AUTO' &&
          r.type === 'CS' &&
          r.value < 1.8
        ),
    );
    const values = types.flatMap((type) => {
      const chosen =
        selectEffectiveFitnessMetric(
          candidates.filter((r) => r.source !== 'ESTIMATED'),
          type,
          sport,
        ) ??
        selectEffectiveFitnessMetric(
          candidates.filter((r) => r.source === 'ESTIMATED'),
          type,
          sport,
        );
      if (!chosen) return [];
      const value =
        type === 'TP'
          ? thresholdPaceToMetersPerSecond(chosen.value, chosen.value2)
          : chosen.value;
      return value == null
        ? []
        : [
            {
              type,
              value,
              unit: thresholdUnits[type],
              source: chosen.source,
              sourceSport: chosen.sport,
              changeSource: chosen.changeSource,
              provider: chosen.originProvider,
              recordedAt: chosen.recordedAt,
            },
          ];
    });
    const has = (type: UserFitnessMetricType) =>
      values.some((v) => v.type === type && v.source !== 'ESTIMATED');
    const missing = [
      ...(sport === 'CYCLING' && !has('FTP') && !has('CP')
        ? ['FTP_OR_CP']
        : []),
      ...((sport === 'SWIM' || sport === 'RUN') && !has('TP') && !has('CS')
        ? ['TP_OR_CS']
        : []),
      ...((sport === 'RUN' || sport === 'CYCLING') && !has('LTHR')
        ? ['LTHR']
        : []),
    ];
    const status =
      sport === 'STRENGTH'
        ? 'NOT_APPLICABLE'
        : !candidates.length
          ? 'NO_HISTORY'
          : missing.length
            ? 'MISSING_THRESHOLDS'
            : 'READY';
    return { sport, status, missing, values };
  });
}

export async function readProfileSections(
  db: Db,
  userId: string,
  asOf: Date,
  sections: ('preferences' | 'pool' | 'thresholds' | 'zones')[],
  sport?: Sport,
) {
  const sports: Sport[] = sport
    ? [sport]
    : ['RUN', 'CYCLING', 'SWIM', 'STRENGTH'];
  const [profile, pool, fitness, zones] = await Promise.all([
    sections.includes('preferences')
      ? db.userProfile.findUnique({
          where: { userId },
          select: { preferredSports: true, updatedAt: true },
        })
      : undefined,
    sections.includes('pool') ? poolSettings(db, userId) : undefined,
    sections.includes('thresholds')
      ? thresholds(db, userId, asOf, sports)
      : undefined,
    sections.includes('zones')
      ? db.userZoneSetting.findMany({
          where: { userId, ...(sport ? { sportType: sport } : {}) },
          orderBy: [{ sportType: 'asc' }, { zoneType: 'asc' }, { id: 'asc' }],
          select: {
            sportType: true,
            zoneType: true,
            benchmark: true,
            updatedAt: true,
            changeSource: true,
            originProvider: true,
            zones: {
              orderBy: { order: 'asc' },
              select: { order: true, name: true, min: true, max: true },
            },
          },
        })
      : undefined,
  ]);
  return {
    preferences:
      profile === undefined
        ? undefined
        : {
            preferredSports: parsePreferredSportsCsv(profile?.preferredSports),
            updatedAt: profile?.updatedAt ?? null,
          },
    pool,
    fitness,
    zones,
  };
}
