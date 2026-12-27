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
 * Fine-grained sport definitions whose coaching semantics are distinct from
 * their coarse storage bucket (for example, `RUN` + `WALKING` or `HIKING`
 * must never be described to athletes as running).
 */
const DISTINCT_SEMANTIC_DEFINITION_OVERRIDES: Record<string, string> = {
  WALKING: 'WALKING',
  INDOOR_WALKING: 'WALKING',
  HIKING: 'HIKING',
  E_BIKING: 'E_BIKING',
  STRETCHING: 'STRETCHING',
  FLEXIBILITY_TRAINING: 'STRETCHING',
  MOBILITY: 'STRETCHING',
  YOGA: 'YOGA',
  PILATES: 'PILATES',
};

/**
 * Resolve the AI-facing sport label for an activity.
 * 1. If `sportDefinitionCode` represents a semantically distinct activity from
 *    its coarse bucket (e.g. `WALKING`, `INDOOR_WALKING`, `HIKING` stored under
 *    coarse `RUN`), surface the specific semantic label immediately so LLMs
 *    never misclassify walks/hikes as runs.
 * 2. Otherwise, when `sportType` is concrete (not `UNKNOWN`), return it.
 * 3. When `sportType` is `UNKNOWN` (or absent) and `sportDefinitionCode` holds
 *    a concrete catalog code, map/surface that code instead of `UNKNOWN`.
 */
export function resolveEffectiveAiSportType(
  sportType: string | null | undefined,
  sportDefinitionCode: string | null | undefined,
): string {
  const rawDef = String(sportDefinitionCode ?? '')
    .trim()
    .toUpperCase();
  if (rawDef && DISTINCT_SEMANTIC_DEFINITION_OVERRIDES[rawDef]) {
    return DISTINCT_SEMANTIC_DEFINITION_OVERRIDES[rawDef];
  }
  const rawType = String(sportType ?? '')
    .trim()
    .toUpperCase();
  if (rawType && rawType !== 'UNKNOWN') {
    return rawType;
  }
  if (rawDef && rawDef !== 'OTHER' && rawDef !== 'UNKNOWN') {
    return DEFINITION_CODE_TO_AI_SPORT_TYPE[rawDef] ?? rawDef;
  }
  return rawType || 'UNKNOWN';
}
