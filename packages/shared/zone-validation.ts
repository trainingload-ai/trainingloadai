export const METERS_PER_MILE = 1609.344;
export const METERS_PER_YARD = 0.9144;
export const METERS_PER_100_YARDS = 91.44;

export const ZONE_PERCENT_BOUNDS = {
  PACE: { min: 30, max: 160 },
  HEART_RATE: { min: 30, max: 160 },
  POWER: { min: 0, max: 300 },
} as const;

export const CUSTOM_PACE_BOUNDS = {
  RUN: { minSec: 120, maxSec: 1200 }, // 2:00–20:00 /km
  SWIM: { minSec: 40, maxSec: 360 }, // 0:40–6:00 /100m
  CYCLING: { minKmh: 5, maxKmh: 90 }, // 5–90 km/h
} as const;

export const PHYSIOLOGICAL_SPEED_MPS_BOUNDS = {
  RUN: { min: 0.8, max: 8.5 }, // ~2:00–20:50 /km
  SWIM: { min: 0.25, max: 3.0 }, // ~0:33–6:40 /100m
  CYCLING: { min: 1.0, max: 25.0 }, // 3.6–90 km/h
} as const;

export type ZoneValidationErrorCode =
  | 'INVALID_ZONE_PERCENT_RANGE'
  | 'INVALID_CUSTOM_PACE_RANGE'
  | 'INVALID_ZONE_MONOTONICITY'
  | 'INVALID_ZONE_BOUNDS';

export type ZoneValidationResult =
  | { valid: true }
  | {
      valid: false;
      code: ZoneValidationErrorCode;
      message: string;
      zoneIndex?: number;
    };

export type ZoneBoundInput = {
  name?: string | null;
  min?: number | null;
  max?: number | null;
  order?: number;
  color?: string | null;
};

export function getPhysiologicalSpeedBounds(sportType?: string | null): {
  min: number;
  max: number;
} {
  const normalized = String(sportType ?? '').toUpperCase();
  if (normalized === 'SWIM') return PHYSIOLOGICAL_SPEED_MPS_BOUNDS.SWIM;
  if (normalized === 'CYCLING') return PHYSIOLOGICAL_SPEED_MPS_BOUNDS.CYCLING;
  return PHYSIOLOGICAL_SPEED_MPS_BOUNDS.RUN;
}

/**
 * Checks that resolved pace zones (whose min/max are GAP in sec/m) map to
 * physiologically plausible speeds for the sport.
 */
