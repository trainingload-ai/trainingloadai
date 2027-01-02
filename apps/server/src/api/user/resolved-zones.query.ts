import {
  HeartRateZoneModel,
  MetricSource,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
  type Prisma,
} from '@prisma/client';
import { resolveLthrForCalculation } from '@shared/lthr';
import { resolveUserDefaultSwimPool } from '@shared/swim-pool';
import {
  PACE_ZONE_SEMANTICS,
  formatPaceZoneBoundary,
  type FormattedPaceZoneFields,
  type PaceUnitSystem,
} from '@/api/ai/core/pace-zone-formatting';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import { generateHeartRateZonesFromProfile } from '@/heart-rate/heart-rate.utils';
import { generatePowerZonesFromProfile } from '@/power/util';
import {
  resolveHeartRateSettings,
  resolvePaceZoneSettings,
  resolvePowerZoneSettings,
  type UserZoneSetting,
  type UserZoneValue,
} from '@/utils/zones';
import {
  DEFAULT_ZONE_MODELS,
  composeUserProfile,
  resolveComposedProfileSport,
  type ComposedProfileBase,
} from './composed-user-profile';
import { AUTO_MAX_HR_CEILING } from './fitness-metric-validator';
import {
  selectEffectiveFitnessMetric,
  type EffectiveFitnessMetricCandidate,
} from './fitness-metric-selection';
import {
  canReadEffectiveZoneInputs,
  readEffectiveZoneInputs,
} from './persistence/user-zone-inputs.query';

export { canReadEffectiveZoneInputs };

export type ResolvedZoneSource = 'explicit' | 'default' | 'auto_estimated';

export type ResolvedZoneBenchmarkSource =
  | 'MANUAL'
  | 'AUTO'
  | 'ESTIMATED'
  | 'ESTIMATED_MAX_HR'
  | 'DERIVED_HR_RESERVE'
  | 'CUSTOM';

export type ResolvedZoneUnit = 'bpm' | 'sec_per_meter' | 'W';
export type ResolvedZoneBenchmarkUnit = 'bpm' | 'W' | 'm/s' | 'ml/kg/min';

export type ResolvedZoneLevel = {
  order: number;
  name: string | null;
  min: number | null;
  max: number | null;
} & FormattedPaceZoneFields;

export type ResolvedZoneGroup = {
  sportType: SportType;
  zoneType: ZoneType;
  source: ResolvedZoneSource;
  model: string | null;
  benchmark: ZoneBase | null;
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource: ResolvedZoneBenchmarkSource | null;
  unit: ResolvedZoneUnit;
  paceSemantics?: typeof PACE_ZONE_SEMANTICS;
  updatedAt: Date | null;
  changeSource: string | null;
  originProvider: string | null;
  zones: ResolvedZoneLevel[];
};

export type SavedZoneSettingRow = {
  sportType: SportType;
  zoneType: ZoneType;
  benchmark: ZoneBase | null;
  updatedAt: Date;
  changeSource: string | null;
  originProvider: string | null;
  zones: Array<{
    order: number;
    name: string | null;
    min: number | null;
    max: number | null;
  }>;
};

export type PreloadedZoneProfile = {
  base?: ComposedProfileBase;
  fitnessMetrics?: EffectiveFitnessMetricCandidate[];
  unitSystem?: PaceUnitSystem;
  swimPoolLengthUnit?: 'METER' | 'YARD';
  savedSettings?: SavedZoneSettingRow[];
};

function toUserZoneSetting(row: SavedZoneSettingRow): UserZoneSetting {
  return {
    benchmark: row.benchmark ?? undefined,
    zones: row.zones.map((z, idx) => ({
      order: typeof z.order === 'number' && z.order > 0 ? z.order : idx + 1,
      name: z.name ?? `Z${idx + 1}`,
      min: z.min ?? undefined,
      max: z.max ?? undefined,
    })),
  };
}

function toMetricSource(
  source: string | undefined,
): 'MANUAL' | 'AUTO' | 'ESTIMATED' | null {
  if (source === 'MANUAL' || source === 'AUTO' || source === 'ESTIMATED') {
    return source;
  }
  return null;
}

function derivedSourceFromMetric(
  metricSource: string | null | undefined,
): ResolvedZoneSource {
  return metricSource === MetricSource.MANUAL ? 'default' : 'auto_estimated';
}

function positiveFinite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function normalizeZoneLevels(
  zones: UserZoneValue[],
  paceOptions?: {
    sportType: SportType;
    unitSystem: PaceUnitSystem;
    swimPoolLengthUnit?: 'METER' | 'YARD';
  },
): ResolvedZoneLevel[] {
  return zones.map((zone, idx) => {
    const order =
      typeof zone.order === 'number' && zone.order > 0 ? zone.order : idx + 1;
    const min =
      typeof zone.min === 'number' && Number.isFinite(zone.min)
        ? zone.min
        : null;
    const max =
      typeof zone.max === 'number' && Number.isFinite(zone.max)
        ? zone.max
        : null;
    const formatted = paceOptions
      ? formatPaceZoneBoundary(min ?? undefined, max ?? undefined, paceOptions)
      : {};
    return {
      order,
      name: zone.name ?? null,
      min,
      max,
      ...formatted,
    };
  });
}

