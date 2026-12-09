"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Bike,
  Check,
  Dumbbell,
  Footprints,
  LoaderCircle,
  StretchHorizontal,
  Waves,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { fetchCoachSessionsPage } from "@/api/ai-coach";
import type { PlanSportType, PlanWorkout } from "@/api/plans";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  SectionHeader,
  sectionActionClassName,
} from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import {
  formatShortMonthDay,
  formatWeekdayShort,
  markerBadgeVariant,
} from "./plan-overview-cards";
import type {
  PastWeekSummary,
  TwoWeekDayModel,
} from "./plan-overview-model";
import type { PastWeekTrendPoint } from "./plan-past-weeks-chart";

const PlanPastWeeksChart = dynamic(
  () =>
    import("./plan-past-weeks-chart").then(
      (module) => module.PlanPastWeeksChart,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-44 w-full" aria-hidden="true" />,
  },
);

function ReadOnlySportIcon({ sportType }: { sportType: PlanSportType }) {
  const cls = "mt-1 size-3.5 shrink-0 text-muted-foreground";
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

function workoutLabel(workout: PlanWorkout): string {
  return (
    workout.name?.trim() || workout.notes?.trim() || workout.text?.trim() || ""
  );
}

function PastWeekReadOnlyDay({
  day,
  locale,
  onSelectWorkout,
}: {
  day: TwoWeekDayModel;
  locale: string;
  onSelectWorkout?: (workout: PlanWorkout, dateKey: string) => void;
}) {
  const t = useTranslations("V2PlanPage.overview");

  return (
    <div className="flex min-h-28 flex-col gap-2 rounded-control bg-card p-2 shadow-card">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 tabular-nums">
          <span className="text-caption font-semibold text-foreground">
            {formatShortMonthDay(locale, day.dateKey)}
          </span>
          <span className="text-caption text-muted-foreground">
            {formatWeekdayShort(locale, day.dateKey)}
          </span>
        </div>
        {day.marker ? (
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
        const meta = [duration !== "--" ? duration : null, loadText]
          .filter(Boolean)
          .join(" · ");

        const body = (
          <>
            <div className="flex items-start gap-1">
              <ReadOnlySportIcon sportType={item.workout.sportType} />
              <span className="line-clamp-2 text-caption font-medium text-foreground">
                {workoutLabel(item.workout)}
              </span>
            </div>
            {meta || item.linkedDone ? (
              <div className="flex items-center justify-between gap-1 text-caption tabular-nums text-muted-foreground">
                <span className="truncate">{meta}</span>
                {item.linkedDone ? (
                  <span
                    className="inline-flex shrink-0 items-center text-success"
                    aria-label={t("schedule.linkedDoneTitle")}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </div>
            ) : null}
          </>
        );

        if (onSelectWorkout) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectWorkout(item.workout, day.dateKey)}
              className="flex w-full flex-col gap-1 rounded-control bg-surface p-2 text-left transition-colors hover:bg-muted"
            >
              {body}
            </button>
          );
        }

        return (
          <div
            key={item.id}
            className="flex flex-col gap-1 rounded-control bg-surface p-2"
          >
            {body}
          </div>
        );
      })}
    </div>
  );
}

