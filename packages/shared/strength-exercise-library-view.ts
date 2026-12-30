import {
  BUILT_IN_STRENGTH_EXERCISES,
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
  type BuiltInStrengthExercise,
} from "./strength-exercise-catalog";
import type { StrengthExerciseLibrary } from "./strength-exercise-library";
import {
  localizeStrengthExerciseAliases,
  type StrengthExerciseLocaleDict,
} from "./strength-exercise-localization";
import {
  STRENGTH_EQUIPMENT_V2,
  STRENGTH_MUSCLE_GROUPS,
  STRENGTH_MUSCLE_GROUP_SECTIONS,
  STRENGTH_MUSCLE_SECTION_KEYS,
  getStrengthMuscleSection,
  normalizeStrengthEquipment,
  type StrengthEquipmentV2,
  type StrengthMuscleGroup,
  type StrengthMuscleSectionKey,
} from "./strength-exercise-taxonomy";
import type {
  StrengthExerciseIrV1,
  StrengthPrescriptionV1,
} from "./strength-workout-ir";

export {
  STRENGTH_EQUIPMENT_V2,
  STRENGTH_MUSCLE_GROUPS,
  STRENGTH_MUSCLE_GROUP_SECTIONS,
  STRENGTH_MUSCLE_SECTION_KEYS,
  type StrengthEquipmentV2,
  type StrengthMuscleGroup,
  type StrengthMuscleSectionKey,
};

export const STRENGTH_LIBRARY_BODY_PARTS = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "core",
  "other",
  "unclassified",
] as const;

export const STRENGTH_LIBRARY_BODY_PART_FILTERS = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "glutes",
  "core",
  "full_body_cardio",
] as const;

export type StrengthLibraryBodyPartFilter =
  (typeof STRENGTH_LIBRARY_BODY_PART_FILTERS)[number];

export const STRENGTH_LIBRARY_BODY_PART_FILTER_MUSCLES: Readonly<
  Record<StrengthLibraryBodyPartFilter, readonly StrengthMuscleGroup[]>
> = {
  chest: ["chest"],
  back: ["lats", "upper_back", "traps", "lower_back"],
  shoulders: ["shoulders", "neck"],
  arms: ["biceps", "triceps", "forearms"],
  legs: ["quadriceps", "hamstrings", "calves", "adductors", "abductors"],
  glutes: ["glutes"],
  core: ["abdominals"],
  full_body_cardio: ["full_body", "cardio", "other"],
};

export const STRENGTH_LIBRARY_EQUIPMENT = [
  ...STRENGTH_EQUIPMENT_V2,
  "unspecified",
] as const;

export const STRENGTH_LIBRARY_EQUIPMENT_FILTERS = [
  "bodyweight",
  "barbell",
  "dumbbell",
  "machine",
  "cable",
  "kettlebell",
  "other",
] as const;

export type StrengthLibraryEquipmentFilter =
  (typeof STRENGTH_LIBRARY_EQUIPMENT_FILTERS)[number];

export const STRENGTH_LIBRARY_EQUIPMENT_FILTER_VALUES: Readonly<
  Record<StrengthLibraryEquipmentFilter, readonly StrengthLibraryEquipment[]>
> = {
  bodyweight: ["bodyweight"],
  barbell: ["barbell"],
  dumbbell: ["dumbbell"],
  machine: ["machine", "smith_machine"],
  cable: ["cable"],
  kettlebell: ["kettlebell"],
  other: ["resistance_band", "suspension", "plate", "other", "unspecified"],
};

export type StrengthLibraryBodyPart =
  (typeof STRENGTH_LIBRARY_BODY_PARTS)[number];
export type StrengthLibraryEquipment =
  (typeof STRENGTH_LIBRARY_EQUIPMENT)[number];

export type StrengthLibraryFilters = {
  bodyPart: StrengthLibraryBodyPartFilter | StrengthLibraryBodyPart | "all";
  muscleGroup?: StrengthMuscleGroup | "all";
  equipment: StrengthLibraryEquipmentFilter | StrengthLibraryEquipment | "all";
};