function describeHeartRateBenchmark(args: {
  benchmark: ZoneBase | null | undefined;
  maxHeartRate?: number;
  restingHeartRate?: number;
  lthr?: number;
  maxHrSource?: string;
  restingHrSource?: string;
  lthrSource?: string;
}): {
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource: ResolvedZoneBenchmarkSource | null;
  derivedSource: ResolvedZoneSource;
} {
  if (args.benchmark === ZoneBase.CUSTOM || !args.benchmark) {
    return {
      benchmarkValue: null,
      benchmarkUnit: 'bpm',
      benchmarkSource: 'CUSTOM',
      derivedSource: 'default',
    };
  }
  if (args.benchmark === ZoneBase.HRR) {
    const reserve =
      positiveFinite(args.maxHeartRate) != null &&
      positiveFinite(args.restingHeartRate) != null
        ? (args.maxHeartRate as number) - (args.restingHeartRate as number)
        : null;
    const derivedSource: ResolvedZoneSource =
      args.maxHrSource === MetricSource.MANUAL &&
      args.restingHrSource === MetricSource.MANUAL
        ? 'default'
        : 'auto_estimated';
    return {
      benchmarkValue: positiveFinite(reserve),
      benchmarkUnit: 'bpm',
      benchmarkSource: 'DERIVED_HR_RESERVE',
      derivedSource,
    };
  }
  if (args.benchmark === ZoneBase.LTHR) {
    const resolvedLthr = resolveLthrForCalculation({
      lthr: args.lthr,
      maxHeartRate: args.maxHeartRate,
    });
    if (resolvedLthr?.source === 'ESTIMATED_MAX_HR') {
      return {
        benchmarkValue: resolvedLthr.value,
        benchmarkUnit: 'bpm',
        benchmarkSource: 'ESTIMATED_MAX_HR',
        derivedSource: 'auto_estimated',
      };
    }
    const metricSource = toMetricSource(args.lthrSource);
    return {
      benchmarkValue: positiveFinite(resolvedLthr?.value),
      benchmarkUnit: 'bpm',
      benchmarkSource: metricSource,
      derivedSource: derivedSourceFromMetric(metricSource),
    };
  }
  const metricSource = toMetricSource(args.maxHrSource);
  return {
    benchmarkValue: positiveFinite(args.maxHeartRate),
    benchmarkUnit: 'bpm',
    benchmarkSource: metricSource,
    derivedSource: derivedSourceFromMetric(metricSource),
  };
}

function describePaceBenchmark(args: {
  benchmark: ZoneBase | null | undefined;
  vo2max?: number;
  tp?: number;
  cs?: number;
  vo2maxSource?: string;
  tpSource?: string;
  csSource?: string;
}): {
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource: ResolvedZoneBenchmarkSource | null;
  derivedSource: ResolvedZoneSource;
} {
  if (args.benchmark === ZoneBase.CUSTOM || !args.benchmark) {
    return {
      benchmarkValue: null,
      benchmarkUnit: null,
      benchmarkSource: 'CUSTOM',
      derivedSource: 'default',
    };
  }
  if (args.benchmark === ZoneBase.VO2MAX) {
    const metricSource = toMetricSource(args.vo2maxSource);
    return {
      benchmarkValue: positiveFinite(args.vo2max),
      benchmarkUnit: 'ml/kg/min',
      benchmarkSource: metricSource,
      derivedSource: derivedSourceFromMetric(metricSource),
    };
  }
  if (args.benchmark === ZoneBase.TP) {
    const metricSource = toMetricSource(args.tpSource);
    return {
      benchmarkValue: positiveFinite(args.tp),
      benchmarkUnit: 'm/s',
      benchmarkSource: metricSource,
      derivedSource: derivedSourceFromMetric(metricSource),
    };
  }
  const metricSource = toMetricSource(args.csSource);
  return {
    benchmarkValue: positiveFinite(args.cs),
    benchmarkUnit: 'm/s',
    benchmarkSource: metricSource,
    derivedSource: derivedSourceFromMetric(metricSource),
  };
}

function describePowerBenchmark(args: {
  benchmark: ZoneBase | null | undefined;
  ftp?: number;
  cp?: number;
  ftpSource?: string;
  cpSource?: string;
}): {
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource: ResolvedZoneBenchmarkSource | null;
  derivedSource: ResolvedZoneSource;
} {
  if (args.benchmark === ZoneBase.CUSTOM || !args.benchmark) {
    return {
      benchmarkValue: null,
      benchmarkUnit: 'W',
      benchmarkSource: 'CUSTOM',
      derivedSource: 'default',
    };
  }
  if (args.benchmark === ZoneBase.CP) {
    const metricSource = toMetricSource(args.cpSource);
    return {
      benchmarkValue: positiveFinite(args.cp),
      benchmarkUnit: 'W',
      benchmarkSource: metricSource,
      derivedSource: derivedSourceFromMetric(metricSource),
    };
  }
  const metricSource = toMetricSource(args.ftpSource);
  return {
    benchmarkValue: positiveFinite(args.ftp),
    benchmarkUnit: 'W',
    benchmarkSource: metricSource,
    derivedSource: derivedSourceFromMetric(metricSource),
  };
}

