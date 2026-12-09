"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { useLocale } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  updatePlanWorkout,
  type PlanSportType,
  type PlanWorkout,
} from "@/api/plans";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import type { CalendarCreateKind } from "./calendar-context-actions";

const CalendarCreateWorkoutSheet = dynamic(
  () =>
    import("./calendar-create-workout-sheet").then(
      (module) => module.CalendarCreateWorkoutSheet,
    ),
  { ssr: false },
);
const CompetitionEventDialog = dynamic(
  () =>
    import("@/components/competition/competition-event-dialog").then(
      (module) => module.CompetitionEventDialog,
    ),
  { ssr: false },
);

export function useCalendarEditing({
  onSelectDate,
}: {
  onSelectDate?: (date: Dayjs) => void;
} = {}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState<{
    kind: CalendarCreateKind;
    date: string;
  } | null>(null);

  const moveWorkout = useCallback(
    async (workout: PlanWorkout, targetDate: string) => {
      if (!workout.planId || !workout.scheduledDate) return;
      if (targetDate === workout.scheduledDate) return;

      const deltaDays = dayjs(targetDate)
        .startOf("day")
        .diff(dayjs(workout.scheduledDate).startOf("day"), "day");
      const baseOffset =
        typeof workout.dayOffset === "number" ? workout.dayOffset : 0;
      const nextOffset = Math.max(0, baseOffset + deltaDays);
      const weekIndex = Math.floor(nextOffset / 7) + 1;
      const dayIndex = (nextOffset % 7) + 1;
      const title = workout.name?.trim() || (zh ? "训练课" : "Workout");

      try {
        await updatePlanWorkout(workout.planId, workout.id, {
          weekIndex,
          dayIndex,
          sportType: (workout.sportType as PlanSportType) ?? "RUN",
          sportDefinitionCode: workout.sportDefinitionCode ?? undefined,
          name: workout.name ?? undefined,
          text: workout.text,
          notes: workout.notes ?? undefined,
        });
        await invalidateAfterPlanMutation(queryClient, {
          planId: workout.planId,
        });
        toast.success(
          zh
            ? `已将「${title}」移至 ${dayjs(targetDate).format("M月D日")}`
            : `Moved "${title}" to ${targetDate}`,
        );
      } catch (err) {
        toast.error(
          err instanceof Error && err.message
            ? err.message
            : zh
              ? "移动训练课失败，请重试"
              : "Failed to move workout",
        );
      }
    },
    [queryClient, zh],
  );

  return {
    creating,
    setCreating,
    createOnDate(kind: CalendarCreateKind, date: Dayjs) {
      onSelectDate?.(date);
      setCreating({ kind, date: date.format("YYYY-MM-DD") });
    },
    moveWorkout,
    requestMove: undefined,
  };
}

export function CalendarEditingDialogs({
  editing,
  planId,
}: {
  editing: ReturnType<typeof useCalendarEditing>;
  planId?: string | null;
  showResume?: boolean;
}) {
  const { creating, setCreating } = editing;
  const close = (open: boolean) => {
    if (!open) setCreating(null);
  };
  return (
    <>
      {creating?.kind === "workout" ? (
        <CalendarCreateWorkoutSheet
          open
          onOpenChange={close}
          scheduledDate={creating.date}
          activePlanId={planId}
        />
      ) : null}
      {creating?.kind === "competition" ? (
        <CompetitionEventDialog
          open
          event={null}
          onOpenChange={close}
          defaultDate={creating.date}
        />
      ) : null}
    </>
  );
}
