"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  CalendarDays,
  Check,
  Dumbbell,
  Footprints,
  MessageSquare,
  StretchHorizontal,
  Waves,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { PlanSportType } from "@/api/plans";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  SectionHeader,
  sectionActionClassName,
} from "@/components/ui/section-header";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import {
  formatShortMonthDay,
  formatWeekdayShort,
  markerBadgeVariant,
} from "./plan-overview-cards";
import type {
  TwoWeekDayModel,
  TwoWeekPendingItem,
  TwoWeekPlanModel,
  TwoWeekRowModel,
} from "./plan-overview-model";

function SportIcon({ sportType }: { sportType: PlanSportType }) {
  const cls = "mt-1 size-4 shrink-0 text-muted-foreground";
  switch (sportType) {
    case "RUN":
      return <Footprints className={cls} aria-hidden="true" />;
    case "CYCLING":
      return <Bike className={cls} aria-hidden="true" />;
    case "SWIM":
      return <Waves className={cls} aria-hidden="true" />;
    case "STRENGTH":
      return <Dumbbell className={cls} aria-hidden="true" />;
    default:
      return <StretchHorizontal className={cls} aria-hidden="true" />;
  }
}

function workoutDisplayTitle(workout: {
  name?: string | null;
  notes?: string | null;
  text?: string | null;
}): string {
  const name = workout.name?.trim();
  if (name) return name;
  const notes = workout.notes?.trim();
  if (notes) return notes;
  return workout.text?.trim() || "";
}

function pendingBadgeKey(kind: TwoWeekPendingItem["kind"]) {
  switch (kind) {
    case "ADD":
      return "pendingAdd" as const;
    case "UPDATE":
      return "pendingUpdate" as const;
    case "DELETE":
      return "pendingDelete" as const;
    case "SKIP":
      return "pendingSkip" as const;
  }
}

function formatDateRangeShort(
  locale: string,
  dateKeys: readonly string[],
): string {
  if (dateKeys.length === 0) return "";
  const first = formatShortMonthDay(locale, dateKeys[0]);
  const last = formatShortMonthDay(locale, dateKeys[dateKeys.length - 1]);
  return dateKeys.length === 1 ? first : `${first} – ${last}`;
}