export const EMPTY_STRENGTH_LIBRARY_FILTERS: StrengthLibraryFilters = {
  bodyPart: "all",
  muscleGroup: "all",
  equipment: "all",
};

export type StrengthLibraryEntriesOptions = {
  locale?: string;
  localeDict?: StrengthExerciseLocaleDict | null;
  equipmentLabel?: (key: StrengthLibraryEquipment) => string;
  muscleLabel?: (key: StrengthMuscleGroup) => string;
};

export type StrengthLibraryEntry = {
  id: string;
  exercise: StrengthExerciseIrV1;
  personal: boolean;
  label: string;
  builtin: BuiltInStrengthExercise | null;
  bodyPart: StrengthLibraryBodyPart;
  primaryMuscle: StrengthMuscleGroup | null;
  secondaryMuscles: readonly StrengthMuscleGroup[];
  equipment: StrengthLibraryEquipment;
  popularRank: number | null;
  searchText: string;
  searchPrimaryNormalized: string;
  searchAliasesNormalized: readonly string[];
  uses: number;
};

const QUERY_ABBREVIATIONS: Readonly<Record<string, string>> = {
  bb: "barbell",
  db: "dumbbell",
  kb: "kettlebell",
  rdl: "romanian deadlift",
  ohp: "overhead press",
  bw: "bodyweight",
  ez: "ez bar",
  trx: "suspension",
  sldl: "stiff leg deadlift",
  tgu: "turkish get up",
};

function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[（）()\[\]【】「」『』·•\-_/\\,:;'"!?~+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactSearchText(value: string): string {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

function expandSearchTokens(rawQuery: string): string[] {
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) return [];
  const rawTokens = normalized.split(" ").filter(Boolean);
  const expanded: string[] = [];
  for (const token of rawTokens) {
    const replacement = QUERY_ABBREVIATIONS[token];
    if (replacement) {
      expanded.push(...replacement.split(" "));
    } else {
      expanded.push(token);
    }
  }
  return expanded;
}

const CJK_RE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+$/u;

function libraryEquipment(code: string | undefined): StrengthLibraryEquipment {
  if (!code) return "unspecified";
  return normalizeStrengthEquipment(code) ?? "unspecified";
}

function defaultPrescription(text: string): StrengthPrescriptionV1 | null {
  const reps = /^(\d+)(?:-(\d+))? (?:reps|steps)(?:\/side| each)?$/.exec(text);
  if (reps)
    return {
      kind: "REPS",
      repsMin: Number(reps[1]),
      repsMax: Number(reps[2] ?? reps[1]),
      amrap: false,
    };
  const time = /^(\d+)(?:-\d+)?s(?:\/side)?$/.exec(text);
  return time ? { kind: "TIME", durationSeconds: Number(time[1]) } : null;
}

export function standardStrengthLibraryExercises(): StrengthExerciseIrV1[] {
  return BUILT_IN_STRENGTH_EXERCISES.map((exercise) => {
    const prescription = defaultPrescription(exercise.defaultRepsOrDuration);
    return {
      exerciseCode: builtInStrengthExerciseCode(exercise),
      name: exercise.nameEn,
      equipmentCode: exercise.equipment,
      setGroups: prescription
        ? [
            {
              setType: "WORK",
              setCount: exercise.defaultSets,
              prescription,
              load:
                exercise.equipment === "bodyweight" ||
                exercise.equipment === "suspension"
                  ? { kind: "BODYWEIGHT" }
                  : { kind: "OPEN" },
              restSeconds: exercise.defaultRestSeconds,
              effort: {
                kind: "RPE",
                value: Number(exercise.defaultRpe.split("-")[0]),
              },
            },
          ]
        : [],
    };
  });
}

