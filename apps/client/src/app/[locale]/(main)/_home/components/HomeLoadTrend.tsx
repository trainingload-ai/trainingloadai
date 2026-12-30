"use client";

import { ChartRetry } from "@/components/charts/ChartRetry";
import { useState } from "react";
import dayjs from "dayjs";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  hasLoadBars,
  loadSeries,
  loadWindow,
  type LoadRange,
} from "@shared/home-trend";
import { usePMCData } from "@/api/usePMC";
import { getActivePlanRange } from "@/api/plans";
import { queryKeys } from "@/lib/query-keys";
import { useLinkedWorkoutMetrics } from "@/hooks/use-linked-workout-metrics";
import { useChartPalette } from "@/hooks/useChartPalette";
import { ChartSkeleton } from "@/components/charts/ChartSkeleton";
import { resolveCssProgressColor } from "@/components/charts/MetricProgressBar";
import {
  HomeComparisonFrame,
  HomeComparisonPlot,
  HomeMetricValue,
} from "./HomeComparisonPlot";
import {
  PeriodNavigation,
  PeriodTabs,
  trendReadState,
} from "./HomePeriodTrend";

export type LoadDetail = "comparison" | "load" | "sessions";

type Day = { date: string; actual: number; planned: number; completed: number };

export function HomeLoadTrend({
  today,
  metric,
  week,
  loading,
  unavailable,
}: {
  today: string;
  metric: LoadDetail;
  week: Day[];
  loading?: boolean;
  unavailable?: boolean;
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const load = useTranslations("V2HomePage.load");
  const units = useTranslations("V2HomePage.workbenchUnits");
  const locale = useLocale();
  const { getMetricColor, progressColors } = useChartPalette();
  const [range, setRange] = useState<LoadRange>("week");
  const [anchor, setAnchor] = useState(today);
  const period = loadWindow(range, anchor, today);
  const { start, end, through } = period;
  const initial = range === "week" && end >= today && !unavailable;
  const sessions = metric === "sessions";
  const comparison = metric === "comparison";
  const pmc = usePMCData(
    { startDate: start, endDate: through },
    { enabled: !initial && !sessions, chartRead: true },
  );
  const plan = useQuery({
    queryKey: [...queryKeys.plans.active(), "range", start, end],
    queryFn: ({ signal }) => getActivePlanRange(start, end, signal),
    enabled: !initial && metric !== "load",
  });
  const dateKeys = Array.from(
    { length: dayjs(end).diff(start, "day") + 1 },
    (_, i) => dayjs(start).add(i, "day").format("YYYY-MM-DD"),
  );
  const { metrics } = useLinkedWorkoutMetrics({
    workouts: plan.data?.workouts,
    planStartDate: plan.data?.startDate,
    dateKeys,
    todayKey: today,
  });
  const actual = initial
    ? week.map((d) => ({
        date: d.date,
        value: sessions ? d.completed : d.actual,
      }))
    : sessions
      ? metrics.days.map((d) => ({ date: d.dateKey, value: d.completedCount }))
      : (pmc.data ?? []).map((d) => ({
          date: d.date.slice(0, 10),
          value: d.value,
        }));
  const plans = initial
    ? week.map((d) => ({ date: d.date, value: d.planned }))
    : metrics.days.map((d) => ({ date: d.dateKey, value: d.plannedLoad }));
  const current = loadSeries(period, actual);
  const state = trendReadState(
    initial ? [] : [sessions ? plan : pmc],
    !initial && comparison ? [plan] : [],
  );
  const planned =
    comparison && !state.comparisonPending && !state.comparisonError
      ? loadSeries(period, plans, true)
      : undefined;
  const empty = !hasLoadBars(current, planned);
  const analytics = useTranslations("V2HomePage.deepAnalytics");
  const shared = useTranslations("SharedUI");
  const failed = state.error || (empty && state.refreshFailed) ||
    (!initial && (sessions ? plan.isError || plan.isPaused : pmc.isError || pmc.isPaused));
  const retry = (
    <ChartRetry
      offline={state.offline}
      retrying={state.refreshing && !state.comparisonError}
      onRetry={state.retry}
      className={failed ? "min-h-56" : undefined}
    />
  );
  const number = (v: number) => Math.round(v).toLocaleString(locale);
  const unit = sessions ? units("sessions") : load("loadUnit");
  const primary = (v: number) => ({ value: number(v), unit });
  const format = (v: number) => number(v) + " " + unit;
  const points = period.dates.map((date, i) => ({
    label:
      range === "week"
        ? dayjs(date).toDate().toLocaleDateString(locale, { weekday: "short" })
        : range === "year"
          ? dayjs(date).toDate().toLocaleDateString(locale, { month: "short" })
          : dayjs(date).format("M/D"),
    caption: date === period.ends[i] ? date : date + " – " + period.ends[i],
    value: current.points.find((p) => p.x === i)?.value ?? null,
    previous: planned?.points[i]?.value,
  }));
  const reading = (value: number | null) => (
    <div>
      <div className="text-caption text-muted-foreground">
        {sessions ? load("completedLabel") : load("actual")}
      </div>
      <HomeMetricValue value={value} format={format} primary={primary} />
    </div>
  );
  const placeholder =
    (initial && loading) || state.loading || (empty && state.comparisonPending) ? (
      <ChartSkeleton className="min-h-56" variant="bar" barCount={period.dates.length} />
    ) : failed ? (
      retry
    ) : empty ? (
      <div className="flex min-h-56 items-center justify-center text-caption text-muted-foreground">
        {analytics("noDataInRange")}
      </div>
    ) : null;
  return (
    <>
      <PeriodTabs
        expanded
        value={range}
        onChange={setRange}
        items={[
          { key: "week", label: t("bucketWeek") },
          { key: "month", label: t("bucketMonth") },
          { key: "6m", label: t("rangeSixMonths") },
          { key: "year", label: t("chartYear") },
        ]}
      />
      <PeriodNavigation page={period} onChange={setAnchor} />
      {placeholder ? (
        <HomeComparisonFrame summary={comparison ? null : reading(null)}>
          {placeholder}
        </HomeComparisonFrame>
      ) : (
        <HomeComparisonPlot
          key={range + start}
          bars
          points={points}
          color={
            sessions
              ? resolveCssProgressColor(progressColors.optimal.fill)
              : getMetricColor("power")
          }
          format={format}
          primary={primary}
          axis={number}
          previousLabel={load("expected")}
          summary={
            <>
              {reading(current.summary)}
              {state.comparisonPending ? (
                <span
                  role="status"
                  className="text-caption text-muted-foreground"
                >
                  {load("expected")} · {shared("loadingEllipsis")}
                </span>
              ) : state.refreshFailed ? (
                retry
              ) : (
                planned?.summary != null && (
                  <div className="text-right">
                    <div className="text-caption text-muted-foreground">
                      <i className="mr-1 inline-block size-2.5 rounded-sm bg-muted-foreground/40" />
                      {load("expected")}
                    </div>
                    <div>{format(planned.summary)}</div>
                  </div>
                )
              )}
            </>
          }
        />
      )}
    </>
  );
}
