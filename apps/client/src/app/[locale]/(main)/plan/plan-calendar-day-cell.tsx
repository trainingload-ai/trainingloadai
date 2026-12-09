"use client";

import dynamic from "next/dynamic";
import React, { useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, MessageSquare } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { DAY_MARKER_META } from "@/app/[locale]/(main)/calendar/components/CalendarDayButton";
import { CalendarWorkoutPreview } from "@/app/[locale]/(main)/calendar/components/CalendarWorkoutPreview";
import { calendarWorkoutStatusClassName } from "@/app/[locale]/(main)/calendar/components/calendar-colors";
import type { CalendarProposalMark } from "@/app/[locale]/(main)/calendar/components/calendar-move-model";
import { calendarProposalStyle } from "@/app/[locale]/(main)/calendar/components/calendar-proposal-appearance";
import type { PendingCalendarChangeAction } from "@/components/coach-panel/coach-workspace-bridge";
import {
  getPlanWorkoutDisplayKind,
  getPlanWorkoutStatusLabel,
} from "@/components/plan/detail/plan-detail-utils";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { usePcViewport } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  formatShortMonthDay,
  formatWeekdayShort,
} from "./plan-overview-cards";
import type {
  TwoWeekDayModel,
  TwoWeekPendingItem,
} from "./plan-overview-model";

const CalendarWorkoutInspector = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector"
    ).then((module) => module.CalendarWorkoutInspector),
  { ssr: false },
);

function workoutDisplayTitle(workout: PlanWorkout, fallback: string): string {
  return (
    workout.name?.trim() ||
    workout.notes?.trim() ||
    workout.text?.trim() ||
    fallback
  );
}

export function toPendingProposalMark(
  kind: TwoWeekPendingItem["kind"],
): CalendarProposalMark {
  switch (kind) {
    case "ADD":
      return { number: 1, side: "after", action: "add" };
    case "UPDATE":
      return { number: 1, side: "after" };
    case "DELETE":
      return { number: 1, side: "before", action: "delete" };
    case "SKIP":
      return { number: 1, side: "before", action: "skip" };
  }
}

export function toPendingAction(
  kind: TwoWeekPendingItem["kind"],
): PendingCalendarChangeAction {
  switch (kind) {
    case "ADD":
      return "add";
    case "UPDATE":
      return "update";
    case "DELETE":
    case "SKIP":
      return "remove";
  }
}

