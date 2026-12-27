import {
  BUILT_IN_STRENGTH_EXERCISES,
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
} from "@shared/strength-exercise-catalog";
import { LEGACY_STRENGTH_CATALOG_IDS } from "@shared/strength-exercise-catalog-legacy";
import {
  STRENGTH_EXERCISE_LOCALES,
  loadStrengthExerciseLocaleDict,
  localizeStrengthExerciseName,
} from "@shared/strength-exercise-localization";
import {
  STRENGTH_EQUIPMENT_V2,
  STRENGTH_MUSCLE_GROUPS,
  normalizeStrengthEquipment,
} from "@shared/strength-exercise-taxonomy";
import {
  ANATOMY_CONTOUR_PATHS,
  ANATOMY_MUSCLE_PATHS,
  ANATOMY_SILHOUETTE_PATHS,
  resolveAnatomyBadgeSide,
} from "@shared/strength-muscle-anatomy-paths";
import {
  applyStrengthLibraryOperations,
  emptyStrengthExerciseLibrary,
  parseStrengthExercisePreset,
  strengthLibraryExerciseId,
} from "@shared/strength-exercise-library";
import {
  getStrengthExerciseCode,
  getStrengthExerciseKey,
  type StrengthExerciseKey,
} from "@shared/strength-catalog";
import frozenV1Ids from "@shared/catalog/frozen-v1-exercise-ids.json";
import { describe, expect, it } from "vitest";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  STRENGTH_LIBRARY_BODY_PART_FILTERS,
  STRENGTH_LIBRARY_BODY_PART_FILTER_MUSCLES,
  STRENGTH_LIBRARY_EQUIPMENT_FILTERS,
  STRENGTH_LIBRARY_EQUIPMENT_FILTER_VALUES,
  filterStrengthLibraryEntries,
  standardStrengthLibraryExercises,
  strengthLibraryEntries,
} from "./strength-exercise-library";

