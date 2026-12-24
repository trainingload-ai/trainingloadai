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

function normalizeCodeLookup(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeNameLookup(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[（）()\[\]·•\-_/\\,:;'"!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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

const byNormalizedCode = new Map<string, BuiltInStrengthExercise>();
for (const exercise of BUILT_IN_STRENGTH_EXERCISES) {
  byNormalizedCode.set(normalizeCodeLookup(exercise.id), exercise);
}
for (const [key, id] of Object.entries(LEGACY_STRENGTH_CATALOG_IDS)) {
  const exercise = byId.get(id);
  if (!exercise) continue;
  byNormalizedCode.set(normalizeCodeLookup(key), exercise);
  byNormalizedCode.set(
    normalizeCodeLookup(getStrengthExerciseCode(key as StrengthExerciseKey)),
    exercise,
  );
}

// Primary names take precedence over aliases; higher popularity breaks alias ties.
const byExactName = new Map<string, BuiltInStrengthExercise>();
const sortedByPopularity = [...BUILT_IN_STRENGTH_EXERCISES].sort(
  (a, b) =>
    (a.popularRank ?? Number.MAX_SAFE_INTEGER) -
    (b.popularRank ?? Number.MAX_SAFE_INTEGER),
);

for (const exercise of sortedByPopularity) {
  for (const name of [exercise.nameEn, exercise.nameZh]) {
    const rawKey = name.trim().toLowerCase();
    const normKey = normalizeNameLookup(name);
    if (rawKey && !byExactName.has(rawKey)) byExactName.set(rawKey, exercise);
    if (normKey && !byExactName.has(normKey))
      byExactName.set(normKey, exercise);
  }
}

for (const exercise of sortedByPopularity) {
  for (const alias of exercise.aliases ?? []) {
    const rawKey = alias.trim().toLowerCase();
    const normKey = normalizeNameLookup(alias);
    if (rawKey && !byExactName.has(rawKey)) byExactName.set(rawKey, exercise);
    if (normKey && !byExactName.has(normKey))
      byExactName.set(normKey, exercise);
  }
}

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
  if (code) {
    const exact =
      byId.get(code) ??
      byLegacyCode.get(code) ??
      byNormalizedCode.get(normalizeCodeLookup(code));
    if (exact) return exact;
  }
  const trimmedName = exercise.name.trim().toLowerCase();
  if (trimmedName) {
    const byName =
      byExactName.get(trimmedName) ??
      byExactName.get(normalizeNameLookup(exercise.name));
    if (byName) return byName;
  }
  const key = getStrengthExerciseKey(exercise);
  return key ? (byId.get(LEGACY_STRENGTH_CATALOG_IDS[key]) ?? null) : null;
}
