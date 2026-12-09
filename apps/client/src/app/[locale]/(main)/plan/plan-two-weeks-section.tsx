"use client";

import { useState } from "react";
import { AlertTriangle, CalendarDays, MessageSquare } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { DAY_MARKER_META } from "@/app/[locale]/(main)/calendar/components/CalendarDayButton";
import { CalendarWorkoutPreview } from "@/app/[locale]/(main)/calendar/components/CalendarWorkoutPreview";
import { calendarWorkoutStatusClassName } from "@/app/[locale]/(main)/calendar/components/calendar-colors";
import { calendarProposalStyle } from "@/app/[locale]/(main)/calendar/components/calendar-proposal-appearance";
import {
  getPlanWorkoutDisplayKind,
  getPlanWorkoutStatusLabel,
} from "@/components/plan/detail/plan-detail-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  SectionHeader,
  sectionActionClassName,
} from "@/components/ui/section-header";
import { Link } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { cn } from "@/lib/utils";
import {
  PlanCalendarDayCell,
  PlanWorkoutPopover,
  toPendingAction,
  toPendingProposalMark,
} from "./plan-calendar-day-cell";
import {
  formatShortMonthDay,
  formatWeekdayShort,
} from "./plan-overview-cards";
import type {
  TwoWeekDayModel,
  TwoWeekPlanModel,
  TwoWeekRowModel,
} from "./plan-overview-model";

function formatDateRangeShort(
  locale: string,
  dateKeys: readonly string[],
): string {
  if (dateKeys.length === 0) return "";
  const first = formatShortMonthDay(locale, dateKeys[0]);
  const last = formatShortMonthDay(locale, dateKeys[dateKeys.length - 1]);
  return dateKeys.length === 1 ? first : `${first} – ${last}`;
}