function filterAdoptedZoneMetrics(
  rawFitnessMetrics: readonly EffectiveFitnessMetricCandidate[],
  composedSport: ReturnType<typeof resolveComposedProfileSport>,
): EffectiveFitnessMetricCandidate[] {
  // Only adopted MANUAL / AUTO metrics feed zone calculation (never unadopted ESTIMATED).
  return rawFitnessMetrics.filter(
    (row) =>
      (row.source === MetricSource.MANUAL ||
        row.source === MetricSource.AUTO) &&
      (row.sport === SportType.UNKNOWN ||
        (composedSport != null && row.sport === composedSport)) &&
      !(
        row.sport === SportType.RUN &&
        row.source === MetricSource.AUTO &&
        row.type === UserFitnessMetricType.CS &&
        Number(row.value) < 1.8
      ) &&
      !(
        row.source === MetricSource.AUTO &&
        row.type === UserFitnessMetricType.MAX_HR &&
        Number(row.value) > AUTO_MAX_HR_CEILING
      ),
  );
}

/**
 * Transaction-safe Single Source of Truth resolver for a sport's effective training zones.
 *
 * Resolution order matches Web, Mobile, Activity Analysis, and AI Coach:
 * 1. Explicit saved row in `t_user_zone_setting` (with `sport -> UNKNOWN` fallback for HEART_RATE),
 *    converted to absolute bounds using the shared `resolve*Settings` helpers.
 * 2. Dynamic derivation via the user's configured or default zone model (`MHR`, `DANIELS`, `FRIEL`,
 *    and `CS -> TP` fallback for `SWIM` pace).
 */
