"use client";

import { startTransition, useEffect, useId, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  ArrowUp,
  ArrowLeftRight,
  Bike,
  ChevronRight,
  Dumbbell,
  Footprints,
  Loader2,
  Pencil,
  Sparkles,
  Trash2,
  Waves,
} from "lucide-react";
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
import { getStrengthEquipmentKey } from "@/lib/strength-catalog";
import { useWorkoutDetailCommands } from "@/components/plan/use-workout-detail-commands";
import { Button } from "@/components/ui/button";
import { WorkoutActionConfirm } from "@/components/plan/workout-action-confirm";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { cn } from "@/lib/utils";
import { usePcViewport } from "@/hooks/use-mobile";
import { calendarToday } from "./calendar-move-model";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import {
  CalendarWorkoutActivity,
  useCalendarWorkoutActivity,
} from "./CalendarWorkoutActivity";
import { WorkoutStructureEditorDialog } from "./WorkoutStructureEditorDialog";

type InspectorTab = "general" | "workout" | "activity" | "comments";

export function CalendarWorkoutInspector({
  workout: initialWorkout,
  activity,
  showHeader = true,
  readOnly = false,
  onBack,
  onDeleted,
  onClose,
  onEditorOpenChange,
  onInlineEditorOpenChange,
  onMoveWorkout,
  onAskCoach,
}: {
  workout: PlanWorkout;
  activity?: Activity;
  showHeader?: boolean;
  readOnly?: boolean;
  onBack?: () => void;
  onDeleted?: () => void;
  onClose?: () => void;
  onEditorOpenChange?: (open: boolean) => void;
  onInlineEditorOpenChange?: (open: boolean) => void;
  onMoveWorkout?: () => void;
  onAskCoach?: (prompt: string) => void;
}) {
  const { data: liveWorkout } = usePlanWorkoutDetail(
    initialWorkout.planId ?? undefined,
    initialWorkout.id,
    !readOnly,
  );
  const workout = readOnly ? initialWorkout : (liveWorkout ?? initialWorkout);
  const activityQuery = useCalendarWorkoutActivity(workout, activity);
  const ts = useTranslations("CalendarWorkoutSession");
  const tActions = useTranslations("ViewWorkoutDialog");
  const tMove = useTranslations("CalendarMove");
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const tStrength = useTranslations("WorkoutEditor.strength.preview");
  const tSetType = useTranslations("LogStrengthActivityDialog.setType");
  const tEquipment = useTranslations("StrengthCatalog.equipment");
  const desktop = usePcViewport() === true;
  const editTrigger = useRef<HTMLButtonElement>(null);
  const coachPanel = useCoachPanel();
  const [tab, setTab] = useState<InspectorTab>("general");
  const [editorOpen, setEditorOpen] = useState(false);
  const [inlineEditorReady, setInlineEditorReady] = useState(false);
  const editorId = useId();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const changeDeleteOpen = (next: boolean) => {
    setDeleteOpen(next);
    onEditorOpenChange?.(next);
  };
  const [commentDraft, setCommentDraft] = useState("");

  const commands = useWorkoutDetailCommands(
    readOnly ? undefined : workout,
    onDeleted,
  );
  const historical = Boolean(
    workout.scheduledDate &&
    workout.scheduledDate.slice(0, 10) <
      (workout.calendarTodayYmd ?? calendarToday()),
  );
  const canDelete = !readOnly && !historical && commands.capabilities.delete;
  const canEdit =
    !readOnly &&
    !historical &&
    (workout.capabilities?.edit ??
      (!workout.planId && commands.capabilities.delete));
  const inlineEditing = desktop && editorOpen;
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
    setEditorOpen(next);
    if (desktop) onInlineEditorOpenChange?.(next);
    else onEditorOpenChange?.(next);
    if (!next)
      requestAnimationFrame(() =>
        editTrigger.current?.focus({ preventScroll: true }),
      );
  };
  const { data: comments = [], isLoading: commentsLoading } =
    useWorkoutComments(readOnly ? null : workout.id);
  const createComment = useCreateWorkoutComment(readOnly ? null : workout.id);
  const deleteComment = useDeleteWorkoutComment(readOnly ? null : workout.id);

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
      ? `${Math.round(workout.estimatedLoad)} TSS`
      : "—";

  const isStrength =
    workout.structure?.kind === "STRENGTH" ||
    workout.sportDefinitionCode === "STRENGTH_TRAINING";
  const sportMeta = isStrength
    ? {
        label: zh ? "力量训练" : "Strength",
        Icon: Dumbbell,
        iconClass: "text-violet-500 dark:text-violet-300",
        pillBg: "bg-violet-500/15 text-violet-700 dark:text-violet-200",
      }
    : workout.sportType === "RUN"
      ? {
          label: zh ? "跑步" : "Run",
          Icon: Footprints,
          iconClass: "text-orange-500 dark:text-orange-300",
          pillBg: "bg-orange-500/15 text-orange-700 dark:text-orange-200",
        }
      : workout.sportType === "CYCLING"
        ? {
            label: zh ? "骑行" : "Cycling",
            Icon: Bike,
            iconClass: "text-sky-500 dark:text-sky-300",
            pillBg: "bg-sky-500/15 text-sky-700 dark:text-sky-200",
          }
        : workout.sportType === "SWIM"
          ? {
              label: zh ? "游泳" : "Swim",
              Icon: Waves,
              iconClass: "text-cyan-500 dark:text-cyan-300",
              pillBg: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-200",
            }
          : {
              label: zh ? "训练" : "Workout",
              Icon: ActivityIcon,
              iconClass: "text-emerald-500 dark:text-emerald-300",
              pillBg:
                "bg-emerald-500/15 text-emerald-700 dark:text-emerald-200",
            };
  const SportIcon = sportMeta.Icon;

  const handleAskCoachEdit = () => {
    const prompt = zh
      ? `请帮我分析或调整 ${workout.scheduledDate ?? ""} 的训练课「${title}」（${sportMeta.label}，计划时长 ${durationLabel}，预估负荷 ${loadLabel}）。`
      : `Please help me review or adjust workout "${title}" on ${workout.scheduledDate ?? ""}.`;
    if (onAskCoach) onAskCoach(prompt);
    else coachPanel.openWithPrompt({ prompt });
    onClose?.();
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
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden group-data-[side=left]/workout-inspector:flex-row-reverse">
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as InspectorTab)}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col bg-transparent text-popover-foreground",
          inlineEditing &&
            "w-[380px] flex-none shrink-0 @max-[50rem]/workout-inspector:hidden",
        )}
      >
        {/* Header */}
        <div className="shrink-0 space-y-3 px-4 pb-0 pt-4">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              <span>{zh ? "返回当日列表" : "Back to day"}</span>
            </button>
          ) : null}

          {showHeader ? (
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg",
                  sportMeta.pillBg,
                )}
              >
                <SportIcon className={cn("size-4.5", sportMeta.iconClass)} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-bold tracking-tight text-foreground">
                  {title}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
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
              </div>
            </div>
          ) : null}

          {/* Keep the tab row stable across linked and empty states. */}
          <TabsList
            aria-label={t("workoutDetails")}
            className="flex h-auto justify-start gap-6 rounded-none border-b border-border/40 bg-transparent p-0"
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
              ] as Array<{ id: InspectorTab; label: string; badge?: number }>
            ).map((item) => (
              <TabsTrigger
                key={item.id}
                value={item.id}
                className={cn(
                  "-mb-px gap-1.5 rounded-none border-b-2 px-0 pb-2.5 pt-0 text-xs data-[state=active]:bg-transparent data-[state=active]:shadow-none",
                  tab === item.id
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-foreground">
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
          value={tab}
          className={cn(
            "mt-0 min-h-0 flex-1 px-4 py-3.5",
            tab === "comments"
              ? "flex flex-col overflow-hidden"
              : "overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
          )}
        >
          {tab === "general" ? (
            <div className="space-y-3.5">
              <div className="rounded-lg bg-foreground/[0.04] p-3">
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
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    {zh ? "训练目标与说明" : "Description"}
                  </div>
                  <div className="whitespace-pre-wrap rounded-lg bg-foreground/[0.04] p-3 text-xs leading-relaxed text-foreground/90">
                    {workout.notes}
                  </div>
                </div>
              ) : null}
            </div>
          ) : tab === "workout" ? (
            <div className="space-y-3">
              {isStrength && strengthExercises.length > 0 ? (
                <div className="space-y-1.5">
                  <h3 className="text-[11px] font-medium text-muted-foreground">
                    {zh ? "动作清单" : "Exercises"}
                  </h3>
                  <ul role="list" className="flex flex-col gap-1.5">
                    {strengthExercises.map((ex, idx) => (
                      <li key={ex.id ?? idx}>
                        <details className="group/exercise rounded-lg bg-foreground/[0.04] text-xs">
                          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                            <ChevronRight
                              aria-hidden="true"
                              className="size-3 shrink-0 text-muted-foreground group-open/exercise:rotate-90"
                            />
                            <span className="min-w-0 flex-1 break-words font-medium text-foreground">
                              {ex.name}
                            </span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {ex.setGroups.reduce(
                                (sum, group) => sum + group.setCount,
                                0,
                              )}{" "}
                              {zh ? "组" : "sets"}
                            </span>
                          </summary>
                          <div className="flex flex-col gap-2 border-t border-border/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                            {ex.equipmentCode ? (
                              <p>
                                {getStrengthEquipmentKey(ex.equipmentCode)
                                  ? tEquipment(
                                      getStrengthEquipmentKey(
                                        ex.equipmentCode,
                                      )!,
                                    )
                                  : ex.equipmentCode}
                              </p>
                            ) : null}
                            {ex.notes ? (
                              <p className="whitespace-pre-wrap">{ex.notes}</p>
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
                        </details>
                      </li>
                    ))}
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
                <pre className="whitespace-pre-wrap break-words rounded-lg bg-foreground/[0.04] p-3 font-mono text-xs leading-relaxed text-foreground/90">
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
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
                {commentsLoading ? (
                  <div className="space-y-2">
                    <div className="h-14 animate-pulse rounded-lg bg-muted/40" />
                  </div>
                ) : comments.length > 0 ? (
                  <div className="space-y-2.5">
                    {comments.map((comment) => (
                      <div
                        key={comment.id}
                        className="group rounded-lg bg-muted/35 p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            {comment.authorRole === "COACH" ? (
                              <>
                                <Sparkles className="size-3 text-brand" />
                                <span>Trainingload AI</span>
                              </>
                            ) : (
                              <span>{zh ? "我" : "You"}</span>
                            )}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="tabular-nums text-muted-foreground">
                              {dayjs(comment.createdAt).format("MM/DD HH:mm")}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteComment.mutate(comment.id)}
                              aria-label={zh ? "删除评论" : "Delete comment"}
                              className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-rose-500 group-hover:opacity-100"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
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
              {!readOnly ? (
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
                      className="min-h-[38px] flex-1 resize-none bg-transparent px-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      disabled={!commentDraft.trim() || createComment.isPending}
                      onClick={handleSubmitComment}
                      aria-label={t("sendComment")}
                      className="size-7 shrink-0 rounded-full"
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>

        {/* Bottom Sticky Action Bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/40 px-3 py-2">
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              ref={deleteTrigger}
              disabled={commands.pending || !canDelete}
              onClick={() => changeDeleteOpen(true)}
              className="h-10 gap-1 px-2 text-xs text-rose-500 hover:bg-rose-500/10 hover:text-rose-500 pc:h-7 pc:text-[11px]"
            >
              {commands.pending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Trash2 className="size-3" />
              )}
              <span>{tActions("actionDelete")}</span>
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            {onMoveWorkout && !readOnly ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-10 pc:size-7"
                aria-label={tMove("moveWorkout")}
                onClick={onMoveWorkout}
              >
                <ArrowLeftRight className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              ref={editTrigger}
              aria-expanded={desktop ? inlineEditing : undefined}
              aria-controls={inlineEditing ? editorId : undefined}
              disabled={!canEdit}
              onClick={() => changeEditorOpen(true)}
              className="h-10 gap-1 px-2.5 text-xs pc:h-7 pc:text-[11px]"
            >
              <Pencil className="size-3" />
              <span>{zh ? "手动编辑" : "Edit"}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAskCoachEdit}
              className="h-10 gap-1 px-2.5 text-xs pc:h-7 pc:text-[11px]"
            >
              <Sparkles className="size-3" />
              <span>{zh ? "问 Trainingload AI" : "Ask AI"}</span>
            </Button>
          </div>
        </div>

        <WorkoutActionConfirm
          open={deleteOpen}
          onOpenChange={changeDeleteOpen}
          title={tActions("confirmDelete.title")}
          description={tActions("deleteWorkoutDescription")}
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
            if (commands.pending) return;
            if ((await commands.onDelete()) !== false) changeDeleteOpen(false);
          }}
        />
        {editorOpen && !desktop ? (
          <WorkoutStructureEditorDialog
            open
            onOpenChange={changeEditorOpen}
            workout={workout}
          />
        ) : null}
      </Tabs>
      {inlineEditing ? (
        <div
          id={editorId}
          className="min-w-0 flex-1 overflow-hidden border-l border-border/60 group-data-[side=left]/workout-inspector:border-l-0 group-data-[side=left]/workout-inspector:border-r"
        >
          {inlineEditorReady ? (
            <WorkoutStructureEditorDialog
              inline
              open
              onOpenChange={changeEditorOpen}
              workout={workout}
            />
          ) : (
            <div
              role="status"
              className="flex h-full items-center justify-center text-muted-foreground"
            >
              <Loader2
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              <span className="sr-only">{tActions("actionPending")}</span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