export function PlanWorkoutPopover({
  workout,
  title,
  trigger,
  readOnly = false,
}: {
  workout: PlanWorkout;
  title: string;
  trigger: React.ReactElement;
  readOnly?: boolean;
}) {
  const pcViewport = usePcViewport();
  const isMobile = pcViewport === false;
  const [open, setOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (
      !expanded ||
      !content ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const hiddenInset = "max(0px, calc(100% - 380px))";
    const from =
      content.dataset.side === "left"
        ? `inset(0 0 0 ${hiddenInset})`
        : `inset(0 ${hiddenInset} 0 0)`;
    const animation = content.animate(
      [{ clipPath: from }, { clipPath: "inset(0 0 0 0)" }],
      { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    return () => animation.cancel();
  }, [expanded]);

  if (isMobile) {
    const mobileTrigger = React.cloneElement(
      trigger as React.ReactElement<{ onClick?: React.MouseEventHandler }>,
      {
        onClick: (event: React.MouseEvent) => {
          event.stopPropagation();
          (
            trigger.props as { onClick?: React.MouseEventHandler }
          ).onClick?.(event);
          setOpen(true);
        },
      },
    );
    return (
      <>
        {mobileTrigger}
        <Sheet
          open={open}
          onOpenChange={(next) => {
            if (!next && editorOpen) return;
            setOpen(next);
          }}
        >
          <SheetContent
            side="bottom"
            className="flex h-[85dvh] flex-col overflow-hidden p-0"
          >
            <SheetTitle className="sr-only">{title}</SheetTitle>
            {open ? (
              <CalendarWorkoutInspector
                workout={workout}
                readOnly={readOnly}
                onClose={() => setOpen(false)}
                onDeleted={() => setOpen(false)}
                onEditorOpenChange={setEditorOpen}
              />
            ) : null}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && editorOpen) return;
        if (!next) setExpanded(false);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        animated={false}
        style={{
          width: expanded ? "min(1140px, calc(100vw - 2rem))" : "380px",
        }}
        side="right"
        align="start"
        sideOffset={8}
        collisionPadding={16}
        sticky="always"
        onFocusOutside={(event) => {
          if (expanded) event.preventDefault();
        }}
        onClick={(event) => event.stopPropagation()}
        className="@container/workout-inspector group/workout-inspector flex h-[46rem] max-h-[min(76dvh,var(--radix-popover-content-available-height))] w-[380px] max-w-[var(--radix-popover-content-available-width)] flex-col overflow-hidden rounded-popover bg-popover p-0 text-popover-foreground shadow-popover"
      >
        {open ? (
          <CalendarWorkoutInspector
            workout={workout}
            readOnly={readOnly}
            onClose={() => setOpen(false)}
            onDeleted={() => setOpen(false)}
            onInlineEditorOpenChange={setExpanded}
            onEditorOpenChange={setEditorOpen}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Shared Calendar-aligned day cell used on the Plan overview page (both the
 * "Next two weeks" 2x7 grid and the expanded past-week 7-day preview).
 * Reuses Calendar's surface rules, today dot indicator, status marker bar,
 * 3-tier adaptive `CalendarWorkoutPreview`, and in-place `CalendarWorkoutInspector`.
 */
export function PlanCalendarDayCell({
  day,
  referenceMonthKey,
  readOnly = false,
  onOpenCoachForPending,
  onAskCoachForDay,
  onAskCoachForGap,
  compact = false,
}: {
  day: TwoWeekDayModel;
  referenceMonthKey: string;
  readOnly?: boolean;
  onOpenCoachForPending?: () => void;
  onAskCoachForDay?: (dateKey: string) => void;
  onAskCoachForGap?: () => void;
  compact?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview");
  const tCal = useTranslations("CalendarExperience");
  const tPlan = useTranslations("PlanDetail");

  const isToday = day.state === "today";
  const isCurrentMonth = day.dateKey.slice(0, 7) === referenceMonthKey;
  const markerMeta = day.marker ? DAY_MARKER_META[day.marker.type] : null;
  const MarkerIcon = markerMeta?.icon;
  const isEmpty =
    day.workouts.length === 0 && day.pendingItems.length === 0;

  return (
    <div
      data-plan-day={day.dateKey}
      className={cn(
        "group relative flex min-w-0 flex-col rounded-control p-2 text-left transition-[background-color,box-shadow] duration-200 ease-out",
        compact ? "min-h-32" : "min-h-40",
        isCurrentMonth
          ? "bg-card hover:bg-muted/60 dark:bg-surface-strong/85 dark:hover:bg-surface-pressed/80"
          : "bg-background hover:bg-muted/45 dark:bg-surface dark:hover:bg-card",
      )}
    >
      {/* Day header matching CalendarDayButton */}
      <div className="flex w-full items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1 tabular-nums">
          <span
            className={cn(
              "whitespace-nowrap text-caption font-medium tracking-tight",
              isToday
                ? "font-semibold text-foreground"
                : isCurrentMonth
                  ? "text-foreground"
                  : "text-muted-foreground/55",
            )}
          >
            {isToday
              ? t("schedule.todayBadge")
              : formatShortMonthDay(locale, day.dateKey)}
          </span>
          {isToday ? (
            <span
              aria-hidden="true"
              data-calendar-marker="today"
              className="size-1.5 shrink-0 rounded-full bg-brand"
            />
          ) : null}
        </div>
        <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
          {isToday
            ? formatShortMonthDay(locale, day.dateKey)
            : formatWeekdayShort(locale, day.dateKey)}
        </span>
      </div>

      {/* Body matching CalendarDayButton @container/calendar-cell */}
      <div className="@container/calendar-cell mt-2 flex w-full min-w-0 flex-1 flex-col gap-1">
        {markerMeta && MarkerIcon && day.marker ? (
          <div
            title={day.marker.note || t(`markers.${day.marker.type}`)}
            className={cn(
              "flex w-full items-center gap-1 rounded-control px-2 py-1 text-caption font-medium",
              markerMeta.className,
            )}
          >
            <MarkerIcon className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {day.marker.note?.split("\n")[0] ||
                t(`markers.${day.marker.type}`)}
            </span>
          </div>
        ) : null}

        {day.workouts.map((item) => {
          const title = workoutDisplayTitle(
            item.workout,
            tCal("plannedTraining"),
          );
          const status = getPlanWorkoutDisplayKind(item.workout);
          const dimmed = item.replacedByPending || item.removedByPending;

          const card = (
            <button
              type="button"
              data-plan-workout={item.id}
              aria-label={title}
              aria-description={getPlanWorkoutStatusLabel(tPlan, status)}
              className={cn(
                "group/workout flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-control p-1 text-start transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-110 @min-[100px]/calendar-cell:p-2",
                calendarWorkoutStatusClassName(status),
                dimmed && "opacity-45 line-through",
              )}
            >
              <CalendarWorkoutPreview
                workout={item.workout}
                title={title}
                density="medium"
              />
            </button>
          );

          return (
            <PlanWorkoutPopover
              key={item.id}
              workout={item.workout}
              title={title}
              readOnly={readOnly}
              trigger={card}
            />
          );
        })}

        {day.pendingItems.map((pending) => {
          const mark = toPendingProposalMark(pending.kind);
          const title =
            pending.name ||
            workoutDisplayTitle(pending.workout, tCal("plannedTraining"));

          return (
            <button
              key={pending.id}
              type="button"
              data-plan-pending={pending.id}
              onClick={() => onOpenCoachForPending?.()}
              style={calendarProposalStyle(mark, "card")}
              className="group/workout flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-control p-2 text-start transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-110"
            >
              <CalendarWorkoutPreview
                workout={pending.workout}
                title={title}
                density="compact"
                pendingAction={toPendingAction(pending.kind)}
              />
              {pending.conflictKind ? (
                <span className="inline-flex items-center gap-1 text-caption text-warning">
                  <AlertTriangle
                    className="size-3 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {t("schedule.pendingConflict", {
                      kind: t(`schedule.conflictKind.${pending.conflictKind}`),
                    })}
                  </span>
                </span>
              ) : null}
            </button>
          );
        })}

        {/* Empty / unscheduled states aligned with Calendar */}
        {isEmpty && day.unscheduled ? (
          <div className="mt-auto flex flex-col items-start gap-1 pt-2">
            <span className="text-caption text-muted-foreground/70">
              {t("schedule.unscheduledShort")}
            </span>
            {onAskCoachForGap ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={onAskCoachForGap}
                className="h-7 px-2 text-caption text-muted-foreground opacity-80 transition-opacity hover:text-foreground group-hover:opacity-100"
              >
                <MessageSquare className="size-3" aria-hidden="true" />
                <span>{t("schedule.askCoachSchedule")}</span>
              </Button>
            ) : null}
          </div>
        ) : isEmpty && !readOnly && onAskCoachForDay ? (
          <div className="mt-auto flex pt-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onAskCoachForDay(day.dateKey)}
              className="h-7 w-full justify-start px-2 text-caption text-muted-foreground hover:text-foreground"
            >
              <MessageSquare className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{t("schedule.askCoachThisDay")}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
