"use client";

import { useImperativeHandle, useMemo, useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import type {
  CalendarWorkingDraft,
  CalendarWorkingEdit,
} from "@shared/plan-calendar-draft";
import { Button } from "@/components/ui/button";
import { useCalendarWorkingDraft } from "./use-calendar-working-draft";
import { CalendarWorkingDraftStatus } from "./calendar-working-draft-status";
import type { PlanWorkout } from "@/api/plans";
import type { WorkoutEditorPayload } from "@/components/plan/WorkoutEditorSheet";
import { CalendarMovePreviewCalendar } from "./calendar-move-preview-calendar";
import { canMoveCalendarWorkout } from "./calendar-move-model";
import { useCalendarDraftReveal } from "./use-calendar-draft-reveal";
import { calendarWorkingProjection } from "./calendar-working-draft-model";
import styles from "./calendar-working-editor.module.css";

export { calendarWorkingDraftKey } from "./use-calendar-working-draft";
export function CalendarWorkingEditor({
  planId,
  initialDate,
  onClose,
  closeRef,
  showStatus = true,
  hideConfirmActions = false,
  onSaveDraft,
  coachRunning = false,
  followDate,
  followDateSeq,
}: {
  planId: string;
  initialDate: string;
  onClose?: () => void;
  closeRef?: Ref<() => void>;
  showStatus?: boolean;
  /** When hosted inside /ai-coach split view, hide duplicate confirm/discard actions so confirmation stays exclusively in the left confirmation bar (Spec:S09). */
  hideConfirmActions?: boolean;
  onSaveDraft?: (draft: CalendarWorkingDraft) => Promise<void>;
  coachRunning?: boolean;
  followDate?: string;
  followDateSeq?: number;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  const tm = useTranslations("CalendarMove");
  const [saving, setSaving] = useState(false);
  const { query, draft, mutation, busy, pending } =
    useCalendarWorkingDraft(planId);
  const projection = useMemo(() => calendarWorkingProjection(draft), [draft]);
  const accepted = draft?.edits.length ?? 0;
  const revealed = useCalendarDraftReveal(
    projection,
    draft?.stage === "ARRANGING",
    !query.isPending,
  );
  const visibleProjection = revealed.draft;
  const evaluating = saving || coachRunning;
  const canConfirm =
    draft?.stage === "READY" &&
    (!draft.review?.coaching || draft.review.coachAssessmentComplete === true);
  const save = async () => {
    if (!draft || busy || evaluating) return;
    if (!onSaveDraft) {
      mutation.mutate({ action: "review" });
      return;
    }
    setSaving(true);
    try {
      await onSaveDraft(draft);
    } finally {
      setSaving(false);
    }
  };
  const canEdit = (workout: PlanWorkout) =>
    !busy &&
    !evaluating &&
    !workout.id.startsWith("original:") &&
    canMoveCalendarWorkout(workout);
  const patch = (edits: CalendarWorkingEdit[]) =>
    mutation.mutate({ action: "patch", edits });
  const patchAsync = async (edits: CalendarWorkingEdit[]) => {
    await mutation.mutateAsync({ action: "patch", edits });
  };
  const buildMoveEdit = (
    workout: PlanWorkout,
    targetDate: string,
    payload?: WorkoutEditorPayload,
  ): CalendarWorkingEdit => {
    const original = draft?.workouts[workout.id] as PlanWorkout | undefined;
    return {
      kind: "UPDATE",
      workoutId: workout.id,
      expectedRevision: original?.revision ?? workout.revision!,
      targetDate,
      intent: "MOVE",
      ...(payload
        ? {
            workout: {
              sportType: payload.sportType,
              sportDefinitionCode: payload.sportDefinitionCode,
              name: payload.name,
              notes: payload.notes,
              poolLength: payload.poolLength,
              poolLengthUnit: payload.poolLengthUnit,
              definition: payload.definition,
            },
          }
        : {}),
    };
  };
  const move = (
    workout: PlanWorkout,
    targetDate: string,
    payload?: WorkoutEditorPayload,
  ) => {
    if (!canEdit(workout)) return;
    patch([buildMoveEdit(workout, targetDate, payload)]);
  };
  // Closing leaves the server workspace intact.
  useImperativeHandle(closeRef, () => () => onClose?.(), [onClose]);
  return (
    <div
      className="relative flex h-full min-h-0 flex-col gap-3 p-3 pb-0"
      data-calendar-working-editor
    >
      {showStatus ? <CalendarWorkingDraftStatus planId={planId} /> : null}
      <div className={`${styles.calendar} min-h-0 flex-1`}>
        <CalendarMovePreviewCalendar
          planId={planId}
          initialDate={initialDate}
          followDate={followDate}
          followDateSeq={followDateSeq}
          instanceId={`working:${planId}`}
          presentation={null}
          renderActions={
            draft && accepted > 0 && (!hideConfirmActions || !canConfirm)
              ? () => (
                  <div className="absolute inset-x-0 bottom-0 z-10 mx-auto flex w-fit gap-2 rounded-control bg-background/95 p-1 shadow-sm">
                    {!hideConfirmActions ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pending || evaluating}
                        onClick={() => mutation.mutate({ action: "discard" })}
                      >
                        {tm("cancel")}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={busy || evaluating || revealed.pending}
                      onClick={() =>
                        canConfirm && !hideConfirmActions
                          ? mutation.mutate({ action: "confirm" })
                          : void save()
                      }
                    >
                      {busy || evaluating ? (
                        <HugeIcon icon={Loading03Icon}
                          aria-hidden
                          className="size-4 motion-safe:animate-spin"
                        />
                      ) : null}
                      {canConfirm && !hideConfirmActions
                        ? t("confirm")
                        : t("save")}
                    </Button>
                  </div>
                )
              : undefined
          }
          canEdit={canEdit}
          onEdit={async (w, p) => {
            if (!canEdit(w)) return;
            await patchAsync([buildMoveEdit(w, w.scheduledDate!, p)]);
          }}
          draft={{
            value: visibleProjection,
            disabled: busy || evaluating,
            move,
            undo: (w) =>
              mutation.mutate({
                action: "undo",
                workoutIds: [w.id.replace(/^original:/, "")],
              }),
            remove: (w) => {
              if (canEdit(w))
                patch([
                  {
                    kind: "DELETE",
                    workoutId: w.id,
                    expectedRevision:
                      (draft?.workouts[w.id] as PlanWorkout | undefined)
                        ?.revision ?? w.revision!,
                  },
                ]);
            },
            skip: (w) => {
              if (canEdit(w))
                patch([
                  {
                    kind: "SKIP",
                    workoutId: w.id,
                    expectedRevision:
                      (draft?.workouts[w.id] as PlanWorkout | undefined)
                        ?.revision ?? w.revision!,
                  },
                ]);
            },
            add: (date, payload) =>
              patchAsync([
                {
                  kind: "ADD",
                  candidateKey: crypto.randomUUID(),
                  targetDate: date,
                  workout: {
                    sportType: payload.sportType,
                    sportDefinitionCode: payload.sportDefinitionCode,
                    name: payload.name,
                    notes: payload.notes,
                    poolLength: payload.poolLength,
                    poolLengthUnit: payload.poolLengthUnit,
                    definition: payload.definition,
                  },
                },
              ]),
          }}
        />
      </div>
    </div>
  );
}
