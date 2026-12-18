export const METERS_PER_MILE = 1609.344;
export const METERS_PER_100YD = 91.44;
export const MPS_TO_KMH = 3.6;
export const MPS_TO_MPH = MPS_TO_KMH / 1.609344;

export const PACE_ZONE_SEMANTICS = 'LOWER_VALUE_IS_FASTER' as const;
export const PACE_ZONE_CONVERSION_RULE =
  'sec_per_km = sec_per_meter * 1000 (DO NOT invert 1/x); Z1 is slowest, Z5 is fastest' as const;

export type PaceUnitSystem = 'METRIC' | 'IMPERIAL';

export type RawZoneItem = {
  order: number;
  name?: string;
  min?: number;
  max?: number;
  color?: string;
};

export type FormattedPaceZoneFields = {
  fasterBoundFormatted?: string;
  slowerBoundFormatted?: string;
  displayRange?: string;
  paceRangePerKm?: string;
  paceRangePerMi?: string;
  fasterSecPerKm?: number;
  slowerSecPerKm?: number;
};

export type PaceZoneItem = RawZoneItem & FormattedPaceZoneFields;

export type ModelPaceZoneItem = Omit<PaceZoneItem, 'min' | 'max'>;

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function formatMmSs(totalSeconds: number): string | undefined {
  if (!isPositiveFinite(totalSeconds)) return undefined;
  const rounded = Math.round(totalSeconds);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatPaceFromSpeedMps(
  speedMps: number | null | undefined,
  sportType: string,
  unitSystem: PaceUnitSystem = 'METRIC',
): string | undefined {
  if (!isPositiveFinite(speedMps)) return undefined;
  const sport = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (sport === 'CYCLING') {
    const value =
      unitSystem === 'IMPERIAL' ? speedMps * MPS_TO_MPH : speedMps * MPS_TO_KMH;
    return `${value.toFixed(1)} ${unitSystem === 'IMPERIAL' ? 'mph' : 'km/h'}`;
  }
  if (sport === 'SWIM') {
    const base = unitSystem === 'IMPERIAL' ? METERS_PER_100YD : 100;
    const unit = unitSystem === 'IMPERIAL' ? '/100yd' : '/100m';
    const text = formatMmSs(base / speedMps);
    return text ? `${text}${unit}` : undefined;
  }
  const base = unitSystem === 'IMPERIAL' ? METERS_PER_MILE : 1000;
  const unit = unitSystem === 'IMPERIAL' ? '/mi' : '/km';
  const text = formatMmSs(base / speedMps);
  return text ? `${text}${unit}` : undefined;
}

export function formatPaceFromBaseSeconds(
  paceSec: number | null | undefined,
  paceBaseM: number | null | undefined,
  sportType?: string,
  unitSystem: PaceUnitSystem = 'METRIC',
): string | undefined {
  if (!isPositiveFinite(paceSec) || !isPositiveFinite(paceBaseM)) {
    return undefined;
  }
  const sport = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (sport === 'CYCLING' || unitSystem === 'IMPERIAL') {
    const resolvedSport =
      sport || (Math.round(paceBaseM) === 100 ? 'SWIM' : 'RUN');
    return formatPaceFromSpeedMps(
      paceBaseM / paceSec,
      resolvedSport,
      unitSystem,
    );
  }
  const formatted = formatMmSs(paceSec);
  if (!formatted) return undefined;
  if (Math.round(paceBaseM) === 100) return `${formatted}/100m`;
  if (Math.round(paceBaseM) === 1000) return `${formatted}/km`;
  return `${formatted}/${Math.round(paceBaseM)}m`;
}

function formatPaceRange(
  minSecPerMeter: number | undefined,
  maxSecPerMeter: number | undefined,
  distanceMeters: number,
  unitSuffix: string,
): {
  faster?: string;
  slower?: string;
  range?: string;
} {
  const fastText = isPositiveFinite(minSecPerMeter)
    ? formatMmSs(minSecPerMeter * distanceMeters)
    : undefined;
  const slowText = isPositiveFinite(maxSecPerMeter)
    ? formatMmSs(maxSecPerMeter * distanceMeters)
    : undefined;
  const faster = fastText ? `${fastText}${unitSuffix}` : undefined;
  const slower = slowText ? `${slowText}${unitSuffix}` : undefined;
  const range =
    fastText && slowText
      ? `${fastText}–${slowText}${unitSuffix}`
      : faster
        ? `≥ ${faster}`
        : slower
          ? `≤ ${slower}`
          : undefined;
  return { faster, slower, range };
}

export function formatPaceZoneBoundary(
  minSecPerMeter: number | undefined,
  maxSecPerMeter: number | undefined,
  options: {
    sportType: string;
    unitSystem?: PaceUnitSystem;
    swimPoolLengthUnit?: 'METER' | 'YARD';
  },
): FormattedPaceZoneFields {
  const sport = String(options.sportType ?? 'RUN')
    .trim()
    .toUpperCase();
  const unitSystem: PaceUnitSystem = options.unitSystem ?? 'METRIC';

  if (sport === 'CYCLING') {
    const factor = unitSystem === 'IMPERIAL' ? MPS_TO_MPH : MPS_TO_KMH;
    const unit = unitSystem === 'IMPERIAL' ? 'mph' : 'km/h';
    // For sec_per_meter, smaller min corresponds to higher speed (faster bound).
    const fasterVal = isPositiveFinite(minSecPerMeter)
      ? (factor / minSecPerMeter).toFixed(1)
      : undefined;
    const slowerVal = isPositiveFinite(maxSecPerMeter)
      ? (factor / maxSecPerMeter).toFixed(1)
      : undefined;
    const fasterBoundFormatted = fasterVal ? `${fasterVal} ${unit}` : undefined;
    const slowerBoundFormatted = slowerVal ? `${slowerVal} ${unit}` : undefined;
    const displayRange =
      slowerVal && fasterVal
        ? `${slowerVal}–${fasterVal} ${unit}`
        : slowerBoundFormatted
          ? `≥ ${slowerBoundFormatted}`
          : fasterBoundFormatted
            ? `≤ ${fasterBoundFormatted}`
            : undefined;
    return {
      ...(fasterBoundFormatted ? { fasterBoundFormatted } : {}),
      ...(slowerBoundFormatted ? { slowerBoundFormatted } : {}),
      ...(displayRange ? { displayRange } : {}),
    };
  }

  if (sport === 'SWIM') {
    const useYards =
      options.swimPoolLengthUnit === 'YARD' ||
      (!options.swimPoolLengthUnit && unitSystem === 'IMPERIAL');
    const base = useYards ? METERS_PER_100YD : 100;
    const suffix = useYards ? '/100yd' : '/100m';
    const formatted = formatPaceRange(
      minSecPerMeter,
      maxSecPerMeter,
      base,
      suffix,
    );
    return {
      ...(formatted.faster ? { fasterBoundFormatted: formatted.faster } : {}),
      ...(formatted.slower ? { slowerBoundFormatted: formatted.slower } : {}),
      ...(formatted.range ? { displayRange: formatted.range } : {}),
    };
  }

  // Default: RUN (always include both /km and /mi ranges plus integer sec/km bounds).
  const metric = formatPaceRange(minSecPerMeter, maxSecPerMeter, 1000, '/km');
  const imperial = formatPaceRange(
    minSecPerMeter,
    maxSecPerMeter,
    METERS_PER_MILE,
    '/mi',
  );
  const preferred = unitSystem === 'IMPERIAL' ? imperial : metric;
  const fasterSecPerKm = isPositiveFinite(minSecPerMeter)
    ? Math.round(minSecPerMeter * 1000)
    : undefined;
  const slowerSecPerKm = isPositiveFinite(maxSecPerMeter)
    ? Math.round(maxSecPerMeter * 1000)
    : undefined;

  return {
    ...(preferred.faster ? { fasterBoundFormatted: preferred.faster } : {}),
    ...(preferred.slower ? { slowerBoundFormatted: preferred.slower } : {}),
    ...(preferred.range ? { displayRange: preferred.range } : {}),
    ...(metric.range ? { paceRangePerKm: metric.range } : {}),
    ...(imperial.range ? { paceRangePerMi: imperial.range } : {}),
    ...(fasterSecPerKm != null ? { fasterSecPerKm } : {}),
    ...(slowerSecPerKm != null ? { slowerSecPerKm } : {}),
  };
}

export function enrichPaceZoneItem(
  zone: RawZoneItem,
  options: {
    sportType: string;
    unitSystem?: PaceUnitSystem;
    swimPoolLengthUnit?: 'METER' | 'YARD';
  },
): PaceZoneItem {
  const formatted = formatPaceZoneBoundary(zone.min, zone.max, options);
  return {
    ...zone,
    ...formatted,
  };
}

export function summarizePaceZoneForModel(
  zone: PaceZoneItem,
  options: {
    sportType: string;
    unitSystem?: PaceUnitSystem;
    swimPoolLengthUnit?: 'METER' | 'YARD';
  },
): ModelPaceZoneItem {
  const enriched =
    zone.displayRange != null ||
    zone.fasterBoundFormatted != null ||
    zone.slowerBoundFormatted != null
      ? zone
      : enrichPaceZoneItem(zone, options);
  const { min: _rawMin, max: _rawMax, ...rest } = enriched;
  return rest;
}
