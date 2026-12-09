export type SwimPoolLengthUnit = 'METER' | 'YARD';

export const SWIM_POOL_LENGTH_MIN = 10;
export const SWIM_POOL_LENGTH_MAX = 1000;

export const SWIM_POOL_PRESETS = [
  { length: 25, unit: 'METER' as const, label: '25m' },
  { length: 50, unit: 'METER' as const, label: '50m' },
  { length: 25, unit: 'YARD' as const, label: '25yd' },
] as const;

export type ResolvedUserDefaultSwimPool = {
  poolLength: number;
  poolLengthUnit: SwimPoolLengthUnit;
  isCustomConfigured: boolean;
};

const DECIMAL_NUMBER_PATTERN = /^\d+(?:\.\d+)?$/;

/**
 * Parse and validate a swim pool length value (10–1000, supporting integers
 * such as 25/50 and decimals such as 33.3). Returns null when invalid.
 */
export function parseSwimPoolLength(value: unknown): number | null {
  if (typeof value === 'number') {
    if (
      !Number.isFinite(value) ||
      value < SWIM_POOL_LENGTH_MIN ||
      value > SWIM_POOL_LENGTH_MAX
    ) {
      return null;
    }
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || !DECIMAL_NUMBER_PATTERN.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (
      !Number.isFinite(parsed) ||
      parsed < SWIM_POOL_LENGTH_MIN ||
      parsed > SWIM_POOL_LENGTH_MAX
    ) {
      return null;
    }
    return parsed;
  }
  return null;
}

/**
 * Normalize a swim pool length unit to 'METER' or 'YARD'.
 * Returns null for unrecognized values.
 */
export function normalizeSwimPoolLengthUnit(
  value: unknown,
): SwimPoolLengthUnit | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  if (normalized === 'METER' || normalized === 'YARD') {
    return normalized;
  }
  return null;
}

/**
 * Resolve the effective default swim pool configuration for an athlete.
 *
 * Priority:
 * 1. Explicit valid user swim pool length & unit -> isCustomConfigured: true
 * 2. Fallback by UNIT_SYSTEM:
 *    - IMPERIAL -> 25 YARD (isCustomConfigured: false)
 *    - otherwise -> 25 METER (isCustomConfigured: false)
 */
export function resolveUserDefaultSwimPool(input: {
  swimPoolLength?: number | string | null;
  swimPoolLengthUnit?: string | null;
  unitSystem?: string | null;
}): ResolvedUserDefaultSwimPool {
  const isImperial =
    typeof input.unitSystem === 'string' &&
    input.unitSystem.trim().toUpperCase() === 'IMPERIAL';
  const fallbackUnit: SwimPoolLengthUnit = isImperial ? 'YARD' : 'METER';

  const parsedLength = parseSwimPoolLength(input.swimPoolLength);
  const rawUnitProvided =
    input.swimPoolLengthUnit !== undefined &&
    input.swimPoolLengthUnit !== null &&
    String(input.swimPoolLengthUnit).trim() !== '';
  const parsedUnit = normalizeSwimPoolLengthUnit(input.swimPoolLengthUnit);

  if (parsedLength !== null && (!rawUnitProvided || parsedUnit !== null)) {
    return {
      poolLength: parsedLength,
      poolLengthUnit: parsedUnit ?? fallbackUnit,
      isCustomConfigured: true,
    };
  }

  return {
    poolLength: 25,
    poolLengthUnit: fallbackUnit,
    isCustomConfigured: false,
  };
}

export function formatSwimPoolShortLabel(
  poolLength: number,
  poolLengthUnit: SwimPoolLengthUnit,
): string {
  const formattedLength = Number.isInteger(poolLength)
    ? String(poolLength)
    : String(Number(poolLength.toFixed(2)));
  return `${formattedLength}${poolLengthUnit === 'YARD' ? 'yd' : 'm'}`;
}
