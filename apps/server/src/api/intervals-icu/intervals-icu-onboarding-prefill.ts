import type { IntervalsIcuAthlete } from '@/integrations/intervals-icu/intervals-icu.client';
import { normalizeIanaTimezone } from '@/timezone/user-timezone-initializer.service';
import {
  mapIntervalsIcuAthleteToSportSettingsMetrics,
  type IntervalsIcuSportSettingsMetricWrite,
} from './intervals-icu-sport-settings.mapper';

export type IntervalsIcuPreferredSport =
  | 'RUN'
  | 'CYCLING'
  | 'SWIM'
  | 'STRENGTH'
  | 'WALKING';

export interface IntervalsIcuOnboardingPrefill {
  weightKg?: number;
  timezone?: string;
  preferredSports: IntervalsIcuPreferredSport[];
  fitnessMetrics: IntervalsIcuSportSettingsMetricWrite[];
}

const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 300;

function parseWeightKg(raw: unknown): number | undefined {
  if (raw == null || raw === '') return undefined;
  const numeric = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(numeric)) return undefined;
  if (numeric < MIN_WEIGHT_KG || numeric > MAX_WEIGHT_KG) return undefined;
  return Number(numeric.toFixed(2));
}

function mapIntervalsSportTypeToPreferred(
  rawType: unknown,
): IntervalsIcuPreferredSport | null {
  const normalized = String(rawType ?? '')
    .trim()
    .toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('run')) return 'RUN';
  if (
    normalized.includes('ride') ||
    normalized.includes('bike') ||
    normalized.includes('cycling')
  ) {
    return 'CYCLING';
  }
  if (normalized.includes('swim')) return 'SWIM';
  if (normalized.includes('weight') || normalized.includes('strength')) {
    return 'STRENGTH';
  }
  if (normalized.includes('walk') || normalized.includes('hike')) {
    return 'WALKING';
  }
  return null;
}

/**
 * Extracts unit-validated profile & threshold candidates from an Intervals.icu
 * `/athlete/0` response for empty-only onboarding prefill.
 *
 * Raw API units (Intervals.icu OpenAPI `WithSportSettings`):
 * - `icu_weight` / `weight`: kg (canonical DB: kg)
 * - `icu_resting_hr`: bpm (canonical DB: bpm)
 * - `sportSettings[].ftp` / `indoor_ftp`: Watts (canonical DB: Watts)
 * - `sportSettings[].lthr` / `max_hr` / `resting_hr`: bpm (canonical DB: bpm)
 * - `sportSettings[].threshold_pace`: m/s (canonical DB: m/s for TP & CS)
 */
export function extractIntervalsIcuOnboardingPrefill(
  athlete: IntervalsIcuAthlete | null | undefined,
): IntervalsIcuOnboardingPrefill {
  if (!athlete || typeof athlete !== 'object') {
    return { preferredSports: [], fitnessMetrics: [] };
  }

  const weightKg =
    parseWeightKg(athlete.icu_weight) ?? parseWeightKg(athlete.weight);
  const timezone = normalizeIanaTimezone(athlete.timezone) ?? undefined;

  const preferredSet = new Set<IntervalsIcuPreferredSport>();
  const sportSettings = Array.isArray(athlete.sportSettings)
    ? athlete.sportSettings
    : [];
  for (const settings of sportSettings) {
    if (!settings || typeof settings !== 'object') continue;
    const types = Array.isArray(settings.types) ? settings.types : [];
    for (const rawType of types) {
      const mapped = mapIntervalsSportTypeToPreferred(rawType);
      if (mapped) preferredSet.add(mapped);
    }
  }

  const fitnessMetrics = mapIntervalsIcuAthleteToSportSettingsMetrics(athlete);

  return {
    ...(weightKg !== undefined ? { weightKg } : {}),
    ...(timezone ? { timezone } : {}),
    preferredSports: Array.from(preferredSet),
    fitnessMetrics,
  };
}
