"use client";

import React, { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  getActivePlan,
  createPlanWorkout,
  type CreateScheduledWorkoutDto,
} from "@/api/plans";
import {
  WorkoutEditorSheet,
  type WorkoutEditorPayload,
} from "@/components/plan/WorkoutEditorSheet";
import { generateIdempotencyKey } from "@/lib/plan-write-attempt";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";

export function CalendarCreateWorkoutSheet({
  open,
  inline = false,
  onOpenChange,
  scheduledDate,
  activePlanId,
}: {
  open: boolean;
  inline?: boolean;
  onOpenChange: (open: boolean) => void;
  scheduledDate: string;
  activePlanId?: string | null;
}) {
  const t = useTranslations("CalendarExperience.createWorkout");
  const queryClient = useQueryClient();
  const pendingAttemptRef = useRef<{
    signature: string;
    idempotencyKey: string;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      pendingAttemptRef.current = null;
    }
  }, [open, scheduledDate]);

  const mutation = useMutation({
    mutationFn: async (dto: CreateScheduledWorkoutDto) => {
      const planId = activePlanId || (await getActivePlan())?.plan?.id;
      if (!planId) throw new Error(t("missingActivePlan"));
      return createPlanWorkout(planId, dto);
    },
    onSuccess: async () => {
      pendingAttemptRef.current = null;
      await invalidateAfterPlanMutation(queryClient, {
        planId: activePlanId ?? undefined,
      });
      toast.success(t("success"));
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast.error(error.message || t("failed"));
    },
  });

  const handleSave = async (payload: WorkoutEditorPayload) => {
    const baseDto: CreateScheduledWorkoutDto = {
      scheduledDate,
      sportType: payload.sportType,
      sportDefinitionCode: payload.sportDefinitionCode,
      text: payload.text,
      notes: payload.notes || null,
      name: payload.name ?? null,
      poolLength: payload.poolLength ?? null,
      poolLengthUnit: payload.poolLengthUnit ?? null,
      blocks: payload.blocks,
      definition: payload.definition,
    };
    const signature = JSON.stringify([activePlanId ?? null, baseDto]);
    if (pendingAttemptRef.current?.signature !== signature) {
      pendingAttemptRef.current = {
        signature,
        idempotencyKey: generateIdempotencyKey(),
      };
    }
    await mutation.mutateAsync({
      ...baseDto,
      idempotencyKey: pendingAttemptRef.current.idempotencyKey,
    });
  };

  const dateLabel = (
    <p className="text-mobile-caption text-muted-foreground pc:text-xs">
      {t("dateLabel", { date: scheduledDate })}
    </p>
  );

  return (
    <WorkoutEditorSheet
      open={open}
      inline={inline}
      dialogPresentation={inline ? "adaptive" : "centered"}
      mobilePlanLayout
      onOpenChange={onOpenChange}
      title={t("title")}
      resetKey={scheduledDate}
      headerExtra={dateLabel}
      showNameField
      onSave={handleSave}
      saveLabel={mutation.isPending ? t("creating") : t("create")}
    />
  );
}
