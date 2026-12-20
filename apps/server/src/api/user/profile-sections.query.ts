import {
  MetricSource,
  SportType,
  UserFitnessMetricType,
  type Prisma,
} from '@prisma/client';
import { resolveLthrForCalculation } from '@shared/lthr';
import { resolveUserDefaultSwimPool } from '@shared/swim-pool';
import type { PaceUnitSystem } from '@/api/ai/core/pace-zone-formatting';
import {
  DEFAULT_ZONE_MODELS,
  parseLoadSourcesCsv,
  parsePreferredSportsCsv,
  thresholdPaceToMetersPerSecond,
} from './composed-user-profile';
import { excludeSystemCalculatedManualMirror } from './fitness-metric-adoption';
import { selectEffectiveFitnessMetric } from './fitness-metric-selection';
import {
  resolveEffectiveZonesForSport,
  type ResolvedZoneGroup,
  type SavedZoneSettingRow,
} from './resolved-zones.query';

type Db = Prisma.TransactionClient;
type Sport = 'RUN' | 'CYCLING' | 'SWIM' | 'STRENGTH';

const ENDURANCE_SPORTS: readonly SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
];

const SPORT_SORT_ORDER: readonly SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
  SportType.STRENGTH,
  SportType.UNKNOWN,
];

type SettingRow = {
  category: string;
  value: string;
  updatedAt: Date;
};

function resolveUnitSystem(settings: Map<string, string>): PaceUnitSystem {
  return settings.get('UNIT_SYSTEM')?.trim().toUpperCase() === 'IMPERIAL'
    ? 'IMPERIAL'
    : 'METRIC';
}

function buildPoolSettings(rows: SettingRow[]) {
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
  RESTING_HR: 'bpm',
  TP: 'm/s',
  CS: 'm/s',
  VO2_MAX: 'ml/kg/min',
} as const;

type ThresholdMetricType = keyof typeof thresholdUnits;

type ThresholdRow = {
  sport: SportType;
  type: UserFitnessMetricType;
  source: MetricSource;
  value: number;
  value2: number | null;
  recordedAt: Date;
  changeSource: string | null;
  originProvider: string | null;
};

function isUsableThresholdCandidate(row: {
  sport: SportType;
  type: UserFitnessMetricType;
  source: MetricSource;
  value: number;
}) {
  return !(
    row.sport === SportType.RUN &&
    row.source === MetricSource.AUTO &&
    row.type === UserFitnessMetricType.CS &&
    row.value < 1.8
  );
}

