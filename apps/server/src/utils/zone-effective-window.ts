import { Prisma, SportType, ZoneBase, ZoneType } from '@prisma/client';
import { round } from 'lodash';

export type ZoneSettingVersionHistoryRow = {
  id: string;
  sportType: SportType;
  zoneType: ZoneType;
  benchmark?: ZoneBase | string | null;
  zones: unknown;
  rawPayload?: unknown;
  rawAction?: string | null;
  createdAt: Date | string;
};

type RawZoneVersionHistoryRow = {
  id: string;
  sportType: SportType;
  zoneType: ZoneType;
  benchmark: ZoneBase | null;
  zones: Prisma.JsonValue;
  rawAction: string | null;
  createdAt: Date | string;
};

export type ZoneEffectiveWindowPrisma = {
  $queryRaw?: <T = unknown>(
    query: TemplateStringsArray | Prisma.Sql,
    ...values: unknown[]
  ) => Promise<T>;
  userZoneSettingVersion?: {
    findMany?: (args: {
      where: {
        userId: string;
        zoneType: ZoneType;
        sportType?: { in: SportType[] };
      };
      orderBy: Array<{ createdAt?: 'asc' | 'desc'; id?: 'asc' | 'desc' }>;
      select: {
        id: true;
        sportType: true;
        zoneType: true;
        benchmark: true;
        zones: true;
        rawPayload: true;
        createdAt: true;
      };
    }) => Promise<ZoneSettingVersionHistoryRow[]>;
  };
};

export type ZoneEffectiveFromBySport = {
  fallback: Date | null;
  bySport: Map<SportType, Date | null>;
};

const DEFAULT_MODEL_STATE = '__DEFAULT__';

function toValidDate(value: Date | string): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function normalizeBound(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const rounded = round(num, 4);
  return rounded === 0 ? 0 : rounded;
}

export function isDeleteZoneVersion(
  row: Pick<ZoneSettingVersionHistoryRow, 'rawAction' | 'rawPayload'>,
): boolean {
  if (row.rawAction === 'delete') return true;
  if (
    row.rawPayload &&
    typeof row.rawPayload === 'object' &&
    !Array.isArray(row.rawPayload)
  ) {
    return (row.rawPayload as { action?: unknown }).action === 'delete';
  }
  return false;
}

/**
 * Builds a canonical signature representing only zone boundaries and benchmark.
 * Display-only metadata (such as name and color) is intentionally ignored so
 * cosmetic edits do not truncate historical overview windows.
 */
export function normalizeZoneBoundarySignature(
  benchmark: ZoneBase | string | null | undefined,
  zones: unknown,
): string | null {
  if (!Array.isArray(zones) || zones.length === 0) return null;

  const normalized = zones
    .map((entry, idx) => {
      const record =
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? (entry as { order?: unknown; min?: unknown; max?: unknown })
          : {};
      const parsedOrder = Number(record.order);
      const order =
        Number.isFinite(parsedOrder) && parsedOrder > 0
          ? Math.floor(parsedOrder)
          : idx + 1;
      return {
        order,
        min: normalizeBound(record.min),
        max: normalizeBound(record.max),
      };
    })
    .sort((a, b) => a.order - b.order);

  return JSON.stringify({
    benchmark: benchmark ?? null,
    zones: normalized,
  });
}

/**
 * Resolves the earliest timestamp at which the current effective explicit zone
 * boundary definition took effect for `sportType`.
 *
 * Returns `null` when no explicit zone configuration or deletion has ever
 * affected the resolved boundaries (pure dynamic/default model).
 */
export function computeZoneEffectiveFrom(
  versions: readonly ZoneSettingVersionHistoryRow[],
  options: {
    sportType: SportType;
    fallbackToUnknown?: boolean;
  },
): Date | null {
  const { sportType, fallbackToUnknown = false } = options;
  const allowUnknown = fallbackToUnknown && sportType !== SportType.UNKNOWN;

  const relevant = versions
    .map((row) => {
      const createdAt = toValidDate(row.createdAt);
      if (!createdAt) return null;
      const matchesSport =
        row.sportType === sportType ||
        (allowUnknown && row.sportType === SportType.UNKNOWN);
      if (!matchesSport) return null;
      return { row, createdAt };
    })
    .filter(
      (item): item is { row: ZoneSettingVersionHistoryRow; createdAt: Date } =>
        item !== null,
    )
    .sort((a, b) => {
      const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
      if (timeDiff !== 0) return timeDiff;
      return a.row.id.localeCompare(b.row.id);
    });

  if (relevant.length === 0) return null;

  let specificState: string | null = null;
  let unknownState: string | null = null;
  let prevEffectiveState: string = DEFAULT_MODEL_STATE;
  let effectiveFrom: Date | null = null;

  for (const { row, createdAt } of relevant) {
    const deleted = isDeleteZoneVersion(row);
    const nextSignature = deleted
      ? null
      : normalizeZoneBoundarySignature(row.benchmark, row.zones);

    const prevSpecific = specificState;
    const prevUnknown = unknownState;

    if (row.sportType === sportType) {
      specificState = nextSignature;
    } else if (allowUnknown && row.sportType === SportType.UNKNOWN) {
      unknownState = nextSignature;
    }

    const nextEffectiveState =
      specificState ??
      (allowUnknown ? unknownState : null) ??
      DEFAULT_MODEL_STATE;

    // A delete tombstone for a pre-versioning setting still transitions the
    // effective boundaries even if no prior saved version row existed in history.
    const deletesPreVersioningEffectiveSetting =
      deleted &&
      ((row.sportType === sportType && prevSpecific === null) ||
        (allowUnknown &&
          row.sportType === SportType.UNKNOWN &&
          prevSpecific === null &&
          prevUnknown === null));

    if (
      nextEffectiveState !== prevEffectiveState ||
      deletesPreVersioningEffectiveSetting
    ) {
      effectiveFrom = createdAt;
      prevEffectiveState = nextEffectiveState;
    }
  }

  return effectiveFrom;
}