export function strengthLibraryEntries(
  library: StrengthExerciseLibrary,
  label: (exercise: StrengthExerciseIrV1) => string,
  options?: StrengthLibraryEntriesOptions,
): StrengthLibraryEntry[] {
  const entries = new Map(
    standardStrengthLibraryExercises().map((exercise) => [
      exercise.exerciseCode!,
      {
        id: exercise.exerciseCode!,
        exercise,
        personal: false,
      },
    ]),
  );
  for (const preset of library.presets)
    entries.set(preset.id, { ...preset, personal: true });

  const locale = options?.locale;

  return [...entries.values()]
    .map((entry): StrengthLibraryEntry => {
      const builtin = findBuiltInStrengthExercise(entry.exercise);
      const name = label(entry.exercise);
      const primaryMuscle = builtin?.primaryMuscle ?? null;
      const secondaryMuscles = builtin?.secondaryMuscles ?? [];
      const bodyPart: StrengthLibraryBodyPart = primaryMuscle
        ? getStrengthMuscleSection(primaryMuscle)
        : "unclassified";
      const equipment = libraryEquipment(
        builtin?.equipment ?? entry.exercise.equipmentCode,
      );
      const localizedAliases = localizeStrengthExerciseAliases(
        builtin,
        locale,
        options?.localeDict,
      );
      const allAliases = [
        ...(builtin?.aliases ?? []),
        ...localizedAliases,
        builtin?.nameEn,
        builtin?.nameZh,
      ].filter((value): value is string => Boolean(value));

      const equipmentText =
        equipment !== "unspecified"
          ? [equipment.replaceAll("_", " "), options?.equipmentLabel?.(equipment)]
          : [];
      const muscleText = [
        primaryMuscle ? primaryMuscle.replaceAll("_", " ") : null,
        primaryMuscle ? options?.muscleLabel?.(primaryMuscle) : null,
        ...secondaryMuscles.map((m) => m.replaceAll("_", " ")),
        ...secondaryMuscles.map((m) => options?.muscleLabel?.(m)),
        builtin?.subMuscle?.replaceAll("_", " "),
      ];

      const searchParts = [
        name,
        entry.id,
        builtin?.id,
        ...allAliases,
        ...equipmentText,
        ...muscleText,
        builtin?.movementPattern,
      ].filter((value): value is string => Boolean(value));

      return {
        ...entry,
        label: name,
        builtin,
        bodyPart,
        primaryMuscle,
        secondaryMuscles,
        equipment,
        popularRank: builtin?.popularRank ?? null,
        searchText: normalizeSearchText(searchParts.join(" ")),
        searchPrimaryNormalized: normalizeSearchText(name),
        searchAliasesNormalized: [
          ...new Set(allAliases.map(normalizeSearchText).filter(Boolean)),
        ],
        uses: library.usage[entry.id] ?? 0,
      };
    })
    .sort((a, b) => {
      return (
        Number(b.personal) - Number(a.personal) ||
        b.uses - a.uses ||
        (a.popularRank ?? Number.MAX_SAFE_INTEGER) -
          (b.popularRank ?? Number.MAX_SAFE_INTEGER) ||
        a.label.localeCompare(b.label, locale)
      );
    });
}