function buildThresholds(rows: ThresholdRow[], sports: Sport[]) {
  const allTypes = Object.keys(thresholdUnits) as ThresholdMetricType[];
  return sports.map((sport) => {
    const types = allTypes.filter(
      (type) => type !== 'VO2_MAX' || sport === 'RUN',
    );
    const candidates = rows.filter(
      (r) =>
        (r.sport === sport || r.sport === 'UNKNOWN') &&
        (r.type !== UserFitnessMetricType.VO2_MAX || sport === 'RUN') &&
        isUsableThresholdCandidate(r),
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
    const maxHrEntry = values.find(
      (v) => v.type === 'MAX_HR' && v.source !== 'ESTIMATED',
    );
    const estimatedLthr =
      maxHrEntry != null && !has('LTHR')
        ? resolveLthrForCalculation({ maxHeartRate: maxHrEntry.value })?.value
        : undefined;

    const missing = [
      ...(sport === 'CYCLING' && !has('FTP') && !has('CP')
        ? ['FTP_OR_CP']
        : []),
      ...(sport === 'SWIM' && !has('TP') && !has('CS') ? ['TP_OR_CS'] : []),
      ...(sport === 'RUN' && !has('VO2_MAX') && !has('TP') && !has('CS')
        ? ['TP_OR_CS']
        : []),
      ...((sport === 'RUN' || sport === 'CYCLING') &&
      !has('LTHR') &&
      !has('MAX_HR')
        ? ['LTHR']
        : []),
    ];
    const status:
      | 'NO_HISTORY'
      | 'MISSING_THRESHOLDS'
      | 'NOT_APPLICABLE'
      | 'READY' =
      sport === 'STRENGTH'
        ? 'NOT_APPLICABLE'
        : !candidates.length
          ? 'NO_HISTORY'
          : missing.length
            ? 'MISSING_THRESHOLDS'
            : 'READY';

    const notes: string[] = [];
    if (sport === 'RUN' && has('VO2_MAX') && !has('TP') && !has('CS')) {
      notes.push(
        'Default Daniels pace zones are available from VO2_MAX without TP/CS.',
      );
    }
    if (sport !== 'STRENGTH' && has('MAX_HR') && !has('LTHR')) {
      notes.push(
        estimatedLthr != null
          ? `Default MHR heart-rate zones are available from MAX_HR (estimated LTHR = ${estimatedLthr} bpm).`
          : 'Default MHR heart-rate zones are available from MAX_HR.',
      );
    }

    const defaultZoneReadiness = {
      heartRate: sport !== 'STRENGTH' && (has('LTHR') || has('MAX_HR')),
      pace:
        sport === 'RUN'
          ? has('VO2_MAX') || has('TP') || has('CS')
          : sport === 'SWIM'
            ? has('CS') || has('TP')
            : false,
      power:
        sport === 'RUN' || sport === 'CYCLING'
          ? has('FTP') || has('CP')
          : false,
      notes,
    };

    return { sport, status, missing, values, defaultZoneReadiness };
  });
}

function inferZoneSports(args: {
  requestedSport?: Sport;
  preferredSports: Sport[];
  savedSettings: SavedZoneSettingRow[];
  fitnessRows: ThresholdRow[];
}): SportType[] {
  if (args.requestedSport) {
    return [args.requestedSport as SportType];
  }

  const targetSports = new Set<SportType>();
  for (const preferred of args.preferredSports) {
    if (ENDURANCE_SPORTS.includes(preferred as SportType)) {
      targetSports.add(preferred as SportType);
    }
  }
  for (const row of args.savedSettings) {
    if (row.zones.length > 0 && row.sportType !== SportType.UNKNOWN) {
      targetSports.add(row.sportType);
    }
  }

  const adoptedRows = args.fitnessRows.filter(
    (r) =>
      (r.source === MetricSource.MANUAL || r.source === MetricSource.AUTO) &&
      isUsableThresholdCandidate(r),
  );
  for (const row of adoptedRows) {
    if (ENDURANCE_SPORTS.includes(row.sport)) {
      targetSports.add(row.sport);
    }
    if (row.type === UserFitnessMetricType.VO2_MAX) {
      targetSports.add(SportType.RUN);
    }
  }

  if (targetSports.size === 0) {
    const hasExplicitUnknown = args.savedSettings.some(
      (row) => row.sportType === SportType.UNKNOWN && row.zones.length > 0,
    );
    if (hasExplicitUnknown) {
      targetSports.add(SportType.UNKNOWN);
    } else if (
      adoptedRows.some(
        (r) =>
          r.sport === SportType.UNKNOWN &&
          (r.type === UserFitnessMetricType.MAX_HR ||
            r.type === UserFitnessMetricType.RESTING_HR ||
            r.type === UserFitnessMetricType.LTHR),
      )
    ) {
      targetSports.add(SportType.RUN);
    }
  }

  return Array.from(targetSports).sort((left, right) => {
    const li = SPORT_SORT_ORDER.indexOf(left);
    const ri = SPORT_SORT_ORDER.indexOf(right);
    return (li === -1 ? 99 : li) - (ri === -1 ? 99 : ri);
  });
}

export async function readProfileSections(
  db: Db,
  userId: string,
  asOf: Date,
  sections: ('preferences' | 'pool' | 'thresholds' | 'zones')[],
  sport?: Sport,
) {
  const wantsPreferences = sections.includes('preferences');
  const wantsPool = sections.includes('pool');
  const wantsThresholds = sections.includes('thresholds');
  const wantsZones = sections.includes('zones');

  const sports: Sport[] = sport
    ? [sport]
    : ['RUN', 'CYCLING', 'SWIM', 'STRENGTH'];
  const thresholdTypes = Object.keys(thresholdUnits) as ThresholdMetricType[];

  const [profile, settingRows, fitnessRows, savedZoneSettings] =
    await Promise.all([
      wantsPreferences || wantsZones
        ? db.userProfile.findUnique({
            where: { userId },
            select: {
              preferredSports: true,
              loadSources: true,
              heartRateZoneModel: true,
              paceZoneModel: true,
              powerZoneModel: true,
              updatedAt: true,
            },
          })
        : Promise.resolve(undefined),
      wantsPool || wantsPreferences || wantsZones
        ? db.userSetting?.findMany
          ? db.userSetting.findMany({
              where: {
                userId,
                category: {
                  in: [
                    'SWIM_POOL_LENGTH',
                    'SWIM_POOL_LENGTH_UNIT',
                    'UNIT_SYSTEM',
                  ],
                },
              },
              select: { category: true, value: true, updatedAt: true },
              orderBy: { updatedAt: 'desc' },
            })
          : Promise.resolve([] as SettingRow[])
        : Promise.resolve(undefined),
      wantsThresholds || wantsZones
        ? db.userFitnessMetric.findMany({
            where: excludeSystemCalculatedManualMirror({
              userId,
              sport: { in: [...sports, 'UNKNOWN'] },
              type: { in: thresholdTypes },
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
          })
        : Promise.resolve(undefined),
      wantsZones
        ? db.userZoneSetting.findMany({
            where: {
              userId,
              ...(sport ? { sportType: { in: [sport, 'UNKNOWN'] } } : {}),
            },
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
        : Promise.resolve(undefined),
    ]);

  const normalizedSettingRows = (settingRows ?? []) as SettingRow[];
  const settingsMap = new Map<string, string>(
    normalizedSettingRows.map((row) => [row.category, row.value]),
  );
  const unitSystem = resolveUnitSystem(settingsMap);
  const pool = wantsPool ? buildPoolSettings(normalizedSettingRows) : undefined;
  const preferredSports = parsePreferredSportsCsv(profile?.preferredSports);
  const fitness = wantsThresholds
    ? buildThresholds((fitnessRows ?? []) as ThresholdRow[], sports)
    : undefined;

  let zones: ResolvedZoneGroup[] | undefined;
  if (wantsZones) {
    const poolInfo = resolveUserDefaultSwimPool({
      unitSystem: settingsMap.get('UNIT_SYSTEM'),
      swimPoolLength: settingsMap.get('SWIM_POOL_LENGTH'),
      swimPoolLengthUnit: settingsMap.get('SWIM_POOL_LENGTH_UNIT'),
    });
    const zoneSports = inferZoneSports({
      requestedSport: sport,
      preferredSports,
      savedSettings: (savedZoneSettings ?? []) as SavedZoneSettingRow[],
      fitnessRows: (fitnessRows ?? []) as ThresholdRow[],
    });
    const preloaded = {
      base: profile ?? null,
      fitnessMetrics: (fitnessRows ?? []) as ThresholdRow[],
      savedSettings: (savedZoneSettings ?? []) as SavedZoneSettingRow[],
      unitSystem,
      swimPoolLengthUnit: poolInfo.poolLengthUnit,
    };
    const perSport = await Promise.all(
      zoneSports.map((targetSport) =>
        resolveEffectiveZonesForSport(db, userId, targetSport, asOf, preloaded),
      ),
    );
    zones = perSport.flat();
  }

  return {
    preferences: !wantsPreferences
      ? undefined
      : {
          preferredSports,
          unitSystem,
          zoneModels: {
            heartRate:
              profile?.heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate,
            pace: profile?.paceZoneModel ?? DEFAULT_ZONE_MODELS.pace,
            power: profile?.powerZoneModel ?? DEFAULT_ZONE_MODELS.power,
          },
          loadSources: parseLoadSourcesCsv(profile?.loadSources),
          updatedAt: profile?.updatedAt ?? null,
        },
    pool,
    fitness,
    zones,
  };
}
