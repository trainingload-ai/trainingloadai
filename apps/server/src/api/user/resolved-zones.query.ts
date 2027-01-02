import {
  HeartRateZoneModel,
  MetricSource,
  PaceZoneModel,
  PowerZoneModel,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
  type Prisma,
} from '@prisma/client';
import { resolveLthrForCalculation } from '@shared/lthr';
import { resolveUserDefaultSwimPool } from '@shared/swim-pool';
import {
  METERS_PER_100YD,
  PACE_ZONE_SEMANTICS,
  formatPaceFromSpeedMps,
  formatPaceZoneBoundary,
  parseStrictPaceText,
  type FormattedPaceZoneFields,
  type PaceUnitSystem,
} from '@/api/ai/core/pace-zone-formatting';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import { generateHeartRateZonesFromProfile } from '@/heart-rate/heart-rate.utils';
import {
  generateDefaultPowerZonePercentagesByModel,
  generatePowerZonesFromProfile,
} from '@/power/util';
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
import {
  AUTO_MAX_HR_CEILING,
  validateFitnessMetricCandidate,
} from './fitness-metric-validator';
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
  | 'CUSTOM'
  | 'WHAT_IF_OVERRIDE';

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
  percentRange?: string;
  formulaNote?: string;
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

export type ProjectedZoneAffectedSport = {
  sportType: SportType;
  source: ResolvedZoneSource;
  model: string | null;
  benchmark: ZoneBase | null;
  willRecalculate: boolean;
  reason?:
    | 'EXPLICIT_FIXED_ZONES'
    | 'BENCHMARK_UNRELATED'
    | 'SHADOWED_BY_NEWER_METRIC'
    | 'SAME_EFFECTIVE_ANCHOR'
    | 'NO_ZONES_GENERATED';
  currentZones: ProjectedZoneLevelSummary[];
  projectedZones: ProjectedZoneLevelSummary[];
};

