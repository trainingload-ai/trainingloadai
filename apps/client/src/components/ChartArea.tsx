"use client";
import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';


import * as React from "react";
import { Line, LineChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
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
    // Soft orange (amber-500)
    color: tokenPalette["amber-500"],
  },
  mobile: {
    label: "Mobile",
    // Fresh green (emerald-500)
    color: tokenPalette["emerald-500"],
  },
} satisfies ChartConfig;

// Dashboard uses simple date string format
type DashboardChartValue = {
  time: string; // Date string format, e.g., "2024-01-01"
  value: number;
};

interface ChartAreaProps {
  dataSource?: ChartValue[] | DashboardChartValue[];
  metrics?: string[];
  xAxis?: string;
  metricLabels?: Record<string, string>;
  appearance?: "default" | "surface";
}

export function ChartArea(props: ChartAreaProps) {
  const { dataSource = [], metrics = [], xAxis = "time", metricLabels = {}, appearance = "default" } = props;
  const { systemUnit } = useStore();
  const surface = appearance === "surface";
  // Determine tickFormatter based on data format
  return (
    <ChartContainer config={chartConfig} className={surface ? "aspect-auto h-full w-full rounded-none bg-transparent p-0 dark:bg-transparent" : "aspect-auto h-full w-full"}>
      <LineChart data={dataSource} margin={surface ? { top: 12, right: 0, bottom: 0, left: 0 } : undefined}>
        <CartesianGrid vertical={false} strokeOpacity={surface ? 0.45 : undefined} />

        <XAxis
          dataKey={xAxis}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          tickFormatter={(value) => {
            if (xAxis === "time") {
              return formatter("time", value);
            } else if (xAxis === "elapsedTime") {
              return formatter("elTimeS", value);
            }
            return value;
          }}
        />
        {surface ? <YAxis orientation="right" width={36} axisLine={false} tickLine={false} tickMargin={8} tickCount={4} allowDecimals={false} domain={[0, "auto"]} /> : null}
        <ChartTooltip
          cursor={{
            stroke: "var(--muted-foreground)",
            strokeWidth: 2,
            strokeDasharray: "2 2",
            strokeOpacity: 0.7,
          }}
          content={
            <ChartTooltipContent
              formatter={(value, name) => {
                return `${name} ${formatValue(value as string, metrics?.[0], systemUnit)}`;
              }}
              indicator="dot"
            />
          }
        />
        {/* Render metrics */}
        {metrics.map((t, idx) => (
          <Line
            key={t}
            dataKey={t}
            type="monotone"
            stroke={surface ? "var(--load)" : idx === 0 ? getMetricColor(t) : "var(--color-desktop)"}
            strokeWidth={surface ? 2.5 : 1.5}
            strokeOpacity={surface ? 1 : 0.7}
            dot={false}
            activeDot={surface ? { r: 4, stroke: "var(--background)", strokeWidth: 2 } : undefined}
            connectNulls
            name={metricLabels[t] ?? t}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}
