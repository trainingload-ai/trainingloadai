/**
 * Node.js setTimeout / setInterval / AbortSignal.timeout 32-bit signed int ceiling.
 * Values above 2,147,483,647 ms overflow in Node timers to 1 ms.
 */
export const MAX_SAFE_TIMEOUT_MS = 2_147_483_647;

export type OutOfRangeBehavior = 'fallback' | 'clamp';

export interface IntEnvOptions {
  min?: number;
  max?: number;
  outOfRange?: OutOfRangeBehavior;
}

export interface FloatEnvOptions {
  min: number;
  max: number;
  outOfRange?: OutOfRangeBehavior;
}

const STRICT_UNSIGNED_INT_RE = /^\d+$/;
const STRICT_SIGNED_FLOAT_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

const EXPLICIT_TRUE_ENV_VALUES = new Set(['true', '1', 'yes', 'on']);
const EXPLICIT_FALSE_ENV_VALUES = new Set(['false', '0', 'no', 'off']);
const SELF_HOST_MODE_ENABLED_VALUES = new Set([
  'core-local',
  'connected',
  'extended',
  ...EXPLICIT_TRUE_ENV_VALUES,
]);

function parseStrictNonNegativeSafeInt(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !STRICT_UNSIGNED_INT_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function applyBounds(
  value: number,
  fallback: number,
  min: number,
  max: number,
  outOfRange: OutOfRangeBehavior,
): number {
  if (value < min || value > max) {
    return outOfRange === 'clamp'
      ? Math.min(max, Math.max(min, value))
      : fallback;
  }
  return value;
}

/**
 * Parses a strictly formatted positive integer environment variable.
 * Rejects blank strings, 0, negatives, floats, scientific notation, trailing garbage,
 * Infinity/NaN, and values outside [min, max] (default max = MAX_SAFE_TIMEOUT_MS).
 */
export function parsePositiveIntEnv(
  raw: unknown,
  fallback: number,
  options?: IntEnvOptions,
): number {
  const parsed = parseStrictNonNegativeSafeInt(raw);
  if (parsed === null || parsed <= 0) return fallback;
  const min = options?.min ?? 1;
  const max = options?.max ?? MAX_SAFE_TIMEOUT_MS;
  const outOfRange = options?.outOfRange ?? 'fallback';
  return applyBounds(parsed, fallback, min, max, outOfRange);
}

/**
 * Parses a strictly formatted non-negative integer environment variable.
 * Explicitly rejects empty/whitespace strings so "" never coerces to 0.
 */
export function parseNonNegativeIntEnv(
  raw: unknown,
  fallback: number,
  options?: IntEnvOptions,
): number {
  const parsed = parseStrictNonNegativeSafeInt(raw);
  if (parsed === null) return fallback;
  const min = options?.min ?? 0;
  const max = options?.max ?? MAX_SAFE_TIMEOUT_MS;
  const outOfRange = options?.outOfRange ?? 'fallback';
  return applyBounds(parsed, fallback, min, max, outOfRange);
}

/**
 * Parses a finite decimal float environment variable within [min, max].
 * Rejects blank strings, NaN, Infinity, scientific notation, and trailing garbage.
 */
export function parseBoundedFloatEnv(
  raw: unknown,
  fallback: number,
  options: FloatEnvOptions,
): number {
  let parsed: number;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return fallback;
    parsed = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || !STRICT_SIGNED_FLOAT_RE.test(trimmed)) return fallback;
    parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return fallback;
  } else {
    return fallback;
  }
  const outOfRange = options.outOfRange ?? 'fallback';
  return applyBounds(parsed, fallback, options.min, options.max, outOfRange);
}

export function parseBooleanEnv(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw !== 'string') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (EXPLICIT_TRUE_ENV_VALUES.has(normalized)) return true;
  if (EXPLICIT_FALSE_ENV_VALUES.has(normalized)) return false;
  return fallback;
}

export function isExplicitlyFalseEnvValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  return EXPLICIT_FALSE_ENV_VALUES.has(raw.trim().toLowerCase());
}

/**
 * Returns true only for recognized self-host mode names ("core-local", "connected",
 * "extended") or explicit truthy booleans ("true", "1", "yes", "on").
 * Explicitly rejects "false", "0", "off", "no" (case-insensitive) and blank strings.
 */
export function isSelfHostModeValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || EXPLICIT_FALSE_ENV_VALUES.has(normalized)) return false;
  return SELF_HOST_MODE_ENABLED_VALUES.has(normalized);
}

export function isSelfHostModeEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const deploymentMode = env.DEPLOYMENT_MODE?.trim().toLowerCase() ?? '';
  if (deploymentMode === 'cloud') return false;
  if (deploymentMode === 'self-host') return true;
  return isSelfHostModeValue(env.SELF_HOST_MODE);
}

export function parsePositiveNumber(value: unknown, fallback: number) {
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function parsePositiveInt(value: unknown, fallback: number) {
  const n = Math.floor(parsePositiveNumber(value, fallback));
  return n > 0 ? n : fallback;
}

export function parsePositiveMinutes(value: unknown, fallback: number) {
  return parsePositiveNumber(value, fallback);
}

export function parseLocalStartHour(value: unknown, fallback: number) {
  return parseNonNegativeIntEnv(value, fallback, {
    min: 0,
    max: 23,
    outOfRange: 'fallback',
  });
}
