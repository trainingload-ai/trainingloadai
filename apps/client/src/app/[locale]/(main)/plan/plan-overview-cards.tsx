"use client";

import dynamic from "next/dynamic";
import { ArrowRight, MessageSquare } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type {
  CalendarDayMarker,
  CalendarDayMarkerType,
} from "@/api/calendar-markers";
import type { CompetitionEvent } from "@/api/competition-events";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import { Badge, type badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  SectionHeader,
  sectionActionClassName,
} from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Link } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import type { LinkedWorkoutWindowMetrics } from "@/lib/linked-workout-metrics";
import type { VariantProps } from "class-variance-authority";
import type { PrimaryUpcomingCompetition } from "./plan-overview-model";

const LoadComparisonChart = dynamic(
  () =>
    import("@/components/charts/load-comparison-chart").then(
      (module) => module.LoadComparisonChart,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-36 w-full" aria-hidden="true" />,
  },
);

function civilDateToMidday(dateKey: string): Date {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

export function formatShortMonthDay(locale: string, dateKey: string): string {
  const d = civilDateToMidday(dateKey);
  if (locale.startsWith("zh")) {
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
  }).format(d);
}

export function formatWeekdayShort(locale: string, dateKey: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
    civilDateToMidday(dateKey),
  );
}

export function formatTargetTimeSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function markerBadgeVariant(
  type: CalendarDayMarkerType,
): NonNullable<VariantProps<typeof badgeVariants>["variant"]> {
  switch (type) {
    case "SICK":
    case "INJURED":
      return "destructive";
    case "VACATION":
      return "info";
    case "AVAILABILITY":
      return "warning";
    default:
      return "outline";
  }
}

function formatCompetitionSubtitle(
  event: CompetitionEvent,
  sportLabel: string,
  targetTimeLabel: (time: string) => string,
): string {
  const parts: string[] = [event.startDate.slice(0, 10)];
  if (event.distanceMeters && event.distanceMeters > 0) {
    const km = event.distanceMeters / 1000;
    const distText =
      km >= 10
        ? `${km.toFixed(1).replace(/\.0$/, "")} km`
        : `${km.toFixed(1)} km`;
    parts.push(`${sportLabel} ${distText}`.trim());
  } else if (sportLabel) {
    parts.push(sportLabel);
  }
  if (event.targetTimeSeconds && event.targetTimeSeconds > 0) {
    parts.push(
      targetTimeLabel(formatTargetTimeSeconds(event.targetTimeSeconds)),
    );
  }
  return parts.join(" · ");
}

