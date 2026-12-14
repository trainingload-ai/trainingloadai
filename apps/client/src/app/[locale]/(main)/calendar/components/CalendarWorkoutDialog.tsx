"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ArrowLeft02Icon, Loading03Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { previewMetricsFromStructure } from "@shared/plan-share";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import type { ParsedPlan } from "@/api/workout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { HugeIcon } from "@/components/ui/huge-icon";
import type {
  WorkoutEditorInitialValue,
  WorkoutEditorPayload,
  WorkoutEditorPreviewState,
} from "@/components/plan/WorkoutEditorSheet";
import { cn } from "@/lib/utils";
import {
  CalendarWorkoutInspector,
  type CalendarWorkoutInspectorTab,
  type CalendarWorkoutLinkedActivityMeta,
} from "./CalendarWorkoutInspector";

function EditorLoadingFallback() {
  const t = useTranslations("ViewWorkoutDialog");
  return (
    <div
      role="status"
      className="flex h-full min-h-40 items-center justify-center text-muted-foreground"
    >
      <HugeIcon
        icon={Loading03Icon}
        aria-hidden="true"
        className="size-4 animate-spin motion-reduce:animate-none"
      />
      <span className="sr-only">{t("actionPending")}</span>
    </div>
  );
}

const LazyWorkoutStructureEditorDialog = dynamic(
  () =>
    import("./WorkoutStructureEditorDialog").then(
      (mod) => mod.WorkoutStructureEditorDialog,
    ),
  { ssr: false, loading: EditorLoadingFallback },
);

const LazyWorkoutEditorSheet = dynamic(
  () =>
    import("@/components/plan/WorkoutEditorSheet").then(
      (mod) => mod.WorkoutEditorSheet,
    ),
  { ssr: false, loading: EditorLoadingFallback },
);

function buildLivePreviewWorkout(
  base: PlanWorkout,
  preview: WorkoutEditorPreviewState | null,
): PlanWorkout | null {
  if (!preview) return null;
  const metrics =
    preview.structure.kind === "ENDURANCE" ||
    preview.structure.kind === "STRENGTH"
      ? previewMetricsFromStructure(preview.structure)
      : null;
  const nextSummary: PlanWorkout["summary"] =
    preview.summary ??
    (preview.structure.kind === "ENDURANCE" && base.summary?.kind === "ENDURANCE"
      ? {
          ...base.summary,
          durationSeconds:
            metrics?.durationSeconds ?? base.summary.durationSeconds,
        }
      : preview.structure.kind === "STRENGTH" &&
          base.summary?.kind === "STRENGTH"
        ? {
            ...base.summary,
            durationSeconds:
              metrics?.durationSeconds ?? base.summary.durationSeconds,
            exerciseCount: preview.structure.exercises.length,
          }
        : base.summary);

  return {
    ...base,
    name: preview.name ?? base.name,
    notes: preview.notes,
    text: preview.text,
    sportType: preview.sportType,
    sportDefinitionCode: preview.sportDefinitionCode,
    structureKind: preview.structureKind,
    structure: preview.structure,
    summary: nextSummary,
    estimatedLoad:
      metrics?.previewLoad && metrics.previewLoad > 0
        ? metrics.previewLoad
        : base.estimatedLoad,
    poolLength: preview.poolLength,
    poolLengthUnit: preview.poolLengthUnit,
  };
}

export type CalendarWorkoutDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workout: PlanWorkout | null;
  activity?: Activity;
  readOnly?: boolean;
  /** Controlled edit mode; omit for uncontrolled toggling inside the dialog. */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Optional custom save handler (e.g. /ai-coach draft staging). When omitted, saves directly to the published workout via WorkoutStructureEditorDialog. */
  onSaveEdit?: (
    workout: PlanWorkout,
    payload: WorkoutEditorPayload,
  ) => Promise<void>;
  /** Close the entire dialog after onSaveEdit completes (used for draft staging in /ai-coach). */
  closeOnSaveEdit?: boolean;
  saveLabel?: string;
  canEditOverride?: boolean;
  canDeleteOverride?: boolean;
  onDeleteWorkout?: () => void | Promise<void | boolean>;
  onMoveWorkout?: () => void;
  onUndoWorkout?: () => void;
  undoLabel?: string;
  undoDisabled?: boolean;
  onAskCoach?: (prompt: string) => void;
  onDeleted?: () => void;
  onTabChange?: (tab: CalendarWorkoutInspectorTab) => void;
  onLinkedActivityChange?: (
    linked: CalendarWorkoutLinkedActivityMeta | null,
  ) => void;
  /** Optional footer slot rendered beneath the details column (e.g. Open calendar / View full activity). */
  footer?: ReactNode;
  /** Optional body shown while workout is still loading or failed to resolve. */
  fallbackContent?: ReactNode;
  inspectorKey?: string;
  onCloseAutoFocus?: (event: Event) => void;
};