function DesktopDayCell({
  day,
  locale,
}: {
  day: TwoWeekDayModel;
  locale: string;
}) {
  const t = useTranslations("V2PlanPage.overview");
  const isToday = day.state === "today";
  const isPast = day.state === "past";

  return (
    <Link
      href={`/calendar?date=${day.dateKey}`}
      className={cn(
        "flex min-h-36 flex-col gap-2 rounded-card p-3 text-left transition-colors",
        isToday
          ? "bg-brand-soft shadow-card hover:bg-brand-soft/90"
          : isPast
            ? "bg-surface hover:bg-muted"
            : "bg-card shadow-card hover:bg-muted",
      )}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <span className="text-caption font-semibold tabular-nums text-foreground">
            {formatShortMonthDay(locale, day.dateKey)}
          </span>
          <span className="text-caption text-muted-foreground">
            {formatWeekdayShort(locale, day.dateKey)}
          </span>
        </div>
        {isToday ? (
          <Badge variant="brand" className="bg-brand text-brand-foreground">
            {t("schedule.todayBadge")}
          </Badge>
        ) : day.marker ? (
          <Badge variant={markerBadgeVariant(day.marker.type)}>
            {t(`markers.${day.marker.type}`)}
          </Badge>
        ) : null}
      </div>

      {day.workouts.map((item) => {
        const duration = formatWorkoutDuration(
          item.workout.summary?.durationSeconds,
        );
        const loadText =
          item.actualLoad > 0 && item.plannedLoad > 0
            ? `${item.actualLoad}/${item.plannedLoad}`
            : item.actualLoad > 0
              ? String(item.actualLoad)
              : item.plannedLoad > 0
                ? String(item.plannedLoad)
                : null;
        const metaParts = [duration !== "--" ? duration : null, loadText].filter(
          Boolean,
        );
        const dimmed = item.replacedByPending || item.removedByPending;

        return (
          <div
            key={item.id}
            className={cn(
              "flex flex-col gap-1 rounded-control p-2",
              isToday || isPast ? "bg-card" : "bg-surface",
              dimmed && "opacity-45 line-through",
            )}
          >
            <div className="flex items-start gap-2">
              <SportIcon sportType={item.workout.sportType} />
              <span className="line-clamp-2 text-caption font-semibold text-foreground">
                {workoutDisplayTitle(item.workout)}
              </span>
            </div>
            {metaParts.length > 0 || item.linkedDone ? (
              <div className="flex items-center justify-between gap-1 text-caption tabular-nums text-muted-foreground">
                <span>{metaParts.join(" · ")}</span>
                {item.linkedDone ? (
                  <span
                    className="inline-flex items-center text-success"
                    aria-label={t("schedule.linkedDoneTitle")}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}

      {day.pendingItems.map((pending) => {
        const duration = formatWorkoutDuration(pending.durationSeconds);
        const meta = [
          duration !== "--" ? duration : null,
          pending.plannedLoad !== null
            ? t("schedule.loadShort", { value: pending.plannedLoad })
            : null,
        ]
          .filter(Boolean)
          .join(" · ");

        return (
          <div
            key={pending.id}
            className="flex flex-col gap-1 rounded-control bg-warning-soft p-2"
          >
            <span className="text-caption font-semibold text-warning">
              {t(`schedule.${pendingBadgeKey(pending.kind)}`)}
            </span>
            <div className="flex items-start gap-2">
              <SportIcon sportType={pending.sportType} />
              <span className="line-clamp-2 text-caption font-semibold text-foreground">
                {pending.name}
              </span>
            </div>
            {meta ? (
              <span className="text-caption tabular-nums text-muted-foreground">
                {meta}
              </span>
            ) : null}
            {pending.conflictKind ? (
              <span className="inline-flex items-center gap-1 text-caption text-warning">
                <AlertTriangle
                  className="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {t("schedule.pendingConflict", {
                    kind: t(`schedule.conflictKind.${pending.conflictKind}`),
                  })}
                </span>
              </span>
            ) : null}
          </div>
        );
      })}

      {day.workouts.length === 0 && day.pendingItems.length === 0 ? (
        <div className="my-auto text-caption text-muted-foreground">
          {day.marker
            ? t(`markers.${day.marker.type}`)
            : t("schedule.noWorkout")}
        </div>
      ) : null}
    </Link>
  );
}

function MobileDayRow({
  day,
  locale,
}: {
  day: TwoWeekDayModel;
  locale: string;
}) {
  const t = useTranslations("V2PlanPage.overview");
  const isToday = day.state === "today";
  const isPast = day.state === "past";

  return (
    <Link
      href={`/calendar?date=${day.dateKey}`}
      className={cn(
        "flex w-full items-start gap-3 rounded-card p-3 text-left transition-colors",
        isToday
          ? "bg-brand-soft shadow-card"
          : isPast
            ? "bg-surface"
            : "bg-card shadow-card",
      )}
    >
      <div className="flex w-12 shrink-0 flex-col gap-1">
        <span className="text-body font-semibold tabular-nums text-foreground">
          {formatShortMonthDay(locale, day.dateKey)}
        </span>
        <span className="text-caption text-muted-foreground">
          {isToday
            ? t("schedule.todayBadge")
            : formatWeekdayShort(locale, day.dateKey)}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {day.marker ? (
          <div>
            <Badge variant={markerBadgeVariant(day.marker.type)}>
              {t(`markers.${day.marker.type}`)}
            </Badge>
          </div>
        ) : null}

        {day.workouts.map((item) => {
          const duration = formatWorkoutDuration(
            item.workout.summary?.durationSeconds,
          );
          const loadText =
            item.actualLoad > 0 && item.plannedLoad > 0
              ? `${item.actualLoad}/${item.plannedLoad}`
              : item.actualLoad > 0
                ? String(item.actualLoad)
                : item.plannedLoad > 0
                  ? String(item.plannedLoad)
                  : null;
          const meta = [duration !== "--" ? duration : null, loadText]
            .filter(Boolean)
            .join(" · ");
          const dimmed = item.replacedByPending || item.removedByPending;

          return (
            <div
              key={item.id}
              className={cn(
                "flex items-center justify-between gap-2",
                dimmed && "opacity-45 line-through",
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <SportIcon sportType={item.workout.sportType} />
                <span className="truncate text-body font-medium text-foreground">
                  {workoutDisplayTitle(item.workout)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-caption tabular-nums text-muted-foreground">
                {meta ? <span>{meta}</span> : null}
                {item.linkedDone ? (
                  <span
                    className="inline-flex items-center text-success"
                    aria-label={t("schedule.linkedDoneTitle")}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}

        {day.pendingItems.map((pending) => {
          const duration = formatWorkoutDuration(pending.durationSeconds);
          const meta = [
            duration !== "--" ? duration : null,
            pending.plannedLoad !== null
              ? t("schedule.loadShort", { value: pending.plannedLoad })
              : null,
          ]
            .filter(Boolean)
            .join(" · ");

          return (
            <div
              key={pending.id}
              className="flex flex-col gap-1 rounded-control bg-warning-soft p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption font-semibold text-warning">
                  {t(`schedule.${pendingBadgeKey(pending.kind)}`)}
                </span>
                {meta ? (
                  <span className="text-caption tabular-nums text-muted-foreground">
                    {meta}
                  </span>
                ) : null}
              </div>
              <div className="text-body font-semibold text-foreground">
                {pending.name}
              </div>
              {pending.conflictKind ? (
                <div className="text-caption text-warning">
                  {t("schedule.pendingConflict", {
                    kind: t(`schedule.conflictKind.${pending.conflictKind}`),
                  })}
                </div>
              ) : null}
            </div>
          );
        })}

        {day.workouts.length === 0 && day.pendingItems.length === 0 ? (
          <span className="text-caption text-muted-foreground">
            {day.marker
              ? t(`markers.${day.marker.type}`)
              : t("schedule.noWorkout")}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

export function PlanTwoWeeksSection({
  model,
  onOpenCoachForPending,
  onOpenCoachForAdjust,
  onOpenCoachForScheduleGap,
}: {
  model: TwoWeekPlanModel;
  onOpenCoachForPending: () => void;
  onOpenCoachForAdjust: () => void;
  onOpenCoachForScheduleGap: (gapDateKeys: string[]) => void;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.schedule");
  const [mobileWeek, setMobileWeek] = useState<"this" | "next">("this");

  const scheduledThroughDisplay = model.scheduledThrough
    ? `${formatShortMonthDay(locale, model.scheduledThrough)} (${formatWeekdayShort(locale, model.scheduledThrough)})`
    : null;

  const thisWeekRange = formatDateRangeShort(locale, model.thisWeek.dateKeys);
  const nextWeekRange = formatDateRangeShort(locale, model.nextWeek.dateKeys);

  const renderDesktopRow = (
    row: TwoWeekRowModel,
    label: string,
    rangeText: string,
    showHint: boolean,
  ) => (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-caption font-semibold text-foreground">
          {label}
        </span>
        <span className="text-caption tabular-nums text-muted-foreground">
          {showHint ? `${rangeText} · ${t("clickDayHint")}` : rangeText}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-2">
        {row.segments.map((segment) => {
          if (segment.kind === "day") {
            return (
              <DesktopDayCell
                key={segment.day.dateKey}
                day={segment.day}
                locale={locale}
              />
            );
          }

          return (
            <div
              key={`gap-${segment.dateKeys[0]}`}
              style={{
                gridColumn: `span ${segment.span} / span ${segment.span}`,
              }}
              className="flex min-h-36 flex-col justify-between gap-3 rounded-card bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-3 text-caption tabular-nums text-muted-foreground">
                {segment.dateKeys.map((dk) => (
                  <span key={dk}>
                    {formatShortMonthDay(locale, dk)}{" "}
                    {formatWeekdayShort(locale, dk)}
                  </span>
                ))}
              </div>
              <div className="flex flex-col items-start gap-2">
                <div className="text-body font-semibold text-foreground">
                  {t("unscheduledTitle")}
                </div>
                <p className="text-caption text-muted-foreground">
                  {scheduledThroughDisplay
                    ? t("unscheduledDescription", {
                        date: scheduledThroughDisplay,
                        days: segment.dateKeys.length,
                      })
                    : t("unscheduledNoHorizonDescription")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpenCoachForScheduleGap(segment.dateKeys)}
                >
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  <span>{t("askCoachSchedule")}</span>
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const activeMobileRow =
    mobileWeek === "this" ? model.thisWeek : model.nextWeek;

  return (
    <section aria-labelledby="plan-schedule-heading" className="flex flex-col">
      <SectionHeader
        title={<span id="plan-schedule-heading">{t("title")}</span>}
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
            <Link href="/calendar" className={sectionActionClassName}>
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
              className="shrink-0 bg-card text-foreground shadow-card hover:bg-surface"
              onClick={onOpenCoachForPending}
            >
              <span>{t("goConfirm")}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}

        {/* Desktop 2x7 grid */}
        <div className="hidden flex-col gap-4 pc:flex">
          {renderDesktopRow(model.thisWeek, t("thisWeek"), thisWeekRange, true)}
          {renderDesktopRow(
            model.nextWeek,
            t("nextWeek"),
            nextWeekRange,
            false,
          )}
        </div>

        {/* Mobile week switcher + vertical day list */}
        <div className="flex flex-col gap-3 pc:hidden">
          <div
            role="tablist"
            aria-label={t("mobileWeekTabsAria")}
            className="inline-flex w-fit items-center gap-1 rounded-control bg-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileWeek === "this"}
              onClick={() => setMobileWeek("this")}
              className={cn(
                "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                mobileWeek === "this"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("thisWeek")} · {thisWeekRange}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileWeek === "next"}
              onClick={() => setMobileWeek("next")}
              className={cn(
                "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                mobileWeek === "next"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("nextWeek")} · {nextWeekRange}
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {activeMobileRow.days
              .filter((day) => !day.unscheduled)
              .map((day) => (
                <MobileDayRow key={day.dateKey} day={day} locale={locale} />
              ))}

            {activeMobileRow.unscheduledDateKeys.length > 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-card bg-card p-4 shadow-card">
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-body font-semibold text-foreground">
                    {t("unscheduledMobileHeading", {
                      range: formatDateRangeShort(
                        locale,
                        activeMobileRow.unscheduledDateKeys,
                      ),
                    })}
                  </span>
                  <span className="text-caption text-muted-foreground">
                    {t("unscheduledDaysCount", {
                      days: activeMobileRow.unscheduledDateKeys.length,
                    })}
                  </span>
                </div>
                <p className="text-caption text-muted-foreground">
                  {scheduledThroughDisplay
                    ? t("unscheduledDescription", {
                        date: scheduledThroughDisplay,
                        days: activeMobileRow.unscheduledDateKeys.length,
                      })
                    : t("unscheduledNoHorizonDescription")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    onOpenCoachForScheduleGap(
                      activeMobileRow.unscheduledDateKeys,
                    )
                  }
                >
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  <span>{t("askCoachSchedule")}</span>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