export type ProjectedZonePreview = {
  zoneType: ZoneType;
  sportType: SportType;
  source: ResolvedZoneSource;
  model: string | null;
  benchmark: ZoneBase | null;
  benchmarkValue?: number | null;
  benchmarkUnit?: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource?: ResolvedZoneBenchmarkSource | null;
  benchmarkDisplay?: string | null;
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
  affectedSports?: ProjectedZoneAffectedSport[];
  hasProtectedCustomSportZones?: boolean;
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

function formatBenchmarkDisplay(
  group: Pick<
    ResolvedZoneGroup,
    'sportType' | 'benchmarkValue' | 'benchmarkUnit'
  >,
  unitSystem: PaceUnitSystem,
  swimPoolLengthUnit?: 'METER' | 'YARD',
): string | null {
  if (
    typeof group.benchmarkValue !== 'number' ||
    !Number.isFinite(group.benchmarkValue) ||
    group.benchmarkValue <= 0
  ) {
    return null;
  }
  switch (group.benchmarkUnit) {
    case 'W':
      return `${Math.round(group.benchmarkValue)} W`;
    case 'bpm':
      return `${Math.round(group.benchmarkValue)} bpm`;
    case 'ml/kg/min':
      return `${Number(group.benchmarkValue.toFixed(1))} ml/kg/min`;
    case 'm/s':
      return (
        formatPaceFromSpeedMps(
          group.benchmarkValue,
          group.sportType,
          unitSystem,
          swimPoolLengthUnit,
        ) ?? `${group.benchmarkValue.toFixed(2)} m/s`
      );
    default:
      return null;
  }
}

export function describeZoneLevelFormula(
  group: Pick<
    ResolvedZoneGroup,
    'zoneType' | 'sportType' | 'model' | 'benchmark'
  >,
  order: number,
): { percentRange?: string; formulaNote?: string } {
  if (!group.model || group.benchmark === ZoneBase.CUSTOM) {
    return {};
  }

  if (group.zoneType === ZoneType.POWER) {
    const model = Object.values(PowerZoneModel).includes(
      group.model as PowerZoneModel,
    )
      ? (group.model as PowerZoneModel)
      : PowerZoneModel.FRIEL;
    const rows = generateDefaultPowerZonePercentagesByModel(model);
    const entry = rows.find((row) => row.order === order);
    if (!entry) return {};
    const anchorLabel = group.benchmark === ZoneBase.CP ? 'CP' : 'FTP';
    const percentRange =
      entry.max != null ? `${entry.min}%–${entry.max}%` : `≥ ${entry.min}%`;
    return {
      percentRange,
      formulaNote: `${percentRange} ${anchorLabel}`,
    };
  }

  if (group.zoneType === ZoneType.PACE) {
    const pctMap: Record<
      string,
      Array<{ order: number; min: number; max: number }>
    > = {
      DANIELS: [
        { order: 1, min: 59, max: 74 },
        { order: 2, min: 75, max: 84 },
        { order: 3, min: 88, max: 92 },
        { order: 4, min: 95, max: 100 },
        { order: 5, min: 105, max: 110 },
      ],
      FRIEL: [
        { order: 1, min: 61, max: 64 },
        { order: 2, min: 65, max: 69 },
        { order: 3, min: 70, max: 74 },
        { order: 4, min: 75, max: 80 },
        { order: 5, min: 81, max: 120 },
      ],
      CS: [
        { order: 1, min: 60, max: 80 },
        { order: 2, min: 80, max: 87 },
        { order: 3, min: 87, max: 95 },
        { order: 4, min: 95, max: 105 },
        { order: 5, min: 105, max: 120 },
      ],
    };
    const rows = pctMap[group.model];
    const entry = rows?.find((row) => row.order === order);
    if (!entry) return {};
    const anchorLabel =
      group.benchmark === ZoneBase.VO2MAX
        ? 'vVO2max'
        : group.benchmark === ZoneBase.CS
          ? 'CS'
          : 'TP';
    const percentRange = `${entry.min}%–${entry.max}%`;
    return {
      percentRange,
      formulaNote: `${percentRange} ${anchorLabel}`,
    };
  }

  if (group.zoneType === ZoneType.HEART_RATE) {
    if (group.model === HeartRateZoneModel.MHR) {
      const mhrRows = [
        { order: 1, range: '50%–60%' },
        { order: 2, range: '60%–70%' },
        { order: 3, range: '70%–80%' },
        { order: 4, range: '80%–90%' },
        { order: 5, range: '90%–100%' },
      ];
      const entry = mhrRows.find((row) => row.order === order);
      if (!entry) return {};
      return {
        percentRange: entry.range,
        formulaNote: `${entry.range} MHR`,
      };
    }
    if (group.model === HeartRateZoneModel.KARVONEN) {
      const hrrRows = [
        { order: 1, range: '50%–60%' },
        { order: 2, range: '60%–70%' },
        { order: 3, range: '70%–80%' },
        { order: 4, range: '80%–90%' },
        { order: 5, range: '90%–100%' },
      ];
      const entry = hrrRows.find((row) => row.order === order);
      if (!entry) return {};
      return {
        percentRange: entry.range,
        formulaNote: `${entry.range} HRR + RHR`,
      };
    }
    if (group.model === HeartRateZoneModel.FRIEL) {
      const frielRows =
        group.sportType === SportType.RUN
          ? [
              { order: 1, range: '0%–85%' },
              { order: 2, range: '85%–89%' },
              { order: 3, range: '90%–94%' },
              { order: 4, range: '95%–99%' },
              { order: 5, range: '100%–102%' },
              { order: 6, range: '103%–106%' },
              { order: 7, range: '≥ 107%' },
            ]
          : [
              { order: 1, range: '0%–81%' },
              { order: 2, range: '82%–89%' },
              { order: 3, range: '90%–93%' },
              { order: 4, range: '94%–99%' },
              { order: 5, range: '100%–102%' },
              { order: 6, range: '103%–106%' },
              { order: 7, range: '≥ 107%' },
            ];
      const entry = frielRows.find((row) => row.order === order);
      if (!entry) return {};
      return {
        percentRange: entry.range,
        formulaNote: `${entry.range} LTHR`,
      };
    }
  }

  return {};
}

export function summarizeZoneGroupLevels(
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
    const formula = describeZoneLevelFormula(group, zone.order);
    return {
      level: zone.order,
      name: zone.name ?? `Z${zone.order}`,
      displayRange,
      min: zone.min,
      max: zone.max,
      ...(zone.paceRangePerKm ? { paceRangePerKm: zone.paceRangePerKm } : {}),
      ...(zone.paceRangePerMi ? { paceRangePerMi: zone.paceRangePerMi } : {}),
      ...(formula.percentRange ? { percentRange: formula.percentRange } : {}),
      ...(formula.formulaNote ? { formulaNote: formula.formulaNote } : {}),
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

  const isAccountWideHrPreview =
    target.zoneType === ZoneType.HEART_RATE &&
    input.sportType === SportType.UNKNOWN;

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
    includeAllSportHrSettings: isAccountWideHrPreview,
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

  // D-P1-14: When an account-wide (UNKNOWN) HR metric is proposed, also inspect
  // RUN / CYCLING / SWIM for explicit/CUSTOM HR zone settings that would otherwise
  // be hidden behind the UNKNOWN target lookup.
  let affectedSports: ProjectedZoneAffectedSport[] | undefined;
  let hasProtectedCustomSportZones = false;
  if (isAccountWideHrPreview) {
    const specificHrSports = Array.from(
      new Set(
        (baseProfile.savedSettings ?? [])
          .filter(
            (row) =>
              row.zoneType === ZoneType.HEART_RATE &&
              row.sportType !== SportType.UNKNOWN,
          )
          .map((row) => row.sportType),
      ),
    );
    if (specificHrSports.length > 0) {
      const sportReports: ProjectedZoneAffectedSport[] = [];
      for (const specificSport of specificHrSports) {
        const [beforeSportGroups, afterSportGroups] = await Promise.all([
          resolveEffectiveZonesForSport(
            tx,
            userId,
            specificSport,
            asOf,
            baseProfile,
          ),
          resolveEffectiveZonesForSport(
            tx,
            userId,
            specificSport,
            effectiveProjectedAsOf,
            {
              ...baseProfile,
              fitnessMetrics: projectedFitnessMetrics,
            },
          ),
        ]);
        const beforeHr = beforeSportGroups.find(
          (g) => g.zoneType === ZoneType.HEART_RATE,
        );
        const afterHr = afterSportGroups.find(
          (g) => g.zoneType === ZoneType.HEART_RATE,
        );
        const sportCurrentZones = summarizeZoneGroupLevels(beforeHr);
        const sportProjectedZones = summarizeZoneGroupLevels(afterHr);
        const sportActive = afterHr ?? beforeHr;
        if (!sportActive) {
          sportReports.push({
            sportType: specificSport,
            source: 'default',
            model: null,
            benchmark: null,
            willRecalculate: false,
            reason: 'NO_ZONES_GENERATED',
            currentZones: sportCurrentZones,
            projectedZones: sportProjectedZones,
          });
          continue;
        }
        const sportExplicitFixed =
          sportActive.source === 'explicit' &&
          (sportActive.benchmark === ZoneBase.CUSTOM ||
            sportActive.benchmark == null);
        if (sportExplicitFixed) {
          hasProtectedCustomSportZones = true;
          sportReports.push({
            sportType: specificSport,
            source: sportActive.source,
            model: sportActive.model,
            benchmark: sportActive.benchmark,
            willRecalculate: false,
            reason: 'EXPLICIT_FIXED_ZONES',
            currentZones: sportCurrentZones,
            projectedZones: sportProjectedZones,
          });
          continue;
        }
        const sportChanged = zonesDiffer(
          sportCurrentZones,
          sportProjectedZones,
        );
        const sportDriven = isBenchmarkDrivenByMetric(
          sportActive.benchmark,
          input.metricType,
        );
        const sportReason = !sportChanged
          ? sportDriven
            ? isShadowedByNewerMetric
              ? ('SHADOWED_BY_NEWER_METRIC' as const)
              : ('SAME_EFFECTIVE_ANCHOR' as const)
            : ('BENCHMARK_UNRELATED' as const)
          : undefined;
        sportReports.push({
          sportType: specificSport,
          source: sportActive.source,
          model: sportActive.model,
          benchmark: sportActive.benchmark,
          willRecalculate: sportChanged,
          ...(sportReason ? { reason: sportReason } : {}),
          currentZones: sportCurrentZones,
          projectedZones: sportProjectedZones,
        });
      }
      affectedSports = sportReports;
    }
  }

  const activeGroup = projectedGroup ?? currentGroup;
  if (!activeGroup) {
    return {
      zoneType: target.zoneType,
      sportType: target.sport,
      source: 'default',
      model: null,
      benchmark: null,
      benchmarkValue: null,
      benchmarkUnit: null,
      benchmarkSource: null,
      benchmarkDisplay: null,
      unit:
        target.zoneType === ZoneType.POWER
          ? 'W'
          : target.zoneType === ZoneType.HEART_RATE
            ? 'bpm'
            : 'sec_per_meter',
      willRecalculate: false,
      reason: 'NO_ZONES_GENERATED',
      ...(affectedSports ? { affectedSports } : {}),
      ...(hasProtectedCustomSportZones
        ? { hasProtectedCustomSportZones: true }
        : {}),
      currentZones,
      projectedZones,
    };
  }

  const benchmarkMeta = {
    benchmarkValue: activeGroup.benchmarkValue,
    benchmarkUnit: activeGroup.benchmarkUnit,
    benchmarkSource: activeGroup.benchmarkSource,
    benchmarkDisplay: formatBenchmarkDisplay(
      activeGroup,
      unitSystem,
      swimPoolLengthUnit,
    ),
  };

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
      ...benchmarkMeta,
      unit: activeGroup.unit,
      willRecalculate: false,
      reason: 'EXPLICIT_FIXED_ZONES',
      ...(affectedSports ? { affectedSports } : {}),
      ...(hasProtectedCustomSportZones
        ? { hasProtectedCustomSportZones: true }
        : {}),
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
    ...benchmarkMeta,
    unit: activeGroup.unit,
    willRecalculate,
    ...(reason ? { reason } : {}),
    ...(unchangedReason ? { unchangedReason } : {}),
    ...(reportShadowed ? { shadowedByNewerMetric: true, shadowingMetric } : {}),
    ...(affectedSports ? { affectedSports } : {}),
    ...(hasProtectedCustomSportZones
      ? { hasProtectedCustomSportZones: true }
      : {}),
    currentZones,
    projectedZones,
  };
}

export type ZoneOverrideModel =
  | 'FRIEL'
  | 'DANIELS'
  | 'CS'
  | 'VANCE'
  | 'STRYD'
  | 'MHR'
  | 'KARVONEN';

export type ZoneOverrideInput = {
  ftpWatts?: number;
  cpWatts?: number;
  thresholdPaceSecPerKm?: number;
  thresholdPaceSecPer100m?: number;
  thresholdPaceSecPer100yd?: number;
  thresholdSpeedMps?: number;
  paceText?: string;
  maxHrBpm?: number;
  restingHrBpm?: number;
  lthrBpm?: number;
  vo2maxMlKgMin?: number;
  model?: ZoneOverrideModel;
};

export type ValidatedZoneOverride = {
  ftpWatts?: number;
  cpWatts?: number;
  thresholdSpeedMps?: number;
  paceTargetMetric?: 'TP' | 'CS';
  maxHrBpm?: number;
  restingHrBpm?: number;
  lthrBpm?: number;
  vo2maxMlKgMin?: number;
  model?: ZoneOverrideModel;
  affectedZoneTypes: ZoneType[];
};

const ALLOWED_ZONE_OVERRIDE_KEYS = new Set([
  'ftpWatts',
  'cpWatts',
  'thresholdPaceSecPerKm',
  'thresholdPaceSecPer100m',
  'thresholdPaceSecPer100yd',
  'thresholdSpeedMps',
  'paceText',
  'maxHrBpm',
  'restingHrBpm',
  'lthrBpm',
  'vo2maxMlKgMin',
  'model',
]);

const ALLOWED_ZONE_OVERRIDE_MODELS = new Set<string>([
  'FRIEL',
  'DANIELS',
  'CS',
  'VANCE',
  'STRYD',
  'MHR',
  'KARVONEN',
]);

/**
 * Deterministic validator for read-only `profile.zone_ranges(override)` inputs.
 * Enforces explicit unit-suffixed fields (rejecting ambiguous unitless `thresholdPace`),
 * mutual exclusion between pace/speed fields, sport-type compatibility, and physiological bounds.
 */
export function validateZoneOverrideInput(
  sport: SportType,
  rawOverride: unknown,
):
  | { ok: true; override: ValidatedZoneOverride }
  | { ok: false; code: 'INVALID_INPUT'; error: string } {
  if (
    !rawOverride ||
    typeof rawOverride !== 'object' ||
    Array.isArray(rawOverride)
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'override must be a non-empty object with unit-suffixed fields',
    };
  }
  const obj = rawOverride as Record<string, unknown>;
  if ('thresholdPace' in obj) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error:
        'Ambiguous unitless field "thresholdPace" is not allowed. Use an explicit unit-suffixed field: thresholdPaceSecPerKm, thresholdPaceSecPer100m, thresholdPaceSecPer100yd, thresholdSpeedMps, or paceText.',
    };
  }
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_ZONE_OVERRIDE_KEYS.has(key)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `Unsupported override field "${key}". Allowed fields: ${[...ALLOWED_ZONE_OVERRIDE_KEYS].join(', ')}`,
      };
    }
  }

  const definedKeys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (definedKeys.length === 0) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'override must specify at least one metric or model field',
    };
  }

  const checkPosFinite = (
    field: string,
    val: unknown,
  ): { ok: true; value: number } | { ok: false; error: string } => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      return {
        ok: false,
        error: `override.${field} must be a positive finite number`,
      };
    }
    return { ok: true, value: val };
  };

  let model: ZoneOverrideModel | undefined;
  if (obj.model !== undefined) {
    const rawModel = String(obj.model ?? '')
      .trim()
      .toUpperCase();
    if (!ALLOWED_ZONE_OVERRIDE_MODELS.has(rawModel)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `override.model must be one of: ${[...ALLOWED_ZONE_OVERRIDE_MODELS].join(', ')}`,
      };
    }
    model = rawModel as ZoneOverrideModel;
  }

  // Mutual exclusion across pace/speed fields and power fields
  const paceFieldsPresent = [
    'thresholdPaceSecPerKm',
    'thresholdPaceSecPer100m',
    'thresholdPaceSecPer100yd',
    'thresholdSpeedMps',
    'paceText',
  ].filter((k) => obj[k] !== undefined);
  if (paceFieldsPresent.length > 1) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: `Provide at most one pace/speed override field (got mutually exclusive fields: ${paceFieldsPresent.join(', ')})`,
    };
  }
  if (obj.vo2maxMlKgMin !== undefined && paceFieldsPresent.length > 0) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: `override.vo2maxMlKgMin is mutually exclusive with pace/speed fields (${paceFieldsPresent.join(', ')})`,
    };
  }
  if (obj.ftpWatts !== undefined && obj.cpWatts !== undefined) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Provide either ftpWatts or cpWatts, not both',
    };
  }

  // Sport-type compatibility checks
  if (sport === SportType.SWIM) {
    if (obj.ftpWatts !== undefined || obj.cpWatts !== undefined) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'Power overrides (ftpWatts/cpWatts) are not supported for SWIM',
      };
    }
    if (model === 'VANCE' || model === 'STRYD') {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `Power zone model "${model}" is not supported for SWIM`,
      };
    }
    if (obj.thresholdPaceSecPerKm !== undefined) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error:
          'thresholdPaceSecPerKm is for RUN; for SWIM use thresholdPaceSecPer100m, thresholdPaceSecPer100yd, thresholdSpeedMps, or paceText ("1:40/100m")',
      };
    }
    if (obj.vo2maxMlKgMin !== undefined) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'vo2maxMlKgMin pace zone override is only supported for RUN',
      };
    }
  } else if (sport === SportType.CYCLING) {
    if (paceFieldsPresent.length > 0 || obj.vo2maxMlKgMin !== undefined) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error:
          'Pace/VO2max overrides are not supported for CYCLING; use ftpWatts, cpWatts, maxHrBpm, restingHrBpm, or lthrBpm',
      };
    }
    if (model === 'DANIELS' || model === 'CS') {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `Pace zone model "${model}" is not supported for CYCLING`,
      };
    }
  } else if (sport === SportType.RUN) {
    if (
      obj.thresholdPaceSecPer100m !== undefined ||
      obj.thresholdPaceSecPer100yd !== undefined
    ) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error:
          'thresholdPaceSecPer100m/thresholdPaceSecPer100yd are for SWIM; for RUN use thresholdPaceSecPerKm, thresholdSpeedMps, or paceText ("4:40/km")',
      };
    }
  }

  const result: ValidatedZoneOverride = {
    ...(model ? { model } : {}),
    affectedZoneTypes: [],
  };
  const affected = new Set<ZoneType>();

  const validateNumericMetric = (
    field: string,
    metricType: UserFitnessMetricType,
    metricSport: SportType,
  ):
    | { ok: true; value: number }
    | { ok: false; code: 'INVALID_INPUT'; error: string } => {
    const parsed = checkPosFinite(field, obj[field]);
    if (parsed.ok === false) {
      return { ok: false, code: 'INVALID_INPUT', error: parsed.error };
    }
    const v = validateFitnessMetricCandidate({
      type: metricType,
      value: parsed.value,
      sport: metricSport,
      source: MetricSource.MANUAL,
    });
    if (v.valid === false) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `override.${field}=${parsed.value} is outside valid bounds (${v.reason})`,
      };
    }
    return { ok: true, value: parsed.value };
  };

  if (obj.ftpWatts !== undefined) {
    const v = validateNumericMetric(
      'ftpWatts',
      UserFitnessMetricType.FTP,
      sport,
    );
    if (v.ok === false) return v;
    result.ftpWatts = v.value;
    affected.add(ZoneType.POWER);
  }
  if (obj.cpWatts !== undefined) {
    const v = validateNumericMetric('cpWatts', UserFitnessMetricType.CP, sport);
    if (v.ok === false) return v;
    result.cpWatts = v.value;
    affected.add(ZoneType.POWER);
  }
  if (obj.maxHrBpm !== undefined) {
    const v = validateNumericMetric(
      'maxHrBpm',
      UserFitnessMetricType.MAX_HR,
      sport,
    );
    if (v.ok === false) return v;
    result.maxHrBpm = v.value;
    affected.add(ZoneType.HEART_RATE);
  }
  if (obj.restingHrBpm !== undefined) {
    const v = validateNumericMetric(
      'restingHrBpm',
      UserFitnessMetricType.RESTING_HR,
      sport,
    );
    if (v.ok === false) return v;
    result.restingHrBpm = v.value;
    affected.add(ZoneType.HEART_RATE);
  }
  if (obj.lthrBpm !== undefined) {
    const v = validateNumericMetric(
      'lthrBpm',
      UserFitnessMetricType.LTHR,
      sport,
    );
    if (v.ok === false) return v;
    result.lthrBpm = v.value;
    affected.add(ZoneType.HEART_RATE);
  }
  if (
    result.maxHrBpm != null &&
    result.restingHrBpm != null &&
    result.restingHrBpm >= result.maxHrBpm
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'override.restingHrBpm must be less than override.maxHrBpm',
    };
  }
  if (
    result.maxHrBpm != null &&
    result.lthrBpm != null &&
    result.lthrBpm > result.maxHrBpm
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'override.lthrBpm cannot exceed override.maxHrBpm',
    };
  }

  if (obj.vo2maxMlKgMin !== undefined) {
    const v = validateNumericMetric(
      'vo2maxMlKgMin',
      UserFitnessMetricType.VO2_MAX,
      SportType.UNKNOWN,
    );
    if (v.ok === false) return v;
    result.vo2maxMlKgMin = v.value;
    affected.add(ZoneType.PACE);
  }

  let speedMps: number | undefined;
  if (obj.thresholdPaceSecPerKm !== undefined) {
    const parsed = checkPosFinite(
      'thresholdPaceSecPerKm',
      obj.thresholdPaceSecPerKm,
    );
    if (parsed.ok === false) {
      return { ok: false, code: 'INVALID_INPUT', error: parsed.error };
    }
    speedMps = Number((1000 / parsed.value).toFixed(6));
  } else if (obj.thresholdPaceSecPer100m !== undefined) {
    const parsed = checkPosFinite(
      'thresholdPaceSecPer100m',
      obj.thresholdPaceSecPer100m,
    );
    if (parsed.ok === false) {
      return { ok: false, code: 'INVALID_INPUT', error: parsed.error };
    }
    speedMps = Number((100 / parsed.value).toFixed(6));
  } else if (obj.thresholdPaceSecPer100yd !== undefined) {
    const parsed = checkPosFinite(
      'thresholdPaceSecPer100yd',
      obj.thresholdPaceSecPer100yd,
    );
    if (parsed.ok === false) {
      return { ok: false, code: 'INVALID_INPUT', error: parsed.error };
    }
    speedMps = Number((METERS_PER_100YD / parsed.value).toFixed(6));
  } else if (obj.thresholdSpeedMps !== undefined) {
    const parsed = checkPosFinite('thresholdSpeedMps', obj.thresholdSpeedMps);
    if (parsed.ok === false) {
      return { ok: false, code: 'INVALID_INPUT', error: parsed.error };
    }
    speedMps = Number(parsed.value.toFixed(6));
  } else if (obj.paceText !== undefined) {
    const parsed = parseStrictPaceText(obj.paceText);
    if (!parsed) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error:
          'override.paceText must be formatted like "4:40/km", "7:30/mi", "1:40/100m", or "1:35/100yd" with valid seconds 00-59',
      };
    }
    if (
      sport === SportType.RUN &&
      (parsed.unit === '100m' || parsed.unit === '100yd')
    ) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `override.paceText unit "/${parsed.unit}" is for SWIM, not RUN`,
      };
    }
    if (
      sport === SportType.SWIM &&
      (parsed.unit === 'km' || parsed.unit === 'mi')
    ) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `override.paceText unit "/${parsed.unit}" is for RUN, not SWIM`,
      };
    }
    speedMps = parsed.speedMps;
  }

  if (speedMps !== undefined) {
    const paceMetricType =
      model === 'CS' || (sport === SportType.SWIM && model !== 'FRIEL')
        ? UserFitnessMetricType.CS
        : UserFitnessMetricType.TP;
    const v = validateFitnessMetricCandidate({
      type: paceMetricType,
      value: speedMps,
      sport,
      source: MetricSource.MANUAL,
    });
    if (v.valid === false) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `Derived threshold speed ${speedMps} m/s is outside valid bounds for ${sport} (${v.reason})`,
      };
    }
    result.thresholdSpeedMps = speedMps;
    result.paceTargetMetric = paceMetricType;
    affected.add(ZoneType.PACE);
  }

  if (model) {
    if (model === 'VANCE' || model === 'STRYD') {
      affected.add(ZoneType.POWER);
    } else if (model === 'DANIELS' || model === 'CS') {
      affected.add(ZoneType.PACE);
    } else if (model === 'MHR' || model === 'KARVONEN') {
      affected.add(ZoneType.HEART_RATE);
    } else if (affected.size === 0) {
      // Polymorphic FRIEL expands only when no explicit metric override scoped it.
      affected.add(ZoneType.POWER);
      affected.add(ZoneType.PACE);
      affected.add(ZoneType.HEART_RATE);
    }
  }

  result.affectedZoneTypes = [...affected];
  return { ok: true, override: result };
}

