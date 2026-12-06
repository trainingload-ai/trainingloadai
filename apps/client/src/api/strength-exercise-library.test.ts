import { beforeEach, expect, it, vi } from "vitest";
import { emptyStrengthExerciseLibrary } from "@shared/strength-exercise-library";
import { changeStrengthExerciseLibrary, getStrengthExerciseLibrary } from "./strength-exercise-library";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch: api }));
beforeEach(() => api.mockReset());

it("binds both reads and writes to the intended account", async () => {
  api.mockResolvedValue(emptyStrengthExerciseLibrary());
  await getStrengthExerciseLibrary("account/a");
  expect(api.mock.calls[0][0]).toBe("/users/strength-exercises?ownerId=account%2Fa");
  const operation = { id: "save-once", kind: "SAVE" as const, exercise: { name: "My exercise", exerciseCode: "custom_example", setGroups: [] } };
  await changeStrengthExerciseLibrary("account/a", operation);
  expect(api.mock.calls[1][0]).toBe("/users/strength-exercises/sync");
  expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ ownerId: "account/a", operations: [operation] });
});

it("does not report an empty or invalid save response as success", async () => {
  api.mockResolvedValue(undefined);
  await expect(changeStrengthExerciseLibrary("account-a", { id: "remove", kind: "REMOVE", exerciseId: "custom_example" })).rejects.toThrow();
});