function scoreSearchMatch(
  entry: StrengthLibraryEntry,
  normalizedQuery: string,
  compactQuery: string,
  expandedTokens: readonly string[],
): number {
  const compactPrimary = entry.searchPrimaryNormalized.replace(/\s+/g, "");
  if (
    entry.searchPrimaryNormalized === normalizedQuery ||
    compactPrimary === compactQuery ||
    entry.id.toLowerCase() === normalizedQuery
  ) {
    return 100;
  }
  for (const alias of entry.searchAliasesNormalized) {
    if (alias === normalizedQuery || alias.replace(/\s+/g, "") === compactQuery)
      return 92;
  }
  if (
    entry.searchPrimaryNormalized.startsWith(normalizedQuery) ||
    compactPrimary.startsWith(compactQuery)
  ) {
    return 82;
  }
  for (const alias of entry.searchAliasesNormalized) {
    if (
      alias.startsWith(normalizedQuery) ||
      alias.replace(/\s+/g, "").startsWith(compactQuery)
    ) {
      return 74;
    }
  }
  if (
    entry.searchPrimaryNormalized.includes(normalizedQuery) ||
    compactPrimary.includes(compactQuery)
  ) {
    return 66;
  }
  for (const alias of entry.searchAliasesNormalized) {
    if (
      alias.includes(normalizedQuery) ||
      alias.replace(/\s+/g, "").includes(compactQuery)
    ) {
      return 58;
    }
  }

  const compactHaystack = entry.searchText.replace(/\s+/g, "");
  if (
    expandedTokens.length > 0 &&
    expandedTokens.every(
      (token) =>
        entry.searchText.includes(token) || compactHaystack.includes(token),
    )
  ) {
    return 46;
  }

  // Compound CJK query fallback (e.g., "俯身划船" matching "俯身杠铃划船").
  if (
    expandedTokens.length === 1 &&
    CJK_RE.test(compactQuery) &&
    compactQuery.length >= 4
  ) {
    const chunks: string[] = [];
    for (let i = 0; i < compactQuery.length - 1; i += 2) {
      chunks.push(compactQuery.slice(i, i + 2));
    }
    if (compactQuery.length % 2 === 1) {
      chunks.push(compactQuery.slice(-2));
    }
    if (chunks.every((chunk) => compactHaystack.includes(chunk))) {
      return 34;
    }
  }

  return 0;
}

export function isStrengthLibraryUnfiltered(
  query: string,
  filters: StrengthLibraryFilters,
): boolean {
  return (
    !query.trim() &&
    filters.bodyPart === "all" &&
    (!filters.muscleGroup || filters.muscleGroup === "all") &&
    filters.equipment === "all"
  );
}

function matchesBodyPartFilter(
  entry: StrengthLibraryEntry,
  bodyPart: StrengthLibraryFilters["bodyPart"],
): boolean {
  if (bodyPart === "all") return true;
  if (bodyPart in STRENGTH_LIBRARY_BODY_PART_FILTER_MUSCLES) {
    const allowed =
      STRENGTH_LIBRARY_BODY_PART_FILTER_MUSCLES[
        bodyPart as StrengthLibraryBodyPartFilter
      ];
    return entry.primaryMuscle != null && allowed.includes(entry.primaryMuscle);
  }
  return entry.bodyPart === bodyPart;
}

function matchesEquipmentFilter(
  entry: StrengthLibraryEntry,
  equipment: StrengthLibraryFilters["equipment"],
): boolean {
  if (equipment === "all") return true;
  if (equipment in STRENGTH_LIBRARY_EQUIPMENT_FILTER_VALUES) {
    const allowed =
      STRENGTH_LIBRARY_EQUIPMENT_FILTER_VALUES[
        equipment as StrengthLibraryEquipmentFilter
      ];
    return allowed.includes(entry.equipment);
  }
  return entry.equipment === equipment;
}

export function filterStrengthLibraryEntries(
  entries: readonly StrengthLibraryEntry[],
  query: string,
  filters: StrengthLibraryFilters,
): StrengthLibraryEntry[] {
  const muscleGroup = filters.muscleGroup ?? "all";
  const byFacet = entries.filter(
    (entry) =>
      matchesBodyPartFilter(entry, filters.bodyPart) &&
      (muscleGroup === "all" || entry.primaryMuscle === muscleGroup) &&
      matchesEquipmentFilter(entry, filters.equipment),
  );

  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return byFacet;

  const compactQuery = compactSearchText(query);
  const expandedTokens = expandSearchTokens(query);

  const scored: { entry: StrengthLibraryEntry; score: number }[] = [];
  for (const entry of byFacet) {
    const score = scoreSearchMatch(
      entry,
      normalizedQuery,
      compactQuery,
      expandedTokens,
    );
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.entry.personal) - Number(a.entry.personal) ||
      b.entry.uses - a.entry.uses ||
      (a.entry.popularRank ?? Number.MAX_SAFE_INTEGER) -
        (b.entry.popularRank ?? Number.MAX_SAFE_INTEGER) ||
      a.entry.label.localeCompare(b.entry.label),
  );

  return scored.map((item) => item.entry);
}
