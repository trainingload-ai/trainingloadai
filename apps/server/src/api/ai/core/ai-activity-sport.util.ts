import { SportType, type Prisma } from '@prisma/client';

const DEFINITION_CODE_TO_AI_SPORT_TYPE: Record<string, string> = {
  INDOOR_CYCLING: 'CYCLING',
  VIRTUAL_CYCLING: 'CYCLING',
  ROAD_CYCLING: 'CYCLING',
  MOUNTAIN_BIKING: 'CYCLING',
  GRAVEL_CYCLING: 'CYCLING',
  CYCLOCROSS: 'CYCLING',
  TRACK_CYCLING: 'CYCLING',
  STRENGTH_TRAINING: 'STRENGTH',
  WEIGHT_TRAINING: 'STRENGTH',
  FUNCTIONAL_STRENGTH_TRAINING: 'STRENGTH',
  CORE_TRAINING: 'STRENGTH',
  ROAD_RUNNING: 'RUN',
  TRAIL_RUNNING: 'RUN',
  TREADMILL_RUNNING: 'RUN',
  TRACK_RUNNING: 'RUN',
  VIRTUAL_RUNNING: 'RUN',
  POOL_SWIMMING: 'SWIM',
  LAP_SWIMMING: 'SWIM',
  OPEN_WATER_SWIMMING: 'SWIM',
  STRETCHING: 'STRETCHING',
  FLEXIBILITY_TRAINING: 'STRETCHING',
  MOBILITY: 'STRETCHING',
};

/**
 * Fine-grained sport definitions whose coaching semantics are distinct from
 * their coarse storage bucket (for example, `RUN` + `WALKING` or `HIKING`
 * must never be described to athletes as running).
 */
const DISTINCT_SEMANTIC_DEFINITION_OVERRIDES: Record<string, string> = {
  WALKING: 'WALKING',
  INDOOR_WALKING: 'WALKING',
  HIKING: 'HIKING',
  E_BIKING: 'E_BIKING',
  STRETCHING: 'STRETCHING',
  FLEXIBILITY_TRAINING: 'STRETCHING',
  MOBILITY: 'STRETCHING',
  YOGA: 'YOGA',
  PILATES: 'PILATES',
  NORDIC_SKIING: 'NORDIC_SKIING',
  BACKCOUNTRY_SKIING: 'BACKCOUNTRY_SKIING',
  ALPINE_SKIING: 'ALPINE_SKIING',
  SNOWBOARDING: 'SNOWBOARDING',
  ROWING: 'ROWING',
  INDOOR_ROWING: 'ROWING',
  ELLIPTICAL: 'ELLIPTICAL',
};

/**
 * Safe zero-migration whitelist for mapping raw provider sport tags when
 * `sportDefinitionCode` is missing or fell back to `OTHER`/`UNKNOWN`.
 */
const PROVIDER_SPORT_TYPE_FALLBACK_WHITELIST: Record<string, string> = {
  nordicski: 'NORDIC_SKIING',
  nordicskiing: 'NORDIC_SKIING',
  crosscountryski: 'NORDIC_SKIING',
  crosscountryskiing: 'NORDIC_SKIING',
  backcountryski: 'BACKCOUNTRY_SKIING',
  backcountryskiing: 'BACKCOUNTRY_SKIING',
  alpineski: 'ALPINE_SKIING',
  alpineskiing: 'ALPINE_SKIING',
  downhillskiing: 'ALPINE_SKIING',
  snowboard: 'SNOWBOARDING',
  snowboarding: 'SNOWBOARDING',
  walk: 'WALKING',
  walking: 'WALKING',
  indoorwalk: 'WALKING',
  indoorwalking: 'WALKING',
  hike: 'HIKING',
  hiking: 'HIKING',
  rowing: 'ROWING',
  indoorrowing: 'ROWING',
  virtualrow: 'ROWING',
  elliptical: 'ELLIPTICAL',
};

export const NON_RUN_SEMANTIC_DEFINITION_CODES = [
  'WALKING',
  'INDOOR_WALKING',
  'HIKING',
] as const;

function normalizeProviderSportKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Extract the primary `providerSportType` metadata string from an activity's
 * active `activitySources` rows when available.
 */
export function extractProviderSportTypeFromSources(
  activitySources?: ReadonlyArray<{ metadata?: unknown }> | null,
): string | null {
  if (!Array.isArray(activitySources)) return null;
  for (const source of activitySources) {
    const meta =
      source?.metadata && typeof source.metadata === 'object'
        ? (source.metadata as Record<string, unknown>)
        : null;
    const raw = meta?.providerSportType;
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  }
  return null;
}

/**
 * Resolve the AI-facing sport label for an activity.
 * 1. If `sportDefinitionCode` represents a semantically distinct activity from
 *    its coarse bucket (e.g. `WALKING`, `INDOOR_WALKING`, `HIKING` stored under
 *    coarse `RUN`), surface the specific semantic label immediately so LLMs
 *    never misclassify walks/hikes as runs.
 * 2. When `sportDefinitionCode` is missing or `OTHER`/`UNKNOWN` and a raw
 *    `providerSportType` matches the safe whitelist (e.g. `NordicSki`, `Walk`),
 *    surface that semantic label without requiring a schema migration.
 * 3. Otherwise, when `sportType` is concrete (not `UNKNOWN`), return it.
 * 4. When `sportType` is `UNKNOWN` (or absent) and `sportDefinitionCode` holds
 *    a concrete catalog code, map/surface that code instead of `UNKNOWN`.
 */
