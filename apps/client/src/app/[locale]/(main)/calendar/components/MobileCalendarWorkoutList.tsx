"use client";

import { calendarWorkoutClassName } from "./calendar-colors";

import { ArrowLeft02Icon, ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import type { Activity } from "@/api/activities";
import {
  groupCalendarDaySessions,
  primaryWorkoutActivity,
} from "./calendar-workout-session";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import type { PlanWorkout } from "@/api/plans";

import { MobilePlanWorkoutRow } from "@/components/plan/mobile-plan-workout-row";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CalendarWorkoutPreview } from "./CalendarWorkoutPreview";
import {
  canMoveCalendarWorkout,
  type CalendarProposalMark,
} from "./calendar-move-model";
import { calendarChangeLabel } from "./calendar-change-label";
import { calendarProposalStyle } from "./calendar-proposal-appearance";
import { MobileCalendarDraggableWorkout } from "./mobile-calendar-workout-drag";

export type CalendarCompactWorkoutActions = {
  disabled: boolean;
  undo?: (workout: PlanWorkout) => void;
};

export function MobileCalendarWorkoutList({
  selectedDate,
  activities = [],
  workoutsByDate,
  marks,
  onSelect,
  onRequestMove,
  getMoveWorkout,
  actions,
}: {
  actions?: CalendarCompactWorkoutActions;
  selectedDate: string;
  activities?: Activity[];
  workoutsByDate: Record<string, PlanWorkout[]>;
  marks?: ReadonlyMap<string, CalendarProposalMark>;
  onSelect: (workout: PlanWorkout) => void;
  onRequestMove?: (workout: PlanWorkout, trigger: HTMLElement) => void;
  getMoveWorkout?: (workout: PlanWorkout) => PlanWorkout | undefined;
}) {
  const t = useTranslations("CalendarMove");
  const tc = useTranslations("MobileCalendarTimeline");
  const selected = workoutsByDate[selectedDate] ?? [];
  const { sessions } = groupCalendarDaySessions(selected, activities);
  const numbers = new Set(
    selected.flatMap(({ id }) => {
      const mark = marks?.get(id);
      return mark ? [mark.number] : [];
    }),
  );
  const comparisons = new Map<
    number,
    Partial<Record<CalendarProposalMark["side"], PlanWorkout>>
  >();
  if (numbers.size) {
    for (const day of Object.values(workoutsByDate)) {
      for (const workout of day) {
        const mark = marks?.get(workout.id);
        if (!mark || !numbers.has(mark.number)) continue;
        const pair = comparisons.get(mark.number) ?? {};
        pair[mark.side] = workout;
        comparisons.set(mark.number, pair);
      }
    }
  }

  const draggable = (
    workout: PlanWorkout,
    renderCard: (canDrag: boolean) => ReactNode,
  ) => {
    const source = getMoveWorkout ? getMoveWorkout(workout) : workout;
    const canDrag = Boolean(onRequestMove) && canMoveCalendarWorkout(source);
    const content = renderCard(canDrag);
    return canDrag ? (
      <MobileCalendarDraggableWorkout
        cardId={workout.id}
        workout={source}
        onRequestMove={onRequestMove}
      >
        {content}
      </MobileCalendarDraggableWorkout>
    ) : (
      content
    );
  };
  const controls = (workout: PlanWorkout, mark?: CalendarProposalMark) => {
    const showUndo =
      mark &&
      actions?.undo &&
      (mark.side === "after" || !comparisons.get(mark.number)?.after);
    if (!showUndo) return null;
    return (
      <div className="flex items-center justify-between gap-1 px-1 pb-1">
        {showUndo ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={actions?.disabled}
            onClick={() => actions?.undo?.(workout)}
          >
            {t("workingDraft.undo")}
          </Button>
        ) : (
          <span />
        )}
      </div>
    );
  };
  const changeCard = (
    workout: PlanWorkout,
    side: CalendarProposalMark["side"],
    number: number,
  ) => {
    const mark = marks?.get(workout.id) ?? { side, number };
    const status = calendarChangeLabel(mark, t);
    const date = workout.scheduledDate?.slice(5);
    const title = workout.name || tc("plannedWorkout");
    return (
      <article
        data-calendar-change-side={side}
        data-calendar-change={side}
        data-calendar-action={mark.action}
        className="min-w-0 rounded-md"
        style={calendarProposalStyle(mark, "card")}
      >
        {draggable(workout, (canDrag) => (
          <Button
            type="button"
            variant="ghost"
            size="auto"
            aria-label={[title, status, date].filter(Boolean).join(" · ")}
            onClick={() => onSelect(workout)}
            className={cn(
              "h-auto w-full min-w-0 flex-col items-stretch justify-start gap-1 rounded-control p-2 text-start hover:bg-transparent hover:brightness-95 dark:hover:brightness-110",
              canDrag && "[&>span]:pe-7",
            )}
          >
            <CalendarWorkoutPreview
              workout={workout}
              title={title}
              caption={date ? `${status} · ${date}` : status}
            />
          </Button>
        ))}
        {controls(workout, mark)}
      </article>
    );
  };

  return (
    <div className="@container flex flex-col gap-2">
      {Array.from(comparisons, ([number, { before, after }]) => {
        const afterFirst =
          after?.scheduledDate === selectedDate &&
          before?.scheduledDate !== selectedDate;
        if (!before || !after)
          return (
            <Fragment key={number}>
              {before
                ? changeCard(before, "before", number)
                : after
                  ? changeCard(after, "after", number)
                  : null}
            </Fragment>
          );
        const arrowIcon = afterFirst ? ArrowLeft02Icon : ArrowRight02Icon;
        return (
          <div
            key={number}
            data-calendar-comparison={afterFirst ? "after" : "before"}
            className="grid grid-cols-1 items-center gap-1 @min-[28rem]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
          >
            {afterFirst
              ? changeCard(after, "after", number)
              : changeCard(before, "before", number)}
            <HugeIcon
              icon={arrowIcon}
              className="size-4 justify-self-center rotate-90 text-muted-foreground @min-[28rem]:rotate-0"
              aria-hidden
            />
            {afterFirst
              ? changeCard(before, "before", number)
              : changeCard(after, "after", number)}
          </div>
        );
      })}
      {sessions
        .filter(({ workout }) => !marks?.has(workout.id))
        .map(({ workout, activity }) => (
          <div key={workout.id} className="grid gap-1">
            {draggable(workout, (canDrag) => (
              <MobilePlanWorkoutRow
                workout={workout}
                className={cn(calendarWorkoutClassName(workout))}
                emptyTitle={tc("plannedWorkout")}
                emptyDetail={tc("restHint")}
                onClick={onSelect}
                showDateBlock={false}
                showMetrics={!primaryWorkoutActivity(workout)}
                footerLeading={
                  primaryWorkoutActivity(workout) ? (
                    <CalendarWorkoutComparison
                      workout={workout}
                      activity={activity}
                      compact
                    />
                  ) : undefined
                }
                headerClassName={canDrag ? "pe-6" : undefined}
              />
            ))}
            {controls(workout)}
          </div>
        ))}
    </div>
  );
}