function MobileDayRow({
  day,
  locale,
  referenceMonthKey,
  onOpenCoachForPending,
  onAskCoachForDay,
}: {
  day: TwoWeekDayModel;
  locale: string;
  referenceMonthKey: string;
  onOpenCoachForPending: () => void;
  onAskCoachForDay: (dateKey: string) => void;
}) {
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
      data-plan-mobile-day={day.dateKey}
      className={cn(
        "flex items-start gap-3 rounded-control p-3 text-left",
        isCurrentMonth
          ? "bg-card shadow-card dark:bg-surface-strong/85"
          : "bg-background dark:bg-surface",
      )}
    >
      <div className="w-14 shrink-0 tabular-nums">
        <div className="flex items-center gap-1">
          <span
            className={cn(
              "text-body font-semibold",
              isToday || isCurrentMonth
                ? "text-foreground"
                : "text-muted-foreground/60",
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
        <div className="text-caption text-muted-foreground">
          {isToday
            ? formatShortMonthDay(locale, day.dateKey)
            : formatWeekdayShort(locale, day.dateKey)}
        </div>
      </div>

      <div className="@container/calendar-cell flex min-w-0 flex-1 flex-col gap-2">
        {markerMeta && MarkerIcon && day.marker ? (
          <div
            className={cn(
              "flex items-center gap-1 rounded-control px-2 py-1 text-caption font-medium",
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
          const title =
            item.workout.name?.trim() ||
            item.workout.notes?.trim() ||
            item.workout.text?.trim() ||
            tCal("plannedTraining");
          const status = getPlanWorkoutDisplayKind(item.workout);
          const dimmed = item.replacedByPending || item.removedByPending;

          return (
            <PlanWorkoutPopover
              key={item.id}
              workout={item.workout}
              title={title}
              trigger={
                <button
                  type="button"
                  data-plan-workout={item.id}
                  aria-label={title}
                  aria-description={getPlanWorkoutStatusLabel(tPlan, status)}
                  className={cn(
                    "group/workout flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-control p-2 text-start transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
              }
            />
          );
        })}

        {day.pendingItems.map((pending) => {
          const mark = toPendingProposalMark(pending.kind);
          const title = pending.name || tCal("plannedTraining");
          return (
            <button
              key={pending.id}
              type="button"
              data-plan-pending={pending.id}
              onClick={onOpenCoachForPending}
              style={calendarProposalStyle(mark, "card")}
              className="flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-control p-2 text-start transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  <span>
                    {t("schedule.pendingConflict", {
                      kind: t(`schedule.conflictKind.${pending.conflictKind}`),
                    })}
                  </span>
                </span>
              ) : null}
            </button>
          );
        })}

        {isEmpty ? (
          <div className="flex justify-start">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onAskCoachForDay(day.dateKey)}
              className="h-7 px-2 text-caption text-muted-foreground hover:text-foreground"
            >
              <MessageSquare className="size-3" aria-hidden="true" />
              <span>{t("schedule.askCoachThisDay")}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function DesktopWeekRow({
  label,
  row,
  locale,
  referenceMonthKey,
  onOpenCoachForPending,
  onAskCoachForDay,
  onAskCoachForGap,
}: {
  label: string;
  row: TwoWeekRowModel;
  locale: string;
  referenceMonthKey: string;
  onOpenCoachForPending: () => void;
  onAskCoachForDay: (dateKey: string) => void;
  onAskCoachForGap: (dateKeys: string[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-caption">
        <span className="font-semibold text-foreground">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {formatDateRangeShort(locale, row.dateKeys)}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1 rounded-card bg-surface p-1">
        {row.days.map((day) => (
          <PlanCalendarDayCell
            key={day.dateKey}
            day={day}
            referenceMonthKey={referenceMonthKey}
            onOpenCoachForPending={onOpenCoachForPending}
            onAskCoachForDay={onAskCoachForDay}
            onAskCoachForGap={
              day.unscheduled
                ? () => onAskCoachForGap(row.unscheduledDateKeys)
                : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}

function MobileWeekList({
  row,
  locale,
  referenceMonthKey,
  onOpenCoachForPending,
  onAskCoachForDay,
  onAskCoachForGap,
}: {
  row: TwoWeekRowModel;
  locale: string;
  referenceMonthKey: string;
  onOpenCoachForPending: () => void;
  onAskCoachForDay: (dateKey: string) => void;
  onAskCoachForGap: (dateKeys: string[]) => void;
}) {
  const t = useTranslations("V2PlanPage.overview.schedule");
  const scheduledDays = row.days.filter((day) => !day.unscheduled);

  return (
    <div className="flex flex-col gap-2">
      {scheduledDays.map((day) => (
        <MobileDayRow
          key={day.dateKey}
          day={day}
          locale={locale}
          referenceMonthKey={referenceMonthKey}
          onOpenCoachForPending={onOpenCoachForPending}
          onAskCoachForDay={onAskCoachForDay}
        />
      ))}
      {row.unscheduledDateKeys.length > 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-control bg-surface p-4">
          <div className="text-caption font-medium tabular-nums text-muted-foreground">
            {formatDateRangeShort(locale, row.unscheduledDateKeys)} ·{" "}
            {t("unscheduledShort")}
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onAskCoachForGap(row.unscheduledDateKeys)}
          >
            <MessageSquare className="size-3.5" aria-hidden="true" />
            <span>{t("askCoachSchedule")}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function PlanTwoWeeksSection({
  model,
  onOpenCoachForPending,
  onOpenCoachForAdjust,
  onAskCoachForDay,
  onOpenCoachForScheduleGap,
}: {
  model: TwoWeekPlanModel;
  onOpenCoachForPending: () => void;
  onOpenCoachForAdjust: () => void;
  onAskCoachForDay: (dateKey: string) => void;
  onOpenCoachForScheduleGap: (dateKeys: string[]) => void;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.schedule");
  const [mobileWeek, setMobileWeek] = useState<"this" | "next">("this");

  const todayKey =
    model.thisWeek.days.find((d) => d.state === "today")?.dateKey ??
    model.thisWeek.startDate;
  const referenceMonthKey = todayKey.slice(0, 7);

  const scheduledThroughDisplay = model.scheduledThrough
    ? `${formatShortMonthDay(locale, model.scheduledThrough)} ${formatWeekdayShort(locale, model.scheduledThrough)}`
    : null;

  return (
    <section aria-labelledby="plan-two-weeks-heading" className="flex flex-col">
      <SectionHeader
        title={<span id="plan-two-weeks-heading">{t("title")}</span>}
        subtitle={
          <Badge
            variant="outline"
            data-testid="plan-scheduled-through"
            className="tabular-nums text-muted-foreground"
          >
            {scheduledThroughDisplay
              ? t("scheduledThrough", { date: scheduledThroughDisplay })
              : t("notScheduledYet")}
          </Badge>
        }
        action={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenCoachForAdjust}
            >
              <MessageSquare className="size-3.5" aria-hidden="true" />
              <span>{t("askCoachAdjust")}</span>
            </Button>
            <Link
              href={buildCalendarDateHref(todayKey)}
              className={sectionActionClassName}
            >
              <CalendarDays className="size-3.5" aria-hidden="true" />
              <span>{t("editInCalendar")}</span>
            </Link>
          </div>
        }
      />

      <div className="flex flex-col gap-3">
        {model.pending.totalChanges > 0 ? (
          <div
            role="status"
            data-testid="plan-pending-banner"
            className="flex flex-col items-start justify-between gap-3 rounded-card bg-warning-soft px-4 py-3 text-warning tablet:flex-row tablet:items-center"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="size-2 shrink-0 rounded-badge bg-warning"
                aria-hidden="true"
              />
              <span className="text-body font-medium">
                {model.pending.conflictCount > 0
                  ? t("pendingBannerWithConflicts", {
                      count: model.pending.totalChanges,
                      conflicts: model.pending.conflictCount,
                    })
                  : t("pendingBanner", { count: model.pending.totalChanges })}
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onOpenCoachForPending}
              className="shrink-0"
            >
              {t("goConfirm")}
            </Button>
          </div>
        ) : null}

        {/* Desktop 2 x 7 grid */}
        <div className="hidden flex-col gap-4 pc:flex">
          <DesktopWeekRow
            label={t("thisWeek")}
            row={model.thisWeek}
            locale={locale}
            referenceMonthKey={referenceMonthKey}
            onOpenCoachForPending={onOpenCoachForPending}
            onAskCoachForDay={onAskCoachForDay}
            onAskCoachForGap={onOpenCoachForScheduleGap}
          />
          <DesktopWeekRow
            label={t("nextWeek")}
            row={model.nextWeek}
            locale={locale}
            referenceMonthKey={referenceMonthKey}
            onOpenCoachForPending={onOpenCoachForPending}
            onAskCoachForDay={onAskCoachForDay}
            onAskCoachForGap={onOpenCoachForScheduleGap}
          />
        </div>

        {/* Mobile / tablet week switcher + vertical list */}
        <div className="flex flex-col gap-3 pc:hidden">
          <div
            role="tablist"
            aria-label={t("weekSwitchAria")}
            className="grid grid-cols-2 gap-1 rounded-control bg-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileWeek === "this"}
              onClick={() => setMobileWeek("this")}
              className={cn(
                "rounded-control px-3 py-2 text-caption font-medium transition-colors",
                mobileWeek === "this"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("thisWeek")} ·{" "}
              {formatDateRangeShort(locale, model.thisWeek.dateKeys)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileWeek === "next"}
              onClick={() => setMobileWeek("next")}
              className={cn(
                "rounded-control px-3 py-2 text-caption font-medium transition-colors",
                mobileWeek === "next"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("nextWeek")} ·{" "}
              {formatDateRangeShort(locale, model.nextWeek.dateKeys)}
            </button>
          </div>

          <MobileWeekList
            row={mobileWeek === "this" ? model.thisWeek : model.nextWeek}
            locale={locale}
            referenceMonthKey={referenceMonthKey}
            onOpenCoachForPending={onOpenCoachForPending}
            onAskCoachForDay={onAskCoachForDay}
            onAskCoachForGap={onOpenCoachForScheduleGap}
          />
        </div>
      </div>
    </section>
  );
}