describe("strength exercise library v2", () => {
  it("enforces all three freeze gates: 150 v1 IDs, 22 legacy codes, and custom_* protection", () => {
    const idSet = new Set(BUILT_IN_STRENGTH_EXERCISES.map((ex) => ex.id));
    expect(BUILT_IN_STRENGTH_EXERCISES.length).toBeGreaterThanOrEqual(360);
    expect(idSet.size).toBe(BUILT_IN_STRENGTH_EXERCISES.length);

    // Gate 1: All 150 v1 IDs permanently intact
    expect(frozenV1Ids).toHaveLength(150);
    for (const id of frozenV1Ids) {
      expect(idSet.has(id)).toBe(true);
    }

    // Gate 2: All 22 legacy StrengthExerciseKey mappings & storage codes unchanged
    const legacyEntries = Object.entries(LEGACY_STRENGTH_CATALOG_IDS) as [
      StrengthExerciseKey,
      string,
    ][];
    expect(legacyEntries).toHaveLength(22);
    for (const [legacyKey, csvId] of legacyEntries) {
      const builtin = BUILT_IN_STRENGTH_EXERCISES.find((ex) => ex.id === csvId);
      expect(builtin).toBeDefined();
      expect(builtInStrengthExerciseCode(builtin!)).toBe(
        getStrengthExerciseCode(legacyKey),
      );
    }

    // Gate 3: custom_* is never hijacked by built-in names or aliases
    expect(
      findBuiltInStrengthExercise({
        exerciseCode: "custom_my_bench",
        name: "Barbell Bench Press",
      }),
    ).toBeNull();
    expect(
      getStrengthExerciseKey({
        exerciseCode: "custom_my_squat",
        name: "杠铃深蹲",
      }),
    ).toBeNull();
    expect(
      strengthLibraryExerciseId({
        exerciseCode: "custom_named_squat",
        name: "Barbell Back Squat",
      }),
    ).toBe("custom_named_squat");
    expect(
      localizeStrengthExerciseName(
        { exerciseCode: "custom_my_press", name: "My Custom Press" },
        "zh",
      ),
    ).toBe("My Custom Press");
  });

  it("enforces 11 canonical equipment, 20 canonical muscle groups, legacy normalization, and 0 empty prescriptions", () => {
    const equipSet = new Set<string>(STRENGTH_EQUIPMENT_V2);
    const muscleSet = new Set<string>(STRENGTH_MUSCLE_GROUPS);
    const muscleCounts = new Map<string, number>();

    for (const ex of BUILT_IN_STRENGTH_EXERCISES) {
      expect(equipSet.has(ex.equipment)).toBe(true);
      expect(muscleSet.has(ex.primaryMuscle)).toBe(true);
      muscleCounts.set(
        ex.primaryMuscle,
        (muscleCounts.get(ex.primaryMuscle) ?? 0) + 1,
      );
      for (const sec of ex.secondaryMuscles) {
        expect(muscleSet.has(sec)).toBe(true);
        expect(sec).not.toBe(ex.primaryMuscle);
      }
    }

    // All 20 muscle groups populated (including formerly empty full_body, cardio, neck)
    for (const muscle of STRENGTH_MUSCLE_GROUPS) {
      expect(muscleCounts.get(muscle) ?? 0).toBeGreaterThan(0);
    }

    // Legacy equipment normalization
    expect(normalizeStrengthEquipment("pull_up_bar")).toBe("bodyweight");
    expect(normalizeStrengthEquipment("suspension_trainer")).toBe("suspension");
    expect(normalizeStrengthEquipment("medicine_ball")).toBe("other");
    expect(normalizeStrengthEquipment("box")).toBe("other");
    expect(normalizeStrengthEquipment("bench")).toBe("other");
    expect(normalizeStrengthEquipment("Smith Machine")).toBe("smith_machine");
    expect(normalizeStrengthEquipment("Weight Plate")).toBe("plate");

    // 5 formerly broken prescriptions are now valid, and 100% of built-ins have default setGroups
    const exercises = standardStrengthLibraryExercises();
    expect(exercises).toHaveLength(BUILT_IN_STRENGTH_EXERCISES.length);
    for (const fixedId of [
      "spanish-squat",
      "short-foot-exercise",
      "farmers-walk",
      "suitcase-carry",
      "sled-push",
    ]) {
      const ex = exercises.find((item) => item.exerciseCode === fixedId);
      expect(ex?.setGroups.length).toBeGreaterThan(0);
    }
    expect(exercises.every((ex) => ex.setGroups.length > 0)).toBe(true);
  });

  it("ranks popular Top 20 first for new users and hits 20/20 Owner popular exercises in both Chinese and English search", async () => {
    const zhDict = await loadStrengthExerciseLocaleDict("zh");
    const enDict = await loadStrengthExerciseLocaleDict("en");

    const zhEntries = strengthLibraryEntries(
      emptyStrengthExerciseLibrary(),
      (exercise) => localizeStrengthExerciseName(exercise, "zh", zhDict),
      { locale: "zh", localeDict: zhDict },
    );
    const enEntries = strengthLibraryEntries(
      emptyStrengthExerciseLibrary(),
      (exercise) => localizeStrengthExerciseName(exercise, "en", enDict),
      { locale: "en", localeDict: enDict },
    );

    // Top 20 ordered by popularRank 1..20 when unfiltered
    expect(zhEntries.slice(0, 20).map((e) => e.popularRank)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    expect(enEntries[0].builtin?.id).toBe("barbell-bench-press");

    // Owner's 20 popular exercises: Chinese & English common search queries must hit 20/20 in Top 3!
    const top20Cases: readonly [expectedId: string, zhQuery: string, enQuery: string][] = [
      ["barbell-bench-press", "杠铃卧推", "bb bench press"],
      ["dumbbell-bench-press", "哑铃卧推", "db bench press"],
      ["barbell-bent-over-row", "俯身划船", "barbell row"],
      ["dumbbell-bicep-curl", "二头弯举", "db bicep curl"],
      ["cable-chest-fly", "绳索夹胸", "cable crossover"],
      ["conventional-deadlift", "杠铃硬拉", "barbell deadlift"],
      ["face-pull", "绳索面拉", "face pull"],
      ["hammer-curl", "锤式弯举", "hammer curl"],
      ["incline-dumbbell-press", "上斜卧推", "incline dumbbell bench press"],
      ["lat-pulldown", "高位下拉", "lat pulldown"],
      ["dumbbell-lateral-raise", "侧平举", "lateral raise"],
      ["leg-extension", "腿屈伸", "leg extension"],
      ["leg-press", "腿举", "leg press"],
      ["lying-leg-curl", "俯卧腿弯举", "lying leg curl"],
      ["seated-cable-row", "V把", "v-grip row"],
      ["seated-leg-curl", "坐姿腿弯举", "seated leg curl"],
      ["dumbbell-shoulder-press", "肩推", "db shoulder press"],
      ["barbell-back-squat", "杠铃深蹲", "bb squat"],
      ["triceps-pushdown", "三头肌下压", "triceps pushdown"],
      ["triceps-rope-pushdown", "三头肌绳索下压", "triceps rope pushdown"],
    ];

    for (const [expectedId, zhQuery, enQuery] of top20Cases) {
      const zhHits = filterStrengthLibraryEntries(
        zhEntries,
        zhQuery,
        EMPTY_STRENGTH_LIBRARY_FILTERS,
      );
      expect(
        zhHits.slice(0, 3).map((e) => e.builtin?.id),
        `Chinese query "${zhQuery}" should rank "${expectedId}" in top 3`,
      ).toContain(expectedId);

      const enHits = filterStrengthLibraryEntries(
        enEntries,
        enQuery,
        EMPTY_STRENGTH_LIBRARY_FILTERS,
      );
      expect(
        enHits.slice(0, 3).map((e) => e.builtin?.id),
        `English query "${enQuery}" should rank "${expectedId}" in top 3`,
      ).toContain(expectedId);
    }
  });

  it("loads all 10 locale shards with 100% coverage and localizes non-EN/ZH and zh-hant accurately", async () => {
    for (const locale of STRENGTH_EXERCISE_LOCALES) {
      const dict = await loadStrengthExerciseLocaleDict(locale);
      for (const ex of BUILT_IN_STRENGTH_EXERCISES) {
        expect(
          dict[ex.id]?.name?.trim().length ?? 0,
          `${locale} missing ${ex.id}`,
        ).toBeGreaterThan(0);
      }
    }

    const zhHant = await loadStrengthExerciseLocaleDict("zh-hant");
    const ja = await loadStrengthExerciseLocaleDict("ja");
    const ko = await loadStrengthExerciseLocaleDict("ko");
    const de = await loadStrengthExerciseLocaleDict("de");

    expect(
      localizeStrengthExerciseName(
        { exerciseCode: "barbell_back_squat", name: "Barbell Back Squat" },
        "zh-TW",
        zhHant,
      ),
    ).toContain("槓鈴");
    expect(
      localizeStrengthExerciseName(
        { exerciseCode: "triceps-pushdown", name: "Triceps Pushdown (Cable)" },
        "ja",
        ja,
      ),
    ).toContain("トライセプス");
    expect(
      localizeStrengthExerciseName(
        { exerciseCode: "triceps-pushdown", name: "Triceps Pushdown (Cable)" },
        "ko",
        ko,
      ),
    ).toContain("트라이셉스");
    expect(
      localizeStrengthExerciseName(
        { exerciseCode: "barbell-bench-press", name: "Barbell Bench Press" },
        "de",
        de,
      ),
    ).toContain("Bankdrücken");
  });

  it("provides SVG anatomy paths for all 20 muscle groups", () => {
    expect(ANATOMY_SILHOUETTE_PATHS.front.length).toBeGreaterThan(0);
    expect(ANATOMY_SILHOUETTE_PATHS.back.length).toBeGreaterThan(0);
    expect(ANATOMY_CONTOUR_PATHS.front.length).toBeGreaterThan(0);
    expect(ANATOMY_CONTOUR_PATHS.back.length).toBeGreaterThan(0);
    for (const muscle of STRENGTH_MUSCLE_GROUPS) {
      const paths = ANATOMY_MUSCLE_PATHS[muscle];
      expect(paths.front.length + paths.back.length).toBeGreaterThan(0);
      expect(["front", "back"]).toContain(resolveAnatomyBadgeSide(muscle));
    }
  });

  it("classifies all built-ins, filters by 20 muscle groups and 11 equipment, and preserves personal/usage priority", () => {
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

    expect(
      entries
        .filter((entry) => !entry.personal)
        .every(
          (entry) =>
            entry.bodyPart !== "unclassified" &&
            entry.primaryMuscle !== null &&
            entry.equipment !== "unspecified",
        ),
    ).toBe(true);

    // Filter by fine-grained 20 muscle group
    const quads = filterStrengthLibraryEntries(entries, "", {
      bodyPart: "all",
      muscleGroup: "quadriceps",
      equipment: "barbell",
    });
    expect(quads[0]).toMatchObject({ id: "barbell_back_squat", personal: true });
    expect(quads[1].id).toBe("barbell-front-squat");
    expect(quads.every((e) => e.primaryMuscle === "quadriceps")).toBe(true);

    // Filter by Smith Machine
    const smith = filterStrengthLibraryEntries(entries, "", {
      bodyPart: "all",
      muscleGroup: "all",
      equipment: "smith_machine",
    });
    expect(smith.length).toBeGreaterThanOrEqual(10);
    expect(smith.every((e) => e.equipment === "smith_machine")).toBe(true);

    // Custom unclassified still filterable
    expect(
      filterStrengthLibraryEntries(entries, "My drill", {
        bodyPart: "unclassified",
        equipment: "unspecified",
      }),
    ).toHaveLength(1);

    // Every built-in round-trips through parseStrengthExercisePreset
    for (const builtin of BUILT_IN_STRENGTH_EXERCISES) {
      const code = builtInStrengthExerciseCode(builtin);
      const exercise = standards.find((entry) => entry.exerciseCode === code)!;
      expect(parseStrengthExercisePreset(exercise).exerciseCode).toBe(code);
      expect(
        findBuiltInStrengthExercise({ exerciseCode: code, name: "" })?.id,
      ).toBe(builtin.id);
    }
  });

  it("maps 100% of all 372 built-in exercises cleanly into the 8 flat body-part and 7 flat equipment filters with zero gaps", () => {
    // 8 body-part filters partition all 20 canonical muscle groups disjointly
    const coveredMuscles = STRENGTH_LIBRARY_BODY_PART_FILTERS.flatMap(
      (key) => STRENGTH_LIBRARY_BODY_PART_FILTER_MUSCLES[key],
    );
    expect(STRENGTH_LIBRARY_BODY_PART_FILTERS).toHaveLength(8);
    expect(new Set(coveredMuscles).size).toBe(STRENGTH_MUSCLE_GROUPS.length);
    expect(coveredMuscles).toHaveLength(STRENGTH_MUSCLE_GROUPS.length);

    // 7 equipment filters cover all 11 canonical v2 equipment codes disjointly
    const coveredEquipment = STRENGTH_LIBRARY_EQUIPMENT_FILTERS.flatMap((key) =>
      STRENGTH_LIBRARY_EQUIPMENT_FILTER_VALUES[key].filter(
        (code) => code !== "unspecified",
      ),
    );
    expect(STRENGTH_LIBRARY_EQUIPMENT_FILTERS).toHaveLength(7);
    expect(new Set(coveredEquipment).size).toBe(STRENGTH_EQUIPMENT_V2.length);
    expect(coveredEquipment).toHaveLength(STRENGTH_EQUIPMENT_V2.length);

    const entries = strengthLibraryEntries(
      emptyStrengthExerciseLibrary(),
      (exercise) => localizeStrengthExerciseName(exercise, "en"),
    );

    const matchedByBodyPart = new Set<string>();
    for (const bodyPart of STRENGTH_LIBRARY_BODY_PART_FILTERS) {
      const hits = filterStrengthLibraryEntries(entries, "", {
        bodyPart,
        equipment: "all",
      });
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) matchedByBodyPart.add(hit.id);
    }
    expect(matchedByBodyPart.size).toBe(BUILT_IN_STRENGTH_EXERCISES.length);

    const matchedByEquipment = new Set<string>();
    for (const equipment of STRENGTH_LIBRARY_EQUIPMENT_FILTERS) {
      const hits = filterStrengthLibraryEntries(entries, "", {
        bodyPart: "all",
        equipment,
      });
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) matchedByEquipment.add(hit.id);
    }
    expect(matchedByEquipment.size).toBe(BUILT_IN_STRENGTH_EXERCISES.length);

    // Spot-check combined buckets: smith_machine included in machine; resistance_band/suspension/plate/other in other
    const machineHits = filterStrengthLibraryEntries(entries, "", {
      bodyPart: "all",
      equipment: "machine",
    });
    expect(machineHits.some((e) => e.equipment === "smith_machine")).toBe(true);
    expect(machineHits.some((e) => e.equipment === "machine")).toBe(true);

    const otherEquipHits = filterStrengthLibraryEntries(entries, "", {
      bodyPart: "all",
      equipment: "other",
    });
    expect(otherEquipHits.some((e) => e.equipment === "resistance_band")).toBe(
      true,
    );
    expect(otherEquipHits.some((e) => e.equipment === "suspension")).toBe(true);
    expect(otherEquipHits.some((e) => e.equipment === "plate")).toBe(true);
    expect(otherEquipHits.some((e) => e.equipment === "other")).toBe(true);
  });
});
