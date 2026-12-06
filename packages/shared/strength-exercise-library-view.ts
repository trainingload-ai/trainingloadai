import {
  BUILT_IN_STRENGTH_EXERCISES,
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
} from "./strength-exercise-catalog";
import type { StrengthExerciseLibrary } from "./strength-exercise-library";
import { getStrengthEquipmentKey } from "./strength-catalog";
import type {
  StrengthExerciseIrV1,
  StrengthPrescriptionV1,
} from "./strength-workout-ir";

export const STRENGTH_LIBRARY_BODY_PARTS = [
  "chest",
  "back",
  "shoulders",
  "arms",
  "legs",
  "core",
  "unclassified",
] as const;
export const STRENGTH_LIBRARY_EQUIPMENT = [
  "bodyweight",
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "cable",
  "resistance_band",
  "pull_up_bar",
  "suspension_trainer",
  "bench",
  "medicine_ball",
  "box",
  "unspecified",
] as const;
export type StrengthLibraryBodyPart =
  (typeof STRENGTH_LIBRARY_BODY_PARTS)[number];
export type StrengthLibraryEquipment =
  (typeof STRENGTH_LIBRARY_EQUIPMENT)[number];
export type StrengthLibraryFilters = {
  bodyPart: StrengthLibraryBodyPart | "all";
  equipment: StrengthLibraryEquipment | "all";
};
export const EMPTY_STRENGTH_LIBRARY_FILTERS: StrengthLibraryFilters = {
  bodyPart: "all",
  equipment: "all",
};

const muscleBodyPart: Record<string, StrengthLibraryBodyPart> = {
  Chest: "chest",
  "Upper Chest": "chest",
  "Lower Chest": "chest",
  "Lower Back": "back",
  "Mid-Back": "back",
  Lats: "back",
  "Upper Back": "back",
  "Upper Traps": "back",
  "Lower Traps": "back",
  "Front Delts": "shoulders",
  "Side Delts": "shoulders",
  "Rear Delts": "shoulders",
  "Rotator Cuff": "shoulders",
  Triceps: "arms",
  Biceps: "arms",
  Brachialis: "arms",
  Forearms: "arms",
  Quadriceps: "legs",
  Adductors: "legs",
  Glutes: "legs",
  Hamstrings: "legs",
  "Glute Medius": "legs",
  Calves: "legs",
  Soleus: "legs",
  "Tibialis Anterior": "legs",
  "Ankle Mobility": "legs",
  Peroneals: "legs",
  "Foot Intrinsics": "legs",
  "Hip Flexors": "legs",
  "Hip Mobility": "legs",
  Core: "core",
  Obliques: "core",
  Abs: "core",
};

function libraryEquipment(code: string | undefined): StrengthLibraryEquipment {
  if (!code) return "unspecified";
  const normalized = code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
  return (STRENGTH_LIBRARY_EQUIPMENT as readonly string[]).includes(normalized)
    ? (normalized as StrengthLibraryEquipment)
    : (getStrengthEquipmentKey(code) ?? "unspecified");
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
  // A bounded timer starts at the lower end; the complete recommendation remains visible.
  return time ? { kind: "TIME", durationSeconds: Number(time[1]) } : null;
}

export function standardStrengthLibraryExercises(): StrengthExerciseIrV1[] {
  return BUILT_IN_STRENGTH_EXERCISES.map((exercise) => {
    const prescription = defaultPrescription(exercise.defaultRepsOrDuration);
    return {
      exerciseCode: builtInStrengthExerciseCode(exercise),
      name: exercise.nameEn,
      equipmentCode: exercise.equipment
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_"),
      setGroups: prescription
        ? [
            {
              setType: "WORK",
              setCount: exercise.defaultSets,
              prescription,
              load: [
                "Bodyweight",
                "Pull-up Bar",
                "Suspension Trainer",
                "Box",
              ].includes(exercise.equipment)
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
) {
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
  return [...entries.values()]
    .map((entry) => {
      const builtin = findBuiltInStrengthExercise(entry.exercise);
      const name = label(entry.exercise);
      return {
        ...entry,
        label: name,
        builtin,
        bodyPart: builtin
          ? (muscleBodyPart[builtin.primaryMuscle] ?? "unclassified")
          : "unclassified",
        equipment: libraryEquipment(
          builtin?.equipment ?? entry.exercise.equipmentCode,
        ),
        searchText: [
          name,
          entry.id,
          builtin?.id,
          builtin?.nameEn,
          builtin?.nameZh,
          builtin?.primaryMuscle,
          builtin?.equipment,
          builtin?.movementPattern,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
        uses: library.usage[entry.id] ?? 0,
      };
    })
    .sort(
      (a, b) =>
        Number(b.personal) - Number(a.personal) ||
        b.uses - a.uses ||
        a.label.localeCompare(b.label),
    );
}

export function filterStrengthLibraryEntries(
  entries: ReturnType<typeof strengthLibraryEntries>,
  query: string,
  filters: StrengthLibraryFilters,
) {
  const search = query.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (!search || entry.searchText.includes(search)) &&
      (filters.bodyPart === "all" || entry.bodyPart === filters.bodyPart) &&
      (filters.equipment === "all" || entry.equipment === filters.equipment),
  );
}