export function PlanReviewsSection() {
  const t = useTranslations("V2PlanPage.overview.reviews");
  const coachPanel = useCoachPanel();
  const [scope, setScope] = useState<"all" | "weekly" | "monthly">("all");

  const reviewsQuery = useQuery({
    queryKey: ["ai-coach", "plan-review-digests", scope],
    queryFn: () =>
      fetchCoachSessionsPage(
        0,
        20,
        "review",
        scope === "all" ? undefined : scope,
      ),
    staleTime: 30_000,
  });

  const reviews = reviewsQuery.data?.items ?? [];

  return (
    <section aria-labelledby="plan-reviews-heading" className="flex flex-col">
      <SectionHeader
        title={<span id="plan-reviews-heading">{t("title")}</span>}
        action={
          <div
            role="group"
            aria-label={t("filterAria")}
            className="inline-flex items-center gap-1 rounded-control bg-muted p-1 text-caption"
          >
            {(["all", "weekly", "monthly"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={scope === item}
                onClick={() => setScope(item)}
                className={cn(
                  "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                  scope === item
                    ? "bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item)}
              </button>
            ))}
          </div>
        }
      />

      <Card className="p-4">
        {reviewsQuery.isLoading ? (
          <div className="flex justify-center py-8 text-muted-foreground">
            <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
          </div>
        ) : reviews.length === 0 ? (
          <p className="py-6 text-center text-caption text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {reviews.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  coachPanel.setSid(item.id);
                  coachPanel.setOpen(true);
                }}
                className="flex w-full flex-col gap-1 rounded-control bg-surface p-3 text-left transition-colors hover:bg-muted"
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant="outline" className="text-muted-foreground">
                      {item.reviewScope === "monthly"
                        ? t("monthly")
                        : t("weekly")}
                    </Badge>
                    <span className="truncate text-body font-semibold text-foreground">
                      {item.title || t("defaultTitle")}
                    </span>
                  </div>
                  <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                    {item.updatedAt.slice(0, 10)}
                  </span>
                </div>
                {item.lastReplyPreview || item.lastMessagePreview ? (
                  <p className="line-clamp-2 text-caption text-muted-foreground">
                    {item.lastReplyPreview || item.lastMessagePreview}
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

export function PlanPastWeeksSection({
  weeks,
  hasEarlier,
  loadingEarlier,
  onLoadEarlier,
  onSelectWorkout,
}: {
  weeks: PastWeekSummary[];
  hasEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  onSelectWorkout?: (workout: PlanWorkout, dateKey: string) => void;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.pastWeeks");
  const [selectedWeekStart, setSelectedWeekStart] = useState<string | null>(
    null,
  );

  if (weeks.length === 0 && !hasEarlier) {
    return null;
  }

  // Chronological order left-to-right (oldest -> newest) for the trend chart.
  const chronologicalWeeks = [...weeks].reverse();
  const totalDone = chronologicalWeeks.reduce(
    (sum, w) => sum + w.completedCount,
    0,
  );
  const totalPlanned = chronologicalWeeks.reduce(
    (sum, w) => sum + w.plannedCount,
    0,
  );
  const avgPct =
    totalPlanned > 0 ? Math.round((totalDone / totalPlanned) * 100) : 0;

  const chartData: PastWeekTrendPoint[] = chronologicalWeeks.map((week) => ({
    weekStart: week.weekStart,
    label: formatShortMonthDay(locale, week.weekStart),
    rangeLabel: `${formatShortMonthDay(locale, week.weekStart)} – ${formatShortMonthDay(locale, week.weekEnd)}`,
    actual: week.actualLoad,
    planned: week.plannedLoad,
    completedCount: week.completedCount,
    plannedCount: week.plannedCount,
    completionRate: week.completionRate,
  }));

  const selectedWeek =
    chronologicalWeeks.find((week) => week.weekStart === selectedWeekStart) ??
    null;

  const toggleWeek = (weekStart: string) => {
    setSelectedWeekStart((prev) => (prev === weekStart ? null : weekStart));
  };

  return (
    <section aria-labelledby="plan-past-weeks-heading" className="flex flex-col">
      <SectionHeader
        title={<span id="plan-past-weeks-heading">{t("title")}</span>}
        action={
          <Badge variant="outline" className="text-muted-foreground">
            {t("linkedOnlyBadge")}
          </Badge>
        }
      />

      <Card className="flex flex-col gap-4 p-4">
        {chronologicalWeeks.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-2">
                  <span
                    className="block h-2 w-3 shrink-0 rounded-xs bg-load"
                    aria-hidden="true"
                  />
                  <span>{t("legendActual")}</span>
                </span>
                <span className="inline-flex items-center gap-2">
                  <span
                    className="block h-2 w-3 shrink-0 rounded-xs bg-brand/30"
                    aria-hidden="true"
                  />
                  <span>{t("legendPlanned")}</span>
                </span>
              </div>
              <span className="tabular-nums text-muted-foreground">
                {t("summary", {
                  weeks: chronologicalWeeks.length,
                  pct: avgPct,
                })}
              </span>
            </div>

            <PlanPastWeeksChart
              data={chartData}
              actualLabel={t("legendActual")}
              plannedLabel={t("legendPlanned")}
              sessionsLabel={t("sessionsLabel")}
              ariaLabel={t("chartAriaLabel")}
              selectedWeekStart={selectedWeekStart}
              onSelectWeek={toggleWeek}
            />

            <div className="grid grid-cols-4 gap-2 tablet:grid-cols-8">
              {chronologicalWeeks.map((week) => {
                const isSelected = week.weekStart === selectedWeekStart;
                return (
                  <button
                    key={week.weekStart}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleWeek(week.weekStart)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-control px-2 py-2 text-center tabular-nums transition-colors",
                      isSelected
                        ? "bg-brand-soft text-foreground shadow-card"
                        : "bg-surface text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <span className="text-caption font-medium text-foreground">
                      {formatShortMonthDay(locale, week.weekStart)}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {week.completedCount}/{week.plannedCount} ·{" "}
                      {week.completionRate}%
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}

        {selectedWeek ? (
          <div
            data-testid="past-week-expanded"
            className="flex flex-col gap-3 rounded-card bg-surface p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="text-body font-semibold text-foreground">
                  {formatShortMonthDay(locale, selectedWeek.weekStart)} –{" "}
                  {formatShortMonthDay(locale, selectedWeek.weekEnd)}
                </span>
                <span className="text-caption text-muted-foreground">
                  {t("weekSummaryLine", {
                    done: selectedWeek.completedCount,
                    total: selectedWeek.plannedCount,
                    pct: selectedWeek.completionRate,
                    actual: selectedWeek.actualLoad,
                    planned: selectedWeek.plannedLoad,
                  })}{" "}
                  TSS
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href={`/calendar?date=${selectedWeek.weekStart}`}
                  className={sectionActionClassName}
                >
                  <span>{t("viewInCalendar")}</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedWeekStart(null)}
                  className="h-7 gap-1 px-2 text-caption text-muted-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <span>{t("closeDetail")}</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 tablet:grid-cols-7">
              {selectedWeek.days.map((day) => (
                <PastWeekReadOnlyDay
                  key={day.dateKey}
                  day={day}
                  locale={locale}
                  onSelectWorkout={onSelectWorkout}
                />
              ))}
            </div>
          </div>
        ) : null}

        {hasEarlier ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={loadingEarlier}
              onClick={onLoadEarlier}
            >
              {loadingEarlier ? t("loadingEarlier") : t("loadEarlier")}
            </Button>
          </div>
        ) : null}
      </Card>
    </section>
  );
}