export async function resolveEffectiveZonesForSport(
  tx: Prisma.TransactionClient,
  userId: string,
  sport: SportType,
  asOf: Date = new Date(),
  preloadedProfile?: PreloadedZoneProfile,
): Promise<ResolvedZoneGroup[]> {
  const composedSport = resolveComposedProfileSport(sport);

  const hasBase = Boolean(preloadedProfile && 'base' in preloadedProfile);
  const needsFitnessMetrics = preloadedProfile?.fitnessMetrics === undefined;
  const needsSavedSettings = preloadedProfile?.savedSettings === undefined;
  const needsSettings =
    preloadedProfile?.unitSystem === undefined ||
    (sport === SportType.SWIM &&
      preloadedProfile?.swimPoolLengthUnit === undefined);

  const loaded = await readEffectiveZoneInputs({
    tx,
    userId,
    sport,
    composedSport,
    asOf,
    needsBase: !hasBase,
    needsFitnessMetrics,
    needsSavedSettings,
    needsSettings,
  });

  const base = hasBase
    ? (preloadedProfile?.base ?? null)
    : (loaded.base ?? null);
  const rawFitnessMetrics =
    preloadedProfile?.fitnessMetrics ?? loaded.fitnessMetrics ?? [];
  const savedSettings =
    preloadedProfile?.savedSettings ?? loaded.savedSettings ?? [];
  const settingRows = loaded.settingRows ?? null;

  let unitSystem: PaceUnitSystem = preloadedProfile?.unitSystem ?? 'METRIC';
  let swimPoolLengthUnit = preloadedProfile?.swimPoolLengthUnit;
  if (settingRows) {
    const settings = new Map<string, string>(
      settingRows.map((row) => [row.category, row.value]),
    );
    if (preloadedProfile?.unitSystem === undefined) {
      unitSystem =
        settings.get('UNIT_SYSTEM')?.trim().toUpperCase() === 'IMPERIAL'
          ? 'IMPERIAL'
          : 'METRIC';
    }
    if (
      sport === SportType.SWIM &&
      preloadedProfile?.swimPoolLengthUnit === undefined
    ) {
      const pool = resolveUserDefaultSwimPool({
        unitSystem: settings.get('UNIT_SYSTEM'),
        swimPoolLength: settings.get('SWIM_POOL_LENGTH'),
        swimPoolLengthUnit: settings.get('SWIM_POOL_LENGTH_UNIT'),
      });
      swimPoolLengthUnit = pool.poolLengthUnit;
    }
  }

  const adoptedMetrics = filterAdoptedZoneMetrics(
    rawFitnessMetrics,
    composedSport,
  );

  const profile = composeUserProfile({
    sport: composedSport,
    base,
    bodyMetrics: [],
    fitnessMetrics: adoptedMetrics,
    asOf,
  });

  const chosenMetric = (type: UserFitnessMetricType) =>
    selectEffectiveFitnessMetric(adoptedMetrics, type, composedSport);

  const maxHrMetric = chosenMetric(UserFitnessMetricType.MAX_HR);
  const restingHrMetric = chosenMetric(UserFitnessMetricType.RESTING_HR);
  const lthrMetric = chosenMetric(UserFitnessMetricType.LTHR);
  const vo2maxMetric =
    sport === SportType.RUN
      ? chosenMetric(UserFitnessMetricType.VO2_MAX)
      : undefined;
  const tpMetric =
    sport === SportType.RUN || sport === SportType.SWIM
      ? chosenMetric(UserFitnessMetricType.TP)
      : undefined;
  const csMetric =
    sport === SportType.RUN || sport === SportType.SWIM
      ? chosenMetric(UserFitnessMetricType.CS)
      : undefined;
  const ftpMetric =
    sport !== SportType.SWIM
      ? chosenMetric(UserFitnessMetricType.FTP)
      : undefined;
  const cpMetric =
    sport !== SportType.SWIM
      ? chosenMetric(UserFitnessMetricType.CP)
      : undefined;

  const findSaved = (
    targetSport: SportType,
    zoneType: ZoneType,
  ): SavedZoneSettingRow | undefined =>
    savedSettings.find(
      (row) => row.sportType === targetSport && row.zoneType === zoneType,
    );

  const groups: ResolvedZoneGroup[] = [];

  // 1. HEART_RATE (explicit sport -> explicit UNKNOWN -> generated)
  {
    const savedCandidates = [
      findSaved(sport, ZoneType.HEART_RATE),
      ...(sport !== SportType.UNKNOWN
        ? [findSaved(SportType.UNKNOWN, ZoneType.HEART_RATE)]
        : []),
    ].filter((row): row is SavedZoneSettingRow => Boolean(row));

    let resolvedExplicit: ResolvedZoneGroup | null = null;
    for (const saved of savedCandidates) {
      if (!saved.zones.length) continue;
      const resolved = resolveHeartRateSettings(
        toUserZoneSetting(saved),
        profile,
      );
      if (resolved?.length) {
        const meta = describeHeartRateBenchmark({
          benchmark: saved.benchmark,
          maxHeartRate: profile.maxHeartRate,
          restingHeartRate: profile.restingHeartRate,
          lthr: profile.lthr,
          maxHrSource: maxHrMetric?.source,
          restingHrSource: restingHrMetric?.source,
          lthrSource: lthrMetric?.source,
        });
        resolvedExplicit = {
          sportType: sport,
          zoneType: ZoneType.HEART_RATE,
          source: 'explicit',
          model: null,
          benchmark: saved.benchmark ?? null,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'bpm',
          updatedAt: saved.updatedAt,
          changeSource: saved.changeSource ?? null,
          originProvider: saved.originProvider ?? null,
          zones: normalizeZoneLevels(resolved),
        };
        break;
      }
    }

    if (resolvedExplicit) {
      groups.push(resolvedExplicit);
    } else {
      const generated = generateHeartRateZonesFromProfile(profile, sport);
      if (generated?.zones.length) {
        const effectiveModel =
          generated.benchmark === ZoneBase.HRR
            ? HeartRateZoneModel.KARVONEN
            : generated.benchmark === ZoneBase.LTHR
              ? HeartRateZoneModel.FRIEL
              : HeartRateZoneModel.MHR;
        const meta = describeHeartRateBenchmark({
          benchmark: generated.benchmark,
          maxHeartRate: profile.maxHeartRate,
          restingHeartRate: profile.restingHeartRate,
          lthr: profile.lthr,
          maxHrSource: maxHrMetric?.source,
          restingHrSource: restingHrMetric?.source,
          lthrSource: lthrMetric?.source,
        });
        groups.push({
          sportType: sport,
          zoneType: ZoneType.HEART_RATE,
          source: meta.derivedSource,
          model: effectiveModel,
          benchmark: generated.benchmark,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'bpm',
          updatedAt: null,
          changeSource: null,
          originProvider: null,
          zones: normalizeZoneLevels(generated.zones),
        });
      }
    }
  }

  // 2. PACE (explicit sport -> generated for RUN/SWIM; never override an unresolvable saved row)
  {
    const saved = findSaved(sport, ZoneType.PACE);
    const paceFormatOptions = {
      sportType: sport,
      unitSystem,
      swimPoolLengthUnit,
    };
    if (saved) {
      const resolved = resolvePaceZoneSettings(toUserZoneSetting(saved), {
        vo2max: profile.vo2max,
        tp: profile.tp,
        cs: profile.cs,
        sportType: sport,
      });
      if (resolved?.length) {
        const meta = describePaceBenchmark({
          benchmark: saved.benchmark,
          vo2max: profile.vo2max,
          tp: profile.tp,
          cs: profile.cs,
          vo2maxSource: vo2maxMetric?.source,
          tpSource: tpMetric?.source,
          csSource: csMetric?.source,
        });
        groups.push({
          sportType: sport,
          zoneType: ZoneType.PACE,
          source: 'explicit',
          model: null,
          benchmark: saved.benchmark ?? null,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'sec_per_meter',
          paceSemantics: PACE_ZONE_SEMANTICS,
          updatedAt: saved.updatedAt,
          changeSource: saved.changeSource ?? null,
          originProvider: saved.originProvider ?? null,
          zones: normalizeZoneLevels(resolved, paceFormatOptions),
        });
      }
    } else if (sport === SportType.RUN || sport === SportType.SWIM) {
      const generated = generatePaceZonesFromProfile(profile, sport);
      if (generated?.zones.length) {
        const meta = describePaceBenchmark({
          benchmark: generated.benchmark,
          vo2max: profile.vo2max,
          tp: profile.tp,
          cs: profile.cs,
          vo2maxSource: vo2maxMetric?.source,
          tpSource: tpMetric?.source,
          csSource: csMetric?.source,
        });
        groups.push({
          sportType: sport,
          zoneType: ZoneType.PACE,
          source: meta.derivedSource,
          model:
            generated.model ??
            profile.paceZoneModel ??
            DEFAULT_ZONE_MODELS.pace,
          benchmark: generated.benchmark ?? null,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'sec_per_meter',
          paceSemantics: PACE_ZONE_SEMANTICS,
          updatedAt: null,
          changeSource: null,
          originProvider: null,
          zones: normalizeZoneLevels(generated.zones, paceFormatOptions),
        });
      }
    }
  }

  // 3. POWER (explicit sport -> generated for RUN/CYCLING)
  {
    const saved = findSaved(sport, ZoneType.POWER);
    let resolvedExplicit: ResolvedZoneGroup | null = null;
    if (saved?.benchmark && saved.zones.length > 0) {
      const resolved = resolvePowerZoneSettings(toUserZoneSetting(saved), {
        FTP: profile.ftp,
        CP: profile.cp,
      });
      if (resolved?.length) {
        const meta = describePowerBenchmark({
          benchmark: saved.benchmark,
          ftp: profile.ftp,
          cp: profile.cp,
          ftpSource: ftpMetric?.source,
          cpSource: cpMetric?.source,
        });
        resolvedExplicit = {
          sportType: sport,
          zoneType: ZoneType.POWER,
          source: 'explicit',
          model: null,
          benchmark: saved.benchmark,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'W',
          updatedAt: saved.updatedAt,
          changeSource: saved.changeSource ?? null,
          originProvider: saved.originProvider ?? null,
          zones: normalizeZoneLevels(resolved),
        };
      }
    }

    if (resolvedExplicit) {
      groups.push(resolvedExplicit);
    } else if (sport === SportType.RUN || sport === SportType.CYCLING) {
      const generated = generatePowerZonesFromProfile(
        {
          FTP: profile.ftp,
          CP: profile.cp,
          powerZoneModel: profile.powerZoneModel,
        },
        sport,
      );
      if (generated?.zones.length) {
        const meta = describePowerBenchmark({
          benchmark: generated.benchmark,
          ftp: profile.ftp,
          cp: profile.cp,
          ftpSource: ftpMetric?.source,
          cpSource: cpMetric?.source,
        });
        groups.push({
          sportType: sport,
          zoneType: ZoneType.POWER,
          source: meta.derivedSource,
          model: profile.powerZoneModel ?? DEFAULT_ZONE_MODELS.power,
          benchmark: generated.benchmark,
          benchmarkValue: meta.benchmarkValue,
          benchmarkUnit: meta.benchmarkUnit,
          benchmarkSource: meta.benchmarkSource,
          unit: 'W',
          updatedAt: null,
          changeSource: null,
          originProvider: null,
          zones: normalizeZoneLevels(generated.zones),
        });
      }
    }
  }

  return groups;
}

