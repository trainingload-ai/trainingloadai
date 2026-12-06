import {
  parseStrengthExerciseLibrary,
  type StrengthLibraryOperation,
} from "@shared/strength-exercise-library";
import { apiFetch } from "@/lib/api";

export async function getStrengthExerciseLibrary(
  ownerId: string,
  signal?: AbortSignal,
) {
  const result = await apiFetch(
    `/users/strength-exercises?ownerId=${encodeURIComponent(ownerId)}`,
    {
      signal,
      suppressErrorToast: true,
    },
  );
  return parseStrengthExerciseLibrary(result);
}

export async function changeStrengthExerciseLibrary(
  ownerId: string,
  operation: StrengthLibraryOperation,
) {
  const result = await apiFetch("/users/strength-exercises/sync", {
    method: "POST",
    body: JSON.stringify({ ownerId, operations: [operation] }),
    suppressErrorToast: true,
  });
  return parseStrengthExerciseLibrary(result);
}
