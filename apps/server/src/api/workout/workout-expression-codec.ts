export type WorkoutExpressionSportType =
  | 'RUN'
  | 'CYCLING'
  | 'SWIM'
  | string
  | null
  | undefined;

export type WorkoutExpressionSpeedUnit =
  | 'sec/km'
  | 'sec/mi'
  | 'sec/100m'
  | 'sec/100yd'
  | 'km/h'
  | 'mph';

const METERS_PER_MILE = 1609.344;
const METERS_PER_YARD = 0.9144;
const METERS_PER_100_YARDS = 91.44;
const KM_PER_MILE = METERS_PER_MILE / 1000;

const roundTo = (value: number, digits = 3) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const roundSpeedSec = (value: number) => roundTo(value, 4);

const isSpeedDirectionUnit = (rawUnit: string) =>
  rawUnit === 'km/h' || rawUnit === 'mph' || rawUnit === 'm/s';

export const canonicalizeSpeedTargetValues = (
  input: {
    value?: number | null;
    valueHigh?: number | null;
    unit?: string | null;
  },
  sportType?: WorkoutExpressionSportType,
): {
  value?: number;
  valueHigh?: number;
  unit: Extract<WorkoutExpressionSpeedUnit, 'sec/km' | 'sec/100m'>;
} => {
  const rawUnit = `${input.unit ?? ''}`.trim().toLowerCase();
  const inferredSwimUnit =
    rawUnit === 'sec/100m' ||
    rawUnit === 's/100m' ||
    rawUnit === 'sec/100yd' ||
    rawUnit === 's/100yd';
  const targetUnit = sportType
    ? getExpressionSpeedUnitForSport(sportType)
    : inferredSwimUnit
      ? 'sec/100m'
      : 'sec/km';
  const hasLow =
    typeof input.value === 'number' &&
    Number.isFinite(input.value) &&
    input.value > 0;
  const hasHigh =
    typeof input.valueHigh === 'number' &&
    Number.isFinite(input.valueHigh) &&
    input.valueHigh > 0;

  if (!hasLow && !hasHigh) {
    return {
      value:
        typeof input.value === 'number' && Number.isFinite(input.value)
          ? input.value
          : undefined,
      valueHigh:
        typeof input.valueHigh === 'number' && Number.isFinite(input.valueHigh)
          ? input.valueHigh
          : undefined,
      unit: targetUnit,
    };
  }

  // Already canonical for this sport: avoid double-converting stored seconds.
  const isAlreadyCanonical =
    !rawUnit ||
    (targetUnit === 'sec/km' && (rawUnit === 'sec/km' || rawUnit === 's/km')) ||
    (targetUnit === 'sec/100m' &&
      (rawUnit === 'sec/100m' || rawUnit === 's/100m'));

  if (isAlreadyCanonical) {
    return {
      value: hasLow ? input.value! : undefined,
      valueHigh: hasHigh ? input.valueHigh! : undefined,
      unit: targetUnit,
    };
  }

  const convertSingle = (val: number): number => {
    let mps: number | null = null;
    switch (rawUnit) {
      case 'sec/km':
      case 's/km':
        mps = 1000 / val;
        break;
      case 'sec/mi':
      case 's/mi':
        mps = METERS_PER_MILE / val;
        break;
      case 'sec/100m':
      case 's/100m':
        mps = 100 / val;
        break;
      case 'sec/100yd':
      case 's/100yd':
        mps = METERS_PER_100_YARDS / val;
        break;
      case 'km/h':
        mps = val / 3.6;
        break;
      case 'mph':
        mps = (val * METERS_PER_MILE) / 3600;
        break;
      case 'm/s':
        mps = val;
        break;
      default:
        return val;
    }
    if (!mps || !Number.isFinite(mps) || mps <= 0) return val;
    return targetUnit === 'sec/100m'
      ? roundSpeedSec(100 / mps)
      : roundSpeedSec(1000 / mps);
  };

  const cLow = hasLow ? convertSingle(input.value!) : undefined;
  const cHigh = hasHigh ? convertSingle(input.valueHigh!) : undefined;

  // Speed units (km/h, mph, m/s) increase as pace seconds decrease, so invert bounds.
  if (isSpeedDirectionUnit(rawUnit)) {
    if (cLow != null && cHigh != null) {
      return {
        value: Math.min(cLow, cHigh),
        valueHigh: Math.max(cLow, cHigh),
        unit: targetUnit,
      };
    }
    if (cLow != null) {
      // > speed (faster than low speed) == < pace seconds
      return {
        value: undefined,
        valueHigh: cLow,
        unit: targetUnit,
      };
    }
    // < speed (slower than high speed) == > pace seconds
    return {
      value: cHigh,
      valueHigh: undefined,
      unit: targetUnit,
    };
  }

  if (cLow != null && cHigh != null && cLow > cHigh) {
    return {
      value: cHigh,
      valueHigh: cLow,
      unit: targetUnit,
    };
  }

  return {
    value: cLow,
    valueHigh: cHigh,
    unit: targetUnit,
  };
};

