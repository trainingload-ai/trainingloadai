import {
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
} from "./strength-exercise-catalog";
import type {
  StrengthExerciseIrV1,
  StrengthSetGroupIrV1,
} from "./strength-workout-ir";

export const MAX_STRENGTH_PRESET_SETS = 200;

export type StrengthExercisePreset = {
  id: string;
  exercise: StrengthExerciseIrV1;
};
export type StrengthExerciseLibrary = {
  version: 1;
  presets: StrengthExercisePreset[];
  usage: Record<string, number>;
  appliedOperationIds: string[];
};
export type StrengthLibraryOperation =
  | { id: string; kind: "SAVE"; exercise: StrengthExerciseIrV1 }
  | { id: string; kind: "REMOVE"; exerciseId: string }
  | { id: string; kind: "USE"; exerciseIds: string[] };

export const emptyStrengthExerciseLibrary = (): StrengthExerciseLibrary => ({
  version: 1,
  presets: [],
  usage: {},
  appliedOperationIds: [],
});

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid strength library object");
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error("Invalid strength library text");
  return value.trim();
}
function number(
  value: unknown,
  min: number,
  max: number,
  integer = false,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  )
    throw new Error("Invalid strength library number");
  return value;
}
function exerciseId(value: unknown): string {
  const id = text(value, 100);
  const builtin = findBuiltInStrengthExercise({ exerciseCode: id, name: "" });
  if (builtin) return builtInStrengthExerciseCode(builtin);
  if (!/^custom_[a-zA-Z0-9_-]+$/.test(id))
    throw new Error("Invalid strength exercise identity");
  return id;
}

/** Stable catalog identity also normalizes historical names and code aliases. */
export function strengthLibraryExerciseId(
  exercise: { exerciseCode?: string; name: string },
  library?: StrengthExerciseLibrary,
): string | null {
  const builtin = findBuiltInStrengthExercise(exercise);
  if (builtin) return builtInStrengthExerciseCode(builtin);
  if (
    exercise.exerciseCode &&
    /^custom_[a-zA-Z0-9_-]+$/.test(exercise.exerciseCode)
  )
    return exercise.exerciseCode;
  return (
    library?.presets.find(
      (item) =>
        item.exercise.name.trim().toLowerCase() ===
        exercise.name.trim().toLowerCase(),
    )?.id ?? null
  );
}

function parseGroup(input: unknown): StrengthSetGroupIrV1 {
  const group = object(input),
    target = object(group.prescription),
    load = object(group.load);
  if (!["WORK", "WARMUP", "FAILURE", "DROP"].includes(String(group.setType)))
    throw new Error("Invalid set type");
  const prescription =
    target.kind === "TIME"
      ? {
          kind: "TIME" as const,
          durationSeconds: number(target.durationSeconds, 1, 43200, true),
        }
      : target.kind === "REPS" && typeof target.amrap === "boolean"
        ? {
            kind: "REPS" as const,
            repsMin: number(target.repsMin, 0, 999, true),
            repsMax: number(target.repsMax, 0, 999, true),
            amrap: target.amrap,
          }
        : null;
  if (
    !prescription ||
    (prescription.kind === "REPS" &&
      (prescription.repsMax < prescription.repsMin ||
        (!prescription.amrap && prescription.repsMin < 1)))
  )
    throw new Error("Invalid set prescription");
  let parsedLoad: StrengthSetGroupIrV1["load"];
  if (load.kind === "OPEN" || load.kind === "BODYWEIGHT")
    parsedLoad = { kind: load.kind };
  else if (load.kind === "PERCENT_1RM")
    parsedLoad = { kind: load.kind, value: number(load.value, 1, 100) };
  else if (
    (load.kind === "ABSOLUTE" || load.kind === "BODYWEIGHT_OFFSET") &&
    (load.unit === "KG" || load.unit === "LB")
  ) {
    const value = number(load.value, 0, 5000);
    if (load.kind === "ABSOLUTE")
      parsedLoad = { kind: load.kind, value, unit: load.unit };
    else if (load.direction === "ADDED" || load.direction === "ASSISTED")
      parsedLoad = {
        kind: load.kind,
        value,
        unit: load.unit,
        direction: load.direction,
      };
    else throw new Error("Invalid bodyweight direction");
  } else throw new Error("Invalid strength load");
  let effort: StrengthSetGroupIrV1["effort"];
  if (group.effort != null) {
    const e = object(group.effort);
    if (e.kind !== "RPE" && e.kind !== "RIR") throw new Error("Invalid effort");
    effort = {
      kind: e.kind,
      value: number(e.value, e.kind === "RPE" ? 1 : 0, 10),
    };
  }
  return {
    setType: group.setType as StrengthSetGroupIrV1["setType"],
    setCount: number(group.setCount, 1, MAX_STRENGTH_PRESET_SETS, true),
    prescription,
    load: parsedLoad,
    ...(effort ? { effort } : {}),
    ...(group.restSeconds != null
      ? { restSeconds: number(group.restSeconds, 0, 7200, true) }
      : {}),
  };
}

