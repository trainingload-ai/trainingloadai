import type {
  StrengthExerciseIrV1,
  StrengthWorkoutIrV1,
} from "@shared/strength-workout-ir";
import {
  getStrengthExerciseCode,
  type StrengthExerciseKey,
} from "./strength-catalog";
import {
  EXERCISE_PRESETS,
  type ExercisePreset,
} from "./strength-exercise-presets";

export function createDefaultStrengthWorkout(): StrengthWorkoutIrV1 {
  return { kind: "STRENGTH", version: 1, exercises: [] };
}

export function createStrengthPlanExercise(
  name: string,
  preset?: ExercisePreset,
  custom?: { bodyweight: boolean; timed: boolean },
): StrengthExerciseIrV1 {
  const timed = preset ? preset.metricMode === "TIME" : custom?.timed;
  const bodyweight = preset
    ? preset.loadMode === "BODYWEIGHT"
    : custom?.bodyweight;
  const amount = Number(preset?.defaultAmount ?? (timed ? 60 : 8));
  return {
    name: name.trim(),
    exerciseCode: preset ? getStrengthExerciseCode(preset.key) : undefined,
    equipmentCode: preset
      ? strengthPresetEquipment(preset.key)
      : bodyweight
        ? "bodyweight"
        : undefined,
    setGroups: Array.from({ length: 3 }, () => ({
      setType: "WORK",
      setCount: 1,
      prescription: timed
        ? { kind: "TIME", durationSeconds: amount }
        : { kind: "REPS", repsMin: amount, repsMax: amount, amrap: false },
      load: bodyweight ? { kind: "BODYWEIGHT" } : { kind: "OPEN" },
      restSeconds: 90,
    })),
  };
}

export function strengthPresetEquipment(
  key: StrengthExerciseKey,
): string | undefined {
  if (
    EXERCISE_PRESETS.find((preset) => preset.key === key)?.loadMode ===
    "BODYWEIGHT"
  )
    return "bodyweight";
  if (["gobletSquat", "dumbbellRow", "lunge", "splitSquat"].includes(key))
    return "dumbbell";
  if (["latPulldown", "row", "calfRaise"].includes(key)) return "machine";
  return "barbell";
}

export {
  appendStrengthPlanSet,
  resizeStrengthPlanSets,
  strengthPlanSetRows,
  updateStrengthPlanSet,
} from "@shared/strength-workout-ir";
