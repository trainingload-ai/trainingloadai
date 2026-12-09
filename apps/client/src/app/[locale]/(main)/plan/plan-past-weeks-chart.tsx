"use client";

import { chartColorsByScheme } from "@trainingloadai/design-tokens/charts";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { cn } from "@/lib/utils";

export type PastWeekTrendPoint = {
  weekStart: string;
  label: string;
  rangeLabel: string;
  actual: number;
  planned: number;
  completedCount: number;
  plannedCount: number;
  completionRate: number;
};

export function PlanPastWeeksChart({
  data,
  actualLabel,
  plannedLabel,
  sessionsLabel,
  ariaLabel,
  selectedWeekStart,
  onSelectWeek,
  className,
}: {
  data: PastWeekTrendPoint[];
  actualLabel: string;
  plannedLabel: string;
  sessionsLabel: string;
  ariaLabel: string;
  selectedWeekStart: string | null;
  onSelectWeek: (weekStart: string) => void;
  className?: string;
}) {
  const config = {
    actual: {
      label: actualLabel,
      theme: {
        light: chartColorsByScheme.light.actual,
        dark: chartColorsByScheme.dark.actual,
      },
    },
    planned: {
      label: plannedLabel,
      theme: {
        light: chartColorsByScheme.light.planned,
        dark: chartColorsByScheme.dark.planned,
      },
    },
  } satisfies ChartConfig;

  const selectedPoint = data.find(
    (point) => point.weekStart === selectedWeekStart,
  );

  return (
    <ChartContainer
      config={config}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "aspect-auto h-44 w-full rounded-none bg-transparent tabular-nums dark:bg-transparent [&_.recharts-wrapper]:cursor-pointer",
        className,
      )}
    >
      <ComposedChart
        accessibilityLayer
        data={data}
        margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
        barGap={2}
        barCategoryGap="28%"
        maxBarSize={20}
        onClick={(state) => {
          const point = state.activePayload?.[0]?.payload as
            | PastWeekTrendPoint
            | undefined;
          if (point) onSelectWeek(point.weekStart);
        }}
      >
        <CartesianGrid vertical={false} strokeOpacity={0.45} />
        {selectedPoint ? (
          <ReferenceLine
            x={selectedPoint.label}
            stroke="var(--color-actual)"
            strokeDasharray="3 3"
            strokeOpacity={0.45}
          />
        ) : null}
        <XAxis
          dataKey="label"
          height={26}
          axisLine={false}
          tickLine={false}
          tickMargin={8}
          interval={0}
        />
        <YAxis
          orientation="right"
          width={36}
          axisLine={false}
          tickLine={false}
          tickMargin={8}
          tickCount={4}
          allowDecimals={false}
          domain={[0, "auto"]}
        />
        <ChartTooltip
          cursor={{
            fill: "var(--muted-foreground)",
            fillOpacity: 0.08,
          }}
          content={
            <ChartTooltipContent
              className="min-w-44"
              labelFormatter={(_value, payload) => {
                const point = payload?.[0]?.payload as
                  | PastWeekTrendPoint
                  | undefined;
                if (!point) return "";
                return `${point.rangeLabel} · ${sessionsLabel} ${point.completedCount}/${point.plannedCount} (${point.completionRate}%)`;
              }}
              formatter={(value, name) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">
                    {name === "actual" ? actualLabel : plannedLabel}
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {Math.round(Number(value ?? 0))} TSS
                  </span>
                </div>
              )}
            />
          }
        />
        <Bar
          dataKey="planned"
          fill="var(--color-planned)"
          fillOpacity={0.28}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
        <Bar
          dataKey="actual"
          fill="var(--color-actual)"
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
