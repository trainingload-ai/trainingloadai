"use client";

import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  updateIndependentWorkout,
  updatePlanWorkout,
  type PlanWorkout,
} from "@/api/plans";
import type { ParsedPlan } from "@/api/workout";
import {
  WorkoutEditorSheet,
  type WorkoutEditorPreviewState,
} from "@/components/plan/WorkoutEditorSheet";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";

export function WorkoutStructureEditorDialog({
  open,
  onOpenChange,
  workout,
  onSaved,
  inline = false,
  hideInlineCloseButton = false,
  escapeClosesInline = true,
  onDraftPreviewChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workout: PlanWorkout;
  onSaved?: () => void;
  inline?: boolean;
  hideInlineCloseButton?: boolean;
  escapeClosesInline?: boolean;
  onDraftPreviewChange?: (preview: WorkoutEditorPreviewState) => void;
}) {
  const queryClient = useQueryClient();
  const tEditor = useTranslations("WorkoutEditor");
  const t = useTranslations("ViewWorkoutDialog");
  const tMutations = useTranslations("PlanMutations");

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
      hideInlineCloseButton={hideInlineCloseButton}
      escapeClosesInline={escapeClosesInline}
      onDraftPreviewChange={onDraftPreviewChange}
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
        toast.success(tMutations("success.updated"));
        onSaved?.();
      }}
    />
  );
}
