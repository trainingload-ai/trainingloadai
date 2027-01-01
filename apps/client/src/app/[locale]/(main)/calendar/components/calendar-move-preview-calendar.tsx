"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import dayjs, { type Dayjs } from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import type { PlanProposalPresentation } from "@shared/plan-proposal";
import { getScheduledWorkouts, type PlanWorkout } from "@/api/plans";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { LoadErrorState } from "@/components/ui/load-error-state";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryKeys } from "@/lib/query-keys";
import type {
  WorkoutEditorInitialValue,
  WorkoutEditorPayload,
} from "@/components/plan/WorkoutEditorSheet";
import { CalendarMonthView } from "./CalendarMonthView";
import { canDropCalendarWorkout } from "./calendar-workout-drop";
import { CalendarMoveDatePicker } from "./calendar-move-date-picker";
import { MobileCalendarMonthPanel } from "./MobileCalendarMonthPanel";
import { calendarToday, projectCalendarProposal } from "./calendar-move-model";
import {
  calendarEditMoveSource,
  projectCalendarEdits,
  type CalendarEditDraft,
} from "./calendar-edit-draft";
import type { CalendarCreateKind } from "./calendar-context-actions";
import { useCalendarSchedule } from "./useCalendarViewModel";
import { calendarScrollFetchRange } from "./utils";
import { useCalendarScrollPosition } from "./use-calendar-scroll-position";
import { calendarChangeLabel } from "./calendar-change-label";
import { cn } from "@/lib/utils";

const CalendarWorkoutDialog = dynamic(
  () =>
    import("./CalendarWorkoutDialog").then(
      (module) => module.CalendarWorkoutDialog,
    ),
  { ssr: false },
);

const LazyWorkoutEditorSheet = dynamic(
  () =>
    import("@/components/plan/WorkoutEditorSheet").then(
      (module) => module.WorkoutEditorSheet,
    ),
  { ssr: false },
);

const newWorkout: WorkoutEditorInitialValue = {
  text: "work 45m",
  sportType: "RUN",
  sportDefinitionCode: "ROAD_RUNNING",
};