/** Presets contain prescriptions only; course/group IDs and actual completion never survive. */
export function parseStrengthExercisePreset(
  input: unknown,
): StrengthExerciseIrV1 {
  const value = object(input);
  const name = text(value.name, 200);
  const code =
    strengthLibraryExerciseId({
      exerciseCode:
        typeof value.exerciseCode === "string" ? value.exerciseCode : undefined,
      name,
    }) ?? exerciseId(value.exerciseCode);
  if (
    !Array.isArray(value.setGroups) ||
    value.setGroups.length > MAX_STRENGTH_PRESET_SETS
  )
    throw new Error("Invalid preset sets");
  const setGroups = value.setGroups.map(parseGroup);
  if (
    setGroups.reduce((sum, group) => sum + group.setCount, 0) >
    MAX_STRENGTH_PRESET_SETS
  )
    throw new Error("Too many preset sets");
  return {
    exerciseCode: code,
    name,
    setGroups,
    ...(value.equipmentCode != null
      ? { equipmentCode: text(value.equipmentCode, 100) }
      : {}),
    ...(typeof value.notes === "string" && value.notes.trim()
      ? { notes: text(value.notes, 6000) }
      : {}),
  };
}

export function parseStrengthLibraryOperation(
  input: unknown,
): StrengthLibraryOperation {
  const value = object(input),
    id = text(value.id, 160);
  if (value.kind === "SAVE")
    return {
      id,
      kind: value.kind,
      exercise: parseStrengthExercisePreset(value.exercise),
    };
  if (value.kind === "REMOVE")
    return { id, kind: value.kind, exerciseId: exerciseId(value.exerciseId) };
  if (
    value.kind === "USE" &&
    Array.isArray(value.exerciseIds) &&
    value.exerciseIds.length <= 50
  )
    return {
      id,
      kind: value.kind,
      exerciseIds: [...new Set(value.exerciseIds.map(exerciseId))],
    };
  throw new Error("Invalid strength library operation");
}

export function parseStrengthExerciseLibrary(
  input: unknown,
): StrengthExerciseLibrary {
  const value = object(input);
  if (
    value.version !== 1 ||
    !Array.isArray(value.presets) ||
    value.presets.length > 1000 ||
    !Array.isArray(value.appliedOperationIds)
  )
    throw new Error("Invalid strength exercise library");
  const presets = value.presets.map((item) => {
    const entry = object(item);
    const exercise = parseStrengthExercisePreset(entry.exercise);
    return { id: exercise.exerciseCode!, exercise };
  });
  if (new Set(presets.map((item) => item.id)).size !== presets.length)
    throw new Error("Duplicate exercise presets");
  const usage = Object.fromEntries(
    Object.entries(object(value.usage)).map(([id, count]) => [
      exerciseId(id),
      number(count, 0, Number.MAX_SAFE_INTEGER, true),
    ]),
  );
  return {
    version: 1,
    presets,
    usage,
    appliedOperationIds: value.appliedOperationIds.map((id) => text(id, 160)),
  };
}

/** Applying a retried batch is idempotent, including after another device edits a preset. */
export function applyStrengthLibraryOperations(
  current: StrengthExerciseLibrary,
  operations: readonly StrengthLibraryOperation[],
): StrengthExerciseLibrary {
  let presets = [...current.presets];
  const usage = { ...current.usage },
    applied = new Set(current.appliedOperationIds);
  for (const input of operations) {
    const operation = parseStrengthLibraryOperation(input);
    if (applied.has(operation.id)) continue;
    if (operation.kind === "SAVE") {
      const id = operation.exercise.exerciseCode!;
      presets = [
        ...presets.filter((item) => item.id !== id),
        { id, exercise: operation.exercise },
      ];
      if (presets.length > 1000) throw new Error("Too many personal exercises");
    } else if (operation.kind === "REMOVE")
      presets = presets.filter((item) => item.id !== operation.exerciseId);
    else
      for (const id of operation.exerciseIds) usage[id] = (usage[id] ?? 0) + 1;
    applied.add(operation.id);
  }
  return { version: 1, presets, usage, appliedOperationIds: [...applied] };
}
