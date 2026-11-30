"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  parseWorkoutDefinitions,
  type ResolvedWorkoutDefinition,
} from "@/api/workout";
import type { WorkoutDefinitionInput } from "@shared/workout-structure";
import type { CoachPlanDraft } from "@/lib/coach-plan-draft";

type Workout = CoachPlanDraft["workouts"][number];
function definition(workout: Workout): WorkoutDefinitionInput {
  return {
    kind: workout.structureKind ?? "ENDURANCE",
    version: 1,
    source: "TEXT",
    text: workout.text.trim(),
  };
}
const keyOf = (workout: Workout) => JSON.stringify(definition(workout));
const needsPreview = (workout: Workout) =>
  !workout.structure &&
  !(Array.isArray(workout.blocks) && workout.blocks.length) &&
  Boolean(workout.text.trim());

/** Resolve presentation data only; never rewrite the draft submitted for saving. */
export function useCoachWorkoutPreviews(draft: CoachPlanDraft): CoachPlanDraft {
  const cache = useRef(new Map<string, ResolvedWorkoutDefinition | null>());
  const processing = useRef(false);
  const mounted = useRef(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (processing.current) return;
    const missing = new Map(
      draft.workouts
        .filter(needsPreview)
        .map((workout) => [keyOf(workout), definition(workout)] as const)
        .filter(([key]) => !cache.current.has(key)),
    );
    if (!missing.size) return;
    processing.current = true;
    const entries = [...missing.entries()];
    void (async () => {
      for (
        let index = 0;
        index < entries.length && mounted.current;
        index += 10
      ) {
        const batch = entries.slice(index, index + 10);
        try {
          const resolved = await parseWorkoutDefinitions(
            batch.map(([, input]) => input),
          );
          batch.forEach(([key], position) =>
            cache.current.set(key, resolved[position] ?? null),
          );
        } catch {
          // A preview failure must not interrupt generation or repeatedly request the same text.
          batch.forEach(([key]) => cache.current.set(key, null));
        }
        if (mounted.current) refresh((value) => value + 1);
      }
      processing.current = false;
      if (mounted.current) refresh((value) => value + 1);
    })();
  }, [draft, revision]);
  return useMemo(
    () => ({
      ...draft,
      workouts: draft.workouts.map((workout) => {
        const preview = needsPreview(workout)
          ? cache.current.get(keyOf(workout))
          : null;
        return preview
          ? {
              ...workout,
              structureKind: preview.kind,
              structure: preview.structure,
              summary: preview.summary,
            }
          : workout;
      }),
    }),
    [draft, revision],
  );
}