export function PlanWhyTrainCard({
  primaryCompetition,
  impactSummary,
  memoryItems,
  markers,
  todayKey,
  onTellCoachGoals,
}: {
  primaryCompetition: PrimaryUpcomingCompetition | null;
  impactSummary: string | null;
  memoryItems: string[];
  markers: CalendarDayMarker[];
  todayKey: string;
  onTellCoachGoals: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview");
  const tSports = useTranslations("SportCatalog");
  const { data: sportCatalog = [] } = useSportCatalog();

  const competitionSubtitle = primaryCompetition
    ? formatCompetitionSubtitle(
        primaryCompetition.event,
        getSportDisplayName(
          sportCatalog,
          {
            sportType: primaryCompetition.event.sportType,
            sportDefinitionCode: primaryCompetition.event.sportDefinitionCode,
          },
          tSports,
        ),
        (time) => t("why.targetTime", { time }),
      )
    : null;

  return (
    <section aria-labelledby="plan-why-heading" className="flex min-w-0 flex-col">
      <SectionHeader
        title={<span id="plan-why-heading">{t("why.title")}</span>}
        action={
          <Link href="/competitions" className={sectionActionClassName}>
            <span>{t("why.manageCompetitions")}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        }
      />

      <div className="flex flex-col gap-3">
        <Card className="p-4">
          {primaryCompetition ? (
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-subheading font-semibold text-foreground">
                    {primaryCompetition.event.title}
                  </span>
                  <Badge variant="brand">
                    {t(`why.importance.${primaryCompetition.event.importance}`)}
                  </Badge>
                </div>
                {competitionSubtitle ? (
                  <div className="text-caption tabular-nums text-muted-foreground">
                    {competitionSubtitle}
                  </div>
                ) : null}
                {impactSummary ? (
                  <p className="mt-1 text-caption text-muted-foreground">
                    {impactSummary}
                  </p>
                ) : null}
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="text-metric text-foreground">
                  {primaryCompetition.countdownDays}
                </div>
                <div className="text-caption text-muted-foreground">
                  {primaryCompetition.countdownDays === 0
                    ? t("why.raceToday")
                    : t("why.countdownSuffix")}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-caption text-muted-foreground">
                {t("why.noCompetition")}
              </span>
              <Link
                href="/competitions"
                className="inline-flex items-center gap-1 rounded-control bg-secondary px-3 py-1 text-caption font-medium text-secondary-foreground transition-colors hover:bg-muted"
              >
                <span>{t("why.addCompetition")}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 items-start gap-3 tablet:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption font-medium text-muted-foreground">
                {t("why.memoryTitle")}
              </span>
              <Link
                href="/account/athlete-memory"
                className="rounded-control px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {t("why.memoryEdit")}
              </Link>
            </div>
            {memoryItems.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {memoryItems.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-caption text-foreground"
                  >
                    <span
                      className="mt-2 size-1 shrink-0 rounded-badge bg-muted-foreground"
                      aria-hidden="true"
                    />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={0}
                          className="min-w-0 flex-1 line-clamp-2 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {item}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        {item}
                      </TooltipContent>
                    </Tooltip>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-start gap-2">
                <p className="text-caption text-muted-foreground">
                  {t("why.memoryEmptyTitle")}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={onTellCoachGoals}
                  >
                    <MessageSquare className="size-3.5" aria-hidden="true" />
                    <span>{t("why.memoryTellCoachCta")}</span>
                  </Button>
                  <Button asChild size="sm" variant="ghost">
                    <Link href="/account/athlete-memory">
                      <span>{t("why.memoryFillInCta")}</span>
                    </Link>
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption font-medium text-muted-foreground">
                {t("why.markersTitle")}
              </span>
              <Link
                href={buildCalendarDateHref(markers[0]?.date ?? todayKey)}
                className="rounded-control px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {t("why.markersOpenCalendar")}
              </Link>
            </div>
            {markers.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {markers.slice(0, 3).map((marker) => {
                  const dateText = `${formatShortMonthDay(locale, marker.date)} ${formatWeekdayShort(locale, marker.date)}`;
                  return (
                    <li
                      key={marker.id}
                      className="flex items-center justify-between gap-2 rounded-control bg-surface p-2 text-caption"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="font-semibold tabular-nums text-foreground">
                          {dateText}
                        </span>
                        {marker.note ? (
                          <span className="truncate text-muted-foreground">
                            {marker.note}
                          </span>
                        ) : null}
                      </div>
                      <Badge variant={markerBadgeVariant(marker.type)}>
                        {t(`markers.${marker.type}`)}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-caption text-muted-foreground">
                {t("why.markersEmpty")}
              </p>
            )}
          </Card>
        </div>
      </div>
    </section>
  );
}

function paceDeltaToneClass(paceDeltaPct: number | null): string {
  if (paceDeltaPct === null) return "text-muted-foreground";
  if (paceDeltaPct > 30) return "text-destructive";
  if (paceDeltaPct > 15 || paceDeltaPct <= -15) return "text-warning";
  if (paceDeltaPct < 0) return "text-muted-foreground";
  return "text-brand-text";
}

export function PlanWeekExecutionCard({
  metrics,
}: {
  metrics: LinkedWorkoutWindowMetrics;
  todayKey: string;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.execution");

  const pct = metrics.completionRate ?? 0;
  const actualRounded = Math.round(metrics.actualLoad);
  const plannedRounded = Math.round(metrics.plannedLoad);
  const paceSign =
    metrics.paceDeltaPct !== null && metrics.paceDeltaPct >= 0 ? "+" : "";

  const weekRangeLabel =
    metrics.startDate && metrics.endDate
      ? `${formatShortMonthDay(locale, metrics.startDate)} – ${formatShortMonthDay(locale, metrics.endDate)}`
      : "";

  const chartPoints = metrics.days.map((day) => ({
    key: `${formatWeekdayShort(locale, day.dateKey)} ${formatShortMonthDay(locale, day.dateKey)}`,
    label: formatWeekdayShort(locale, day.dateKey).replace(/^周/, ""),
    actual: Math.round(day.actualLoad),
    planned: Math.round(day.plannedLoad),
  }));
  const hasLoadData = chartPoints.some(
    (point) => point.actual > 0 || point.planned > 0,
  );

  return (
    <section
      aria-labelledby="plan-exec-heading"
      className="flex min-w-0 flex-col"
    >
      <SectionHeader
        title={<span id="plan-exec-heading">{t("title")}</span>}
        action={
          <Badge variant="outline" className="text-muted-foreground">
            {t("linkedOnlyBadge")}
          </Badge>
        }
      />

      <div className="flex flex-col gap-3">
        {/* Two KPI cards aligned with Home's weekly load / session count card rhythm */}
        <div className="grid grid-cols-2 items-stretch gap-3 tabular-nums">
          <Card className="flex h-full min-w-0 flex-col p-4">
            <div className="truncate text-caption font-medium text-muted-foreground">
              {t("completedSessionsLabel")}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span
                  data-testid="plan-week-completion"
                  className="text-display font-semibold leading-none text-foreground"
                >
                  {metrics.completedCount}/{metrics.plannedCount}
                </span>
              </div>
              <span className="shrink-0 text-caption font-semibold text-success">
                {pct}%
              </span>
            </div>
            <div className="mt-auto flex items-end pt-3">
              <div
                className="h-2 w-full overflow-hidden rounded-badge bg-track"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-badge bg-brand transition-[width] duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                />
              </div>
            </div>
          </Card>

          <Card className="flex h-full min-w-0 flex-col p-4">
            <div className="truncate text-caption font-medium text-muted-foreground">
              {t("loadRatioLabel")}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span
                data-testid="plan-week-actual-load"
                className="shrink-0 text-display font-semibold leading-none text-load"
              >
                {actualRounded}
              </span>
              <span className="min-w-0 truncate text-right text-caption text-muted-foreground">
                / {plannedRounded} TSS
              </span>
            </div>
            <div
              data-testid="plan-week-pace-delta"
              className={`mt-auto pt-3 text-caption ${paceDeltaToneClass(metrics.paceDeltaPct)}`}
            >
              {metrics.paceDeltaPct !== null && metrics.paceReference ? (
                metrics.paceReference === "today" ? (
                  t("paceToday", {
                    delta: `${paceSign}${metrics.paceDeltaPct}%`,
                    planned: Math.round(metrics.plannedLoadSoFar),
                  })
                ) : (
                  t("paceYesterday", {
                    delta: `${paceSign}${metrics.paceDeltaPct}%`,
                    planned: Math.round(metrics.plannedLoadSoFar),
                  })
                )
              ) : (
                <span className="text-muted-foreground">{t("noPlannedYet")}</span>
              )}
            </div>
          </Card>
        </div>

        {/* Shared LoadComparisonChart container aligned with Home */}
        <Card className="flex flex-1 flex-col p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-2">
                <span
                  className="block h-1 w-3 shrink-0 rounded-badge bg-load"
                  aria-hidden="true"
                />
                <span>{t("legendActual")}</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <svg
                  aria-hidden="true"
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  className="shrink-0 text-load"
                >
                  <rect
                    x="0.5"
                    y="0.5"
                    width="11"
                    height="11"
                    fill="currentColor"
                    fillOpacity="0.1"
                    stroke="currentColor"
                    strokeOpacity="0.24"
                  />
                  <path
                    d="M1 5L5 1 M1 11L11 1 M7 11L11 7"
                    stroke="currentColor"
                    strokeOpacity="0.42"
                    strokeWidth="1.5"
                  />
                </svg>
                <span>{t("legendPlanned")}</span>
              </span>
            </div>
            <span className="tabular-nums text-muted-foreground">
              {weekRangeLabel}
            </span>
          </div>

          {hasLoadData ? (
            <LoadComparisonChart
              data={chartPoints}
              actualLabel={t("legendActual")}
              plannedLabel={t("legendPlanned")}
              ariaLabel={t("chartAriaLabel")}
              className="h-36"
              xAxisHeight={24}
            />
          ) : (
            <div className="grid h-36 place-items-center text-caption text-muted-foreground">
              {t("noPlannedYet")}
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}
