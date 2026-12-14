"use client";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";

import React, { useMemo } from "react";
import {
  useActivityMetricSeries,
  type ChartValue,
} from "@/api/useActivityMetric";
import { Card, CardContent } from "@/components/ui/card";
import ChartContainer from "@/components/ChartContainer";
import {
  SimpleUplotChart,
  type SimpleUplotRefLine,
  type SimpleUplotSeries,
  type SimpleUplotYBand,
} from "@/components/charts/uplot/SimpleUplotChart";
import { useActivityId } from "@/hooks/useActivityId";
import { getUnit } from "@/hooks/useFormatterBySettings";
import { formatter } from "@/lib/utils";
import { formatSlope, SLOPE_ZONES } from "@/lib/slopeUtils";

const Stat = ({
  title,
  value,
  unit,
  color,
}: {
  title: string;
  value: string | number;
  unit?: string;
  color?: string;
}) => {
  return (
    <div className="flex flex-col text-nowrap">
      <div className="flex flex-col px-3 py-3 gap-2 md:gap-4">
        <div className="text-mobile-caption pc:text-caption md:text-body font-medium text-muted-foreground text-center md:text-left flex items-center gap-1">
          {color && (
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: color }}
            />
          )}
          {title}
        </div>
        <div className="text-subheading md:text-title font-medium tabular-nums flex gap-1 md:gap-2 items-center justify-center md:justify-between">
          <div className="flex gap-1 items-baseline">
            <span className="font-medium text-foreground">{value || "--"}</span>
            {unit && (
              <span className="text-muted-foreground text-mobile-caption pc:text-caption">
                {unit}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface SlopeChartProps {
  slopeData?: ChartValue[];
  avg?: string;
}

const SLOPE_BANDS: SimpleUplotYBand[] = [
  { y1: -15, y2: -6, fill: tokenPalette["sky-500"], opacity: 0.12, scale: "y" },
  { y1: -6, y2: -2, fill: tokenPalette["cyan-500"], opacity: 0.12, scale: "y" },
  {
    y1: -2,
    y2: 2,
    fill: tokenPalette["emerald-500"],
    opacity: 0.12,
    scale: "y",
  },
  { y1: 2, y2: 6, fill: tokenPalette["amber-500"], opacity: 0.12, scale: "y" },
  {
    y1: 6,
    y2: 15,
    fill: tokenPalette["orange-500"],
    opacity: 0.12,
    scale: "y",
  },
];

const SlopeChart = React.memo(({ slopeData, avg }: SlopeChartProps) => {
  // Sample points to keep chart responsive while preserving true elevation data
  const chartData = useMemo(() => {
    if (!slopeData || slopeData.length === 0) return [];
    const step = Math.max(1, Math.floor(slopeData.length / 200));
    const sampledSlopeData = slopeData.filter((_, index) => index % step === 0);

    return sampledSlopeData.map((dataPoint, index) => {
      const dataObj = dataPoint as unknown as Record<string, unknown>;
      const distance = dataObj.distance ? Number(dataObj.distance) : index;
      const enhancedElevation = dataObj.enhancedelevation
        ? Number(dataObj.enhancedelevation)
        : null;
      const originalElevation = dataObj.elevation
        ? Number(dataObj.elevation)
        : null;

      let enhancedElevationValue: number | null = null;
      let enhancedElevationFormatted = "";
      if (enhancedElevation !== null && Number.isFinite(enhancedElevation)) {
        enhancedElevationValue = enhancedElevation;
        enhancedElevationFormatted = `${Math.round(enhancedElevation)}m (修正)`;
      }

      let originalElevationValue: number | null = null;
      let originalElevationFormatted = "";
      if (originalElevation !== null && Number.isFinite(originalElevation)) {
        originalElevationValue = originalElevation;
        originalElevationFormatted = `${Math.round(originalElevation)}m (原始)`;
      }

      const slopeVal = Number(dataObj.slope);
      return {
        index,
        time: dataPoint.time,
        distance,
        slope: Number.isFinite(slopeVal) ? slopeVal : null,
        enhancedElevation: enhancedElevationValue,
        originalElevation: originalElevationValue,
        timeFormatted: dataPoint.time
          ? formatter("time", dataPoint.time)
          : undefined,
        distanceFormatted: `${(distance / 1000).toFixed(1)}km`,
        slopeFormatted: formatSlope(slopeVal),
        enhancedElevationFormatted,
        originalElevationFormatted,
      };
    });
  }, [slopeData]);

  const averageSlope = useMemo(() => {
    if (avg) {
      const n = Number(avg);
      if (Number.isFinite(n)) return n;
    }
    if (!slopeData || slopeData.length === 0) return 0;
    const slopes = slopeData
      .map((d) => Number((d as unknown as Record<string, unknown>).slope))
      .filter((v) => Number.isFinite(v));
    if (slopes.length === 0) return 0;
    return slopes.reduce((sum, slope) => sum + slope, 0) / slopes.length;
  }, [slopeData, avg]);

  const xValues = useMemo(
    () => chartData.map((d) => d.distance),
    [chartData],
  );

  const series = useMemo<SimpleUplotSeries[]>(
    () => [
      {
        key: "slope",
        label: "坡度",
        values: chartData.map((d) => d.slope),
        type: "line",
        scale: "y",
        color: tokenPalette["violet-500"],
        width: 2,
        spline: true,
      },
      {
        key: "enhancedElevation",
        label: "修正海拔",
        values: chartData.map((d) => d.enhancedElevation),
        type: "line",
        scale: "y2",
        color: tokenPalette["cyan-500"],
        width: 2,
        dash: [5, 5],
        spline: true,
      },
      {
        key: "originalElevation",
        label: "原始海拔",
        values: chartData.map((d) => d.originalElevation),
        type: "line",
        scale: "y2",
        color: tokenPalette["emerald-500"],
        width: 2,
        dash: [3, 3],
        spline: true,
      },
    ],
    [chartData],
  );

  const refLines = useMemo<SimpleUplotRefLine[]>(
    () => [
      {
        y: 0,
        stroke: tokenPalette["gray-500"],
        dash: [2, 2],
        opacity: 0.6,
        scale: "y",
      },
      {
        y: -6,
        stroke: tokenPalette["sky-500"],
        dash: [1, 1],
        opacity: 0.4,
        scale: "y",
      },
      {
        y: -2,
        stroke: tokenPalette["cyan-500"],
        dash: [1, 1],
        opacity: 0.4,
        scale: "y",
      },
      {
        y: 2,
        stroke: tokenPalette["amber-500"],
        dash: [1, 1],
        opacity: 0.4,
        scale: "y",
      },
      {
        y: 6,
        stroke: tokenPalette["orange-500"],
        dash: [1, 1],
        opacity: 0.4,
        scale: "y",
      },
      {
        y: averageSlope,
        stroke: tokenPalette["pink-500"],
        width: 2,
        dash: [8, 4],
        opacity: 0.85,
        label: `平均坡度: ${formatSlope(averageSlope)}`,
        labelAlign: "left",
        scale: "y",
      },
    ],
    [averageSlope],
  );

  if (!slopeData || slopeData.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        暂无坡度数据
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="min-h-0 flex-1">
        <SimpleUplotChart
          xValues={xValues}
          formatXTick={(value) => formatter("distance", value)}
          series={series}
          yAxis={{
            side: "left",
            domain: (min, max) => [min - 2, max + 2],
            formatTick: (value) => `${Number(value).toFixed(1)}%`,
            size: 46,
            showGrid: true,
          }}
          y2Axis={{
            side: "right",
            domain: (min, max) => [min - 10, max + 10],
            formatTick: (value) => `${Math.round(Number(value))}m`,
            size: 48,
          }}
          yBands={SLOPE_BANDS}
          refLines={refLines}
          ariaLabel="坡度分析"
          renderTooltip={(idx) => {
            const point = chartData[idx];
            if (!point) return null;
            const slopeNum = Number(point.slope);
            const zone = SLOPE_ZONES.find(
              (z) => slopeNum >= z.minSlope && slopeNum < z.maxSlope,
            );
            return (
              <div className="rounded-popover bg-popover p-3 text-popover-foreground shadow-popover">
                <div className="font-medium text-body mb-2">坡度数据</div>
                <div className="text-mobile-caption tabular-nums pc:text-caption text-muted-foreground space-y-1">
                  {point.timeFormatted ? (
                    <div>时间: {point.timeFormatted}</div>
                  ) : null}
                  <div>坡度: {point.slopeFormatted}</div>
                  {point.enhancedElevationFormatted ? (
                    <div>海拔: {point.enhancedElevationFormatted}</div>
                  ) : null}
                  {point.originalElevationFormatted ? (
                    <div>海拔: {point.originalElevationFormatted}</div>
                  ) : null}
                  {zone ? (
                    <div>
                      类型: {zone.name} ({zone.description})
                    </div>
                  ) : null}
                </div>
              </div>
            );
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-mobile-caption pc:text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-micro"
            style={{ backgroundColor: tokenPalette["violet-500"] }}
          />
          坡度
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-micro"
            style={{ backgroundColor: tokenPalette["cyan-500"] }}
          />
          修正海拔
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-micro"
            style={{ backgroundColor: tokenPalette["emerald-500"] }}
          />
          原始海拔
        </span>
      </div>
    </div>
  );
});

SlopeChart.displayName = "SlopeChart";

const SlopeAnalysis = () => {
  const activityId = useActivityId();

  const { isLoading, data } = useActivityMetricSeries(
    activityId || "",
    "slope",
  );
  const { data: climbData } = useActivityMetricSeries(
    activityId || "",
    "climb",
  );
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-2 w-full">
          <div className="grid grid-cols-3 gap-2 items-center">
            <Stat
              title={"爬升高度"}
              value={climbData?.metadata.sum || 0}
              unit={getUnit("climb")}
            />
            <Stat
              title={"平均坡度"}
              value={
                Number(data?.metadata.avg?.split("/")?.[1]) ||
                Number(data?.metadata.avg?.split("/")?.[0]) ||
                0
              }
              unit={getUnit("slope")}
            />
            <Stat
              title={"最大坡度"}
              value={
                Number(data?.metadata.max?.split("/")?.[1]) ||
                Number(data?.metadata.max?.split("/")?.[0]) ||
                0
              }
              unit={getUnit("slope")}
            />
          </div>
        </CardContent>
      </Card>

      <ChartContainer title="坡度分析" isLoading={isLoading} height="h-96">
        <SlopeChart
          slopeData={data?.rows}
          avg={data?.metadata.avg?.toString()}
        />
      </ChartContainer>
    </div>
  );
};

export default SlopeAnalysis;
