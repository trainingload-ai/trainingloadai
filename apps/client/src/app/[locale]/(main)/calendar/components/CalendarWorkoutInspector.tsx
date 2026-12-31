"use client";

import { startTransition, useContext, useEffect, useId, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  Activity01Icon,
  ArrowLeft02Icon,
  ArrowLeftRightIcon,
  ArrowRight01Icon,
  ArrowUp02Icon,
  ArrowUpRight01Icon,
  Bicycle01Icon,
  BubbleChatIcon,
  Delete02Icon,
  Loading03Icon,
  PencilEdit02Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import type { Activity } from "@/api/activities";
import { usePlanWorkoutDetail } from "@/api/usePlans";
import {
  useCreateWorkoutComment,
  useDeleteWorkoutComment,
  useWorkoutComments,
} from "@/api/calendar-markers";
import {
  WorkoutRenderer,
  formatStrengthPrescription,
} from "@/components/workout/WorkoutRenderer";
import { normalizeStrengthEquipment } from "@shared/strength-exercise-taxonomy";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import { StrengthExerciseThumbnail } from "@/components/strength-library/strength-exercise-thumbnail";
import {
  StrengthExercisePreviewDialog,
  type StrengthExercisePreviewTarget,
} from "@/components/strength-library/strength-exercise-preview-dialog";
import { useStrengthLibraryLabels } from "@/components/strength-library/strength-library-labels";
import { useWorkoutDetailCommands } from "@/components/plan/use-workout-detail-commands";
import { Button } from "@/components/ui/button";
import { WorkoutActionConfirm } from "@/components/plan/workout-action-confirm";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { isMobileCoachViewport } from "@/components/coach-panel/coach-viewport";
import {
  CoachInlineAskContext,
  useCoachDetailHost,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import { formatLoadWithUnit } from "@/lib/metric-display";
import { cn } from "@/lib/utils";
import { usePcViewport } from "@/hooks/use-mobile";
import { calendarToday, isReadOnlyWorkoutOrigin } from "./calendar-move-model";
import { ThirdPartyProviderLogo } from "@/components/icons/third-party-provider-logo";
import { getExternalWorkoutProviderVisual } from "./external-workout-origin";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import { CalendarWorkoutExternalSyncIcons } from "./CalendarWorkoutExternalSyncIcons";
import {
  CalendarWorkoutActivity,
  useCalendarWorkoutActivity,
} from "./CalendarWorkoutActivity";
import { WorkoutStructureEditorDialog } from "./WorkoutStructureEditorDialog";

export type CalendarWorkoutInspectorTab =
  | "general"
  | "workout"
  | "activity"
  | "comments";

export type CalendarWorkoutLinkedActivityMeta = {
  hashId: string;
  title?: string;
};

function mergeDraftWorkoutWithPublished(
  liveWorkout: PlanWorkout,
  draftWorkout: PlanWorkout,
): PlanWorkout {
  return {
    ...liveWorkout,
    ...draftWorkout,
    blocks:
      draftWorkout.structure?.kind === "ENDURANCE"
        ? (draftWorkout.structure.blocks as PlanWorkout["blocks"])
        : draftWorkout.structure
          ? undefined
          : (draftWorkout.blocks ?? liveWorkout.blocks),
  };
}

export function CalendarWorkoutInspector({
  workout: initialWorkout,
  previewWorkout,
  preferInitialWorkout = false,
  isDraftAddition = false,
  activity,
  showHeader = true,
  readOnly = false,
  editing: controlledEditing,
  onBack,
  onDeleted,
  onClose,
  onEditorOpenChange,
  onInlineEditorOpenChange,
  onEditWorkout,
  onDeleteWorkout,
  confirmDelete = true,
  hideDelete = false,
  canEditOverride,
  canDeleteOverride,
  onUndoWorkout,
  undoLabel,
  undoAriaLabel,
  undoDisabled = false,
  onMoveWorkout,
  onAskCoach,
  onTabChange,
  onLinkedActivityChange,
  hasExternalFooter = false,
  reserveCloseSpace = false,
}: {
  workout: PlanWorkout;
  previewWorkout?: PlanWorkout | null;
  preferInitialWorkout?: boolean;
  isDraftAddition?: boolean;
  activity?: Activity;
  showHeader?: boolean;
  readOnly?: boolean;
  editing?: boolean;
  onBack?: () => void;
  onDeleted?: () => void;
  onClose?: () => void;
  onEditorOpenChange?: (open: boolean) => void;
  onInlineEditorOpenChange?: (open: boolean) => void;
  onEditWorkout?: () => void;
  onDeleteWorkout?: () => void | Promise<void | boolean>;
  confirmDelete?: boolean;
  hideDelete?: boolean;
  canEditOverride?: boolean;
  canDeleteOverride?: boolean;
  onUndoWorkout?: () => void;
  undoLabel?: string;
  undoAriaLabel?: string;
  undoDisabled?: boolean;
  onMoveWorkout?: () => void;
  onAskCoach?: (prompt: string) => void;
  onTabChange?: (tab: CalendarWorkoutInspectorTab) => void;
  onLinkedActivityChange?: (
    linked: CalendarWorkoutLinkedActivityMeta | null,
  ) => void;
  hasExternalFooter?: boolean;
  reserveCloseSpace?: boolean;
}) {
  const isSyntheticId =
    isDraftAddition ||
    /^(original:|candidate:|independent-draft:)/.test(initialWorkout.id);
  const fetchPublishedDetails = !readOnly && !isSyntheticId;
  const { data: liveWorkout } = usePlanWorkoutDetail(
    initialWorkout.planId ?? undefined,
    initialWorkout.id,
    fetchPublishedDetails,
  );
  const resolvedWorkout = !fetchPublishedDetails
    ? initialWorkout
    : preferInitialWorkout
      ? liveWorkout
        ? mergeDraftWorkoutWithPublished(liveWorkout, initialWorkout)
        : initialWorkout
      : (liveWorkout ?? initialWorkout);
  const workout = previewWorkout ?? resolvedWorkout;
  const activityQuery = useCalendarWorkoutActivity(resolvedWorkout, activity);
  const ts = useTranslations("CalendarWorkoutSession");
  const tActions = useTranslations("ViewWorkoutDialog");
  const tMove = useTranslations("CalendarMove");
  const tEditor = useTranslations("WorkoutEditor");
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tMobile = useTranslations("MobileCalendarTimeline");
  const tStrength = useTranslations("WorkoutEditor.strength.preview");
  const tSetType = useTranslations("LogStrengthActivityDialog.setType");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const { equipmentLabel } = useStrengthLibraryLabels();
  const desktop = usePcViewport() === true;
  const editTrigger = useRef<HTMLButtonElement>(null);
  const coachPanel = useCoachPanel();
  const detailHost = useCoachDetailHost();
  const inlineAskCoach = useContext(CoachInlineAskContext);
  const [tab, setTab] = useState<CalendarWorkoutInspectorTab>("general");
  const linkedActivityHashId =
    activityQuery.activity?.hashId?.trim() ||
    activityQuery.link?.activity?.hashId?.trim() ||
    undefined;
  const linkedActivityTitle =
    (activityQuery.activity
      ? getLocalizedActivityTitle(activityQuery.activity, tActivityTitle, "")
      : "") ||
    (activityQuery.link?.activity
      ? getLocalizedActivityTitle(
          activityQuery.link.activity,
          tActivityTitle,
          "",
        )
      : "") ||
    undefined;
  useEffect(() => {
    onLinkedActivityChange?.(
      linkedActivityHashId
        ? { hashId: linkedActivityHashId, title: linkedActivityTitle }
        : null,
    );
  }, [linkedActivityHashId, linkedActivityTitle, onLinkedActivityChange]);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const commentsScrollRef = useRef<HTMLDivElement>(null);
  const [scrollEdge, setScrollEdge] = useState({ top: false, bottom: false });

  const syncScrollEdge = (element: HTMLDivElement | null) => {
    if (!element) {
      setScrollEdge({ top: false, bottom: false });
      return;
    }
    const nextTop = element.scrollTop > 2;
    const nextBottom =
      element.scrollTop + element.clientHeight < element.scrollHeight - 2;
    setScrollEdge((prev) =>
      prev.top === nextTop && prev.bottom === nextBottom
        ? prev
        : { top: nextTop, bottom: nextBottom },
    );
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [inlineEditorReady, setInlineEditorReady] = useState(false);
  const [previewExercise, setPreviewExercise] =
    useState<StrengthExercisePreviewTarget | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [expandedExerciseKeys, setExpandedExerciseKeys] = useState<
    Record<string, boolean>
  >({});
  const editorId = useId();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const changeDeleteOpen = (next: boolean) => {
    setDeleteOpen(next);
    onEditorOpenChange?.(next);
  };
  const handleDeleteClick = async () => {
    if (commands.pending || deletingDraft || !canDelete) return;
    if (onDeleteWorkout && !confirmDelete) {
      setDeletingDraft(true);
      try {
        const result = await onDeleteWorkout();
        if (result !== false) {
          onDeleted?.();
        }
      } finally {
        setDeletingDraft(false);
      }
      return;
    }
    changeDeleteOpen(true);
  };
  const [commentDraft, setCommentDraft] = useState("");

  const commands = useWorkoutDetailCommands(
    fetchPublishedDetails ? resolvedWorkout : undefined,
    onDeleted,
  );
  const historical = Boolean(
    resolvedWorkout.scheduledDate &&
    resolvedWorkout.scheduledDate.slice(0, 10) <
      (resolvedWorkout.calendarTodayYmd ?? calendarToday()),
  );
  const isReadOnlyOrigin = isReadOnlyWorkoutOrigin(resolvedWorkout);
  const showSyncIcons = fetchPublishedDetails && resolvedWorkout.origin !== "THIRD_PARTY";
  const thirdPartyProviderName =
    resolvedWorkout.origin === "THIRD_PARTY"
      ? getExternalWorkoutProviderVisual(resolvedWorkout.sourceProvider)
          .displayName
      : null;
  const deleteConfirmDescription =
    resolvedWorkout.origin === "THIRD_PARTY"
      ? thirdPartyProviderName
        ? t("workoutOrigin.thirdPartyDeleteDescription", {
            provider: thirdPartyProviderName,
          })
        : t("workoutOrigin.thirdPartyDeleteDescriptionGeneric")
      : tActions("deleteWorkoutDescription");
  const canDelete =
    canDeleteOverride !== undefined
      ? canDeleteOverride
      : !readOnly && !historical && commands.capabilities.delete;
  const canEdit = isReadOnlyOrigin
    ? false
    : canEditOverride !== undefined
      ? canEditOverride
      : !readOnly &&
        !historical &&
        (resolvedWorkout.capabilities?.edit ??
          (!resolvedWorkout.planId && commands.capabilities.delete));
  const inlineEditing = editorOpen;
  useEffect(() => {
    if (!inlineEditing) {
      setInlineEditorReady(false);
      return;
    }
    // Paint the expanding surface before mounting the form's builders.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        startTransition(() => setInlineEditorReady(true));
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [inlineEditing]);
  const changeEditorOpen = (next: boolean) => {
    if (next && !canEdit) return;
    if (next && onEditWorkout) {
      onEditWorkout();
      return;
    }
    setEditorOpen(next);
    if (desktop) onInlineEditorOpenChange?.(next);
    else onEditorOpenChange?.(next);
    if (!next)
      requestAnimationFrame(() =>
        editTrigger.current?.focus({ preventScroll: true }),
      );
  };
  const { data: comments = [], isLoading: commentsLoading } =
    useWorkoutComments(fetchPublishedDetails ? workout.id : null);
  const createComment = useCreateWorkoutComment(
    fetchPublishedDetails ? workout.id : null,
  );
  const deleteComment = useDeleteWorkoutComment(
    fetchPublishedDetails ? workout.id : null,
  );

  useEffect(() => {
    const element =
      tab === "comments" ? commentsScrollRef.current : bodyScrollRef.current;
    syncScrollEdge(element);
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncScrollEdge(element));
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [tab, comments.length, activityQuery.activity]);

  const title = workout.name?.trim() || (zh ? "训练课" : "Workout");
  const durationSeconds =
    workout.summary?.durationSeconds ??
    (workout as unknown as { plannedDurationSeconds?: number | null })
      .plannedDurationSeconds ??
    null;
  const durationLabel = durationSeconds
    ? formatWorkoutDuration(durationSeconds)
    : "—";
  const loadLabel =
    typeof workout.estimatedLoad === "number" && workout.estimatedLoad > 0
      ? formatLoadWithUnit(workout.estimatedLoad, locale)
      : "—";

  const isStrength =
    workout.structure?.kind === "STRENGTH" ||
    workout.sportDefinitionCode === "STRENGTH_TRAINING";
  const sportMeta = isStrength
    ? {
        label: zh ? "力量训练" : "Strength",
        icon: STRENGTH_SPORT_ICON,
        iconClass: "text-warning/80",
        pillBg: "bg-warning-soft text-warning",
      }
    : workout.sportType === "RUN"
      ? {
          label: zh ? "跑步" : "Run",
          icon: RunningShoesIcon,
          iconClass: "text-orange-500 dark:text-orange-300",
          pillBg: "bg-orange-500/15 text-orange-700 dark:text-orange-200",
        }
      : workout.sportType === "CYCLING"
        ? {
            label: zh ? "骑行" : "Cycling",
            icon: Bicycle01Icon,
            iconClass: "text-sky-500 dark:text-sky-300",
            pillBg: "bg-sky-500/15 text-sky-700 dark:text-sky-200",
          }
        : workout.sportType === "SWIM"
          ? {
              label: zh ? "游泳" : "Swim",
              icon: SwimmingIcon,
              iconClass: "text-cyan-500 dark:text-cyan-300",
              pillBg: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-200",
            }
          : {
              label: zh ? "训练" : "Workout",
              icon: Activity01Icon,
              iconClass: "text-emerald-500 dark:text-emerald-300",
              pillBg:
                "bg-emerald-500/15 text-emerald-700 dark:text-emerald-200",
            };

  const handleAskCoachEdit = () => {
    const prompt = zh
      ? `请帮我分析或调整 ${workout.scheduledDate ?? ""} 的训练课「${title}」（${sportMeta.label}，计划时长 ${durationLabel}，预估负荷 ${loadLabel}）。`
      : `Please help me review or adjust workout "${title}" on ${workout.scheduledDate ?? ""}.`;
    if (onAskCoach) onAskCoach(prompt);
    else if (inlineAskCoach) inlineAskCoach(prompt);
    else {
      if (isMobileCoachViewport()) onClose?.();
      coachPanel.openWithPrompt({ prompt });
    }
  };

  const handleSubmitComment = () => {
    const content = commentDraft.trim();
    if (!content || createComment.isPending) return;
    createComment.mutate(content, {
      onSuccess: () => setCommentDraft(""),
    });
  };

  const strengthExercises =
    workout.structure?.kind === "STRENGTH"
      ? (workout.structure.exercises ?? [])
      : [];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {inlineEditing ? (
        <div
          id={editorId}
          className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface/50"
        >
          {!desktop ? (
            <div className="flex shrink-0 items-center border-b border-divider bg-popover px-3 py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => changeEditorOpen(false)}
                className="gap-2 px-2 text-body font-medium text-foreground"
              >
                <HugeIcon icon={ArrowLeft02Icon} className="size-4" aria-hidden="true" />
                <span>{tEditor("buttons.backToDetails")}</span>
              </Button>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-hidden">
            {inlineEditorReady ? (
              <WorkoutStructureEditorDialog
                inline
                open
                hideInlineCloseButton={!desktop}
                onOpenChange={changeEditorOpen}
                workout={resolvedWorkout}
              />
            ) : (
              <div
                role="status"
                className="flex h-full items-center justify-center text-muted-foreground"
              >
                <HugeIcon
                  icon={Loading03Icon}
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
                <span className="sr-only">{tActions("actionPending")}</span>
              </div>
            )}
          </div>
        </div>
      ) : null}
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const nextTab = value as CalendarWorkoutInspectorTab;
          setTab(nextTab);
          onTabChange?.(nextTab);
        }}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col bg-transparent text-popover-foreground",
          inlineEditing &&
            (desktop
              ? "w-[380px] flex-none shrink-0 border-l border-divider @max-[50rem]/workout-inspector:hidden"
              : "hidden"),
        )}
      >
        {/* Sticky Header */}
        <div
          data-inspector-header
          className={cn(
            "relative z-10 w-full min-w-0 shrink-0 space-y-3 bg-popover px-4 pb-0 pt-4 transition-shadow duration-150",
            scrollEdge.top &&
              "shadow-[0_4px_12px_-4px_hsl(var(--black)/0.12)] dark:shadow-[0_4px_12px_-4px_hsl(var(--black)/0.4)]",
          )}
        >
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <HugeIcon icon={ArrowLeft02Icon} className="size-3.5" />
              <span>{zh ? "返回当日列表" : "Back to day"}</span>
            </button>
          ) : null}

          {showHeader ? (
            <div
              className={cn(
                "@container/workout-heading flex min-w-0 items-start gap-3",
                reserveCloseSpace && "me-10",
              )}
            >
              <div
                className={cn(
                  "mt-1 size-9 shrink-0 items-center justify-center rounded-control",
                  showSyncIcons ? "hidden @min-[20rem]/workout-heading:flex" : "flex",
                  sportMeta.pillBg,
                )}
              >
                <HugeIcon
                  icon={sportMeta.icon}
                  className={cn("size-4.5", sportMeta.iconClass)}
                />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="line-clamp-2 break-words text-subheading font-semibold tracking-tight text-foreground">
                  {title}
                </h2>
                <div className="mt-1 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <p className="min-w-0 text-pretty text-caption text-muted-foreground">
                    {sportMeta.label}
                    {workout.scheduledDate
                      ? ` · ${new Intl.DateTimeFormat(locale, {
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                          weekday: "short",
                        }).format(dayjs(workout.scheduledDate).toDate())}`
                      : ""}
                  </p>
                  {isReadOnlyOrigin ? (
                    <span
                      data-workout-origin={resolvedWorkout.origin}
                      data-workout-source-provider={
                        resolvedWorkout.sourceProvider ?? undefined
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-badge bg-muted px-2 py-0 text-caption font-medium text-muted-foreground"
                    >
                      {resolvedWorkout.origin === "THIRD_PARTY" &&
                      resolvedWorkout.sourceProvider ? (
                        <ThirdPartyProviderLogo
                          provider={resolvedWorkout.sourceProvider}
                          size="xs"
                        />
                      ) : null}
                      <span>
                        {resolvedWorkout.origin === "EXTERNAL_AI"
                          ? t("workoutOrigin.externalAi")
                          : (thirdPartyProviderName ??
                            t("workoutOrigin.thirdParty"))}
                      </span>
                    </span>
                  ) : null}
                </div>
              </div>
              {showSyncIcons ? (
                <CalendarWorkoutExternalSyncIcons workoutId={workout.id} />
              ) : null}
            </div>
          ) : null}

          {isReadOnlyOrigin ? (
            <div
              role="note"
              data-workout-origin-readonly="true"
              className="rounded-control bg-muted px-3 py-2 text-caption text-muted-foreground"
            >
              {resolvedWorkout.origin === "EXTERNAL_AI"
                ? t("workoutOrigin.externalAiReadOnlyHint")
                : thirdPartyProviderName
                  ? t("workoutOrigin.thirdPartyReadOnlyFromProvider", {
                      provider: thirdPartyProviderName,
                    })
                  : t("workoutOrigin.thirdPartyReadOnlyHint")}
            </div>
          ) : null}

          {/* Keep the tab row stable across linked and empty states. */}
          <TabsList
            aria-label={t("workoutDetails")}
            className="flex h-auto justify-start gap-4 rounded-none bg-transparent p-0"
          >
            {(
              [
                { id: "general", label: ts("overview") },
                { id: "workout", label: ts("workout") },
                { id: "activity", label: ts("activity") },
                {
                  id: "comments",
                  label: ts("comments"),
                  badge: comments.length,
                },
              ] as Array<{
                id: CalendarWorkoutInspectorTab;
                label: string;
                badge?: number;
              }>
            ).map((item) => (
              <TabsTrigger
                key={item.id}
                value={item.id}
                className={cn(
                  "relative h-8 gap-2 rounded-none bg-transparent px-1 py-0 text-body font-normal text-muted-foreground shadow-none hover:text-foreground",
                  "data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none",
                  "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent data-[state=active]:after:bg-foreground",
                )}
              >
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-badge bg-muted px-2 py-0 text-caption tabular-nums text-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {/* Body */}
        <TabsContent
          key={tab}
          ref={bodyScrollRef}
          value={tab}
          onScroll={
            tab === "comments"
              ? undefined
              : (event) => syncScrollEdge(event.currentTarget)
          }
          className={cn(
            "mt-0 min-h-0 flex-1 px-4 pb-4 pt-3",
            tab === "comments"
              ? "flex flex-col overflow-hidden"
              : "overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
          )}
        >
          {tab === "general" ? (
            <div className="space-y-4">
              <div className="rounded-control bg-surface p-3">
                {!activityQuery.link ? (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {ts(
                      workout.status === "DONE"
                        ? "doneWithoutRecord"
                        : "noActivity",
                    )}
                  </p>
                ) : null}
                <CalendarWorkoutComparison
                  workout={workout}
                  activity={activityQuery.activity}
                />
              </div>
              {workout.notes ? (
                <div className="space-y-2">
                  <div className="text-caption font-medium text-muted-foreground">
                    {zh ? "训练目标与说明" : "Description"}
                  </div>
                  <div className="whitespace-pre-wrap rounded-control bg-surface p-3 text-xs leading-relaxed text-foreground/90">
                    {workout.notes}
                  </div>
                </div>
              ) : null}
            </div>
          ) : tab === "workout" ? (
            <div className="space-y-3">
              {isStrength && strengthExercises.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-caption font-medium text-muted-foreground">
                    {zh ? "动作清单" : "Exercises"}
                  </h3>
                  <ul role="list" className="flex flex-col gap-2">
                    {strengthExercises.map((ex, idx) => {
                      const exKey = String(ex.id ?? idx);
                      const isExpanded = Boolean(expandedExerciseKeys[exKey]);
                      const exerciseDisplayName = localizeExerciseName(ex);
                      const setCount = ex.setGroups.reduce(
                        (sum, group) => sum + group.setCount,
                        0,
                      );
                      return (
                        <li
                          key={exKey}
                          className="rounded-control bg-surface text-xs"
                        >
                          <div className="flex min-h-9 items-center gap-2 px-3 py-2">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`${exerciseDisplayName} ${setCount} ${zh ? "组" : "sets"}`}
                              onClick={() =>
                                setExpandedExerciseKeys((prev) => ({
                                  ...prev,
                                  [exKey]: !prev[exKey],
                                }))
                              }
                              className="inline-flex size-6 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <HugeIcon
                                icon={ArrowRight01Icon}
                                aria-hidden="true"
                                className={cn(
                                  "size-3 shrink-0 transition-transform",
                                  isExpanded && "rotate-90",
                                )}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                previewTriggerRef.current = event.currentTarget;
                                setPreviewExercise({
                                  exerciseCode: ex.exerciseCode,
                                  name: exerciseDisplayName,
                                  equipmentCode: ex.equipmentCode,
                                });
                              }}
                              className="group/preview flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <StrengthExerciseThumbnail
                                exercise={ex}
                                onSurface
                                className="size-8"
                              />
                              <span className="min-w-0 flex-1 break-words font-medium text-foreground underline-offset-2 group-hover/preview:underline">
                                {exerciseDisplayName}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedExerciseKeys((prev) => ({
                                  ...prev,
                                  [exKey]: !prev[exKey],
                                }))
                              }
                              className="shrink-0 rounded-control px-1 py-1 tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {setCount} {zh ? "组" : "sets"}
                            </button>
                          </div>
                          {isExpanded ? (
                            <div className="flex flex-col gap-2 bg-surface/60 px-3 py-3 text-caption leading-relaxed text-muted-foreground">
                              {ex.equipmentCode ? (
                                <p>
                                  {normalizeStrengthEquipment(ex.equipmentCode)
                                    ? equipmentLabel(
                                        normalizeStrengthEquipment(
                                          ex.equipmentCode,
                                        )!,
                                      )
                                    : ex.equipmentCode}
                                </p>
                              ) : null}
                              {ex.notes ? (
                                <p className="whitespace-pre-wrap">
                                  {ex.notes}
                                </p>
                              ) : null}
                              <ul role="list" className="flex flex-col gap-2">
                                {ex.setGroups.map((group, groupIndex) => (
                                  <li key={group.id ?? groupIndex}>
                                    <span className="font-medium text-foreground">
                                      {tSetType(group.setType.toLowerCase())}
                                    </span>
                                    <p>
                                      {formatStrengthPrescription(
                                        group,
                                        tStrength,
                                      )}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {!isStrength ? (
                <WorkoutRenderer
                  workout={workout}
                  density="DETAIL"
                  chartHeight={132}
                  chartCompact
                />
              ) : null}
              {workout.structure?.kind === "ENDURANCE" && workout.text ? (
                <pre className="whitespace-pre-wrap break-words rounded-control bg-surface p-3 font-mono text-xs leading-relaxed text-foreground/90">
                  {workout.text}
                </pre>
              ) : null}
            </div>
          ) : tab === "activity" ? (
            <CalendarWorkoutActivity
              workout={workout}
              activityQuery={activityQuery}
              readOnly={readOnly}
              onNestedOpenChange={onEditorOpenChange}
            />
          ) : (
            /* Comments Tab */
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div
                ref={commentsScrollRef}
                onScroll={(event) => syncScrollEdge(event.currentTarget)}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
              >
                {commentsLoading ? (
                  <div className="space-y-2">
                    <div className="h-14 animate-pulse rounded-control bg-surface" />
                  </div>
                ) : comments.length > 0 ? (
                  <div className="space-y-3">
                    {comments.map((comment) => (
                      <div
                        key={comment.id}
                        className="group rounded-control bg-surface p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-caption">
                          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                            {comment.authorRole === "COACH" ? (
                              <>
                                <HugeIcon icon={BubbleChatIcon} className="size-3 text-brand" />
                                <span>Trainingload AI</span>
                              </>
                            ) : (
                              <span>{zh ? "我" : "You"}</span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-muted-foreground">
                              {dayjs(comment.createdAt).format("MM/DD HH:mm")}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteComment.mutate(comment.id)}
                              aria-label={zh ? "删除评论" : "Delete comment"}
                              className="grid min-h-11 min-w-11 place-items-center rounded-control text-muted-foreground opacity-100 transition-opacity hover:text-destructive active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pc:min-h-0 pc:min-w-0 pc:rounded pc:p-1 pc:opacity-0 pc:group-hover:opacity-100 pc:focus-visible:opacity-100"
                            >
                              <HugeIcon icon={Delete02Icon} className="size-4 pc:size-3" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-caption leading-relaxed text-foreground">
                          {comment.content}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center py-8 text-xs text-muted-foreground">
                    {zh
                      ? "写下你的训练感受或给教练的备注…"
                      : "Write a note or feeling about this workout…"}
                  </div>
                )}
              </div>

              {/* Comment Composer */}
              {fetchPublishedDetails ? (
                <div className="shrink-0 pt-2">
                  <div className="flex items-end gap-2 rounded-xl bg-muted/45 p-2">
                    <textarea
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSubmitComment();
                        }
                      }}
                      rows={2}
                      aria-label={t("writeComment")}
                      placeholder={zh ? "写评论…" : "Write a comment…"}
                      className="min-h-[38px] flex-1 resize-none bg-transparent px-1 text-base pc:text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      disabled={!commentDraft.trim() || createComment.isPending}
                      onClick={handleSubmitComment}
                      aria-label={t("sendComment")}
                      className="size-11 shrink-0 rounded-full pc:size-7"
                    >
                      <HugeIcon icon={ArrowUp02Icon} className="size-4 pc:size-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>

        {/* Bottom Sticky Action Bar */}
        <div
          data-inspector-footer
          className={cn(
            "relative z-10 flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-1 bg-popover px-2 py-2 transition-shadow duration-150",
            scrollEdge.bottom
              ? "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]"
              : "shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]",
          )}
        >
          <div className="flex min-w-0 shrink-0 items-center gap-1">
            {onUndoWorkout && undoLabel ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={undoDisabled}
                title={undoAriaLabel ?? undoLabel}
                aria-label={undoAriaLabel ?? undoLabel}
                onClick={onUndoWorkout}
                className="shrink-0 whitespace-nowrap px-2 text-caption text-muted-foreground hover:text-foreground"
              >
                <span>{undoLabel}</span>
              </Button>
            ) : null}
            {!hideDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                ref={deleteTrigger}
                disabled={commands.pending || deletingDraft || !canDelete}
                onClick={() => void handleDeleteClick()}
                className="shrink-0 gap-1 whitespace-nowrap px-2 text-caption text-destructive hover:bg-destructive-soft hover:text-destructive"
              >
                {commands.pending || deletingDraft ? (
                  <HugeIcon icon={Loading03Icon} className="size-3 animate-spin" />
                ) : (
                  <HugeIcon icon={Delete02Icon} className="size-3" />
                )}
                <span>{tActions("actionDelete")}</span>
              </Button>
            ) : null}
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-1">
            {onMoveWorkout && !readOnly && !isReadOnlyOrigin ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-10 shrink-0 pc:size-7"
                aria-label={tMove("moveWorkout")}
                onClick={onMoveWorkout}
              >
                <HugeIcon icon={ArrowLeftRightIcon} className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {!isReadOnlyOrigin ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                ref={editTrigger}
                aria-expanded={
                  controlledEditing !== undefined
                    ? controlledEditing
                    : desktop
                      ? inlineEditing
                      : undefined
                }
                aria-controls={inlineEditing ? editorId : undefined}
                disabled={!canEdit}
                onClick={() => changeEditorOpen(true)}
                className="shrink-0 gap-1 whitespace-nowrap px-2 text-caption dark:bg-muted dark:text-foreground dark:hover:bg-surface-pressed"
              >
                <HugeIcon icon={PencilEdit02Icon} className="size-3" />
                <span>{zh ? "手动编辑" : "Edit"}</span>
              </Button>
            ) : null}
            {detailHost.showAskCoach && !isReadOnlyOrigin ? (
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={handleAskCoachEdit}
                className="shrink-0 gap-1 whitespace-nowrap px-2 text-caption"
              >
                <HugeIcon icon={BubbleChatIcon} className="size-3" />
                <span>{zh ? "问 Trainingload AI" : "Ask AI"}</span>
              </Button>
            ) : !hasExternalFooter &&
              tab === "activity" &&
              linkedActivityHashId &&
              detailHost.openActivity ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onClose?.();
                  detailHost.openActivity?.(
                    linkedActivityHashId,
                    linkedActivityTitle,
                  );
                }}
                className="shrink-0 gap-1 whitespace-nowrap px-2 text-caption"
              >
                <HugeIcon icon={ArrowUpRight01Icon} className="size-3" aria-hidden="true" />
                <span>{tMobile("viewFullActivity")}</span>
              </Button>
            ) : null}
          </div>
        </div>

        <WorkoutActionConfirm
          open={deleteOpen}
          onOpenChange={changeDeleteOpen}
          title={tActions("confirmDelete.title")}
          description={deleteConfirmDescription}
          cancelLabel={tActions("confirmDelete.cancel")}
          confirmLabel={tActions(
            commands.pending ? "actionPending" : "actionDelete",
          )}
          pending={commands.pending}
          destructive
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            deleteTrigger.current?.focus({ preventScroll: true });
          }}
          onConfirm={async () => {
            if (onDeleteWorkout) {
              const result = await onDeleteWorkout();
              if (result !== false) {
                changeDeleteOpen(false);
                onDeleted?.();
              }
              return;
            }
            if (commands.pending) return;
            if ((await commands.onDelete()) !== false) changeDeleteOpen(false);
          }}
        />
      </Tabs>
      <StrengthExercisePreviewDialog
        exercise={previewExercise}
        onOpenChange={(open) => {
          if (!open) setPreviewExercise(null);
        }}
        onRestoreFocus={() => {
          if (previewTriggerRef.current?.isConnected) {
            previewTriggerRef.current.focus({ preventScroll: true });
          }
        }}
      />
    </div>
  );
}
