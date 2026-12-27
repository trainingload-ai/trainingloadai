export type StrengthSetType = "WARMUP" | "WORK" | "FAILURE" | "DROP";
export type StrengthLoadUnit = "KG" | "LB";

export type StrengthPrescriptionV1 =
  | {
      kind: "REPS";
      repsMin: number;
      repsMax: number;
      amrap: boolean;
    }
  | {
      kind: "TIME";
      durationSeconds: number;
    };

export type StrengthLoadV1 =
  | { kind: "OPEN" }
  | { kind: "ABSOLUTE"; value: number; unit: StrengthLoadUnit }
  | { kind: "PERCENT_1RM"; value: number }
  | { kind: "BODYWEIGHT" }
  | {
      kind: "BODYWEIGHT_OFFSET";
      value: number;
      direction: "ADDED" | "ASSISTED";
      unit: StrengthLoadUnit;
    };

export type StrengthEffortV1 =
  | { kind: "RPE"; value: number }
  | { kind: "RIR"; value: number };

export type StrengthSetGroupIrV1 = {
  id?: string;
  setType: StrengthSetType;
  setCount: number;
  prescription: StrengthPrescriptionV1;
  load: StrengthLoadV1;
  effort?: StrengthEffortV1;
  restSeconds?: number;
};

export type StrengthExerciseIrV1 = {
  id?: string;
  exerciseCode?: string;
  name: string;
  equipmentCode?: string;
  supersetKey?: string;
  notes?: string;
  setGroups: StrengthSetGroupIrV1[];
};

export type StrengthWorkoutIrV1 = {
  kind: "STRENGTH";
  version: 1;
  durationSeconds?: number;
  plannedSessionRpe?: number;
  exercises: StrengthExerciseIrV1[];
};

function strengthSetTargetKey(group: StrengthSetGroupIrV1) {
  const p = group.prescription;
  const load = group.load;
  return JSON.stringify([
    group.setType,
    p.kind === "REPS"
      ? [p.kind, p.repsMin, p.repsMax, p.amrap]
      : [p.kind, p.durationSeconds],
    load.kind === "ABSOLUTE" || load.kind === "BODYWEIGHT_OFFSET"
      ? [
          load.kind,
          load.value,
          load.unit,
          load.kind === "BODYWEIGHT_OFFSET" ? load.direction : null,
        ]
      : load.kind === "PERCENT_1RM"
        ? [load.kind, load.value]
        : [load.kind],
    group.effort?.kind,
    group.effort?.value,
    group.restSeconds,
  ]);
}

export function strengthPlanSetRows(exercise: StrengthExerciseIrV1) {
  let workIndex = 0;
  return exercise.setGroups.flatMap((group, groupIndex) =>
    Array.from({ length: group.setCount }, (_, setOffset) => ({
      group,
      groupIndex,
      setOffset,
      workIndex: group.setType === "WORK" ? ++workIndex : workIndex + 1,
      key: `${group.id ?? groupIndex}:${setOffset}`,
    })),
  );
}

export function updateStrengthPlanSet(
  exercise: StrengthExerciseIrV1,
  rowIndex: number,
  update: (group: StrengthSetGroupIrV1) => StrengthSetGroupIrV1 | null,
): StrengthExerciseIrV1 {
  if (!Number.isInteger(rowIndex) || rowIndex < 0) return exercise;
  let offset = rowIndex;
  let found = false;
  let changed = false;
  const setGroups = exercise.setGroups.flatMap((group) => {
    if (found || offset >= group.setCount) {
      if (!found) offset -= group.setCount;
      return [group];
    }
    found = true;
    const before = offset > 0 ? [{ ...group, setCount: offset }] : [];
    const requested = update({
      ...group,
      id: offset === 0 ? group.id : undefined,
      setCount: 1,
    });
    // A row editor cannot reuse the source group's identity for a split row.
    const next = requested
      ? { ...requested, id: offset === 0 ? group.id : undefined, setCount: 1 }
      : null;
    if (next && strengthSetTargetKey(next) === strengthSetTargetKey(group))
      return [group];
    changed = true;
    const afterCount = group.setCount - offset - 1;
    const after =
      afterCount > 0
        ? [
            {
              ...group,
              id: offset === 0 && !next ? group.id : undefined,
              setCount: afterCount,
            },
          ]
        : [];
    return [...before, ...(next ? [next] : []), ...after];
  });
  return changed ? { ...exercise, setGroups } : exercise;
}

export function appendStrengthPlanSet(
  exercise: StrengthExerciseIrV1,
): StrengthExerciseIrV1 {
  const previous = exercise.setGroups.at(-1);
  const next: StrengthSetGroupIrV1 = previous
    ? { ...previous, id: undefined, setCount: 1, setType: "WORK" }
    : {
        setType: "WORK",
        setCount: 1,
        prescription: { kind: "REPS", repsMin: 8, repsMax: 8, amrap: false },
        load: { kind: "OPEN" },
        restSeconds: 90,
      };
  if (previous?.setType === "WORK" && previous.setCount < 100) {
    return {
      ...exercise,
      setGroups: [
        ...exercise.setGroups.slice(0, -1),
        { ...previous, setCount: previous.setCount + 1 },
      ],
    };
  }
  return { ...exercise, setGroups: [...exercise.setGroups, next] };
}

export function resizeStrengthPlanSets(
  exercise: StrengthExerciseIrV1,
  count: number,
): StrengthExerciseIrV1 {
  if (!Number.isSafeInteger(count) || count < 1) return exercise;
  const current = exercise.setGroups.reduce(
    (sum, group) => sum + group.setCount,
    0,
  );
  if (count === current) return exercise;
  if (count > current) {
    let next = exercise;
    for (let i = current; i < count; i++) next = appendStrengthPlanSet(next);
    return next;
  }
  let remaining = count;
  return {
    ...exercise,
    setGroups: exercise.setGroups.flatMap((group) => {
      if (!remaining) return [];
      const setCount = Math.min(remaining, group.setCount);
      remaining -= setCount;
      return [{ ...group, setCount }];
    }),
  };
}