export type ResolvedZoneAnchorEnvelopeItem = {
  zoneType: ZoneType;
  sportType: SportType;
  source: ResolvedZoneSource;
  model: string | null;
  benchmark: ZoneBase | null;
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkSource: ResolvedZoneBenchmarkSource | null;
  benchmarkDisplay: string | null;
  unit: ResolvedZoneUnit;
  paceSemantics?: typeof PACE_ZONE_SEMANTICS;
  levels: ProjectedZoneLevelSummary[];
};

export type HypotheticalZonePreview = {
  zoneType: ZoneType;
  sportType: SportType;
  model: string | null;
  benchmark: ZoneBase | null;
  benchmarkValue: number | null;
  benchmarkUnit: ResolvedZoneBenchmarkUnit | null;
  benchmarkDisplay: string | null;
  reason: 'EXPLICIT_FIXED_ZONES';
  note: string;
  levels: ProjectedZoneLevelSummary[];
};

export type ResolvedZonesAnchorEnvelope = {
  sportType: SportType;
  unitSystem: PaceUnitSystem;
  swimPoolLengthUnit?: 'METER' | 'YARD';
  mode: 'LIVE' | 'WHAT_IF_OVERRIDE';
  groups: ResolvedZoneGroup[];
  pace: ResolvedZoneAnchorEnvelopeItem | null;
  heartRate: ResolvedZoneAnchorEnvelopeItem | null;
  power: ResolvedZoneAnchorEnvelopeItem | null;
  hypotheticalPreviews?: HypotheticalZonePreview[];
};

