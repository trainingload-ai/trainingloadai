"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft02Icon,
  Cancel01Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { previewMetricsFromStructure } from "@shared/plan-share";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { isReadOnlyWorkoutOrigin } from "./calendar-move-model";
import type { ParsedPlan } from "@/api/workout";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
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
import { usePcViewport } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  CalendarWorkoutInspector,
  type CalendarWorkoutInspectorTab,
  type CalendarWorkoutLinkedActivityMeta,
} from "./CalendarWorkoutInspector";

const VIEWPORT_MARGIN_PX = 16;
const DEFAULT_COACH_PANEL_WIDTH_PX = 420;
const KEYBOARD_MOVE_STEP_PX = 16;
const KEYBOARD_MOVE_LARGE_STEP_PX = 48;

function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampWorkoutDialogOffset(
  offsetX: number,
  offsetY: number,
  dialogWidth: number,
  dialogHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = VIEWPORT_MARGIN_PX,
): { x: number; y: number } {
  const baseLeft = (viewportWidth - dialogWidth) / 2;
  const baseTop = (viewportHeight - dialogHeight) / 2;
  const minLeft = Math.min(margin, Math.max(0, baseLeft));
  const maxLeft = Math.max(minLeft, viewportWidth - dialogWidth - margin);
  const minTop = Math.min(margin, Math.max(0, baseTop));
  const maxTop = Math.max(minTop, viewportHeight - dialogHeight - margin);
  return {
    x: Math.round(clamp(offsetX, minLeft - baseLeft, maxLeft - baseLeft)),
    y: Math.round(clamp(offsetY, minTop - baseTop, maxTop - baseTop)),
  };
}

export function computeCoachAvoidanceOffsetX(
  dialogWidth: number,
  viewportWidth: number,
  coachPanelWidth: number,
  margin = VIEWPORT_MARGIN_PX,
): number {
  const baseLeft = (viewportWidth - dialogWidth) / 2;
  const availableWidth = Math.max(0, viewportWidth - coachPanelWidth);
  const idealLeft = (availableWidth - dialogWidth) / 2;
  const minLeft = Math.min(margin, Math.max(0, baseLeft));
  const maxLeftBeforePanel = Math.max(
    minLeft,
    availableWidth - dialogWidth - margin,
  );
  const targetLeft = clamp(idealLeft, minLeft, maxLeftBeforePanel);
  return Math.round(targetLeft - baseLeft);
}

function readCoachSidePanelWidth(): number {
  if (typeof document === "undefined") return DEFAULT_COACH_PANEL_WIDTH_PX;
  const aside = document.querySelector<HTMLElement>(
    "aside[data-coach-surface]",
  );
  if (!aside) return DEFAULT_COACH_PANEL_WIDTH_PX;
  const cssVar = Number.parseFloat(
    aside.style.getPropertyValue("--coach-panel-width"),
  );
  if (Number.isFinite(cssVar) && cssVar > 0) return cssVar;
  const rectWidth = aside.getBoundingClientRect().width;
  if (rectWidth > 0) return rectWidth;
  return DEFAULT_COACH_PANEL_WIDTH_PX;
}

