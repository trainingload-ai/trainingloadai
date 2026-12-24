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
 * Resolve the AI-facing sport label for an activity.
 * When `sportType` is `UNKNOWN` (or absent) but `sportDefinitionCode` holds a
 * concrete catalog code (e.g. `STRENGTH_TRAINING`, `INDOOR_CYCLING`, `WALKING`,
 * `E_BIKING`, `SOCCER`, `YOGA`, `HIKING`, `PADEL`), surface the concrete sport
 * instead of raw `UNKNOWN`.
 */
export function resolveEffectiveAiSportType(
  sportType: string | null | undefined,
  sportDefinitionCode: string | null | undefined,
): string {
  const rawType = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (rawType && rawType !== 'UNKNOWN') {
    return rawType;
  }
  const rawDef = String(sportDefinitionCode ?? '')
    .trim()
    .toUpperCase();
  if (rawDef && rawDef !== 'OTHER' && rawDef !== 'UNKNOWN') {
    return DEFINITION_CODE_TO_AI_SPORT_TYPE[rawDef] ?? rawDef;
  }
  return rawType || 'UNKNOWN';
}