function isZoneGroupBenchmarkOverridden(
  group: ResolvedZoneGroup,
  override: ValidatedZoneOverride | undefined,
  resolvedPaceMetric?: UserFitnessMetricType,
): boolean {
  if (
    !override ||
    group.benchmark === ZoneBase.CUSTOM ||
    group.benchmark == null
  ) {
    return false;
  }
  switch (group.benchmark) {
    case ZoneBase.FTP:
      return override.ftpWatts != null;
    case ZoneBase.CP:
      return override.cpWatts != null;
    case ZoneBase.MHR:
      return override.maxHrBpm != null;
    case ZoneBase.HRR:
      return override.maxHrBpm != null || override.restingHrBpm != null;
    case ZoneBase.LTHR:
      return (
        override.lthrBpm != null ||
        (group.benchmarkSource === 'ESTIMATED_MAX_HR' &&
          override.maxHrBpm != null)
      );
    case ZoneBase.VO2MAX:
      return override.vo2maxMlKgMin != null;
    case ZoneBase.TP:
      return (
        override.thresholdSpeedMps != null &&
        (resolvedPaceMetric ?? override.paceTargetMetric) ===
          UserFitnessMetricType.TP
      );
    case ZoneBase.CS:
      return (
        override.thresholdSpeedMps != null &&
        (resolvedPaceMetric ?? override.paceTargetMetric) ===
          UserFitnessMetricType.CS
      );
    default:
      return false;
  }
}