export async function resolveZoneEffectiveFrom(
  prisma: ZoneEffectiveWindowPrisma | null | undefined,
  args: {
    userId: string;
    zoneType: ZoneType;
    sportType: SportType;
    fallbackToUnknown?: boolean;
  },
): Promise<Date | null> {
  if (!prisma) return null;
  const fallbackToUnknown = Boolean(
    args.fallbackToUnknown && args.sportType !== SportType.UNKNOWN,
  );
  const sportTypes = fallbackToUnknown
    ? [args.sportType, SportType.UNKNOWN]
    : [args.sportType];

  let rows: ZoneSettingVersionHistoryRow[] = [];

  if (typeof prisma.$queryRaw === 'function') {
    const rawRows = await prisma.$queryRaw<RawZoneVersionHistoryRow[]>(
      Prisma.sql`
        SELECT
          id,
          sport_type::text AS "sportType",
          zone_type::text AS "zoneType",
          zone_base::text AS "benchmark",
          zones,
          CASE
            WHEN jsonb_typeof(raw_payload) = 'object' THEN raw_payload ->> 'action'
            ELSE NULL
          END AS "rawAction",
          created_at AS "createdAt"
        FROM t_user_zone_setting_version
        WHERE user_id = ${args.userId}
          AND zone_type = ${args.zoneType}::enum_zone_type
          AND sport_type = ANY(${sportTypes}::enum_sport_type[])
        ORDER BY created_at ASC, id ASC
      `,
    );
    rows = rawRows.map((row) => ({
      id: row.id,
      sportType: row.sportType,
      zoneType: row.zoneType,
      benchmark: row.benchmark,
      zones: row.zones,
      rawAction: row.rawAction,
      createdAt: row.createdAt,
    }));
  } else if (typeof prisma.userZoneSettingVersion?.findMany === 'function') {
    rows = await prisma.userZoneSettingVersion.findMany({
      where: {
        userId: args.userId,
        zoneType: args.zoneType,
        sportType: { in: sportTypes },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        sportType: true,
        zoneType: true,
        benchmark: true,
        zones: true,
        rawPayload: true,
        createdAt: true,
      },
    });
  } else {
    return null;
  }

  return computeZoneEffectiveFrom(rows, {
    sportType: args.sportType,
    fallbackToUnknown,
  });
}

export function computeZoneEffectiveFromBySport(
  versions: readonly ZoneSettingVersionHistoryRow[],
  options: {
    fallbackToUnknown?: boolean;
  } = {},
): ZoneEffectiveFromBySport {
  const fallbackToUnknown = Boolean(options.fallbackToUnknown);
  const fallback = fallbackToUnknown
    ? computeZoneEffectiveFrom(versions, {
        sportType: SportType.UNKNOWN,
        fallbackToUnknown: false,
      })
    : null;

  const specificSports = new Set<SportType>();
  for (const row of versions) {
    if (row.sportType !== SportType.UNKNOWN) {
      specificSports.add(row.sportType);
    }
  }

  const bySport = new Map<SportType, Date | null>();
  for (const sport of specificSports) {
    bySport.set(
      sport,
      computeZoneEffectiveFrom(versions, {
        sportType: sport,
        fallbackToUnknown,
      }),
    );
  }

  return { fallback, bySport };
}

export function getEffectiveFromForActivitySport(
  effectiveBySport: ZoneEffectiveFromBySport,
  sportType?: SportType | null,
): Date | null {
  if (sportType && effectiveBySport.bySport.has(sportType)) {
    return effectiveBySport.bySport.get(sportType) ?? null;
  }
  return effectiveBySport.fallback;
}