export const isRelativePercentSpeedUnit = (
  unit: string | null | undefined,
): boolean => {
  const normalized = `${unit ?? ''}`.trim().toUpperCase();
  return normalized === '%' || normalized === 'PERCENT';
};

export const isSwimExpressionSport = (sportType: WorkoutExpressionSportType) =>
  `${sportType ?? ''}`.toUpperCase() === 'SWIM';

export const getExpressionSpeedUnitForSport = (
  sportType: WorkoutExpressionSportType,
): Extract<WorkoutExpressionSpeedUnit, 'sec/km' | 'sec/100m'> =>
  isSwimExpressionSport(sportType) ? 'sec/100m' : 'sec/km';

export const normalizeExpressionSpeedUnit = (
  unit: string | null | undefined,
  sportType: WorkoutExpressionSportType,
): Extract<WorkoutExpressionSpeedUnit, 'sec/km' | 'sec/100m'> => {
  if (unit === 'sec/100m' || unit === 's/100m') return 'sec/100m';
  if (unit === 'sec/km' || unit === 's/km') return 'sec/km';
  return getExpressionSpeedUnitForSport(sportType);
};

export const expressionSpeedUnitToToken = (
  unit: WorkoutExpressionSpeedUnit | null | undefined,
) => {
  if (unit === 'sec/100m') return 's/100m';
  if (unit === 'sec/km') return 's/km';
  return 'km/h';
};

export const convertExpressionSpeedToKmh = (
  value: number,
  unit: WorkoutExpressionSpeedUnit,
) => {
  if (!Number.isFinite(value) || value <= 0) return undefined;
  if (unit === 'km/h') return value;
  if (unit === 'mph') return value * KM_PER_MILE;
  if (unit === 'sec/mi') return (METERS_PER_MILE * 3.6) / value;
  if (unit === 'sec/100yd') return (METERS_PER_100_YARDS * 3.6) / value;
  return unit === 'sec/100m' ? 360 / value : 3600 / value;
};

export const averageExpressionSpeedAsKmh = (
  low: number | undefined,
  high: number | undefined,
  unit: WorkoutExpressionSpeedUnit,
) => {
  const values = [low, high]
    .filter((value): value is number => Number.isFinite(value as number))
    .map((value) => convertExpressionSpeedToKmh(value, unit))
    .filter((value): value is number => Number.isFinite(value as number));

  if (!values.length) return undefined;
  return roundTo(values.reduce((sum, item) => sum + item, 0) / values.length);
};

export const parseTargetValueWithUnit = (
  valueToken: string,
  unitToken?: string,
): {
  low: number;
  high?: number;
  unit?: string;
  consumedUnitToken: boolean;
} | null => {
  const normalizedValue = valueToken.trim();
  const normalizedUnit = unitToken?.trim();
  const inline = normalizedValue.match(
    /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(%|W|rpm|spm|bpm|km\/h|s\/km|sec\/km|s\/100m|sec\/100m|°)$/i,
  );

  if (inline) {
    return {
      low: Number(inline[1]),
      high:
        inline[2] != null && inline[2] !== '' ? Number(inline[2]) : undefined,
      unit: inline[3],
      consumedUnitToken: false,
    };
  }

  const explicitUnitMatch = normalizedUnit?.match(
    /^(%|W|rpm|spm|bpm|km\/h|s\/km|sec\/km|s\/100m|sec\/100m|°)$/i,
  );
  const ranged = normalizedValue.match(
    /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/,
  );
  if (!ranged) return null;

  return {
    low: Number(ranged[1]),
    high: ranged[2] != null && ranged[2] !== '' ? Number(ranged[2]) : undefined,
    unit: explicitUnitMatch?.[1],
    consumedUnitToken: Boolean(explicitUnitMatch),
  };
};