function toAnchorEnvelopeItem(
  group: ResolvedZoneGroup | undefined,
  unitSystem: PaceUnitSystem,
  swimPoolLengthUnit?: 'METER' | 'YARD',
  override?: ValidatedZoneOverride,
  resolvedPaceMetric?: UserFitnessMetricType,
): ResolvedZoneAnchorEnvelopeItem | null {
  if (!group) return null;
  const isOverriddenGroup = isZoneGroupBenchmarkOverridden(
    group,
    override,
    resolvedPaceMetric,
  );
  return {
    zoneType: group.zoneType,
    sportType: group.sportType,
    source: group.source,
    model: group.model,
    benchmark: group.benchmark,
    benchmarkValue: group.benchmarkValue,
    benchmarkUnit: group.benchmarkUnit,
    benchmarkSource: isOverriddenGroup
      ? 'WHAT_IF_OVERRIDE'
      : group.benchmarkSource,
    benchmarkDisplay: formatBenchmarkDisplay(
      group,
      unitSystem,
      swimPoolLengthUnit,
    ),
    unit: group.unit,
    ...(group.paceSemantics ? { paceSemantics: group.paceSemantics } : {}),
    levels: summarizeZoneGroupLevels(group),
  };
}

/**
 * Pure, side-effect-free Single Source of Truth envelope for resolving live or
 * read-only what-if (`override`) training zones alongside anchor metadata.
 *
 * Shared by `profile.zone_ranges`, `fitness.calculate`, and `metric.propose_mutation`
 * so all three return 100% identical zone boundaries, display strings, models, and anchors.
 */
