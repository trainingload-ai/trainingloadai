"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { sectionHeaderRowClassName } from "@/components/ui/section-header";

import { ChartContainer, ChartTooltipFrame } from "@/components/ui/chart";
import { SimpleUplotChart } from "@/components/charts/uplot/SimpleUplotChart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  activitiesStatsChartConfig,
  formatActivityTooltipValue,
  formatActivityYAxisTick,
  getActivityMetricLabel,
  type SupportedMetricKey,
} from "./activities-stats-model";

type ChartRow = Record<string, string | number>;

export function ActivityMetricChartLoading({
  barHeights,
  barWidthClass,
  periodWidthClass,
  titleWidthClass,
  xLabelWidthClass,
  xPaddingClass,
}: {
  barHeights: number[];
  barWidthClass: string;
  periodWidthClass: string;
  titleWidthClass: string;
  xLabelWidthClass: string;
  xPaddingClass: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle
          className={`${sectionHeaderRowClassName} flex-wrap text-sm font-medium leading-5`}
        >
          <Skeleton
            className={`h-4 animate-none bg-muted ${titleWidthClass}`}
          />
          <Skeleton
            className={`h-3 animate-none bg-muted ${periodWidthClass}`}
          />
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-[250px] w-full flex flex-col justify-end">
          <div
            className={`flex-1 flex items-end justify-between gap-3 ${xPaddingClass} pb-6`}
          >
            {barHeights.map((height, index) => (
              <Skeleton
                key={index}
                className={`${barWidthClass} rounded-sm animate-none bg-muted`}
                style={{ height }}
              />
            ))}
          </div>
          <div
            className={`flex items-center justify-between ${xPaddingClass} pb-2`}
          >
            {barHeights.map((_, index) => (
              <Skeleton
                key={index}
                className={`h-3 rounded-sm animate-none bg-muted ${xLabelWidthClass}`}
              />
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function ActivityMetricBarChartBody({
  chartData,
  metricKey,
  maxBarSize,
  systemUnit,
  xAxisKey,
}: {
  chartData: ChartRow[];
  metricKey: SupportedMetricKey;
  maxBarSize: number;
  systemUnit: "metric" | "imperial";
  xAxisKey: string;
}) {
  const tActivities = useTranslations("activities");
  const tDashboard = useTranslations("dashboard");
  const seriesColor = activitiesStatsChartConfig[metricKey].color;
  const seriesLabel = getActivityMetricLabel(tActivities, tDashboard, metricKey);
  const xValues = React.useMemo(
    () => chartData.map((_, idx) => idx),
    [chartData],
  );
  const xLabels = React.useMemo(
    () => chartData.map((row) => String(row[xAxisKey] ?? "")),
    [chartData, xAxisKey],
  );
  const series = React.useMemo(
    () => [
      {
        key: metricKey,
        label: seriesLabel,
        values: chartData.map((row) => {
          const val = Number(row[metricKey]);
          return Number.isFinite(val) ? val : 0;
        }),
        type: "bars" as const,
        color: seriesColor,
        fillOpacity: 0.6,
        barMaxWidth: maxBarSize,
        barRadius: 4,
      },
    ],
    [chartData, maxBarSize, metricKey, seriesColor, seriesLabel],
  );

  return (
    <ChartContainer
      config={activitiesStatsChartConfig}
      className="h-[218px] w-full"
    >
      <SimpleUplotChart
        xValues={xValues}
        xLabels={xLabels}
        series={series}
        yAxis={{
          side: "left",
          domain: [0, "auto"],
          size: 40,
          formatTick: (value) => formatActivityYAxisTick(value, metricKey),
        }}
        padding={[10, 10, 12, 4]}
        renderTooltip={(idx) => {
          const row = chartData[idx];
          if (!row) return null;
          return (
            <ChartTooltipFrame>
              <div className="font-medium text-foreground">
                {String(row[xAxisKey] ?? "")}
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-micro"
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
  );
}
