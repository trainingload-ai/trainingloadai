"use client";

import { findBuiltInStrengthExercise } from "@shared/strength-exercise-catalog";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";

export function StrengthExerciseThumbnail({
  exercise,
  onSurface = false,
  className,
}: {
  exercise: {
    exerciseCode?: string | null;
    name?: string | null;
  };
  onSurface?: boolean;
  className?: string;
}) {
  const builtin = findBuiltInStrengthExercise({
    exerciseCode: exercise.exerciseCode ?? undefined,
    name: exercise.name ?? "",
  });
  return (
    <MuscleAnatomyIcon
      mode="badge"
      onSurface={onSurface}
      primaryMuscle={builtin?.primaryMuscle ?? null}
      secondaryMuscles={builtin?.secondaryMuscles ?? []}
      imageUrl={getStrengthExerciseIllustrationUrl(builtin?.id, "thumb")}
      className={className}
    />
  );
}
