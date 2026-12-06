import { describe, expect, it } from "vitest";
import type {
  StrengthExerciseIrV1,
  StrengthSetGroupIrV1,
} from "@shared/strength-workout-ir";
import {
  appendStrengthPlanSet,
  createDefaultStrengthWorkout,
  createStrengthPlanExercise,
  strengthPlanSetRows,
  updateStrengthPlanSet,
} from "./strength-plan-editor-model";
import { EXERCISE_PRESETS } from "./strength-exercise-presets";
const group: StrengthSetGroupIrV1 = {
  id: "a",
  setType: "WORK",
  setCount: 3,
  prescription: { kind: "REPS", repsMin: 6, repsMax: 8, amrap: true },
  load: { kind: "PERCENT_1RM", value: 70 },
  effort: { kind: "RIR", value: 2 },
  restSeconds: 75,
};
const exercise: StrengthExerciseIrV1 = {
  id: "squat",
  name: "Squat",
  notes: "Pause",
  setGroups: [group, { ...group, id: "warm", setType: "WARMUP", setCount: 2 }],
};
describe("strength course set editor", () => {
  it("starts without a phantom exercise, duration or guessed session RPE", () => {
    expect(createDefaultStrengthWorkout()).toEqual({
      kind: "STRENGTH",
      version: 1,
      exercises: [],
    });
  });
  it("uses the logging catalog for timed bodyweight exercises", () => {
    const preset = EXERCISE_PRESETS.find((item) => item.key === "plank");
    const ex = createStrengthPlanExercise("Plank", preset);
    expect(ex.equipmentCode).toBe("bodyweight");
    expect(ex.setGroups).toHaveLength(3);
    expect(ex.setGroups[0]).toMatchObject({
      setCount: 1,
      prescription: { kind: "TIME", durationSeconds: 60 },
      load: { kind: "BODYWEIGHT" },
    });
  });
  it("splits only the edited group and retains every unedited target", () => {
    const next = updateStrengthPlanSet(exercise, 1, (set) => ({
      ...set,
      load: { kind: "ABSOLUTE", value: 37.5, unit: "LB" },
    }));
    const rows = strengthPlanSetRows(next);
    expect(rows.map(({ group: g }) => g.load)).toEqual([
      group.load,
      { kind: "ABSOLUTE", value: 37.5, unit: "LB" },
      group.load,
      group.load,
      group.load,
    ]);
    for (const { group: g } of rows) {
      expect(g.prescription).toEqual(group.prescription);
      expect(g.effort).toEqual(group.effort);
      expect(g.restSeconds).toBe(75);
    }
    expect(next.id).toBe(exercise.id);
    expect(next.notes).toBe("Pause");
    expect(exercise.setGroups[0]).toBe(group);
    expect(next.setGroups[0].id).toBe("a");
    expect(next.setGroups[1].id).toBeUndefined();
    expect(next.setGroups[2].id).toBeUndefined();
  });
  it("adds or removes one set without discarding the rest of a group", () => {
    expect(
      strengthPlanSetRows(updateStrengthPlanSet(exercise, 1, () => null)),
    ).toHaveLength(4);
    expect(strengthPlanSetRows(appendStrengthPlanSet(exercise))).toHaveLength(
      6,
    );
    expect(updateStrengthPlanSet(exercise, -1, () => null)).toBe(exercise);
    expect(updateStrengthPlanSet(exercise, 99, () => null)).toBe(exercise);
  });
  it("allocates split identities even when an options draft carries the source ID", () => {
    const next = updateStrengthPlanSet(exercise, 1, () => ({
      ...group,
      restSeconds: 90,
    }));
    expect(next.setGroups.map((set) => set.id)).toEqual([
      "a",
      undefined,
      undefined,
      "warm",
    ]);
    expect(next.setGroups.map((set) => set.setCount)).toEqual([1, 1, 1, 2]);
    expect(next.setGroups[1].restSeconds).toBe(90);
  });
  it("does not split or renumber a group when confirming unchanged targets", () => {
    expect(updateStrengthPlanSet(exercise, 1, () => ({ ...group }))).toBe(
      exercise,
    );
  });
  it("keeps all 500 sets in a large course", () => {
    const exercises = Array.from({ length: 50 }, () => ({
      ...exercise,
      setGroups: [{ ...group, setCount: 10 }],
    }));
    expect(
      exercises.reduce((n, ex) => n + strengthPlanSetRows(ex).length, 0),
    ).toBe(500);
  });
});