export type ProposedMetricZonePreviewInput = {
  metricType: UserFitnessMetricType;
  sportType: SportType;
  action: 'UPSERT' | 'DELETE';
  value?: number;
  value2?: number | null;
  effectiveDate: string;
  /** Optional athlete-local YYYY-MM-DD for today; resolved from timezone/now when omitted. */
  athleteToday?: string;
  /** Optional athlete IANA timezone; resolved from user body metrics (fallback UTC) when omitted. */
  timezone?: string | null;
  /** Optional reference instant for "now"; defaults to new Date(). */
  now?: Date;
};

export type ProjectedZoneLevelSummary = {
  level: number;
  name: string;
  displayRange: string;
  min: number | null;
  max: number | null;
  paceRangePerKm?: string;
  paceRangePerMi?: string;
};

export type ProjectedZonePreviewShadowingMetric = {
  value: number;
  source: string;
  recordedAt: string;
  sport: string;
};

export type ProjectedZoneUnchangedReason =
  | 'SHADOWED_BY_NEWER_METRIC'
  | 'SAME_EFFECTIVE_ANCHOR';

export type ProjectedZonePreview = {
  zoneType: ZoneType;
  sportType: SportType;
  source: ResolvedZoneSource;
  model: string | null;
  benchmark: ZoneBase | null;
  unit: ResolvedZoneUnit;
  willRecalculate: boolean;
  reason?:
    | 'EXPLICIT_FIXED_ZONES'
    | 'BENCHMARK_UNRELATED'
    | 'SHADOWED_BY_NEWER_METRIC'
    | 'SAME_EFFECTIVE_ANCHOR'
    | 'UNSUPPORTED_METRIC'
    | 'NO_ZONES_GENERATED';
  unchangedReason?: ProjectedZoneUnchangedReason;
  shadowedByNewerMetric?: boolean;
  shadowingMetric?: ProjectedZonePreviewShadowingMetric;
  currentZones: ProjectedZoneLevelSummary[];
  projectedZones: ProjectedZoneLevelSummary[];
};

