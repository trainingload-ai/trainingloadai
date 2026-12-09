"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type {
  CalendarDayMarker,
  CalendarDayMarkerType,
} from "@/api/calendar-markers";
import type { CompetitionEvent } from "@/api/competition-events";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import { Link } from "@/i18n/navigation";
import type { LinkedWorkoutWindowMetrics } from "@/lib/linked-workout-metrics";
import { cn } from "@/lib/utils";
import type { PrimaryUpcomingCompetition } from "./plan-overview-model";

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

export function markerToneClassName(type: CalendarDayMarkerType): string {
  switch (type) {
    case "SICK":
    case "INJURED":
      return "bg-destructive-soft text-destructive";
    case "VACATION":
      return "bg-info-soft text-info";
    case "AVAILABILITY":
      return "bg-warning-soft text-warning";
    default:
      return "bg-muted text-muted-foreground";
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
    const distText = km >= 10 ? `${km.toFixed(1).replace(/\.0$/, "")} km` : `${km.toFixed(1)} km`;
    parts.push(`${sportLabel} ${distText}`.trim());
  } else if (sportLabel) {
    parts.push(sportLabel);
  }
  if (event.targetTimeSeconds && event.targetTimeSeconds > 0) {
    parts.push(targetTimeLabel(formatTargetTimeSeconds(event.targetTimeSeconds)));
  }
  return parts.join(" · ");
}

