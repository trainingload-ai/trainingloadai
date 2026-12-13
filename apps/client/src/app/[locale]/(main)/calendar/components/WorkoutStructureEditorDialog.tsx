"use client";

import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  updateIndependentWorkout,
  updatePlanWorkout,
  type PlanWorkout,
} from "@/api/plans";
import type { ParsedPlan } from "@/api/workout";
import { WorkoutEditorSheet } from "@/components/plan/WorkoutEditorSheet";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";

export function WorkoutStructureEditorDialog({
  open,
  onOpenChange,
  workout,
  onSaved,
  inline = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workout: PlanWorkout;
  onSaved?: () => void;
  inline?: boolean;
}) {
  const queryClient = useQueryClient();
  const tEditor = useTranslations("WorkoutEditor");
  const t = useTranslations("ViewWorkoutDialog");

  const initialValue = useMemo(
    () => ({
      ...workout,
      notes: workout.notes ?? undefined,
      blocks:
        workout.structure?.kind === "ENDURANCE"
          ? (workout.structure.blocks as ParsedPlan)
          : null,
    }),
    [workout],
  );
  return (
    <WorkoutEditorSheet
      inline={inline}
      inlineLayout={inline ? "panel" : "workspace"}
      editScope="content"
      open={open}
      onOpenChange={onOpenChange}
      title={tEditor("title.edit")}
      saveLabel={t("saveWorkout")}
      showNameField
      resetKey={`${workout.id}:${workout.revision}`}
      initialValue={initialValue}
      onSave={async (payload) => {
        const fields = {
          sportType: workout.sportType,
          sportDefinitionCode:
            workout.sportDefinitionCode ?? payload.sportDefinitionCode,
          definition: payload.definition,
          name: payload.name,
          notes: payload.notes,
          poolLength: payload.poolLength,
          poolLengthUnit: payload.poolLengthUnit,
          expectedRevision: workout.revision,
        };
        const saved = workout.planId
          ? await updatePlanWorkout(workout.planId, workout.id, {
              ...fields,
              weekIndex: workout.weekIndex,
              dayIndex: workout.dayIndex,
              sessionIndex: workout.sessionIndex,
            })
          : workout.scheduledDate && workout.revision
            ? await updateIndependentWorkout(workout.id, {
                ...fields,
                expectedRevision: workout.revision,
                scheduledDate: workout.scheduledDate,
              })
            : null;
        if (!saved) throw new Error(tEditor("errors.saveFailed"));
        await invalidateAfterPlanMutation(queryClient, {
          planId: workout.planId ?? undefined,
        });
        onSaved?.();
      }}
    />
  );
}