export async function resolveZoneEffectiveFromBySport(
  prisma: ZoneEffectiveWindowPrisma | null | undefined,
  args: {
    userId: string;
    zoneType: ZoneType;
    fallbackToUnknown?: boolean;
  },
): Promise<ZoneEffectiveFromBySport> {
  if (!prisma) {
    return { fallback: null, bySport: new Map() };
  }

  let rows: ZoneSettingVersionHistoryRow[] = [];

  if (typeof prisma.$queryRaw === 'function') {
    const rawRows = await prisma.$queryRaw<RawZoneVersionHistoryRow[]>(
      Prisma.sql`
        SELECT
          id,
          sport_type::text AS "sportType",
          zone_type::text AS "zoneType",
          zone_base::text AS "benchmark",
          zones,
          CASE
            WHEN jsonb_typeof(raw_payload) = 'object' THEN raw_payload ->> 'action'
            ELSE NULL
          END AS "rawAction",
          created_at AS "createdAt"
        FROM t_user_zone_setting_version
        WHERE user_id = ${args.userId}
          AND zone_type = ${args.zoneType}::enum_zone_type
        ORDER BY created_at DESC, id DESC
      `,
    );
    rows = rawRows.map((row) => ({
      id: row.id,
      sportType: row.sportType,
      zoneType: row.zoneType,
      benchmark: row.benchmark,
      zones: row.zones,
      rawAction: row.rawAction,
      createdAt: row.createdAt,
    }));
  } else if (typeof prisma.userZoneSettingVersion?.findMany === 'function') {
    rows = await prisma.userZoneSettingVersion.findMany({
      where: {
        userId: args.userId,
        zoneType: args.zoneType,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        sportType: true,
        zoneType: true,
        benchmark: true,
        zones: true,
        rawPayload: true,
        createdAt: true,
      },
    });
  } else {
    return { fallback: null, bySport: new Map() };
  }

  return computeZoneEffectiveFromBySport(rows, {
    fallbackToUnknown: args.fallbackToUnknown,
  });
}

export function resolveEffectiveDistributionWindow(params: {
  rangeStart?: Date;
  rangeEnd?: Date;
  effectiveFrom: Date | null;
}): {
  effectiveStart?: Date;
  truncatedByZoneChange: boolean;
  isRangeCompletelyBeforeEffectiveFrom: boolean;
} {
  const { rangeStart, rangeEnd, effectiveFrom } = params;
  const truncatedByZoneChange = Boolean(
    effectiveFrom &&
    (!rangeStart || effectiveFrom.getTime() > rangeStart.getTime()),
  );
  const effectiveStart = truncatedByZoneChange
    ? (effectiveFrom ?? undefined)
    : rangeStart;
  const isRangeCompletelyBeforeEffectiveFrom = Boolean(
    effectiveStart && rangeEnd && effectiveStart.getTime() > rangeEnd.getTime(),
  );

  return {
    effectiveStart,
    truncatedByZoneChange,
    isRangeCompletelyBeforeEffectiveFrom,
  };
}

export function resolveMultiSportDistributionWindow(params: {
  rangeStart?: Date;
  rangeEnd?: Date;
  effectiveBySport: ZoneEffectiveFromBySport;
}): {
  queryStart?: Date;
  truncatedByZoneChange: boolean;
  zoneEffectiveFrom: Date | null;
  isRangeCompletelyBeforeEffectiveFrom: boolean;
} {
  const { rangeStart, rangeEnd, effectiveBySport } = params;
  const allCutoffs: Date[] = [];
  if (effectiveBySport.fallback) {
    allCutoffs.push(effectiveBySport.fallback);
  }
  for (const value of effectiveBySport.bySport.values()) {
    if (value) {
      allCutoffs.push(value);
    }
  }

  const allSportsBounded =
    effectiveBySport.fallback != null &&
    [...effectiveBySport.bySport.values()].every((value) => value != null);

  let minCutoff: Date | undefined;
  let queryStart = rangeStart;
  if (allSportsBounded && allCutoffs.length > 0) {
    minCutoff = new Date(
      Math.min(...allCutoffs.map((cutoff) => cutoff.getTime())),
    );
    if (!rangeStart || minCutoff.getTime() > rangeStart.getTime()) {
      queryStart = minCutoff;
    }
  }

  const isRangeCompletelyBeforeEffectiveFrom = Boolean(
    rangeEnd &&
    allSportsBounded &&
    minCutoff &&
    minCutoff.getTime() > rangeEnd.getTime(),
  );

  const truncatingCutoffs = allCutoffs.filter(
    (cutoff) => !rangeStart || cutoff.getTime() > rangeStart.getTime(),
  );
  const truncatedByZoneChange = truncatingCutoffs.length > 0;
  const zoneEffectiveFrom = truncatedByZoneChange
    ? new Date(Math.max(...truncatingCutoffs.map((cutoff) => cutoff.getTime())))
    : null;

  return {
    queryStart,
    truncatedByZoneChange,
    zoneEffectiveFrom,
    isRangeCompletelyBeforeEffectiveFrom,
  };
}