export function PlanWhyTrainCard({
  primaryCompetition,
  impactSummary,
  memoryItems,
  markers,
}: {
  primaryCompetition: PrimaryUpcomingCompetition | null;
  impactSummary: string | null;
  memoryItems: string[];
  markers: CalendarDayMarker[];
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
    <section
      aria-labelledby="plan-why-heading"
      className="flex flex-col rounded-card bg-card p-4 shadow-card"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2
          id="plan-why-heading"
          className="text-body font-semibold text-foreground"
        >
          {t("why.title")}
        </h2>
        <Link
          href="/competitions"
          className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
        >
          <span>{t("why.manageCompetitions")}</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {primaryCompetition ? (
        <div className="flex items-start justify-between gap-4 rounded-control bg-surface px-4 py-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-subheading font-semibold text-foreground">
                {primaryCompetition.event.title}
              </span>
              <span className="inline-flex items-center rounded-badge bg-brand-soft px-2 py-1 text-caption font-medium text-brand-text">
                {t(`why.importance.${primaryCompetition.event.importance}`)}
              </span>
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
        <div className="flex items-center justify-between gap-3 rounded-control bg-surface px-4 py-3">
          <span className="text-caption text-muted-foreground">
            {t("why.noCompetition")}
          </span>
          <Link
            href="/competitions"
            className="inline-flex items-center gap-1 rounded-control bg-card px-3 py-1 text-caption font-medium text-foreground shadow-card transition-colors hover:bg-muted"
          >
            <span>{t("why.addCompetition")}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3 tablet:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2 rounded-control bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-semibold text-muted-foreground">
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
                  <span className="min-w-0 flex-1">{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <p className="text-caption text-muted-foreground">
                {t("why.memoryEmptyHint")}
              </p>
              <Link
                href="/account/athlete-memory"
                className="inline-flex items-center gap-1 rounded-control bg-card px-3 py-1 text-caption font-medium text-foreground shadow-card transition-colors hover:bg-muted"
              >
                <span>{t("why.memoryEmptyCta")}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-control bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-semibold text-muted-foreground">
              {t("why.markersTitle")}
            </span>
            <Link
              href="/calendar"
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
                    className="flex items-center justify-between gap-2 rounded-control bg-card p-2 text-caption"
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
                    <span
                      className={cn(
                        "shrink-0 rounded-badge px-2 py-1 text-caption font-medium",
                        markerToneClassName(marker.type),
                      )}
                    >
                      {t(`markers.${marker.type}`)}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-caption text-muted-foreground">
              {t("why.markersEmpty")}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export function PlanWeekExecutionCard({
  metrics,
  todayKey,
}: {
  metrics: LinkedWorkoutWindowMetrics;
  todayKey: string;
}) {
  const locale = useLocale();
  const t = useTranslations("V2PlanPage.overview.execution");
  const [hoveredDateKey, setHoveredDateKey] = useState<string | null>(null);

  const pct = metrics.completionRate ?? 0;
  const actualRounded = Math.round(metrics.actualLoad);
  const plannedRounded = Math.round(metrics.plannedLoad);
  const paceSign =
    metrics.paceDeltaPct !== null && metrics.paceDeltaPct >= 0 ? "+" : "";

  const weekRangeLabel =
    metrics.startDate && metrics.endDate
      ? `${formatShortMonthDay(locale, metrics.startDate)} – ${formatShortMonthDay(locale, metrics.endDate)}`
      : "";

  const maxLoad = Math.max(
    100,
    ...metrics.days.map((day) => Math.max(day.plannedLoad, day.actualLoad)),
  );
  const chartW = 360;
  const chartH = 104;
  const padTop = 8;
  const padBottom = 22;
  const padX = 8;
  const plotH = chartH - padTop - padBottom;
  const colW = (chartW - padX * 2) / Math.max(1, metrics.days.length);

  const hoveredDay = hoveredDateKey
    ? metrics.days.find((day) => day.dateKey === hoveredDateKey) ?? null
    : null;

  return (
    <section
      aria-labelledby="plan-exec-heading"
      className="flex flex-col rounded-card bg-card p-4 shadow-card"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2
          id="plan-exec-heading"
          className="text-body font-semibold text-foreground"
        >
          {t("title")}
        </h2>
        <span className="inline-flex items-center rounded-badge bg-muted px-2 py-1 text-caption font-medium text-muted-foreground">
          {t("linkedOnlyBadge")}
        </span>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 tabular-nums">
        <div className="rounded-control bg-surface p-3">
          <div className="text-caption text-muted-foreground">
            {t("completedSessionsLabel")}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="plan-week-completion"
              className="text-display text-foreground"
            >
              {metrics.completedCount}/{metrics.plannedCount}
            </span>
            <span className="text-caption text-muted-foreground">{pct}%</span>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-badge bg-track"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-badge bg-brand transition-[width] duration-200"
              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
            />
          </div>
        </div>

        <div className="rounded-control bg-surface p-3">
          <div className="text-caption text-muted-foreground">
            {t("loadRatioLabel")}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="plan-week-actual-load"
              className="text-display text-foreground"
            >
              {actualRounded}
            </span>
            <span className="text-caption text-muted-foreground">
              / {plannedRounded}
            </span>
          </div>
          <div className="mt-2 text-caption text-brand-text">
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
        </div>
      </div>

      <div className="relative rounded-control bg-surface px-3 pb-2 pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-caption text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <span
                className="size-2 rounded-xs bg-track"
                aria-hidden="true"
              />
              <span>{t("legendPlanned")}</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                className="size-2 rounded-xs bg-load"
                aria-hidden="true"
              />
              <span>{t("legendActual")}</span>
            </span>
          </div>
          <span className="text-caption tabular-nums text-muted-foreground">
            {weekRangeLabel}
          </span>
        </div>

        {hoveredDay ? (
          <div
            role="status"
            className="pointer-events-none absolute right-3 top-2 rounded-control bg-popover px-2 py-1 text-caption tabular-nums text-popover-foreground shadow-card"
          >
            {t("tooltipFormat", {
              day: `${formatWeekdayShort(locale, hoveredDay.dateKey)} ${formatShortMonthDay(locale, hoveredDay.dateKey)}`,
              actual: Math.round(hoveredDay.actualLoad),
              planned: Math.round(hoveredDay.plannedLoad),
            })}
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="h-28 w-full"
          role="img"
          aria-label={t("chartAriaLabel")}
          onMouseLeave={() => setHoveredDateKey(null)}
        >
          {[0.5, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padX}
                y1={y}
                x2={chartW - padX}
                y2={y}
                stroke="var(--chart-grid)"
                strokeDasharray="2 3"
              />
            );
          })}
          {metrics.days.map((day, index) => {
            const cx = padX + index * colW + colW / 2;
            const barW = 12;
            const pH =
              day.plannedLoad > 0
                ? Math.max(3, (day.plannedLoad / maxLoad) * plotH)
                : 0;
            const aH =
              day.actualLoad > 0
                ? Math.max(3, (day.actualLoad / maxLoad) * plotH)
                : 0;
            const pY = padTop + plotH - pH;
            const aY = padTop + plotH - aH;
            const isToday = day.dateKey === todayKey;
            const weekdayText = formatWeekdayShort(locale, day.dateKey).replace(
              /^周/,
              "",
            );

            return (
              <g
                key={day.dateKey}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredDateKey(day.dateKey)}
              >
                <rect
                  x={cx - colW / 2 + 2}
                  y={padTop}
                  width={colW - 4}
                  height={plotH + padBottom}
                  fill="transparent"
                />
                {pH > 0 ? (
                  <rect
                    x={cx - barW - 1}
                    y={pY}
                    width={barW}
                    height={pH}
                    rx={3}
                    fill="var(--track)"
                  />
                ) : null}
                {aH > 0 ? (
                  <rect
                    x={cx + 1}
                    y={aY}
                    width={barW}
                    height={aH}
                    rx={3}
                    fill="var(--load)"
                  />
                ) : null}
                <text
                  x={cx}
                  y={chartH - 4}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight={isToday ? "600" : "400"}
                  fill={isToday ? "var(--foreground)" : "var(--muted-foreground)"}
                >
                  {weekdayText}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
