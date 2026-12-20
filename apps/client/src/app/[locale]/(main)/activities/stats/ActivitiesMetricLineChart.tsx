"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { getLocalIanaTimezone, useActivityMetricSummary } from "@/api/charts";
import { Card, CardContent } from "@/components/ui/card";
import { ChartContainer, ChartTooltipFrame } from "@/components/ui/chart";
import { SimpleUplotChart } from "@/components/charts/uplot/SimpleUplotChart";
import { Skeleton } from "@/components/ui/skeleton";
import { getUnit } from "@/hooks/useFormatterBySettings";
import { dayjs } from "@/lib/dayjs-tz";
import { useStore } from "@/lib/store";
import {
  activitiesStatsChartConfig,
  aggregateActivityMetricBucket,
  formatActivityTooltipValue,
  formatActivityYAxisTick,
  getActivityMetricLabel,
  parseActivityCalendarDateKey,
  toActivityChartValue,
  type SupportedMetricKey,
} from "../components/ActivitiesStats/activities-stats-model";

export type ChartGranularity = "day" | "week" | "month";

function formatChartPeriodLabel({
  date,
  granularity,
  locale,
}: {
  date: dayjs.Dayjs;
  granularity: ChartGranularity;
  locale: string;
}) {
  if (granularity === "month") {
    if (locale === "zh") return date.format("M月");
    try {
      return new Intl.DateTimeFormat(locale, {
        month: "short",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(date.year(), date.month(), 1)));
    } catch {
      return date.locale("en").format("MMM");
    }
  }
  if (locale === "zh") return date.format("M/D");
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(date.year(), date.month(), date.date())));
  } catch {
    return date.locale("en").format("MMM D");
  }
}

function getChartBucketStart(date: dayjs.Dayjs, granularity: ChartGranularity) {
  if (granularity === "month") return date.startOf("month");
  if (granularity === "week") return date.startOf("week");
  return date.startOf("day");
}

export function buildActivityMetricChartRows({
  rows,
  granularity,
  metricKey,
  systemUnit,
  locale,
}: {
  rows: Array<{ time: string; value: number | null; samples?: number }> | undefined;
  granularity: ChartGranularity;
  metricKey: SupportedMetricKey;
  systemUnit: "metric" | "imperial";
  locale: string;
}) {
  const byPeriod = new Map<
    string,
    {
      date: dayjs.Dayjs;
      rows: Array<{ time: string; value: number | null; samples?: number }>;
    }
  >();

  for (const row of rows ?? []) {
    const dateKey = parseActivityCalendarDateKey(row.time);
    const date = dateKey ? dayjs(dateKey) : dayjs(row.time);
    if (!date.isValid()) continue;
    const bucketStart = getChartBucketStart(date, granularity);
    const key = bucketStart.format("YYYY-MM-DD");
    const current = byPeriod.get(key) ?? {
      date: bucketStart,
      rows: [],
    };
    current.rows.push({
      time: row.time,
      value: row.value,
      samples: row.samples,
    });
    byPeriod.set(key, current);
  }

  return Array.from(byPeriod.values())
    .sort((a, b) => a.date.valueOf() - b.date.valueOf())
    .map((aggregate) => {
      const aggregated = aggregateActivityMetricBucket(
        aggregate.rows,
        metricKey,
      );
      const raw = aggregated.value ?? 0;

      return {
        period: formatChartPeriodLabel({
          date: aggregate.date,
          granularity,
          locale,
        }),
        [metricKey]: toActivityChartValue(raw, metricKey, systemUnit),
      };
    });
}

export function ActivitiesMetricLineChart({
  granularity,
  metricKey,
  year,
}: {
  granularity: ChartGranularity;
  metricKey: SupportedMetricKey;
  year: number;
}) {
  const locale = useLocale();
  const tActivities = useTranslations("activities");
  const tDashboard = useTranslations("dashboard");
  const { activitiesFilters, systemUnit } = useStore();
  const selectedSportType = activitiesFilters.selectedSportType;
  const start = React.useMemo(
    () => dayjs(`${year}-01-01`).startOf("day"),
    [year],
  );
  const end = React.useMemo(() => {
    const yearEnd = dayjs(`${year}-12-31`).endOf("day");
    const today = dayjs().endOf("day");
    return yearEnd.isAfter(today) ? today : yearEnd;
  }, [year]);
  const timezone = React.useMemo(() => getLocalIanaTimezone(), []);
  const { data, isLoading } = useActivityMetricSummary(metricKey, {
    startDate: start.format("YYYY-MM-DD"),
    endDate: end.format("YYYY-MM-DD"),
    timezone,
    sportType: selectedSportType,
    mode: "range",
    aggVersion: "2",
  });
  const chartRows = React.useMemo(
    () =>
      buildActivityMetricChartRows({
        rows: data?.rows,
        granularity,
        metricKey,
        systemUnit,
        locale,
      }),
    [data?.rows, granularity, locale, metricKey, systemUnit],
  );

  const metricUnit =
    metricKey === "duration" ? "" : getUnit(metricKey, systemUnit);
  const seriesColor = activitiesStatsChartConfig[metricKey].color;
  const seriesLabel = getActivityMetricLabel(tActivities, tDashboard, metricKey);
  const xValues = React.useMemo(
    () => chartRows.map((_, index) => index),
    [chartRows],
  );
  const xLabels = React.useMemo(
    () => chartRows.map((row) => String(row.period)),
    [chartRows],
  );
  const series = React.useMemo(
    () => [
      {
        key: metricKey,
        label: seriesLabel,
        values: chartRows.map((row) => {
          const val = Number(row[metricKey]);
          return Number.isFinite(val) ? val : null;
        }),
        type: "line" as const,
        color: seriesColor,
        width: 2,
        showPoints: chartRows.length <= 45,
        pointSize: 5,
        spline: true,
      },
    ],
    [chartRows, metricKey, seriesColor, seriesLabel],
  );

  return (
    <Card>
      <CardContent>
        {metricUnit ? (
          <div className="mb-1 flex items-center justify-end text-caption font-medium text-muted-foreground">
            <span>{metricUnit}</span>
          </div>
        ) : null}
        {isLoading ? (
          <Skeleton className="h-[260px] w-full animate-none rounded-control bg-muted" />
        ) : (
          <ChartContainer
            config={activitiesStatsChartConfig}
            className="h-[260px] w-full"
          >
            <SimpleUplotChart
              xValues={xValues}
              xLabels={xLabels}
              series={series}
              yAxis={{
                side: "left",
                size: 44,
                formatTick: (value) =>
                  formatActivityYAxisTick(value, metricKey),
              }}
              padding={[14, 16, 12, 4]}
              renderTooltip={(idx) => {
                const row = chartRows[idx];
                if (!row) return null;
                return (
                  <ChartTooltipFrame>
                    <div className="font-medium text-foreground">
                      {String(row.period)}
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: seriesColor }}
                        />
                        {seriesLabel}
                      </span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {formatActivityTooltipValue(
                          row[metricKey],
                          metricKey,
                          systemUnit,
                        )}
                      </span>
                    </div>
                  </ChartTooltipFrame>
                );
              }}
            />
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
