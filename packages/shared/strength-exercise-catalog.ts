import {
  BUILT_IN_STRENGTH_EXERCISES,
  type BuiltInStrengthExercise,
} from "./strength-exercise-catalog-data";
import {
  getStrengthExerciseCode,
  getStrengthExerciseKey,
  type StrengthExerciseKey,
} from "./strength-catalog";

export {
  BUILT_IN_STRENGTH_EXERCISES,
  type BuiltInStrengthExercise,
} from "./strength-exercise-catalog-data";

import { LEGACY_STRENGTH_CATALOG_IDS } from "./strength-exercise-catalog-legacy";

const byId = new Map(
  BUILT_IN_STRENGTH_EXERCISES.map((exercise) => [exercise.id, exercise]),
);
const legacyCodes = new Map<string, string>(
  Object.entries(LEGACY_STRENGTH_CATALOG_IDS).map(([key, id]) => [
    id,
    getStrengthExerciseCode(key as StrengthExerciseKey),
  ]),
);
const byLegacyCode = new Map(
  [...legacyCodes].map(([id, code]) => [code, byId.get(id)!]),
);
const byName = new Map(
  BUILT_IN_STRENGTH_EXERCISES.flatMap((exercise) =>
    [exercise.nameEn, exercise.nameZh].map(
      (name) => [name.trim().toLowerCase(), exercise] as const,
    ),
  ),
);

export function builtInStrengthExerciseCode(
  exercise: BuiltInStrengthExercise,
): string {
  return legacyCodes.get(exercise.id) ?? exercise.id;
}

export function findBuiltInStrengthExercise(exercise: {
  exerciseCode?: string;
  name: string;
}): BuiltInStrengthExercise | null {
  if (exercise.exerciseCode?.trim().startsWith("custom_")) return null;
  const code = exercise.exerciseCode?.trim();
  const exact = code ? (byId.get(code) ?? byLegacyCode.get(code)) : undefined;
  if (exact) return exact;
  const name = byName.get(exercise.name.trim().toLowerCase());
  if (name) return name;
  const key = getStrengthExerciseKey(exercise);
  return key ? (byId.get(LEGACY_STRENGTH_CATALOG_IDS[key]) ?? null) : null;
}