export function CalendarMovePreviewCalendar({
  initialDate,
  instanceId,
  planId,
  presentation,
  schedule,
  draft,
  canEdit,
  onEdit,
  saveLabel,
  renderActions,
  renderScheduleOverlay,
  followDate,
  followDateSeq,
  onBrowse,
  hideCompactUndo = false,
}: {
  initialDate: string;
  instanceId?: string;
  planId: string;
  presentation: PlanProposalPresentation | null;
  schedule?: Record<string, PlanWorkout[]>;
  draft?: {
    value: CalendarEditDraft | null;
    move: (workout: PlanWorkout, date: string) => void;
    add?: (date: string, workout: WorkoutEditorPayload) => void;
    remove?: (workout: PlanWorkout) => void;
    skip?: (workout: PlanWorkout) => void;
    undo?: (workout: PlanWorkout) => void;
    disabled: boolean;
  };
  canEdit?: (workout: PlanWorkout) => boolean;
  onEdit?: (
    workout: PlanWorkout,
    update: WorkoutEditorPayload,
  ) => Promise<void>;
  saveLabel?: string;
  renderActions?: (
    reloadSchedule: () => Promise<Map<string, PlanWorkout>>,
  ) => ReactNode;
  renderScheduleOverlay?: (
    reloadSchedule: () => Promise<Map<string, PlanWorkout>>,
  ) => ReactNode;
  followDate?: string;
  followDateSeq?: number;
  onBrowse?: () => void;
  /** Hide the inline per-card undo button in compact preview when another undo entry (e.g. pending-changes bar) is already visible alongside the calendar. */
  hideCompactUndo?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("CalendarExperience");
  const tm = useTranslations("CalendarMove");
  const td = useTranslations("ViewWorkoutDialog");
  const tc = useTranslations("CalendarExperience.createWorkout");
  const queryClient = useQueryClient();
  const moveTitleId = useId();
  const viewKey = ["calendar-editor-view", planId, instanceId] as const;
  const previousView = instanceId
    ? queryClient.getQueryData<{ date: string; month: string }>(viewKey)
    : undefined;
  const [date, setDate] = useState(() => {
    const initial = dayjs(followDate ?? previousView?.date ?? initialDate);
    return initial.isValid() ? initial : dayjs();
  });
  const {
    currentMonth,
    setCurrentMonth,
    displayedMonth,
    scroll,
    resetScrollAnchor,
  } = useCalendarScrollPosition(
    () => {
      const month = dayjs(followDate ?? previousView?.month ?? date);
      return (month.isValid() ? month : dayjs()).startOf("month");
    },
    followDate && dayjs(followDate).isValid() ? dayjs(followDate) : date,
  );
  const [direction, setDirection] = useState<1 | -1>(1);
  const [selectedWorkout, setSelectedWorkout] = useState<PlanWorkout | null>(
    null,
  );
  const [editing, setEditing] = useState(false);
  const [creatingDate, setCreatingDate] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<PlanWorkout | null>(null);
  const detailsTrigger = useRef<HTMLElement | null>(null);
  const moveTrigger = useRef<HTMLElement | null>(null);
  const calendar = useRef<HTMLDivElement | null>(null);
  const { weeks, workoutsByDate, fetchStart, fetchEnd, scheduleQuery } =
    useCalendarSchedule(
      currentMonth,
      calendarScrollFetchRange(currentMonth),
      { errorSurface: "inline" },
      !schedule,
    );
  const reloadSchedule = async () => {
    if (!fetchStart || !fetchEnd) throw new Error("Missing calendar window");
    const queryKey = queryKeys.plans.scheduled(fetchStart, fetchEnd);
    await queryClient.cancelQueries({ queryKey, exact: true });
    const schedule = await queryClient.fetchQuery({
      queryKey,
      queryFn: () =>
        getScheduledWorkouts(fetchStart, fetchEnd, {
          suppressErrorToast: true,
        }),
      staleTime: 0,
      retry: false,
    });
    return new Map(schedule.inPlan.map((workout) => [workout.id, workout]));
  };
  const selectedWeek =
    weeks.find((week) => week.some((day) => day.isSame(date, "day"))) ??
    weeks[0] ??
    [];
  const projected = useMemo(() => {
    const published = projectCalendarProposal(
      schedule ?? workoutsByDate,
      presentation,
      planId,
    );
    return draft?.value
      ? projectCalendarEdits(
          published.workoutsByDate,
          draft.value,
          published.marks,
        )
      : published;
  }, [planId, presentation, schedule, workoutsByDate, draft?.value]);
  const selectDate = (next: Dayjs, jump = false) => {
    setDate(next);
    if (instanceId)
      queryClient.setQueryData(viewKey, {
        date: next.format("YYYY-MM-DD"),
        month: next.startOf("month").format("YYYY-MM-DD"),
      });
    if (jump || !next.isSame(currentMonth, "month")) {
      setDirection(next.isBefore(currentMonth) ? -1 : 1);
      resetScrollAnchor(next);
      setCurrentMonth(next.startOf("month"));
    }
  };
  useEffect(() => {
    if (!followDate) return;
    const next = dayjs(followDate);
    if (!next.isValid()) return;
    setDate(next);
    if (instanceId) {
      queryClient.setQueryData(viewKey, {
        date: next.format("YYYY-MM-DD"),
        month: next.startOf("month").format("YYYY-MM-DD"),
      });
    }
    resetScrollAnchor(next);
    setCurrentMonth(next.startOf("month"));
  }, [followDate, followDateSeq, resetScrollAnchor, setCurrentMonth]);
  const navigate = (direction: 1 | -1, fromMonth?: string) => {
    const month = fromMonth ? dayjs(`${fromMonth}-01`) : displayedMonth;
    const destination = month.add(direction, "month");
    const target = destination.date(
      Math.min(date.date(), destination.daysInMonth()),
    );
    selectDate(target, true);
  };
  const workoutChangeLabel = (workout: PlanWorkout) => {
    const mark = projected.marks.get(workout.id);
    return mark ? calendarChangeLabel(mark, tm) : undefined;
  };
  const openWorkout = (workout: PlanWorkout, trigger: EventTarget | null) => {
    detailsTrigger.current = trigger instanceof HTMLElement ? trigger : null;
    setEditing(false);
    setSelectedWorkout(workout);
  };

  const selectWorkout = (workout: PlanWorkout, workoutDate: Dayjs) => {
    if (draft) selectDate(workoutDate);
    openWorkout(workout, document.activeElement);
  };
  const createOnDate =
    draft?.add && !draft.disabled
      ? (kind: CalendarCreateKind, target: Dayjs) => {
          if (
            kind !== "workout" ||
            target.format("YYYY-MM-DD") < calendarToday()
          )
            return;
          selectDate(target);
          setCreatingDate(target.format("YYYY-MM-DD"));
        }
      : undefined;
  const closeWorkout = (open: boolean) => {
    if (open) return;
    setEditing(false);
    setSelectedWorkout(null);
    requestAnimationFrame(() => {
      if (detailsTrigger.current?.getClientRects().length)
        detailsTrigger.current.focus();
      else calendar.current?.focus();
    });
  };
  const requestMove = (workout: PlanWorkout, trigger?: HTMLElement | null) => {
    moveTrigger.current = trigger ?? null;
    setMoveTarget(workout);
  };
  const stageMove =
    draft && !draft.disabled
      ? (workout: PlanWorkout, date: string) => {
          if (!canEdit?.(workout) || !canDropCalendarWorkout(workout, date))
            return;
          draft.move(workout, date);
          selectDate(dayjs(date));
        }
      : undefined;
  const getMoveWorkout = stageMove
    ? (workout: PlanWorkout) => {
        const mark = projected.marks.get(workout.id);
        const counterpart =
          mark?.side === "before"
            ? Object.values(projected.workoutsByDate)
                .flat()
                .find(({ id }) => `original:${id}` === workout.id)
            : undefined;
        const source = calendarEditMoveSource(
          draft?.value ?? null,
          workout,
          mark,
          counterpart,
        );
        return source && canEdit?.(source) ? source : undefined;
      }
    : undefined;

  const activeSelectedWorkout = useMemo(() => {
    if (!selectedWorkout) return null;
    for (const dayWorkouts of Object.values(projected.workoutsByDate)) {
      const match = dayWorkouts.find((item) => item.id === selectedWorkout.id);
      if (match) return match;
    }
    return selectedWorkout;
  }, [projected.workoutsByDate, selectedWorkout]);

  if (
    !schedule &&
    scheduleQuery.isLoadingError &&
    !renderScheduleOverlay
  ) {
    return (
      <LoadErrorState
        retrying={scheduleQuery.isFetching}
        onRetry={() => void scheduleQuery.refetch({ cancelRefetch: false })}
      />
    );
  }
  return (
    <div
      ref={calendar}
      tabIndex={-1}
      className={cn("relative flex h-full min-h-0 min-w-0 flex-col")}
      onWheel={onBrowse}
      onPointerDown={onBrowse}
      onKeyDown={(event) => {
        if (
          [
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "PageUp",
            "PageDown",
            "Home",
            "End",
          ].includes(event.key)
        )
          onBrowse?.();
      }}
      data-calendar-proposal
    >
      <CalendarMonthView
        className="gap-2"
        inert={Boolean(renderScheduleOverlay)}
        header={{
          monthLabel: new Intl.DateTimeFormat(locale, {
            year: "numeric",
            month: "long",
          }).format(displayedMonth.toDate()),
          currentMonthDate: displayedMonth.toDate(),
          displayMode: "month",
          showDisplayModeToggle: false,
          onPrev: () => navigate(-1),
          onNext: () => navigate(1),
          onToday: () => selectDate(dayjs(), true),
          onMonthChange: (month) => selectDate(dayjs(month), true),
        }}
        compact={
          <MobileCalendarMonthPanel
            className="h-auto px-0 pb-0 pt-0"
            showMonthHeading={false}
            currentMonth={currentMonth}
            weeks={weeks}
            selectedDate={date}
            onSelectDate={selectDate}
            onNavigateMonth={navigate}
            onSelectActivity={() => undefined}
            onSelectCompetition={() => undefined}
            onSelectWorkout={selectWorkout}
            onCreateOnDate={createOnDate}
            createWorkoutOnly
            dayActions={
              createOnDate && date.format("YYYY-MM-DD") >= calendarToday() ? (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("createWorkoutButton")}
                  onClick={() => createOnDate("workout", date)}
                >
                  <HugeIcon icon={Add01Icon} aria-hidden />
                </Button>
              ) : null
            }
            onMoveWorkout={stageMove}
            getMoveWorkout={getMoveWorkout}
            onRequestMoveWorkout={stageMove ? requestMove : undefined}
            workoutChangeMarks={projected.marks}
            workoutActions={
              draft
                ? {
                    disabled: draft.disabled,
                    undo: hideCompactUndo ? undefined : draft.undo,
                  }
                : undefined
            }
            activitiesByDate={{}}
            workoutsByDate={projected.workoutsByDate}
            competitionEventsByDate={{}}
            tssByDate={{}}
          />
        }
        grid={{
          scrollMaxHeight: "100%",
          currentMonth,
          visibleMonth: displayedMonth,
          selectedDate: date,
          selectedWeek,
          weeks,
          displayMode: "month",
          navigationDirection: direction,
          onSelectDate: selectDate,
          ...scroll,
          scrollAnchor: followDate ? dayjs(followDate) : scroll.scrollAnchor,
          onScrollMonth: navigate,
          onPrev: () => navigate(-1),
          onNext: () => navigate(1),
          activitiesByDate: {},
          workoutsByDate: projected.workoutsByDate,
          competitionEventsByDate: {},
          onSelectWorkout: selectWorkout,
          onMoveWorkout: stageMove,
          getMoveWorkout,
          onCreateOnDate: createOnDate,
          createWorkoutOnly: true,
          presentWorkout: (workout) => {
            const mark = projected.marks.get(workout.id);
            const isDraftAddition = mark?.action === "add";
            const isPendingDelete = mark?.action === "delete";
            const editable = Boolean(
              draft && !draft.disabled && canEdit?.(workout),
            );
            const deletable = Boolean(
              editable &&
                draft?.remove &&
                !isDraftAddition &&
                workout.capabilities?.delete !== false,
            );
            const hideDelete = isDraftAddition || isPendingDelete;
            const isOriginalPreview =
              mark?.side === "before" || workout.id.startsWith("original:");
            return {
              caption: workoutChangeLabel(workout),
              mark,
              readOnly: isOriginalPreview || !draft,
              inspector: {
                readOnly: isOriginalPreview || !draft,
                preferInitialWorkout: Boolean(mark),
                isDraftAddition,
                hideDelete,
                confirmDelete: false,
                canEdit: editable,
                canDelete: deletable,
                onOpen: (trigger) => openWorkout(workout, trigger ?? null),
                onEdit: editable
                  ? (trigger) => {
                      openWorkout(workout, trigger ?? null);
                      setEditing(true);
                    }
                  : undefined,
                onDelete: deletable
                  ? () => {
                      draft?.remove?.(workout);
                      requestAnimationFrame(() =>
                        calendar.current?.focus({ preventScroll: true }),
                      );
                    }
                  : undefined,
                onMove:
                  stageMove && editable
                    ? (trigger) => requestMove(workout, trigger)
                    : undefined,
                onUndo:
                  mark && draft?.undo
                    ? () => draft.undo?.(workout)
                    : undefined,
                undoLabel: tm("workingDraft.undoShort"),
                undoAriaLabel: tm("workingDraft.undo"),
                undoDisabled: draft?.disabled,
              },
              contextMenu:
                draft && (canEdit?.(workout) || (mark && draft.undo))
                  ? (trigger) => (
                      <ContextMenu modal={false}>
                        <ContextMenuTrigger
                          asChild
                          onContextMenu={(event) => event.stopPropagation()}
                        >
                          {trigger}
                        </ContextMenuTrigger>
                        <ContextMenuContent
                          onClick={(event) => event.stopPropagation()}
                        >
                          {mark && draft.undo ? (
                            <ContextMenuItem
                              disabled={draft.disabled}
                              onSelect={() => draft.undo?.(workout)}
                            >
                              {tm("workingDraft.undo")}
                            </ContextMenuItem>
                          ) : null}
                          {canEdit?.(workout) ? (
                            <>
                              <ContextMenuItem
                                onSelect={() => requestMove(workout)}
                              >
                                {tm("moveWorkout")}
                              </ContextMenuItem>
                              <ContextMenuItem
                                onSelect={() => {
                                  openWorkout(workout, document.activeElement);
                                  setEditing(true);
                                }}
                              >
                                {tm("editWorkout")}
                              </ContextMenuItem>
                              {deletable ? (
                                <ContextMenuItem
                                  onSelect={() => {
                                    draft.remove?.(workout);
                                    requestAnimationFrame(() =>
                                      calendar.current?.focus({
                                        preventScroll: true,
                                      }),
                                    );
                                  }}
                                >
                                  {td("actionDelete")}
                                </ContextMenuItem>
                              ) : null}
                            </>
                          ) : null}
                        </ContextMenuContent>
                      </ContextMenu>
                    )
                  : undefined,
            };
          },
        }}
      />
      {renderActions?.(reloadSchedule)}
      {renderScheduleOverlay?.(reloadSchedule)}
      {activeSelectedWorkout ? (() => {
        const selectedMark = projected.marks.get(activeSelectedWorkout.id);
        const selectedIsDraftAddition = selectedMark?.action === "add";
        const selectedIsPendingDelete = selectedMark?.action === "delete";
        const selectedCanDelete = Boolean(
          draft &&
            !draft.disabled &&
            canEdit?.(activeSelectedWorkout) &&
            draft.remove &&
            !selectedIsDraftAddition &&
            activeSelectedWorkout.capabilities?.delete !== false,
        );
        return (
        <CalendarWorkoutDialog
          open
          onOpenChange={closeWorkout}
          workout={activeSelectedWorkout}
          preferInitialWorkout={Boolean(selectedMark)}
          isDraftAddition={selectedIsDraftAddition}
          hideDelete={selectedIsDraftAddition || selectedIsPendingDelete}
          confirmDelete={false}
          editing={editing}
          onEditingChange={setEditing}
          readOnly={
            !draft ||
            selectedMark?.side === "before" ||
            activeSelectedWorkout.id.startsWith("original:")
          }
          canEditOverride={Boolean(
            draft && !draft.disabled && canEdit?.(activeSelectedWorkout),
          )}
          canDeleteOverride={selectedCanDelete}
          onSaveEdit={
            draft && !draft.disabled && canEdit?.(activeSelectedWorkout)
              ? async (target, update) => {
                  await onEdit?.(target, update);
                }
              : undefined
          }
          closeOnSaveEdit
          saveLabel={saveLabel ?? tm(draft ? "stageEdit" : "updateDraft")}
          onDeleteWorkout={
            selectedCanDelete
              ? () => {
                  draft?.remove?.(activeSelectedWorkout);
                  closeWorkout(false);
                }
              : undefined
          }
          onMoveWorkout={
            stageMove &&
            draft &&
            !draft.disabled &&
            canEdit?.(activeSelectedWorkout)
              ? () => {
                  requestMove(activeSelectedWorkout, detailsTrigger.current);
                  setEditing(false);
                  setSelectedWorkout(null);
                }
              : undefined
          }
          onUndoWorkout={
            draft?.undo && selectedMark
              ? () => {
                  draft.undo?.(activeSelectedWorkout);
                  closeWorkout(false);
                }
              : undefined
          }
          undoLabel={tm("workingDraft.undoShort")}
          undoAriaLabel={tm("workingDraft.undo")}
          undoDisabled={draft?.disabled}
          onDeleted={() => closeWorkout(false)}
        />
        );
      })() : null}
      {creatingDate && draft?.add ? (
        <LazyWorkoutEditorSheet
          open
          dialogPresentation="centered"
          mobilePlanLayout
          title={tc("title")}
          headerExtra={
            <p className="text-mobile-caption text-muted-foreground pc:text-xs">
              {tc("dateLabel", { date: creatingDate })}
            </p>
          }
          resetKey={creatingDate}
          onOpenChange={(open) => {
            if (open) return;
            setCreatingDate(null);
          }}
          initialValue={newWorkout}
          showNameField
          saveLabel={tm("stageEdit")}
          onSave={async (workout) => draft.add?.(creatingDate, workout)}
        />
      ) : null}
      {moveTarget?.scheduledDate ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setMoveTarget(null);
          }}
        >
          <DialogContent
            aria-labelledby={moveTitleId}
            className="bg-background md:mx-auto md:max-w-[34rem] pc:right-auto pc:max-w-[34rem]"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const trigger = moveTrigger.current;
              moveTrigger.current = null;
              requestAnimationFrame(() => {
                const target = trigger?.getClientRects().length
                  ? trigger
                  : calendar.current;
                target?.focus({ preventScroll: true });
              });
            }}
          >
            <DialogHeader className="gap-0 space-y-1 pr-12">
              <DialogTitle id={moveTitleId}>{tm("title")}</DialogTitle>
              <DialogDescription>{tm("chooseDate")}</DialogDescription>
            </DialogHeader>
            <CalendarMoveDatePicker
              scheduledDate={moveTarget.scheduledDate}
              targetWindow={moveTarget.calendarMoveWindow}
              onSelect={(date) => {
                stageMove?.(moveTarget, date);
                setMoveTarget(null);
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