export function isResolvedPaceZonesPhysiologicallyValid(
  zones: Array<{ min?: number | null; max?: number | null }>,
  sportType?: string | null,
): boolean {
  if (!zones.length) return false;
  const bounds = getPhysiologicalSpeedBounds(sportType);
  for (const zone of zones) {
    for (const bound of [zone.min, zone.max]) {
      if (bound == null) continue;
      if (typeof bound !== 'number' || !Number.isFinite(bound) || bound < 0) {
        return false;
      }
      if (bound === 0) continue;
      const speedMps = 1 / bound;
      if (
        !Number.isFinite(speedMps) ||
        speedMps < bounds.min ||
        speedMps > bounds.max
      ) {
        return false;
      }
    }
  }
  return true;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasMonotonicNonOverlappingOrder(
  zones: Array<{ min: number | null; max: number | null }>,
): boolean {
  if (zones.length <= 1) return true;
  const pairs = zones.filter((z) => z.min != null || z.max != null);
  if (pairs.length <= 1) return true;

  let ascending = true;
  let descending = true;

  for (let i = 0; i < pairs.length - 1; i++) {
    const cur = pairs[i];
    const next = pairs[i + 1];
    if (cur.min != null && next.min != null) {
      if (cur.min > next.min) ascending = false;
      if (cur.min < next.min) descending = false;
    }
    if (cur.max != null && next.max != null) {
      if (cur.max > next.max) ascending = false;
      if (cur.max < next.max) descending = false;
    }
    if (cur.max != null && next.min != null && cur.max > next.min) {
      ascending = false;
    }
    if (cur.min != null && next.max != null && cur.min < next.max) {
      descending = false;
    }
  }

  return ascending || descending;
}

export type ZoneValueUnitMode = 'DISPLAY' | 'SEC_PER_METER';

export function isLegacySecPerMeterZoneBounds(
  bounds: number[],
  sportType?: string | null,
): boolean {
  if (!bounds.length) return false;
  const speedBounds = getPhysiologicalSpeedBounds(sportType);
  const maxPlausibleSecPerMeter = 1 / speedBounds.min;
  return bounds.every((value) => value > 0 && value <= maxPlausibleSecPerMeter);
}

/**
 * Shared validation for zone settings before saving (frontend & backend).
 * Rejects dirty seconds saved under percentage benchmarks (e.g. > 200 under TP/CS),
 * checks resolved pace speeds against physiological limits when benchmarkVal is given,
 * checks integer persistence precision, and enforces physiological bounds + monotonicity
 * for CUSTOM pace zones.
 */
export function validateZoneSettingInput(args: {
  sportType?: string | null;
  zoneType: string;
  benchmark?: string | null;
  benchmarkVal?: number | null;
  valueUnit?: ZoneValueUnitMode;
  zones: ZoneBoundInput[];
}): ZoneValidationResult {
  const zoneType = String(args.zoneType ?? '').toUpperCase();
  const sportType = String(args.sportType ?? '').toUpperCase();
  const benchmark = args.benchmark ? String(args.benchmark).toUpperCase() : null;
  const isCustom = !benchmark || benchmark === 'CUSTOM';
  const zones = Array.isArray(args.zones) ? args.zones : [];

  if (zones.length === 0) {
    return { valid: true };
  }

  // Validate per-zone finite numbers and min < max
  const rawPairs: Array<{ min: number | null; max: number | null }> = [];
  for (let i = 0; i < zones.length; i++) {
    const row = zones[i];
    const min = row?.min == null ? null : Number(row.min);
    const max = row?.max == null ? null : Number(row.max);
    if (
      (min !== null && !Number.isFinite(min)) ||
      (max !== null && !Number.isFinite(max))
    ) {
      return {
        valid: false,
        code: 'INVALID_ZONE_BOUNDS',
        message: `Zone #${i + 1} has non-finite bounds.`,
        zoneIndex: i,
      };
    }
    if (min !== null && max !== null && min >= max) {
      return {
        valid: false,
        code: 'INVALID_ZONE_MONOTONICITY',
        message: `Zone #${i + 1} min (${min}) must be strictly less than max (${max}).`,
        zoneIndex: i,
      };
    }
    rawPairs.push({ min, max });
  }

  const positiveBounds = rawPairs
    .flatMap((z) => [z.min, z.max])
    .filter((v): v is number => isFiniteNumber(v) && v > 0);
  const treatAsSecPerMeter =
    isCustom &&
    zoneType === 'PACE' &&
    (args.valueUnit === 'SEC_PER_METER' ||
      (args.valueUnit == null &&
        isLegacySecPerMeterZoneBounds(positiveBounds, sportType)));

  // Database storage uses integer bounds for all display/percentage units.
  // Validate against the persisted integer precision so frontend & backend agree.
  const normalizedPairs = treatAsSecPerMeter
    ? rawPairs
    : rawPairs.map((pair) => ({
        min: pair.min == null ? null : Math.round(pair.min),
        max: pair.max == null ? null : Math.round(pair.max),
      }));

  if (!treatAsSecPerMeter) {
    for (let i = 0; i < normalizedPairs.length; i++) {
      const { min, max } = normalizedPairs[i];
      if (min !== null && max !== null && min >= max) {
        return {
          valid: false,
          code: 'INVALID_ZONE_MONOTONICITY',
          message: `Zone #${i + 1} rounded min (${min}) must be strictly less than rounded max (${max}).`,
          zoneIndex: i,
        };
      }
    }
  }

  // Non-CUSTOM percentage modes
  if (!isCustom) {
    const bounds =
      zoneType === 'POWER'
        ? ZONE_PERCENT_BOUNDS.POWER
        : zoneType === 'HEART_RATE'
          ? ZONE_PERCENT_BOUNDS.HEART_RATE
          : zoneType === 'PACE'
            ? ZONE_PERCENT_BOUNDS.PACE
            : null;

    if (bounds) {
      for (let i = 0; i < normalizedPairs.length; i++) {
        const { min, max } = normalizedPairs[i];
        for (const value of [min, max]) {
          if (value === null) continue;
          if (value > 200 && zoneType !== 'POWER') {
            return {
              valid: false,
              code: 'INVALID_ZONE_PERCENT_RANGE',
              message: `Zone #${i + 1} percentage (${value}%) exceeds 200% for ${benchmark}. Enter percentage values (${bounds.min}%–${bounds.max}%), not absolute seconds.`,
              zoneIndex: i,
            };
          }
          if (value < bounds.min || value > bounds.max) {
            return {
              valid: false,
              code: 'INVALID_ZONE_PERCENT_RANGE',
              message: `Zone #${i + 1} percentage (${value}%) must be between ${bounds.min}% and ${bounds.max}% for ${zoneType}.`,
              zoneIndex: i,
            };
          }
        }
      }
    }

    if (
      zoneType === 'PACE' &&
      typeof args.benchmarkVal === 'number' &&
      Number.isFinite(args.benchmarkVal) &&
      args.benchmarkVal > 0
    ) {
      const speedBounds = getPhysiologicalSpeedBounds(sportType);
      for (let i = 0; i < normalizedPairs.length; i++) {
        const { min, max } = normalizedPairs[i];
        for (const pct of [min, max]) {
          if (pct === null || pct <= 0) continue;
          const resolvedSpeed = args.benchmarkVal * (pct / 100);
          if (
            !Number.isFinite(resolvedSpeed) ||
            resolvedSpeed < speedBounds.min ||
            resolvedSpeed > speedBounds.max
          ) {
            return {
              valid: false,
              code: 'INVALID_ZONE_PERCENT_RANGE',
              message: `Zone #${i + 1} (${pct}% of current threshold) resolves to ${resolvedSpeed.toFixed(2)} m/s, outside physiological bounds (${speedBounds.min}–${speedBounds.max} m/s).`,
              zoneIndex: i,
            };
          }
        }
      }
    }

    if (!hasMonotonicNonOverlappingOrder(normalizedPairs)) {
      return {
        valid: false,
        code: 'INVALID_ZONE_MONOTONICITY',
        message: 'Zone boundaries must be monotonic and non-overlapping.',
      };
    }

    return { valid: true };
  }

  // CUSTOM mode validation for PACE
  if (zoneType === 'PACE') {
    if (treatAsSecPerMeter) {
      if (
        !isResolvedPaceZonesPhysiologicallyValid(normalizedPairs, sportType)
      ) {
        return {
          valid: false,
          code: 'INVALID_CUSTOM_PACE_RANGE',
          message: `Custom ${sportType || 'RUN'} pace values are outside physiological limits.`,
        };
      }
    } else if (sportType === 'SWIM') {
      const { minSec, maxSec } = CUSTOM_PACE_BOUNDS.SWIM;
      for (let i = 0; i < normalizedPairs.length; i++) {
        const { min, max } = normalizedPairs[i];
        for (const value of [min, max]) {
          if (value === null) continue;
          if (value < minSec || value > maxSec) {
            return {
              valid: false,
              code: 'INVALID_CUSTOM_PACE_RANGE',
              message: `Custom swim pace zone #${i + 1} (${value} sec/100m) must be within ${minSec}–${maxSec} sec/100m (0:40–6:00/100m).`,
              zoneIndex: i,
            };
          }
        }
      }
    } else if (sportType === 'CYCLING') {
      const { minKmh, maxKmh } = CUSTOM_PACE_BOUNDS.CYCLING;
      for (let i = 0; i < normalizedPairs.length; i++) {
        const { min, max } = normalizedPairs[i];
        for (const value of [min, max]) {
          if (value === null) continue;
          if (value < minKmh || value > maxKmh) {
            return {
              valid: false,
              code: 'INVALID_CUSTOM_PACE_RANGE',
              message: `Custom cycling speed zone #${i + 1} (${value} km/h) must be within ${minKmh}–${maxKmh} km/h.`,
              zoneIndex: i,
            };
          }
        }
      }
    } else {
      // RUN / default
      const { minSec, maxSec } = CUSTOM_PACE_BOUNDS.RUN;
      for (let i = 0; i < normalizedPairs.length; i++) {
        const { min, max } = normalizedPairs[i];
        for (const value of [min, max]) {
          if (value === null) continue;
          if (value < minSec || value > maxSec) {
            return {
              valid: false,
              code: 'INVALID_CUSTOM_PACE_RANGE',
              message: `Custom run pace zone #${i + 1} (${value} sec/km) must be within ${minSec}–${maxSec} sec/km (2:00–20:00/km).`,
              zoneIndex: i,
            };
          }
        }
      }
    }

    if (!hasMonotonicNonOverlappingOrder(normalizedPairs)) {
      return {
        valid: false,
        code: 'INVALID_ZONE_MONOTONICITY',
        message: 'Custom pace zones must be monotonic and non-overlapping.',
      };
    }
  }

  return { valid: true };
}

export type DefaultZoneRow = {
  name: string;
  min: number;
  max: number;
};

/**
 * Generates sensible default percentage or custom absolute zone templates
 * when creating zones or switching between CUSTOM and benchmark-percentage modes.
 */
export function createDefaultZoneTemplate(args: {
  zoneType: string;
  benchmark?: string | null;
  sportType?: string | null;
  benchmarkVal?: number | null;
  restingHeartRate?: number | null;
}): DefaultZoneRow[] {
  const zoneType = String(args.zoneType ?? '').toUpperCase();
  const sportType = String(args.sportType ?? '').toUpperCase();
  const benchmark = args.benchmark ? String(args.benchmark).toUpperCase() : null;
  const isCustom = !benchmark || benchmark === 'CUSTOM';

  const percentageTemplate: DefaultZoneRow[] =
    zoneType === 'POWER'
      ? [
          { name: 'Z1', min: 0, max: 55 },
          { name: 'Z2', min: 55, max: 75 },
          { name: 'Z3', min: 75, max: 90 },
          { name: 'Z4', min: 90, max: 105 },
          { name: 'Z5', min: 105, max: 120 },
        ]
      : zoneType === 'HEART_RATE'
        ? benchmark === 'LTHR'
          ? [
              { name: 'Z1', min: 65, max: 81 },
              { name: 'Z2', min: 81, max: 89 },
              { name: 'Z3', min: 89, max: 94 },
              { name: 'Z4', min: 94, max: 100 },
              { name: 'Z5', min: 100, max: 112 },
            ]
          : [
              { name: 'Z1', min: 50, max: 60 },
              { name: 'Z2', min: 60, max: 70 },
              { name: 'Z3', min: 70, max: 80 },
              { name: 'Z4', min: 80, max: 90 },
              { name: 'Z5', min: 90, max: 100 },
            ]
        : [
            // PACE percentage template (% of TP / CS / CSS / VO2MAX speed)
            { name: 'Z1', min: 65, max: 78 },
            { name: 'Z2', min: 78, max: 88 },
            { name: 'Z3', min: 88, max: 95 },
            { name: 'Z4', min: 95, max: 102 },
            { name: 'Z5', min: 102, max: 115 },
          ];

  if (!isCustom) {
    return percentageTemplate;
  }

  const refVal =
    typeof args.benchmarkVal === 'number' &&
    Number.isFinite(args.benchmarkVal) &&
    args.benchmarkVal > 0
      ? args.benchmarkVal
      : null;

  if (zoneType === 'PACE') {
    if (sportType === 'SWIM') {
      if (refVal) {
        return percentageTemplate.map((z) => {
          const fast = Math.round(100 / (refVal * (z.max / 100)));
          const slow = Math.round(100 / (refVal * (z.min / 100)));
          return { name: z.name, min: Math.min(fast, slow), max: Math.max(fast, slow) };
        });
      }
      return [
        { name: 'Z1', min: 125, max: 145 },
        { name: 'Z2', min: 112, max: 125 },
        { name: 'Z3', min: 102, max: 112 },
        { name: 'Z4', min: 92, max: 102 },
        { name: 'Z5', min: 80, max: 92 },
      ];
    }
    if (sportType === 'CYCLING') {
      if (refVal) {
        return percentageTemplate.map((z) => ({
          name: z.name,
          min: Math.round(refVal * (z.min / 100) * 3.6),
          max: Math.round(refVal * (z.max / 100) * 3.6),
        }));
      }
      return [
        { name: 'Z1', min: 18, max: 24 },
        { name: 'Z2', min: 24, max: 28 },
        { name: 'Z3', min: 28, max: 32 },
        { name: 'Z4', min: 32, max: 36 },
        { name: 'Z5', min: 36, max: 44 },
      ];
    }
    if (refVal) {
      return percentageTemplate.map((z) => {
        const fast = Math.round(1000 / (refVal * (z.max / 100)));
        const slow = Math.round(1000 / (refVal * (z.min / 100)));
        return { name: z.name, min: Math.min(fast, slow), max: Math.max(fast, slow) };
      });
    }
    return [
      { name: 'Z1', min: 360, max: 420 },
      { name: 'Z2', min: 325, max: 360 },
      { name: 'Z3', min: 300, max: 325 },
      { name: 'Z4', min: 275, max: 300 },
      { name: 'Z5', min: 240, max: 275 },
    ];
  }

  if (zoneType === 'HEART_RATE') {
    const rhr = args.restingHeartRate ?? 0;
    if (refVal) {
      return percentageTemplate.map((z) => ({
        name: z.name,
        min: Math.round(rhr + (refVal * z.min) / 100),
        max: Math.round(rhr + (refVal * z.max) / 100),
      }));
    }
    return [
      { name: 'Z1', min: 100, max: 120 },
      { name: 'Z2', min: 120, max: 140 },
      { name: 'Z3', min: 140, max: 155 },
      { name: 'Z4', min: 155, max: 170 },
      { name: 'Z5', min: 170, max: 190 },
    ];
  }

  // POWER
  if (refVal) {
    return percentageTemplate.map((z) => ({
      name: z.name,
      min: Math.round((refVal * z.min) / 100),
      max: Math.round((refVal * z.max) / 100),
    }));
  }
  return [
    { name: 'Z1', min: 0, max: 110 },
    { name: 'Z2', min: 110, max: 150 },
    { name: 'Z3', min: 150, max: 180 },
    { name: 'Z4', min: 180, max: 210 },
    { name: 'Z5', min: 210, max: 260 },
  ];
}

/**
 * Converts or resets zones when switching benchmarks (especially CUSTOM <-> percentage)
 * so absolute seconds/watts/bpm are never submitted directly as percentages.
 */
export function convertZonesOnBenchmarkSwitch<
  T extends { name: string; min: number; max: number; id?: string; color?: string },
>(args: {
  zones: T[];
  fromBenchmark: string;
  toBenchmark: string;
  fromBenchmarkVal?: number;
  toBenchmarkVal?: number;
  restingHeartRate?: number;
  zoneType: string;
  sportType: string;
}): { zones: T[]; mode: "kept" | "converted" | "template" } {
  const fromIsCustom = args.fromBenchmark === "CUSTOM";
  const toIsCustom = args.toBenchmark === "CUSTOM";

  const buildTemplate = (): T[] => {
    const candidateRef = toIsCustom ? undefined : args.toBenchmarkVal;
    let rows = createDefaultZoneTemplate({
      zoneType: args.zoneType,
      benchmark: args.toBenchmark,
      sportType: args.sportType,
      benchmarkVal: candidateRef,
      restingHeartRate: args.restingHeartRate,
    });
    if (
      toIsCustom &&
      !validateZoneSettingInput({
        sportType: args.sportType,
        zoneType: args.zoneType,
        benchmark: args.toBenchmark,
        valueUnit: 'DISPLAY',
        zones: rows,
      }).valid
    ) {
      rows = createDefaultZoneTemplate({
        zoneType: args.zoneType,
        benchmark: args.toBenchmark,
        sportType: args.sportType,
        benchmarkVal: undefined,
        restingHeartRate: args.restingHeartRate,
      });
    }
    return rows.map((row, index) => ({
      ...(args.zones[index] ?? ({} as T)),
      name: row.name,
      min: row.min,
      max: row.max,
      id: args.zones[index]?.id ?? String(index + 1),
    })) as T[];
  };

  // Switching between two percentage benchmarks: keep if valid, otherwise reset to template.
  if (!fromIsCustom && !toIsCustom) {
    const check = validateZoneSettingInput({
      sportType: args.sportType,
      zoneType: args.zoneType,
      benchmark: args.toBenchmark,
      zones: args.zones,
    });
    if (check.valid && args.zones.length > 0) {
      return { zones: args.zones, mode: "kept" };
    }
    return { zones: buildTemplate(), mode: "template" };
  }

  // CUSTOM -> percentage benchmark
  if (fromIsCustom && !toIsCustom) {
    const targetVal = args.toBenchmarkVal ?? 0;
    if (targetVal > 0 && args.zones.length > 0) {
      const converted = args.zones.map((z) => {
        if (args.zoneType === "PACE") {
          if (args.sportType === "CYCLING") {
            const pMin = Math.round(((z.min / 3.6) / targetVal) * 100);
            const pMax = Math.round(((z.max / 3.6) / targetVal) * 100);
            return { ...z, min: Math.min(pMin, pMax), max: Math.max(pMin, pMax) };
          }
          const scale = args.sportType === "SWIM" ? 100 : 1000;
          const pA = z.max > 0 ? Math.round(((scale / z.max) / targetVal) * 100) : 0;
          const pB = z.min > 0 ? Math.round(((scale / z.min) / targetVal) * 100) : 0;
          return { ...z, min: Math.min(pA, pB), max: Math.max(pA, pB) };
        }
        if (
          args.zoneType === "HEART_RATE" &&
          args.toBenchmark === "HRR" &&
          args.restingHeartRate
        ) {
          const pMin = Math.round(((z.min - args.restingHeartRate) / targetVal) * 100);
          const pMax = Math.round(((z.max - args.restingHeartRate) / targetVal) * 100);
          return { ...z, min: Math.min(pMin, pMax), max: Math.max(pMin, pMax) };
        }
        const pMin = Math.round((z.min / targetVal) * 100);
        const pMax = Math.round((z.max / targetVal) * 100);
        return { ...z, min: Math.min(pMin, pMax), max: Math.max(pMin, pMax) };
      });
      const check = validateZoneSettingInput({
        sportType: args.sportType,
        zoneType: args.zoneType,
        benchmark: args.toBenchmark,
        zones: converted,
      });
      if (check.valid) {
        return { zones: converted, mode: "converted" };
      }
    }
    return { zones: buildTemplate(), mode: "template" };
  }

  // Percentage benchmark -> CUSTOM
  if (!fromIsCustom && toIsCustom) {
    const sourceVal = args.fromBenchmarkVal ?? 0;
    const sourceCheck = validateZoneSettingInput({
      sportType: args.sportType,
      zoneType: args.zoneType,
      benchmark: args.fromBenchmark,
      zones: args.zones,
    });
    if (sourceVal > 0 && sourceCheck.valid && args.zones.length > 0) {
      const converted = args.zones.map((z) => {
        if (args.zoneType === "PACE") {
          if (args.sportType === "CYCLING") {
            const vMin = Math.round(sourceVal * (z.min / 100) * 3.6);
            const vMax = Math.round(sourceVal * (z.max / 100) * 3.6);
            return { ...z, min: Math.min(vMin, vMax), max: Math.max(vMin, vMax) };
          }
          const scale = args.sportType === "SWIM" ? 100 : 1000;
          const fast = z.max > 0 ? Math.round(scale / (sourceVal * (z.max / 100))) : 0;
          const slow = z.min > 0 ? Math.round(scale / (sourceVal * (z.min / 100))) : 0;
          return { ...z, min: Math.min(fast, slow), max: Math.max(fast, slow) };
        }
        if (
          args.zoneType === "HEART_RATE" &&
          args.fromBenchmark === "HRR" &&
          args.restingHeartRate
        ) {
          return {
            ...z,
            min: Math.round(args.restingHeartRate + (sourceVal * z.min) / 100),
            max: Math.round(args.restingHeartRate + (sourceVal * z.max) / 100),
          };
        }
        return {
          ...z,
          min: Math.round((sourceVal * z.min) / 100),
          max: Math.round((sourceVal * z.max) / 100),
        };
      });
      const check = validateZoneSettingInput({
        sportType: args.sportType,
        zoneType: args.zoneType,
        benchmark: "CUSTOM",
        zones: converted,
      });
      if (check.valid) {
        return { zones: converted, mode: "converted" };
      }
    }
    return { zones: buildTemplate(), mode: "template" };
  }

  return { zones: args.zones, mode: "kept" };
}