export async function resolveZonesWithAnchorEnvelope(
  tx: Prisma.TransactionClient,
  userId: string,
  sport: SportType,
  options?: {
    asOf?: Date;
    preloadedProfile?: PreloadedZoneProfile;
    override?: ValidatedZoneOverride;
  },
): Promise<ResolvedZonesAnchorEnvelope> {
  const asOf = options?.asOf ?? new Date();
  const composedSport = resolveComposedProfileSport(sport);
  const preloadedProfile = options?.preloadedProfile;

  const hasBase = Boolean(preloadedProfile && 'base' in preloadedProfile);
  const needsFitnessMetrics = preloadedProfile?.fitnessMetrics === undefined;
  const needsSavedSettings = preloadedProfile?.savedSettings === undefined;
  const needsSettings =
    preloadedProfile?.unitSystem === undefined ||
    (sport === SportType.SWIM &&
      preloadedProfile?.swimPoolLengthUnit === undefined);

  const loaded =
    !hasBase || needsFitnessMetrics || needsSavedSettings || needsSettings
      ? await readEffectiveZoneInputs({
          tx,
          userId,
          sport,
          composedSport,
          asOf,
          needsBase: !hasBase,
          needsFitnessMetrics,
          needsSavedSettings,
          needsSettings,
        })
      : {
          base: undefined,
          fitnessMetrics: undefined,
          savedSettings: undefined,
          settingRows: undefined,
          timezone: undefined,
        };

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

  const baseProfile: PreloadedZoneProfile = {
    base: hasBase ? preloadedProfile?.base : (loaded.base ?? null),
    fitnessMetrics:
      preloadedProfile?.fitnessMetrics ?? loaded.fitnessMetrics ?? [],
    savedSettings:
      preloadedProfile?.savedSettings ?? loaded.savedSettings ?? [],
    unitSystem,
    swimPoolLengthUnit,
  };

  const override = options?.override;
  if (!override) {
    const groups = await resolveEffectiveZonesForSport(
      tx,
      userId,
      sport,
      asOf,
      baseProfile,
    );
    return {
      sportType: sport,
      unitSystem,
      ...(swimPoolLengthUnit ? { swimPoolLengthUnit } : {}),
      mode: 'LIVE',
      groups,
      pace: toAnchorEnvelopeItem(
        groups.find((g) => g.zoneType === ZoneType.PACE),
        unitSystem,
        swimPoolLengthUnit,
      ),
      heartRate: toAnchorEnvelopeItem(
        groups.find((g) => g.zoneType === ZoneType.HEART_RATE),
        unitSystem,
        swimPoolLengthUnit,
      ),
      power: toAnchorEnvelopeItem(
        groups.find((g) => g.zoneType === ZoneType.POWER),
        unitSystem,
        swimPoolLengthUnit,
      ),
    };
  }

  // Apply read-only in-memory overrides without touching the database.
  const latestMetricMs = (baseProfile.fitnessMetrics ?? []).reduce(
    (latest, row) => Math.max(latest, row.recordedAt.getTime()),
    asOf.getTime(),
  );
  const overrideTimestamp = new Date(latestMetricMs + 1000);
  const overrideCreatedAt = new Date(latestMetricMs + 2000);
  const nextBase: ComposedProfileBase = {
    ...(baseProfile.base ?? {}),
  };

  let nextMetrics = [...(baseProfile.fitnessMetrics ?? [])];
  const replaceMetric = (
    type: UserFitnessMetricType,
    metricSport: SportType,
    value: number,
  ) => {
    nextMetrics = nextMetrics.filter(
      (row) =>
        !(
          row.type === type &&
          (row.sport === metricSport || row.sport === SportType.UNKNOWN)
        ),
    );
    nextMetrics.push({
      sport: metricSport,
      type,
      source: MetricSource.MANUAL,
      value,
      value2: null,
      recordedAt: overrideTimestamp,
      createdAt: overrideCreatedAt,
    });
  };

  if (override.ftpWatts != null) {
    replaceMetric(UserFitnessMetricType.FTP, sport, override.ftpWatts);
  }
  if (override.cpWatts != null) {
    if (override.ftpWatts == null) {
      // generatePowerZonesFromProfile prefers FTP over CP; drop stale FTP so CP override takes effect.
      nextMetrics = nextMetrics.filter(
        (row) =>
          !(
            row.type === UserFitnessMetricType.FTP &&
            (row.sport === sport || row.sport === SportType.UNKNOWN)
          ),
      );
    }
    replaceMetric(UserFitnessMetricType.CP, sport, override.cpWatts);
  }
  if (override.maxHrBpm != null) {
    replaceMetric(UserFitnessMetricType.MAX_HR, sport, override.maxHrBpm);
    if (
      !override.model &&
      override.lthrBpm == null &&
      override.restingHrBpm == null &&
      nextBase.heartRateZoneModel === HeartRateZoneModel.FRIEL
    ) {
      nextBase.heartRateZoneModel = HeartRateZoneModel.MHR;
    }
  }
  if (override.restingHrBpm != null) {
    replaceMetric(
      UserFitnessMetricType.RESTING_HR,
      sport,
      override.restingHrBpm,
    );
    if (!override.model && override.lthrBpm == null) {
      nextBase.heartRateZoneModel = HeartRateZoneModel.KARVONEN;
    }
  }
  if (override.lthrBpm != null) {
    replaceMetric(UserFitnessMetricType.LTHR, sport, override.lthrBpm);
    if (
      !override.model &&
      override.maxHrBpm == null &&
      override.restingHrBpm == null
    ) {
      nextBase.heartRateZoneModel = HeartRateZoneModel.FRIEL;
    }
  }
  if (override.vo2maxMlKgMin != null) {
    replaceMetric(
      UserFitnessMetricType.VO2_MAX,
      SportType.UNKNOWN,
      override.vo2maxMlKgMin,
    );
    if (!override.model) {
      nextBase.paceZoneModel = PaceZoneModel.DANIELS;
    }
  }
  let resolvedPaceMetric: UserFitnessMetricType | undefined;
  if (override.thresholdSpeedMps != null) {
    const existingSavedPace = (baseProfile.savedSettings ?? []).find(
      (row) => row.sportType === sport && row.zoneType === ZoneType.PACE,
    );
    if (override.model === 'FRIEL') {
      resolvedPaceMetric = UserFitnessMetricType.TP;
    } else if (override.model === 'CS') {
      resolvedPaceMetric = UserFitnessMetricType.CS;
    } else if (existingSavedPace?.benchmark === ZoneBase.TP) {
      resolvedPaceMetric = UserFitnessMetricType.TP;
    } else if (existingSavedPace?.benchmark === ZoneBase.CS) {
      resolvedPaceMetric = UserFitnessMetricType.CS;
    } else {
      resolvedPaceMetric =
        override.paceTargetMetric ?? UserFitnessMetricType.TP;
    }
    replaceMetric(resolvedPaceMetric, sport, override.thresholdSpeedMps);
    if (!override.model) {
      if (resolvedPaceMetric === UserFitnessMetricType.TP) {
        nextBase.paceZoneModel = PaceZoneModel.FRIEL;
      } else if (
        resolvedPaceMetric === UserFitnessMetricType.CS &&
        sport === SportType.RUN
      ) {
        nextBase.paceZoneModel = 'CS' as unknown as PaceZoneModel;
      } else if (sport === SportType.SWIM) {
        // SWIM default DANIELS falls back to CS automatically.
        nextBase.paceZoneModel = PaceZoneModel.DANIELS;
      }
    }
  }

  if (override.model) {
    if (
      override.model === 'FRIEL' &&
      override.affectedZoneTypes.includes(ZoneType.POWER)
    ) {
      nextBase.powerZoneModel = PowerZoneModel.FRIEL;
    } else if (override.model === 'VANCE' || override.model === 'STRYD') {
      nextBase.powerZoneModel = override.model as PowerZoneModel;
    }
    if (override.model === 'DANIELS') {
      nextBase.paceZoneModel = PaceZoneModel.DANIELS;
    } else if (
      override.model === 'FRIEL' &&
      override.affectedZoneTypes.includes(ZoneType.PACE)
    ) {
      nextBase.paceZoneModel = PaceZoneModel.FRIEL;
    } else if (override.model === 'CS') {
      nextBase.paceZoneModel = 'CS' as unknown as PaceZoneModel;
    }
    if (override.model === 'MHR' || override.model === 'KARVONEN') {
      nextBase.heartRateZoneModel = override.model as HeartRateZoneModel;
    } else if (
      override.model === 'FRIEL' &&
      override.affectedZoneTypes.includes(ZoneType.HEART_RATE)
    ) {
      nextBase.heartRateZoneModel = HeartRateZoneModel.FRIEL;
    }
  }

  const affectedZoneTypeSet = new Set<ZoneType>(override.affectedZoneTypes);
  const allSavedSettings = baseProfile.savedSettings ?? [];
  let activeHrSavedIsNonCustom = false;
  if (
    affectedZoneTypeSet.has(ZoneType.HEART_RATE) &&
    sport !== SportType.UNKNOWN
  ) {
    const sportHrRow = allSavedSettings.find(
      (row) =>
        row.sportType === sport &&
        row.zoneType === ZoneType.HEART_RATE &&
        row.zones.length > 0,
    );
    if (
      sportHrRow &&
      sportHrRow.benchmark !== ZoneBase.CUSTOM &&
      sportHrRow.benchmark != null
    ) {
      activeHrSavedIsNonCustom = true;
    }
  }
  const filteredSavedSettings = allSavedSettings.filter((row) => {
    if (!affectedZoneTypeSet.has(row.zoneType)) {
      return true;
    }
    if (row.zoneType === ZoneType.HEART_RATE && activeHrSavedIsNonCustom) {
      return false;
    }
    // Keep explicit fixed CUSTOM rows protected (with hypotheticalPreviews below),
    // while dropping non-CUSTOM model/benchmark-bound saved rows on overridden zone types
    // so what-if threshold/model overrides are never silently ignored.
    return row.benchmark === ZoneBase.CUSTOM || row.benchmark == null;
  });

  const overriddenProfile: PreloadedZoneProfile = {
    ...baseProfile,
    base: nextBase,
    fitnessMetrics: nextMetrics,
    savedSettings: filteredSavedSettings,
  };

  const groups = await resolveEffectiveZonesForSport(
    tx,
    userId,
    sport,
    overrideTimestamp,
    overriddenProfile,
  );

  // If any overridden zoneType is locked to CUSTOM fixed zones, also compute a
  // read-only model-derived hypotheticalPreview so the athlete sees both facts.
  const hypotheticalPreviews: HypotheticalZonePreview[] = [];
  for (const zoneType of override.affectedZoneTypes) {
    const resolved = groups.find((g) => g.zoneType === zoneType);
    if (
      resolved &&
      resolved.source === 'explicit' &&
      (resolved.benchmark === ZoneBase.CUSTOM || resolved.benchmark == null)
    ) {
      const withoutCustom = (baseProfile.savedSettings ?? []).filter(
        (row) => row.zoneType !== zoneType,
      );
      const modelGroups = await resolveEffectiveZonesForSport(
        tx,
        userId,
        sport,
        overrideTimestamp,
        {
          ...overriddenProfile,
          savedSettings: withoutCustom,
        },
      );
      const hypotheticalGroup = modelGroups.find(
        (g) => g.zoneType === zoneType,
      );
      if (hypotheticalGroup) {
        hypotheticalPreviews.push({
          zoneType,
          sportType: sport,
          model: hypotheticalGroup.model,
          benchmark: hypotheticalGroup.benchmark,
          benchmarkValue: hypotheticalGroup.benchmarkValue,
          benchmarkUnit: hypotheticalGroup.benchmarkUnit,
          benchmarkDisplay: formatBenchmarkDisplay(
            hypotheticalGroup,
            unitSystem,
            swimPoolLengthUnit,
          ),
          reason: 'EXPLICIT_FIXED_ZONES',
          note: 'Saved zones are fixed CUSTOM bounds and will not auto-recalculate; hypotheticalPreview shows read-only model-derived reference ranges.',
          levels: summarizeZoneGroupLevels(hypotheticalGroup),
        });
      }
    }
  }

  return {
    sportType: sport,
    unitSystem,
    ...(swimPoolLengthUnit ? { swimPoolLengthUnit } : {}),
    mode: 'WHAT_IF_OVERRIDE',
    groups,
    pace: toAnchorEnvelopeItem(
      groups.find((g) => g.zoneType === ZoneType.PACE),
      unitSystem,
      swimPoolLengthUnit,
      override,
      resolvedPaceMetric,
    ),
    heartRate: toAnchorEnvelopeItem(
      groups.find((g) => g.zoneType === ZoneType.HEART_RATE),
      unitSystem,
      swimPoolLengthUnit,
      override,
      resolvedPaceMetric,
    ),
    power: toAnchorEnvelopeItem(
      groups.find((g) => g.zoneType === ZoneType.POWER),
      unitSystem,
      swimPoolLengthUnit,
      override,
      resolvedPaceMetric,
    ),
    ...(hypotheticalPreviews.length > 0 ? { hypotheticalPreviews } : {}),
  };
}