export function CalendarWorkoutDialog({
  open,
  onOpenChange,
  workout,
  activity,
  readOnly = false,
  editing: controlledEditing,
  onEditingChange,
  onSaveEdit,
  closeOnSaveEdit = false,
  saveLabel,
  canEditOverride,
  canDeleteOverride,
  onDeleteWorkout,
  onMoveWorkout,
  onUndoWorkout,
  undoLabel,
  undoDisabled = false,
  onAskCoach,
  onDeleted,
  onTabChange,
  onLinkedActivityChange,
  footer,
  fallbackContent,
  inspectorKey,
  onCloseAutoFocus,
}: CalendarWorkoutDialogProps) {
  const t = useTranslations("CalendarExperience");
  const tEditor = useTranslations("WorkoutEditor");
  const [uncontrolledEditing, setUncontrolledEditing] = useState(false);
  const [nestedDialogOpen, setNestedDialogOpen] = useState(false);
  const [draftPreview, setDraftPreview] =
    useState<WorkoutEditorPreviewState | null>(null);

  const isControlled = controlledEditing !== undefined;
  const editing = Boolean(
    workout && (isControlled ? controlledEditing : uncontrolledEditing),
  );

  const setEditing = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledEditing(next);
      onEditingChange?.(next);
      if (!next) setDraftPreview(null);
    },
    [isControlled, onEditingChange],
  );

  useEffect(() => {
    if (!open) {
      if (!isControlled) setUncontrolledEditing(false);
      setNestedDialogOpen(false);
      setDraftPreview(null);
    }
  }, [isControlled, open]);

  useEffect(() => {
    setDraftPreview(null);
  }, [workout?.id, editing]);

  const editorInitialValue = useMemo<WorkoutEditorInitialValue | undefined>(
    () =>
      workout
        ? {
            name: workout.name,
            text: workout.text,
            notes: workout.notes ?? undefined,
            sportType: workout.sportType,
            sportDefinitionCode: workout.sportDefinitionCode,
            structureKind: workout.structureKind,
            structure: workout.structure,
            summary: workout.summary,
            poolLength: workout.poolLength,
            poolLengthUnit: workout.poolLengthUnit,
            blocks:
              workout.structure?.kind === "ENDURANCE"
                ? (workout.structure.blocks as ParsedPlan)
                : null,
          }
        : undefined,
    [workout],
  );

  const previewWorkout = useMemo(
    () =>
      editing && workout ? buildLivePreviewWorkout(workout, draftPreview) : null,
    [draftPreview, editing, workout],
  );

  const handleOpenChange = (next: boolean) => {
    if (!next && nestedDialogOpen) return;
    if (!next) {
      if (!isControlled) setUncontrolledEditing(false);
      setDraftPreview(null);
    }
    onOpenChange(next);
  };

  const titleText = workout?.name?.trim() || t("workoutDetails");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        desktopLayout="workspace"
        showFallbackTitle={false}
        showCloseButton
        data-workout-dialog=""
        data-workout-dialog-mode={editing ? "edit" : "detail"}
        onCloseAutoFocus={onCloseAutoFocus}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "@container/workout-inspector inset-x-auto left-1/2 top-1/2 bottom-auto flex -translate-x-1/2 -translate-y-1/2 flex-col gap-0 overflow-hidden rounded-t-popover rounded-b-popover bg-popover p-0 text-popover-foreground shadow-popover transition-[width,max-width] duration-200 ease-out motion-reduce:transition-none pc:rounded-overlay pc:p-0",
          editing
            ? "h-[min(46rem,92dvh)] max-h-[92dvh] w-[min(640px,calc(100vw-1rem))] max-w-none pc:h-[min(46rem,88dvh)] pc:max-h-[88dvh] pc:w-[min(1120px,calc(100vw-2rem))] pc:max-w-[min(1120px,calc(100vw-2rem))]"
            : "h-[min(42rem,85dvh)] max-h-[85dvh] w-[min(400px,calc(100vw-1.5rem))] max-w-none pc:w-[min(400px,calc(100vw-2rem))] pc:max-w-[min(400px,calc(100vw-2rem))]",
        )}
      >
        <DialogTitle className="sr-only">{titleText}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("workoutDetails")}
        </DialogDescription>
        {workout ? (
          <div className="flex min-h-0 flex-1 flex-row overflow-hidden">
            {editing ? (
              <div
                data-workout-dialog-editor=""
                className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
              >
                <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-divider bg-popover px-3 py-2 pr-14 pc:hidden">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing(false)}
                    className="gap-2 px-2 text-body font-medium text-foreground"
                  >
                    <HugeIcon
                      icon={ArrowLeft02Icon}
                      className="size-4"
                      aria-hidden="true"
                    />
                    <span>{tEditor("buttons.backToDetails")}</span>
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
                  {onSaveEdit ? (
                    <LazyWorkoutEditorSheet
                      inline
                      inlineLayout="panel"
                      hideInlineCloseButton
                      escapeClosesInline={false}
                      editScope="content"
                      open
                      onOpenChange={(next) => {
                        if (!next) setEditing(false);
                      }}
                      title={workout.name || t("plannedTraining")}
                      readOnly={canEditOverride === false}
                      initialValue={editorInitialValue}
                      resetKey={`${workout.id}:${workout.revision ?? 0}`}
                      showNameField
                      saveLabel={saveLabel}
                      onDraftPreviewChange={setDraftPreview}
                      onSave={async (payload) => {
                        await onSaveEdit(workout, payload);
                        if (closeOnSaveEdit) {
                          handleOpenChange(false);
                        }
                      }}
                    />
                  ) : (
                    <LazyWorkoutStructureEditorDialog
                      inline
                      open
                      hideInlineCloseButton
                      escapeClosesInline={false}
                      workout={workout}
                      onDraftPreviewChange={setDraftPreview}
                      onOpenChange={(next) => {
                        if (!next) setEditing(false);
                      }}
                    />
                  )}
                </div>
              </div>
            ) : null}

            <div
              data-workout-dialog-details=""
              className={cn(
                "flex min-h-0 min-w-0 flex-col overflow-hidden bg-popover",
                editing
                  ? "hidden pc:flex pc:w-[360px] xl:w-[380px] pc:shrink-0 pc:border-l pc:border-divider"
                  : "flex-1",
              )}
            >
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <CalendarWorkoutInspector
                  key={inspectorKey ?? workout.id}
                  workout={workout}
                  previewWorkout={previewWorkout}
                  activity={activity}
                  readOnly={readOnly}
                  editing={editing}
                  reserveCloseSpace
                  hasExternalFooter={Boolean(footer)}
                  canEditOverride={canEditOverride}
                  canDeleteOverride={canDeleteOverride}
                  onEditWorkout={() => setEditing(!editing)}
                  onDeleteWorkout={onDeleteWorkout}
                  onMoveWorkout={onMoveWorkout}
                  onUndoWorkout={onUndoWorkout}
                  undoLabel={undoLabel}
                  undoDisabled={undoDisabled}
                  onAskCoach={onAskCoach}
                  onTabChange={onTabChange}
                  onLinkedActivityChange={onLinkedActivityChange}
                  onEditorOpenChange={setNestedDialogOpen}
                  onClose={() => handleOpenChange(false)}
                  onDeleted={() => {
                    onDeleted?.();
                    handleOpenChange(false);
                  }}
                />
              </div>
              {footer}
            </div>
          </div>
        ) : (
          fallbackContent ?? null
        )}
      </DialogContent>
    </Dialog>
  );
}