function zoneTargetForMetric(
  metricType: UserFitnessMetricType,
  sportType: SportType,
): { zoneType: ZoneType; sport: SportType } | null {
  switch (metricType) {
    case UserFitnessMetricType.FTP:
    case UserFitnessMetricType.CP:
    case UserFitnessMetricType.P_MAX:
      return {
        zoneType: ZoneType.POWER,
        sport: sportType === SportType.UNKNOWN ? SportType.CYCLING : sportType,
      };
    case UserFitnessMetricType.LTHR:
    case UserFitnessMetricType.MAX_HR:
    case UserFitnessMetricType.RESTING_HR:
    case UserFitnessMetricType.AET_HR:
      return {
        zoneType: ZoneType.HEART_RATE,
        sport: sportType,
      };
    case UserFitnessMetricType.TP:
    case UserFitnessMetricType.CS:
    case UserFitnessMetricType.AET_PACE:
      return {
        zoneType: ZoneType.PACE,
        sport: sportType === SportType.UNKNOWN ? SportType.RUN : sportType,
      };
    case UserFitnessMetricType.VO2_MAX:
      return {
        zoneType: ZoneType.PACE,
        sport: SportType.RUN,
      };
    default:
      return null;
  }
}

function formatNumericZoneRange(
  min: number | null,
  max: number | null,
  unit: 'bpm' | 'W',
): string {
  const minText =
    min != null && Number.isFinite(min) ? String(Math.round(min)) : null;
  const maxText =
    max != null && Number.isFinite(max) ? String(Math.round(max)) : null;
  if (minText && maxText) return `${minText}–${maxText} ${unit}`;
  if (minText) return `≥ ${minText} ${unit}`;
  if (maxText) return `≤ ${maxText} ${unit}`;
  return '—';
}

function summarizeZoneGroupLevels(
  group: ResolvedZoneGroup | undefined,
): ProjectedZoneLevelSummary[] {
  if (!group) return [];
  return group.zones.map((zone) => {
    const displayRange =
      group.zoneType === ZoneType.PACE
        ? (zone.displayRange ?? '—')
        : formatNumericZoneRange(
            zone.min,
            zone.max,
            group.zoneType === ZoneType.POWER ? 'W' : 'bpm',
          );
    return {
      level: zone.order,
      name: zone.name ?? `Z${zone.order}`,
      displayRange,
      min: zone.min,
      max: zone.max,
      ...(zone.paceRangePerKm ? { paceRangePerKm: zone.paceRangePerKm } : {}),
      ...(zone.paceRangePerMi ? { paceRangePerMi: zone.paceRangePerMi } : {}),
    };
  });
}

function zonesDiffer(
  before: readonly ProjectedZoneLevelSummary[],
  after: readonly ProjectedZoneLevelSummary[],
): boolean {
  if (before.length !== after.length) return true;
  for (let i = 0; i < before.length; i++) {
    const a = before[i];
    const b = after[i];
    if (
      a.level !== b.level ||
      a.name !== b.name ||
      a.displayRange !== b.displayRange
    ) {
      return true;
    }
    const minDiff =
      a.min == null || b.min == null
        ? a.min !== b.min
        : Math.abs(a.min - b.min) > 1e-6;
    const maxDiff =
      a.max == null || b.max == null
        ? a.max !== b.max
        : Math.abs(a.max - b.max) > 1e-6;
    if (minDiff || maxDiff) return true;
  }
  return false;
}

function localYmdFor(date: Date, timezone?: string | null): string {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const d = parts.find((p) => p.type === 'day')?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fall back to UTC below.
    }
  }
  return date.toISOString().slice(0, 10);
}