function isOutsideDismissExempt(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "[data-coach-surface], [data-coach-surface-control], [data-radix-popper-content-wrapper], [data-sonner-toaster], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']",
    ),
  );
}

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
  preferInitialWorkout?: boolean;
  isDraftAddition?: boolean;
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
  confirmDelete?: boolean;
  hideDelete?: boolean;
  onMoveWorkout?: () => void;
  onUndoWorkout?: () => void;
  undoLabel?: string;
  undoAriaLabel?: string;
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
  preferInitialWorkout = false,
  isDraftAddition = false,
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
  confirmDelete,
  hideDelete,
  onMoveWorkout,
  onUndoWorkout,
  undoLabel,
  undoAriaLabel,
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
  const tShared = useTranslations("SharedUI");
  const isDesktopFloating = usePcViewport() === true;
  const coachPanel = useCoachPanel();
  const coachPanelVisible = Boolean(coachPanel?.visible);

  const [uncontrolledEditing, setUncontrolledEditing] = useState(false);
  const [nestedDialogOpen, setNestedDialogOpen] = useState(false);
  const [draftPreview, setDraftPreview] =
    useState<WorkoutEditorPreviewState | null>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [coachPanelWidth, setCoachPanelWidth] = useState(
    DEFAULT_COACH_PANEL_WIDTH_PX,
  );
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const contentRef = useRef<HTMLDivElement | null>(null);
  const userDraggedRef = useRef(false);
  const prevCoachVisibleRef = useRef(coachPanelVisible);
  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);
  const announcementTimerRef = useRef<number | null>(null);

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

  const getDialogMetrics = useCallback(
    (overridePanelWidth?: number) => {
      const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
      const vh = typeof window !== "undefined" ? window.innerHeight : 800;
      const panelW = overridePanelWidth ?? coachPanelWidth;
      const fallbackWidth = editing
        ? coachPanelVisible
          ? Math.max(640, Math.min(1120, vw - panelW - 32))
          : Math.min(1120, vw - 32)
        : Math.min(400, vw - 32);
      const fallbackHeight = Math.min(editing ? 736 : 672, Math.round(vh * 0.85));
      const rect = contentRef.current?.getBoundingClientRect();
      const width = rect && rect.width > 0 ? rect.width : fallbackWidth;
      const height = rect && rect.height > 0 ? rect.height : fallbackHeight;
      return { width, height, vw, vh };
    },
    [coachPanelVisible, coachPanelWidth, editing],
  );

  const announceMoved = useCallback(() => {
    setLiveAnnouncement(t("dragDialogMoved"));
    if (typeof window === "undefined") return;
    if (announcementTimerRef.current !== null) {
      window.clearTimeout(announcementTimerRef.current);
    }
    announcementTimerRef.current = window.setTimeout(() => {
      setLiveAnnouncement("");
      announcementTimerRef.current = null;
    }, 1000);
  }, [t]);

  useEffect(() => {
    return () => {
      if (
        typeof window !== "undefined" &&
        announcementTimerRef.current !== null
      ) {
        window.clearTimeout(announcementTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      if (!isControlled) setUncontrolledEditing(false);
      setNestedDialogOpen(false);
      setDraftPreview(null);
      setIsDragging(false);
      dragSessionRef.current = null;
      userDraggedRef.current = false;
    }
  }, [isControlled, open]);

  useEffect(() => {
    setDraftPreview(null);
  }, [workout?.id, editing]);

  // Measure live CoachSidePanel width whenever it is visible on desktop.
  useEffect(() => {
    if (!open || !isDesktopFloating || !coachPanelVisible) return;
    const syncWidth = () => {
      const next = readCoachSidePanelWidth();
      setCoachPanelWidth((prev) => (prev === next ? prev : next));
    };
    syncWidth();
    const aside = document.querySelector<HTMLElement>(
      "aside[data-coach-surface]",
    );
    if (!aside || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncWidth);
    observer.observe(aside);
    return () => observer.disconnect();
  }, [open, isDesktopFloating, coachPanelVisible]);

  // Reset position when opening or switching to a different workout.
  useEffect(() => {
    if (!open || !isDesktopFloating) {
      setOffset({ x: 0, y: 0 });
      userDraggedRef.current = false;
      prevCoachVisibleRef.current = coachPanelVisible;
      return;
    }
    userDraggedRef.current = false;
    const panelW = coachPanelVisible ? readCoachSidePanelWidth() : 0;
    if (coachPanelVisible) {
      setCoachPanelWidth(panelW);
    }
    const { width, height, vw, vh } = getDialogMetrics(panelW);
    const initialX = coachPanelVisible
      ? computeCoachAvoidanceOffsetX(width, vw, panelW)
      : 0;
    setOffset(clampWorkoutDialogOffset(initialX, 0, width, height, vw, vh));
    prevCoachVisibleRef.current = coachPanelVisible;
  }, [open, workout?.id, isDesktopFloating]);

  // Smart avoidance when CoachSidePanel opens/closes or resizes while the dialog is open.
  useEffect(() => {
    const prevVisible = prevCoachVisibleRef.current;
    prevCoachVisibleRef.current = coachPanelVisible;
    if (!open || !isDesktopFloating) return;

    const panelW = coachPanelVisible ? readCoachSidePanelWidth() : 0;
    if (coachPanelVisible && panelW !== coachPanelWidth) {
      setCoachPanelWidth(panelW);
    }
    const { width, height, vw, vh } = getDialogMetrics(panelW);

    setOffset((current) => {
      if (coachPanelVisible) {
        const baseLeft = (vw - width) / 2;
        const currentRight = baseLeft + current.x + width;
        const safeRightLimit = vw - panelW - VIEWPORT_MARGIN_PX;
        const openedJustNow = !prevVisible;
        if (
          !userDraggedRef.current ||
          (openedJustNow && currentRight > safeRightLimit)
        ) {
          const nextX = computeCoachAvoidanceOffsetX(width, vw, panelW);
          return clampWorkoutDialogOffset(
            nextX,
            current.y,
            width,
            height,
            vw,
            vh,
          );
        }
      } else if (prevVisible && !userDraggedRef.current) {
        return clampWorkoutDialogOffset(0, current.y, width, height, vw, vh);
      }
      return clampWorkoutDialogOffset(
        current.x,
        current.y,
        width,
        height,
        vw,
        vh,
      );
    });
  }, [
    open,
    isDesktopFloating,
    coachPanelVisible,
    coachPanelWidth,
    editing,
    getDialogMetrics,
  ]);

  // Re-clamp on viewport resize so the dialog stays reachable.
  useEffect(() => {
    if (!open || !isDesktopFloating || typeof window === "undefined") return;
    const handleResize = () => {
      const panelW = coachPanelVisible ? readCoachSidePanelWidth() : 0;
      const { width, height, vw, vh } = getDialogMetrics(panelW);
      setOffset((current) => {
        if (coachPanelVisible && !userDraggedRef.current) {
          const nextX = computeCoachAvoidanceOffsetX(width, vw, panelW);
          return clampWorkoutDialogOffset(
            nextX,
            current.y,
            width,
            height,
            vw,
            vh,
          );
        }
        return clampWorkoutDialogOffset(
          current.x,
          current.y,
          width,
          height,
          vw,
          vh,
        );
      });
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [open, isDesktopFloating, coachPanelVisible, getDialogMetrics]);

  const handleDragPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDesktopFloating || event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      const interactive = target?.closest(
        'button, input, select, textarea, a, [role="tab"]',
      );
      if (interactive && !interactive.hasAttribute("data-workout-dialog-drag-grip")) {
        return;
      }
      dragSessionRef.current = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
      };
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignore synthetic pointer ids in tests.
      }
      setIsDragging(true);
    },
    [isDesktopFloating, offset.x, offset.y],
  );

  const handleDragPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const session = dragSessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
        return;
      }
      const dx = event.clientX - session.startClientX;
      const dy = event.clientY - session.startClientY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        userDraggedRef.current = true;
      }
      const { width, height, vw, vh } = getDialogMetrics();
      setOffset(
        clampWorkoutDialogOffset(
          session.startOffsetX + dx,
          session.startOffsetY + dy,
          width,
          height,
          vw,
          vh,
        ),
      );
    },
    [getDialogMetrics],
  );

  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    setIsDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture cleanup errors.
    }
  }, []);

  const handleGripKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (!isDesktopFloating) return;
      const step = event.shiftKey
        ? KEYBOARD_MOVE_LARGE_STEP_PX
        : KEYBOARD_MOVE_STEP_PX;
      let dx = 0;
      let dy = 0;
      if (event.key === "ArrowLeft") dx = -step;
      else if (event.key === "ArrowRight") dx = step;
      else if (event.key === "ArrowUp") dy = -step;
      else if (event.key === "ArrowDown") dy = step;
      else return;
      event.preventDefault();
      userDraggedRef.current = true;
      const { width, height, vw, vh } = getDialogMetrics();
      setOffset((current) =>
        clampWorkoutDialogOffset(
          current.x + dx,
          current.y + dy,
          width,
          height,
          vw,
          vh,
        ),
      );
      announceMoved();
    },
    [announceMoved, getDialogMetrics, isDesktopFloating],
  );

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

  const desktopFloatingStyle = useMemo<CSSProperties | undefined>(() => {
    if (!isDesktopFloating) return undefined;
    return {
      transform: `translate3d(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px), 0)`,
      ...(editing && coachPanelVisible
        ? {
            maxWidth: `max(640px, calc(100vw - ${coachPanelWidth}px - 2rem))`,
          }
        : {}),
    };
  }, [
    coachPanelVisible,
    coachPanelWidth,
    editing,
    isDesktopFloating,
    offset.x,
    offset.y,
  ]);

  return (
    <Dialog
      open={open}
      modal={!isDesktopFloating}
      onOpenChange={handleOpenChange}
    >
      <DialogContent
        ref={contentRef}
        desktopLayout="workspace"
        showFallbackTitle={false}
        showOverlay={!isDesktopFloating}
        showCloseButton={!isDesktopFloating}
        data-workout-dialog=""
        data-workout-dialog-floating={isDesktopFloating ? "true" : undefined}
        data-workout-dialog-mode={editing ? "edit" : "detail"}
        style={desktopFloatingStyle}
        onCloseAutoFocus={onCloseAutoFocus}
        onPointerDownOutside={(event) => {
          if (
            nestedDialogOpen ||
            (isDesktopFloating && isOutsideDismissExempt(event.target))
          ) {
            event.preventDefault();
          }
        }}
        onFocusOutside={(event) => {
          if (nestedDialogOpen || isDesktopFloating) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (nestedDialogOpen) {
            event.preventDefault();
          }
        }}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "@container/workout-inspector inset-x-auto left-1/2 top-1/2 bottom-auto flex -translate-x-1/2 -translate-y-1/2 flex-col gap-0 overflow-hidden rounded-t-popover rounded-b-popover bg-popover p-0 text-popover-foreground shadow-popover pc:rounded-overlay pc:p-0",
          isDesktopFloating
            ? "pc:animate-none pc:translate-x-0 pc:translate-y-0 pc:shadow-2xl pc:ring-1 pc:ring-border/70"
            : "",
          isDragging
            ? "transition-none"
            : "transition-[transform,width,max-width] duration-200 ease-out motion-reduce:transition-none",
          editing
            ? "h-[min(46rem,92dvh)] max-h-[92dvh] w-[min(640px,calc(100vw-1rem))] max-w-none pc:h-[min(46rem,88dvh)] pc:max-h-[88dvh] pc:w-[min(1120px,calc(100vw-2rem))] pc:max-w-[min(1120px,calc(100vw-2rem))]"
            : "h-[min(42rem,85dvh)] max-h-[85dvh] w-[min(400px,calc(100vw-1.5rem))] max-w-none pc:w-[min(400px,calc(100vw-2rem))] pc:max-w-[min(400px,calc(100vw-2rem))]",
        )}
      >
        <DialogTitle className="sr-only">{titleText}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("workoutDetails")}
        </DialogDescription>
        <div className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </div>
        {isDesktopFloating ? (
          <div
            data-workout-dialog-drag-handle=""
            style={{ WebkitUserSelect: "none" }}
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={() => {
              dragSessionRef.current = null;
              setIsDragging(false);
            }}
            className={cn(
              "hidden h-9 shrink-0 select-none touch-none items-center justify-between gap-2 border-b border-divider bg-popover px-3 pc:flex",
              isDragging ? "cursor-grabbing" : "cursor-grab",
            )}
          >
            <div className="min-w-7 shrink-0" aria-hidden="true" />
            <button
              type="button"
              data-workout-dialog-drag-grip=""
              aria-label={t("dragDialogHandle")}
              onKeyDown={handleGripKeyDown}
              className={cn(
                "group flex h-6 flex-1 items-center justify-center rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isDragging ? "cursor-grabbing" : "cursor-grab",
              )}
            >
              <span
                aria-hidden="true"
                className="h-1 w-10 rounded-full bg-muted-foreground/30 transition-colors group-hover:bg-muted-foreground/55"
              />
            </button>
            <DialogClose asChild>
              <button
                type="button"
                data-slot="dialog-close"
                aria-label={tShared("close")}
                title={tShared("close")}
                className="grid size-7 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <HugeIcon
                  icon={Cancel01Icon}
                  aria-hidden="true"
                  className="size-4"
                />
                <span className="sr-only">{tShared("close")}</span>
              </button>
            </DialogClose>
          </div>
        ) : null}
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
                  ? "hidden pc:flex pc:w-[380px] pc:shrink-0 pc:border-l pc:border-divider"
                  : "flex-1",
              )}
            >
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <CalendarWorkoutInspector
                  key={inspectorKey ?? workout.id}
                  workout={workout}
                  previewWorkout={previewWorkout}
                  preferInitialWorkout={preferInitialWorkout}
                  isDraftAddition={isDraftAddition}
                  activity={activity}
                  readOnly={readOnly}
                  editing={editing}
                  reserveCloseSpace={!isDesktopFloating}
                  hasExternalFooter={Boolean(footer)}
                  canEditOverride={
                    isReadOnlyWorkoutOrigin(workout) ? false : canEditOverride
                  }
                  canDeleteOverride={canDeleteOverride}
                  onEditWorkout={() => {
                    if (!isReadOnlyWorkoutOrigin(workout)) setEditing(!editing);
                  }}
                  onDeleteWorkout={onDeleteWorkout}
                  confirmDelete={confirmDelete}
                  hideDelete={hideDelete}
                  onMoveWorkout={
                    isReadOnlyWorkoutOrigin(workout) ? undefined : onMoveWorkout
                  }
                  onUndoWorkout={onUndoWorkout}
                  undoLabel={undoLabel}
                  undoAriaLabel={undoAriaLabel}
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