export function resolveEffectiveAiSportType(
  sportType: string | null | undefined,
  sportDefinitionCode: string | null | undefined,
  providerSportType?: string | null,
): string {
  const rawDef = String(sportDefinitionCode ?? '')
    .trim()
    .toUpperCase();
  if (rawDef && DISTINCT_SEMANTIC_DEFINITION_OVERRIDES[rawDef]) {
    return DISTINCT_SEMANTIC_DEFINITION_OVERRIDES[rawDef];
  }
  if (!rawDef || rawDef === 'OTHER' || rawDef === 'UNKNOWN') {
    const providerKey = normalizeProviderSportKey(providerSportType);
    if (providerKey && PROVIDER_SPORT_TYPE_FALLBACK_WHITELIST[providerKey]) {
      return PROVIDER_SPORT_TYPE_FALLBACK_WHITELIST[providerKey];
    }
  }
  const rawType = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (rawType && rawType !== 'UNKNOWN') {
    return rawType;
  }
  if (rawDef && rawDef !== 'OTHER' && rawDef !== 'UNKNOWN') {
    return DEFINITION_CODE_TO_AI_SPORT_TYPE[rawDef] ?? rawDef;
  }
  return rawType || 'UNKNOWN';
}

/**
 * Build a Prisma `ActivityWhereInput` fragment that aligns DB queries with
 * AI semantic sport types:
 * - Filtering by `RUN` automatically excludes `WALKING`, `INDOOR_WALKING`, and
 *   `HIKING` (while preserving legacy rows where `sportDefinitionCode` is null).
 * - Filtering by `WALKING` / `HIKING` (or other distinct semantic codes) matches
 *   by `sportDefinitionCode` directly.
 */
export function buildAiSportTypePrismaFilter(
  sportType: string | null | undefined,
): Prisma.ActivityWhereInput | undefined {
  const upper = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (!upper || upper === 'ALL') return undefined;

  if (upper === 'RUN' || upper === 'RUNNING') {
    return {
      sportType: SportType.RUN,
      AND: [
        {
          OR: [
            { sportDefinitionCode: null },
            {
              sportDefinitionCode: {
                notIn: [...NON_RUN_SEMANTIC_DEFINITION_CODES],
              },
            },
          ],
        },
      ],
    };
  }
  if (upper === 'WALKING' || upper === 'WALK' || upper === 'INDOOR_WALKING') {
    return {
      sportDefinitionCode: { in: ['WALKING', 'INDOOR_WALKING'] },
    };
  }
  if (upper === 'HIKING' || upper === 'HIKE') {
    return {
      sportDefinitionCode: 'HIKING',
    };
  }
  if (upper === 'ROWING' || upper === 'INDOOR_ROWING') {
    return {
      sportDefinitionCode: { in: ['ROWING', 'INDOOR_ROWING'] },
    };
  }
  if (
    upper === 'NORDIC_SKIING' ||
    upper === 'BACKCOUNTRY_SKIING' ||
    upper === 'ALPINE_SKIING' ||
    upper === 'SNOWBOARDING' ||
    upper === 'E_BIKING' ||
    upper === 'YOGA' ||
    upper === 'PILATES' ||
    upper === 'ELLIPTICAL'
  ) {
    return { sportDefinitionCode: upper };
  }
  if (
    upper === 'CYCLING' ||
    upper === 'CYCLE' ||
    upper === 'BIKE' ||
    upper === 'BIKING' ||
    upper === 'RIDE' ||
    upper === 'RIDING'
  ) {
    return { sportType: SportType.CYCLING };
  }
  if (upper === 'SWIM' || upper === 'SWIMMING') {
    return { sportType: SportType.SWIM };
  }
  if (upper === 'STRENGTH' || upper === 'STRENGTH_TRAINING') {
    return {
      OR: [
        { sportType: SportType.STRENGTH },
        {
          sportDefinitionCode: {
            in: [
              'STRENGTH_TRAINING',
              'WEIGHT_TRAINING',
              'FUNCTIONAL_STRENGTH_TRAINING',
              'CORE_TRAINING',
            ],
          },
        },
      ],
    };
  }
  if (
    upper === 'STRETCHING' ||
    upper === 'FLEXIBILITY_TRAINING' ||
    upper === 'MOBILITY'
  ) {
    return {
      OR: [
        { sportType: SportType.STRETCHING },
        {
          sportDefinitionCode: {
            in: ['STRETCHING', 'FLEXIBILITY_TRAINING', 'MOBILITY'],
          },
        },
      ],
    };
  }
  if (upper === 'UNKNOWN') {
    return { sportType: SportType.UNKNOWN };
  }
  return undefined;
}

/**
 * Build a combined Prisma filter for a list of requested AI sport types.
 */
export function buildAiSportTypesPrismaFilter(
  sportTypes?: readonly string[] | null,
): Prisma.ActivityWhereInput | undefined {
  if (!Array.isArray(sportTypes) || sportTypes.length === 0) return undefined;
  const filters = sportTypes
    .map((sport) => buildAiSportTypePrismaFilter(sport))
    .filter((item): item is Prisma.ActivityWhereInput => Boolean(item));
  if (filters.length === 0) return undefined;
  if (filters.length === 1) return filters[0];
  return { OR: filters };
}