function isUtcMidnight(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

function manualEffectiveDateFor(date: Date, timezone?: string | null): string {
  return isUtcMidnight(date)
    ? date.toISOString().slice(0, 10)
    : localYmdFor(date, timezone);
}

function isBenchmarkDrivenByMetric(
  benchmark: ZoneBase | null,
  metricType: UserFitnessMetricType,
): boolean {
  if (!benchmark || benchmark === ZoneBase.CUSTOM) return false;
  switch (benchmark) {
    case ZoneBase.TP:
      return metricType === UserFitnessMetricType.TP;
    case ZoneBase.CS:
      return metricType === UserFitnessMetricType.CS;
    case ZoneBase.VO2MAX:
      return metricType === UserFitnessMetricType.VO2_MAX;
    case ZoneBase.FTP:
      return metricType === UserFitnessMetricType.FTP;
    case ZoneBase.CP:
      return metricType === UserFitnessMetricType.CP;
    case ZoneBase.LTHR:
      return (
        metricType === UserFitnessMetricType.LTHR ||
        metricType === UserFitnessMetricType.MAX_HR
      );
    case ZoneBase.MHR:
      return metricType === UserFitnessMetricType.MAX_HR;
    case ZoneBase.HRR:
      return (
        metricType === UserFitnessMetricType.MAX_HR ||
        metricType === UserFitnessMetricType.RESTING_HR
      );
    default:
      return false;
  }
}

/**
 * Pure, side-effect-free zone recalculation preview for a proposed fitness metric change.
 * Loads the user's current zone inputs once, overlays the proposed UPSERT/DELETE in memory,
 * and resolves both `currentZones` and `projectedZones` via `resolveEffectiveZonesForSport`.
 */
export async function previewZonesWithProposedMetric(
  tx: Prisma.TransactionClient,
  userId: string,
  input: ProposedMetricZonePreviewInput,
  preloadedProfile?: PreloadedZoneProfile,
): Promise<ProjectedZonePreview | null> {
  const target = zoneTargetForMetric(input.metricType, input.sportType);
  if (!target) {
    return null;
  }

  const nowInstant = input.now ?? new Date();
  const effectiveEndMs = new Date(
    `${input.effectiveDate}T23:59:59.999Z`,
  ).getTime();
  const asOf = new Date(
    Number.isFinite(effectiveEndMs)
      ? Math.max(nowInstant.getTime(), effectiveEndMs)
      : nowInstant.getTime(),
  );
  const composedSport = resolveComposedProfileSport(target.sport);

  const hasBase = Boolean(preloadedProfile && 'base' in preloadedProfile);
  const needsFitnessMetrics = preloadedProfile?.fitnessMetrics === undefined;
  const needsSavedSettings = preloadedProfile?.savedSettings === undefined;
  const needsSettings =
    preloadedProfile?.unitSystem === undefined ||
    (target.sport === SportType.SWIM &&
      preloadedProfile?.swimPoolLengthUnit === undefined);
  const needsTimezone = input.timezone === undefined;

  const loaded = await readEffectiveZoneInputs({
    tx,
    userId,
    sport: target.sport,
    composedSport,
    asOf,
    needsBase: !hasBase,
    needsFitnessMetrics,
    needsSavedSettings,
    needsSettings,
    needsTimezone,
  });

  const resolvedTimezone = input.timezone ?? loaded.timezone ?? 'UTC';
  const resolvedAthleteToday =
    input.athleteToday ?? localYmdFor(nowInstant, resolvedTimezone);
  const isAthleteToday = input.effectiveDate === resolvedAthleteToday;

  let unitSystem: PaceUnitSystem = preloadedProfile?.unitSystem ?? 'METRIC';
  let swimPoolLengthUnit = preloadedProfile?.swimPoolLengthUnit;
  if (loaded.settingRows) {
    const settings = new Map<string, string>(
      loaded.settingRows.map((row) => [row.category, row.value]),
    );
    if (preloadedProfile?.unitSystem === undefined) {
      unitSystem =
        settings.get('UNIT_SYSTEM')?.trim().toUpperCase() === 'IMPERIAL'
          ? 'IMPERIAL'
          : 'METRIC';
    }
    if (
      target.sport === SportType.SWIM &&
      preloadedProfile?.swimPoolLengthUnit === undefined
    ) {
      const pool = resolveUserDefaultSwimPool({
        unitSystem: settings.get('UNIT_SYSTEM'),
        swimPoolLength: settings.get('SWIM_POOL_LENGTH'),
        swimPoolLengthUnit: settings.get('SWIM_POOL_LENGTH_UNIT'),
      });
      swimPoolLengthUnit = pool.poolLengthUnit;
    }
  }

  const baseProfile: PreloadedZoneProfile = {
    base: hasBase ? preloadedProfile?.base : (loaded.base ?? null),
    fitnessMetrics:
      preloadedProfile?.fitnessMetrics ?? loaded.fitnessMetrics ?? [],
    savedSettings:
      preloadedProfile?.savedSettings ?? loaded.savedSettings ?? [],
    unitSystem,
    swimPoolLengthUnit,
  };

  const currentGroups = await resolveEffectiveZonesForSport(
    tx,
    userId,
    target.sport,
    asOf,
    baseProfile,
  );
  const currentGroup = currentGroups.find(
    (g) => g.zoneType === target.zoneType,
  );

  const metricSport =
    input.metricType === UserFitnessMetricType.VO2_MAX
      ? SportType.UNKNOWN
      : input.sportType;
  const latestMatchingAutoMs = (baseProfile.fitnessMetrics ?? []).reduce(
    (latest, row) => {
      if (
        row.source === MetricSource.AUTO &&
        row.type === input.metricType &&
        row.sport === metricSport
      ) {
        return Math.max(latest, row.recordedAt.getTime());
      }
      return latest;
    },
    0,
  );
  const recordedAt = isAthleteToday
    ? new Date(Math.max(asOf.getTime(), latestMatchingAutoMs))
    : new Date(`${input.effectiveDate}T00:00:00.000Z`);

  const projectedFitnessMetrics: EffectiveFitnessMetricCandidate[] = [
    ...(baseProfile.fitnessMetrics ?? []).filter((row) => {
      if (
        row.source === MetricSource.MANUAL &&
        row.type === input.metricType &&
        row.sport === metricSport &&
        manualEffectiveDateFor(row.recordedAt, resolvedTimezone) ===
          input.effectiveDate
      ) {
        return false;
      }
      return true;
    }),
  ];

  let proposedRow: EffectiveFitnessMetricCandidate | null = null;
  if (input.action === 'UPSERT' && typeof input.value === 'number') {
    proposedRow = {
      sport: metricSport,
      type: input.metricType,
      source: MetricSource.MANUAL,
      value: input.value,
      // Explicitly clear legacy value2 on TP unless provided so
      // thresholdPaceToMetersPerSecond uses the proposed m/s value.
      value2:
        input.value2 !== undefined && Number.isFinite(input.value2)
          ? input.value2
          : null,
      recordedAt,
      createdAt: new Date(
        Math.max(asOf.getTime(), recordedAt.getTime()) + 1000,
      ),
    };
    projectedFitnessMetrics.push(proposedRow);
  }

  const effectiveProjectedAsOf = new Date(
    Math.max(asOf.getTime(), recordedAt.getTime()),
  );
  const projectedGroups = await resolveEffectiveZonesForSport(
    tx,
    userId,
    target.sport,
    effectiveProjectedAsOf,
    {
      ...baseProfile,
      fitnessMetrics: projectedFitnessMetrics,
    },
  );
  const projectedGroup = projectedGroups.find(
    (g) => g.zoneType === target.zoneType,
  );

  const adoptedProjectedMetrics = filterAdoptedZoneMetrics(
    projectedFitnessMetrics,
    composedSport,
  );
  const selectedEffectiveAfter =
    proposedRow !== null
      ? selectEffectiveFitnessMetric(
          adoptedProjectedMetrics,
          input.metricType,
          composedSport ?? metricSport,
        )
      : undefined;
  const isShadowedByNewerMetric = Boolean(
    proposedRow &&
    input.effectiveDate < resolvedAthleteToday &&
    selectedEffectiveAfter &&
    selectedEffectiveAfter !== proposedRow,
  );
  const shadowingMetric: ProjectedZonePreviewShadowingMetric | undefined =
    isShadowedByNewerMetric && selectedEffectiveAfter
      ? {
          value: Number(selectedEffectiveAfter.value),
          source: selectedEffectiveAfter.source,
          recordedAt: selectedEffectiveAfter.recordedAt.toISOString(),
          sport: selectedEffectiveAfter.sport,
        }
      : undefined;

  const currentZones = summarizeZoneGroupLevels(currentGroup);
  const projectedZones = summarizeZoneGroupLevels(projectedGroup);

  const activeGroup = projectedGroup ?? currentGroup;
  if (!activeGroup) {
    return {
      zoneType: target.zoneType,
      sportType: target.sport,
      source: 'default',
      model: null,
      benchmark: null,
      unit:
        target.zoneType === ZoneType.POWER
          ? 'W'
          : target.zoneType === ZoneType.HEART_RATE
            ? 'bpm'
            : 'sec_per_meter',
      willRecalculate: false,
      reason: 'NO_ZONES_GENERATED',
      currentZones,
      projectedZones,
    };
  }

  const isExplicitFixed =
    activeGroup.source === 'explicit' &&
    (activeGroup.benchmark === ZoneBase.CUSTOM ||
      activeGroup.benchmark == null);
  if (isExplicitFixed) {
    return {
      zoneType: activeGroup.zoneType,
      sportType: activeGroup.sportType,
      source: activeGroup.source,
      model: activeGroup.model,
      benchmark: activeGroup.benchmark,
      unit: activeGroup.unit,
      willRecalculate: false,
      reason: 'EXPLICIT_FIXED_ZONES',
      currentZones,
      projectedZones,
    };
  }

  const changed = zonesDiffer(currentZones, projectedZones);
  const drivenByMetric = isBenchmarkDrivenByMetric(
    activeGroup.benchmark,
    input.metricType,
  );
  const willRecalculate = changed;
  const reportShadowed =
    !willRecalculate && drivenByMetric && isShadowedByNewerMetric;
  const unchangedReason: ProjectedZoneUnchangedReason | undefined =
    !willRecalculate && drivenByMetric
      ? reportShadowed
        ? 'SHADOWED_BY_NEWER_METRIC'
        : 'SAME_EFFECTIVE_ANCHOR'
      : undefined;
  const reason = !willRecalculate
    ? drivenByMetric
      ? unchangedReason
      : ('BENCHMARK_UNRELATED' as const)
    : undefined;

  return {
    zoneType: activeGroup.zoneType,
    sportType: activeGroup.sportType,
    source: activeGroup.source,
    model: activeGroup.model,
    benchmark: activeGroup.benchmark,
    unit: activeGroup.unit,
    willRecalculate,
    ...(reason ? { reason } : {}),
    ...(unchangedReason ? { unchangedReason } : {}),
    ...(reportShadowed ? { shadowedByNewerMetric: true, shadowingMetric } : {}),
    currentZones,
    projectedZones,
  };
}
