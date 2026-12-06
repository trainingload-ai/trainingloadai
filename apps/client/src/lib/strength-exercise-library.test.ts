import {
  BUILT_IN_STRENGTH_EXERCISES,
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
} from "@shared/strength-exercise-catalog";
import {
  parseStrengthExercisePreset,
  strengthLibraryExerciseId,
} from "@shared/strength-exercise-library";
import { getStrengthExerciseKey } from "@shared/strength-catalog";
import { describe, expect, it } from "vitest";
import {
  emptyStrengthExerciseLibrary,
  applyStrengthLibraryOperations,
} from "@shared/strength-exercise-library";
import {
  standardStrengthLibraryExercises,
  strengthLibraryEntries,
  filterStrengthLibraryEntries,
  EMPTY_STRENGTH_LIBRARY_FILTERS,
} from "./strength-exercise-library";

describe("strength exercise library", () => {
  it("classifies all 150 built-ins and combines body, equipment and bilingual text filters", () => {
    const entries = strengthLibraryEntries(
      emptyStrengthExerciseLibrary(),
      (exercise) => exercise.name,
    );
    expect(
      entries.every(
        (entry) =>
          entry.bodyPart !== "unclassified" &&
          entry.equipment !== "unspecified",
      ),
    ).toBe(true);
    expect(
      filterStrengthLibraryEntries(entries, " 杠铃背蹲 ", {
        bodyPart: "legs",
        equipment: "barbell",
      }).map((entry) => entry.id),
    ).toEqual(["barbell_back_squat"]);
    expect(
      filterStrengthLibraryEntries(entries, "杠铃背蹲", {
        bodyPart: "chest",
        equipment: "barbell",
      }),
    ).toEqual([]);
    expect(
      filterStrengthLibraryEntries(entries, "杠铃背蹲", {
        bodyPart: "legs",
        equipment: "dumbbell",
      }),
    ).toEqual([]);
    expect(
      filterStrengthLibraryEntries(entries, "", EMPTY_STRENGTH_LIBRARY_FILTERS),
    ).toEqual(entries);
  });
  it("inherits standard preset categories, retains unknown custom actions and preserves usage order while filtering", () => {
    const standards = standardStrengthLibraryExercises();
    const squat = standards.find(
      (entry) => entry.exerciseCode === "barbell_back_squat",
    )!;
    const library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        { id: "squat", kind: "SAVE", exercise: squat },
        {
          id: "custom",
          kind: "SAVE",
          exercise: {
            name: "My drill",
            exerciseCode: "custom_drill",
            setGroups: [],
          },
        },
        { id: "use-front", kind: "USE", exerciseIds: ["barbell-front-squat"] },
      ],
    );
    const entries = strengthLibraryEntries(
      library,
      (exercise) => exercise.name,
    );
    const legs = filterStrengthLibraryEntries(entries, "", {
      bodyPart: "legs",
      equipment: "barbell",
    });
    expect(legs[1].id).toBe("barbell-front-squat");
    expect(legs[0]).toMatchObject({ id: "barbell_back_squat", personal: true });
    expect(
      filterStrengthLibraryEntries(entries, "My drill", {
        bodyPart: "unclassified",
        equipment: "unspecified",
      }),
    ).toHaveLength(1);
    expect(
      filterStrengthLibraryEntries(
        entries,
        "My drill",
        EMPTY_STRENGTH_LIBRARY_FILTERS,
      ),
    ).toHaveLength(1);
  });
  it("uses every stable catalogue identity, including actions without quick presets", () => {
    const exercises = standardStrengthLibraryExercises();
    expect(exercises).toHaveLength(150);
    expect(
      new Set(exercises.map((exercise) => exercise.exerciseCode)).size,
    ).toBe(150);
    expect(
      exercises.find((exercise) => exercise.exerciseCode === "squat")
        ?.setGroups[0].load.kind,
    ).toBe("BODYWEIGHT");
  });
  it("orders personal presets before built-ins and sorts both by completed uses", () => {
    const standards = standardStrengthLibraryExercises();
    const squat = standards[0];
    const library = applyStrengthLibraryOperations(
      emptyStrengthExerciseLibrary(),
      [
        { id: "save-squat", kind: "SAVE", exercise: squat },
        {
          id: "save-custom",
          kind: "SAVE",
          exercise: {
            name: "My drill",
            exerciseCode: "custom_drill",
            setGroups: [],
          },
        },
        { id: "use-custom", kind: "USE", exerciseIds: ["custom_drill"] },
        { id: "use-deadlift", kind: "USE", exerciseIds: ["deadlift"] },
      ],
    );
    const entries = strengthLibraryEntries(
      library,
      (exercise) => exercise.name,
    );
    expect(entries.slice(0, 2).map((entry) => entry.id)).toEqual([
      "custom_drill",
      squat.exerciseCode,
    ]);
    expect(entries[2].id).toBe("deadlift");
    expect(
      entries.filter((entry) => entry.id === squat.exerciseCode),
    ).toHaveLength(1);
  });
  it("accepts every supplied standard identity without merging distinct variants", () => {
    const exercises = standardStrengthLibraryExercises();
    for (const builtin of BUILT_IN_STRENGTH_EXERCISES) {
      const code = builtInStrengthExerciseCode(builtin);
      const exercise = exercises.find((entry) => entry.exerciseCode === code)!;
      expect(parseStrengthExercisePreset(exercise).exerciseCode).toBe(code);
      expect(
        strengthLibraryExerciseId({
          exerciseCode: builtin.id,
          name: builtin.nameEn,
        }),
      ).toBe(code);
      expect(
        findBuiltInStrengthExercise({ exerciseCode: code, name: "" })?.id,
      ).toBe(builtin.id);
    }
    expect(
      strengthLibraryExerciseId({
        exerciseCode: "split-squat",
        name: "Split Squat",
      }),
    ).toBe("split_squat");
    expect(
      strengthLibraryExerciseId({
        exerciseCode: "bulgarian-split-squat",
        name: "Bulgarian Split Squat",
      }),
    ).toBe("bulgarian-split-squat");
    expect(
      getStrengthExerciseKey({
        exerciseCode: "bulgarian-split-squat",
        name: "Split Squat",
      }),
    ).toBeNull();
    expect(
      strengthLibraryExerciseId({
        exerciseCode: "custom_named_squat",
        name: "Barbell Back Squat",
      }),
    ).toBe("custom_named_squat");
  });
  it("imports supported defaults and keeps unsupported recommendations out of numeric set values", () => {
    const exercises = standardStrengthLibraryExercises();
    expect(
      exercises.find((entry) => entry.exerciseCode === "barbell_back_squat")
        ?.setGroups[0],
    ).toMatchObject({
      setCount: 4,
      prescription: { kind: "REPS", repsMin: 5, repsMax: 8 },
      restSeconds: 150,
      effort: { kind: "RPE", value: 7 },
    });
    expect(
      exercises.find((entry) => entry.exerciseCode === "side_plank")
        ?.setGroups[0].prescription,
    ).toEqual({ kind: "TIME", durationSeconds: 30 });
    expect(
      exercises.find((entry) => entry.exerciseCode === "farmers-walk")
        ?.setGroups,
    ).toEqual([]);
    expect(
      exercises.find((entry) => entry.exerciseCode === "spanish-squat")
        ?.setGroups,
    ).toEqual([]);
  });
});
