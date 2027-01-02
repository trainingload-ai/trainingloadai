import { SportType, type Prisma } from '@prisma/client';
import { normalizeIanaTimezone } from '@/timezone/user-timezone-initializer.service';
import {
  composedFitnessMetricWhere,
  type ComposedProfileBase,
  type ComposedProfileSport,
} from '../composed-user-profile';
import { effectiveTimezoneQuery } from '../effective-timezone-query';
import { excludeSystemCalculatedManualMirror } from '../fitness-metric-adoption';
import type { EffectiveFitnessMetricCandidate } from '../fitness-metric-selection';
import type { SavedZoneSettingRow } from '../resolved-zones.query';

export type ZoneSettingPreferenceRow = {
  category: string;
  value: string;
};

/**
 * Checks whether a Prisma client exposes the user identity and zone tables
 * required by `resolveEffectiveZonesForSport`. Kept inside `api/user/persistence`
 * so callers outside the user module never inspect identity tables directly.
 */
export function canReadEffectiveZoneInputs(
  tx: unknown,
): tx is Prisma.TransactionClient {
  if (!tx || typeof tx !== 'object') return false;
  const candidate = tx as Partial<Prisma.TransactionClient>;
  return Boolean(
    typeof candidate.userProfile?.findUnique === 'function' &&
    typeof candidate.userFitnessMetric?.findMany === 'function' &&
    typeof candidate.userZoneSetting?.findMany === 'function',
  );
}

/**
 * Loads missing transaction-scoped inputs for effective zone resolution from
 * the user identity tables, keeping raw table access inside `api/user/persistence`.
 */
export async function readEffectiveZoneInputs(args: {
  tx: Prisma.TransactionClient;
  userId: string;
  sport: SportType;
  composedSport: ComposedProfileSport | null;
  asOf: Date;
  needsBase: boolean;
  needsFitnessMetrics: boolean;
  needsSavedSettings: boolean;
  needsSettings: boolean;
  needsTimezone?: boolean;
  includeAllSportHrSettings?: boolean;
}): Promise<{
  base: ComposedProfileBase | undefined;
  fitnessMetrics: EffectiveFitnessMetricCandidate[] | undefined;
  savedSettings: SavedZoneSettingRow[] | undefined;
  settingRows: ZoneSettingPreferenceRow[] | undefined;
  timezone: string | null | undefined;
}> {
  const { tx, userId, sport, composedSport, asOf } = args;
  const [base, fitnessMetrics, savedSettings, settingRows, timezoneRow] =
    await Promise.all([
      args.needsBase
        ? tx.userProfile.findUnique({
            where: { userId },
            select: {
              preferredSports: true,
              loadSources: true,
              heartRateZoneModel: true,
              paceZoneModel: true,
              powerZoneModel: true,
            },
          })
        : Promise.resolve(undefined),
      args.needsFitnessMetrics
        ? tx.userFitnessMetric.findMany({
            where: excludeSystemCalculatedManualMirror(
              args.includeAllSportHrSettings
                ? (() => {
                    const { OR: _ignoredOr, ...baseWhere } =
                      composedFitnessMetricWhere(userId, composedSport, asOf);
                    return {
                      ...baseWhere,
                      sport: {
                        in: [
                          SportType.UNKNOWN,
                          SportType.RUN,
                          SportType.CYCLING,
                          SportType.SWIM,
                        ],
                      },
                    };
                  })()
                : composedFitnessMetricWhere(userId, composedSport, asOf),
            ),
            orderBy: [{ recordedAt: 'desc' }, { id: 'asc' }],
            distinct: ['sport', 'type', 'source'],
            select: {
              sport: true,
              type: true,
              source: true,
              value: true,
              value2: true,
              recordedAt: true,
              createdAt: true,
            },
          })
        : Promise.resolve(undefined),
      args.needsSavedSettings
        ? tx.userZoneSetting.findMany({
            where: {
              userId,
              sportType: args.includeAllSportHrSettings
                ? {
                    in: [
                      SportType.UNKNOWN,
                      SportType.RUN,
                      SportType.CYCLING,
                      SportType.SWIM,
                    ],
                  }
                : sport === SportType.UNKNOWN
                  ? SportType.UNKNOWN
                  : { in: [sport, SportType.UNKNOWN] },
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
      args.needsSettings
        ? tx.userSetting?.findMany
          ? tx.userSetting.findMany({
              where: {
                userId,
                category: {
                  in: [
                    'UNIT_SYSTEM',
                    'SWIM_POOL_LENGTH',
                    'SWIM_POOL_LENGTH_UNIT',
                  ],
                },
              },
              select: { category: true, value: true },
            })
          : Promise.resolve([] as ZoneSettingPreferenceRow[])
        : Promise.resolve(undefined),
      args.needsTimezone
        ? tx.userBodyMetric?.findFirst
          ? tx.userBodyMetric
              .findFirst(effectiveTimezoneQuery(userId, asOf))
              .catch(() => null)
          : Promise.resolve(null)
        : Promise.resolve(undefined),
    ]);

  const timezone =
    timezoneRow === undefined
      ? undefined
      : normalizeIanaTimezone(timezoneRow?.value);

  return { base, fitnessMetrics, savedSettings, settingRows, timezone };
}
