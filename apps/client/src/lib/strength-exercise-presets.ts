import type { StrengthExerciseKey } from "@/lib/strength-catalog";

export type ExerciseLoadMode = "KG" | "LB" | "BODYWEIGHT";
export type ExerciseMetricMode = "REPS" | "TIME";

export type ExercisePreset = {
  key: StrengthExerciseKey;
  loadMode: ExerciseLoadMode;
  metricMode: ExerciseMetricMode;
  defaultAmount: string;
};

export const EXERCISE_PRESETS: readonly ExercisePreset[] = [
  { key: "backSquat", loadMode: "KG", metricMode: "REPS", defaultAmount: "5" },
  {
    key: "gobletSquat",
    loadMode: "KG",
    metricMode: "REPS",
    defaultAmount: "10",
  },
  { key: "deadlift", loadMode: "KG", metricMode: "REPS", defaultAmount: "5" },
  {
    key: "romanianDeadlift",
    loadMode: "KG",
    metricMode: "REPS",
    defaultAmount: "8",
  },
  { key: "lunge", loadMode: "KG", metricMode: "REPS", defaultAmount: "10" },
  { key: "splitSquat", loadMode: "KG", metricMode: "REPS", defaultAmount: "8" },
  { key: "hipThrust", loadMode: "KG", metricMode: "REPS", defaultAmount: "10" },
  { key: "calfRaise", loadMode: "KG", metricMode: "REPS", defaultAmount: "15" },
  { key: "benchPress", loadMode: "KG", metricMode: "REPS", defaultAmount: "8" },
  {
    key: "overheadPress",
    loadMode: "KG",
    metricMode: "REPS",
    defaultAmount: "8",
  },
  { key: "row", loadMode: "KG", metricMode: "REPS", defaultAmount: "10" },
  {
    key: "dumbbellRow",
    loadMode: "KG",
    metricMode: "REPS",
    defaultAmount: "10",
  },
  {
    key: "pullUp",
    loadMode: "BODYWEIGHT",
    metricMode: "REPS",
    defaultAmount: "8",
  },
  {
    key: "latPulldown",
    loadMode: "KG",
    metricMode: "REPS",
    defaultAmount: "10",
  },
  {
    key: "pushUp",
    loadMode: "BODYWEIGHT",
    metricMode: "REPS",
    defaultAmount: "12",
  },
  {
    key: "plank",
    loadMode: "BODYWEIGHT",
    metricMode: "TIME",
    defaultAmount: "60",
  },
  {
    key: "sidePlank",
    loadMode: "BODYWEIGHT",
    metricMode: "TIME",
    defaultAmount: "45",
  },
  {
    key: "deadBug",
    loadMode: "BODYWEIGHT",
    metricMode: "REPS",
    defaultAmount: "10",
  },
  {
    key: "gluteBridge",
    loadMode: "BODYWEIGHT",
    metricMode: "REPS",
    defaultAmount: "12",
  },
];
