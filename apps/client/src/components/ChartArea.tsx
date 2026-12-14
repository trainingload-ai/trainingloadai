"use client";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";

import * as React from "react";
import {
  ChartContainer,
  ChartTooltipFrame,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  SimpleUplotChart,
  type SimpleUplotSeries,
  type SimpleUplotYAxisConfig,
} from "@/components/charts/uplot/SimpleUplotChart";
import { formatter } from "@/lib/utils";
import type { ChartValue } from "@/api/useActivityMetric";
import { useStore } from "@/lib/store";
import { formatValue } from "@/hooks/useFormatterBySettings";
import { getMetricColor } from "@/lib/chart-data-utils";

const chartConfig = {
  visitors: {
    label: "Visitors",
  },
  desktop: {
    label: "Desktop",
    color: tokenPalette["amber-500"],
  },
  mobile: {
    label: "Mobile",
    color: tokenPalette["emerald-500"],
  },
} satisfies ChartConfig;

type DashboardChartValue = {
  time: string;
  value: number;
};

interface ChartAreaProps {
  dataSource?: ChartValue[] | DashboardChartValue[];
  metrics?: string[];
  xAxis?: string;
  metricLabels?: Record<string, string>;
  appearance?: "default" | "surface";
  formatMetricValue?: (value: number, metric: string) => React.ReactNode;
  formatXAxis?: (value: number) => string;
  formatYAxis?: (value: number) => string;
  yDomain?: [number | "auto" | "dataMin", number | "auto" | "dataMax"];
  connectNulls?: boolean;
  xAxisType?: "category" | "number";
}

export function ChartArea(props: ChartAreaProps) {
  const {
    dataSource = [],
    metrics = [],
    xAxis = "time",
    metricLabels = {},
    appearance = "default",
    formatMetricValue,
    formatXAxis,
    formatYAxis,
    yDomain,
    connectNulls = true,
    xAxisType = "category",
  } = props;
  const { systemUnit } = useStore();
  const surface = appearance === "surface";

  const rows = dataSource as Array<Record<string, unknown>>;

  const xValues = React.useMemo(
    () =>
      rows.map((row, index) => {
        if (xAxisType === "number") {
          const num = Number(row[xAxis]);
          return Number.isFinite(num) ? num : index;
        }
        return index;
      }),
    [rows, xAxis, xAxisType],
  );

  const xLabels = React.useMemo(() => {
    if (xAxisType === "number") return undefined;
    return rows.map((row) => String(row[xAxis] ?? ""));
  }, [rows, xAxis, xAxisType]);

  const formatXTick = React.useCallback(
    (value: number, idx?: number) => {
      if (formatXAxis) return formatXAxis(Number(value));
      const raw =
        xAxisType === "number"
          ? value
          : (rows[idx ?? Math.round(value)]?.[xAxis] ?? value);
      if (xAxis === "time") {
        return formatter("time", String(raw));
      }
      if (xAxis === "elapsedTime") {
        return formatter("elTimeS", Number(raw));
      }
      return String(raw ?? "");
    },
    [formatXAxis, rows, xAxis, xAxisType],
  );

  const series = React.useMemo<SimpleUplotSeries[]>(
    () =>
      metrics.map((metric, idx) => ({
        key: metric,
        label: metricLabels[metric] ?? metric,
        values: rows.map((row) => {
          const v = row[metric];
          if (v == null || v === "") return null;
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        }),
        type: "line",
        color: surface
          ? "var(--load)"
          : idx === 0
            ? getMetricColor(metric)
            : tokenPalette["amber-500"],
        width: surface ? 2.5 : 1.5,
        spanGaps: connectNulls,
        spline: true,
      })),
    [connectNulls, metricLabels, metrics, rows, surface],
  );

  const yAxisConfig = React.useMemo<SimpleUplotYAxisConfig>(() => {
    if (!surface) {
      return { side: "none", showGrid: true };
    }
    const domain: SimpleUplotYAxisConfig["domain"] = yDomain
      ? [
          typeof yDomain[0] === "number" ? yDomain[0] : "auto",
          typeof yDomain[1] === "number" ? yDomain[1] : "auto",
        ]
      : [0, "auto"];
    return {
      side: "right",
      size: formatYAxis ? 48 : 36,
      tickCount: 4,
      formatTick: formatYAxis,
      domain,
      showGrid: true,
    };
  }, [formatYAxis, surface, yDomain]);

  return (
    <ChartContainer
      config={chartConfig}
      className={
        surface
          ? "aspect-auto h-full w-full rounded-none bg-transparent p-0 dark:bg-transparent"
          : "aspect-auto h-full w-full"
      }
    >
      <SimpleUplotChart
        xValues={xValues}
        xLabels={xLabels}
        formatXTick={formatXTick}
        series={series}
        yAxis={yAxisConfig}
        padding={surface ? [12, 0, 4, 0] : undefined}
        renderTooltip={(idx) => {
          const row = rows[idx];
          if (!row) return null;
          const headerText = formatXTick(xValues[idx] ?? idx, idx);
          return (
            <ChartTooltipFrame>
              {headerText ? (
                <div className="font-medium text-foreground">{headerText}</div>
              ) : null}
              <div className="grid gap-1">
                {series.map((s) => {
                  const val = s.values[idx];
                  if (val == null) return null;
                  const formatted = formatMetricValue
                    ? formatMetricValue(val, metrics[0] ?? s.key)
                    : `${s.label ?? s.key} ${formatValue(String(val), metrics[0] ?? s.key, systemUnit)}`;
                  return (
                    <div
                      key={s.key}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {formatMetricValue ? s.label : null}
                      </span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {formatted}
                      </span>
                    </div>
                  );
                })}
              </div>
            </ChartTooltipFrame>
          );
        }}
      />
    </ChartContainer>
  );
}
