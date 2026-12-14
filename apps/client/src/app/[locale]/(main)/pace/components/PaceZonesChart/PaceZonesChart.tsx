"use client";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";

import React, { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import ChartContainer from "@/components/ChartContainer";
import {
  ChartContainer as StyledChartContainer,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  buildRoundedRectPath,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { SportType } from "@/lib/store";
import { Time } from "@/components/DateSelector/types";
import { getTimeLabel } from "@/components/DateSelector/DateSelector";
import { usePaceZonesDistribution } from "@/api/use-pace";
import { useUserZone } from "@/hooks/useUserZones";
import { ZONE_TYPES } from "@/app/[locale]/(main)/account/component/zoneEditor";
import { timeToRange } from "@/lib/timeRange";
import { getPaceZoneColorByZone } from "@/utils/util";

const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

const Y_TICKS = [0, 25, 50, 75, 100];

export function PaceZonesChart({
  times,
  sportType,
}: {
  times: Time[];
  sportType: SportType;
}) {
  const tPage = useTranslations("PacePage");
  const tPaceChart = useTranslations("PaceChart");
  const tDate = useTranslations("dateSelector");
  const locale = useLocale();
  const { ref, size } = useSvgChartSize(480, 260);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const zoneSportType = sportType === "all" ? "RUN" : sportType;
  const { data: zoneSetting } = useUserZone(zoneSportType, ZONE_TYPES.PACE);

  const {
    data = [],
    isLoading,
    error,
  } = usePaceZonesDistribution(times, sportType);

  const seriesMeta = useMemo(() => {
    const usedKeys = new Map<string, number>();
    const makeKey = (range: { start?: string; end?: string }) =>
      `${range.start ?? ""}__${range.end ?? ""}`;

    return times.map((time, i) => {
      const range = timeToRange(time) ?? { start: undefined, end: undefined };
      const rangeKey = makeKey(range);
      const count = usedKeys.get(rangeKey) ?? 0;
      usedKeys.set(rangeKey, count + 1);
      const dataKey = count > 0 ? `${rangeKey}__${count}` : rangeKey;

      return {
        key: dataKey,
        rangeKey,
        label: getTimeLabel(time, tDate, locale),
        color: SERIES_COLORS[i % SERIES_COLORS.length]!,
      };
    });
  }, [locale, tDate, times]);

  const zoneLabels = useMemo(() => {
    const configured = zoneSetting?.zones ?? [];
    if (configured.length > 0) {
      return configured.map((z, i) => ({
        idx: i,
        label: z.name || `z${i + 1}`,
      }));
    }
    const first = data?.[0]?.zones ?? [];
    return first
      .slice()
      .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
      .map((_z, i) => ({ idx: i, label: `z${i + 1}` }));
  }, [data, zoneSetting?.zones]);

  const chartData = useMemo(() => {
    const zonesByRange = data ?? [];
    if (!zonesByRange.length) return [];

    const makeKey = (range: { start?: string; end?: string }) =>
      `${range.start ?? ""}__${range.end ?? ""}`;
    const rangeMap = new Map(
      zonesByRange.map(
        (item) => [makeKey(item.timeRange ?? {}), item] as const,
      ),
    );

    return zoneLabels.map((z) => {
      const row: Record<string, number | string> = { zone: z.label };
      for (let i = 0; i < seriesMeta.length; i += 1) {
        const seriesKey = seriesMeta[i]!.key;
        const zones = rangeMap.get(seriesMeta[i]!.rangeKey)?.zones ?? [];
        const ordered = zones
          .slice()
          .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
        const percent = Number(ordered[z.idx]?.percent ?? 0);
        row[seriesKey] = Number.isFinite(percent) ? percent : 0;
      }
      return row;
    });
  }, [data, seriesMeta, zoneLabels]);

  const zoneColors = useMemo(() => {
    const configured = zoneSetting?.zones ?? [];
    return zoneLabels.map(
      (z) =>
        configured[z.idx]?.color ??
        getPaceZoneColorByZone(`z${z.idx + 1}` as const),
    );
  }, [zoneLabels, zoneSetting?.zones]);

  const maxByZoneIdx = useMemo(() => {
    return chartData.map((row) => {
      let max = 0;
      for (const s of seriesMeta) {
        const v = Number(row[s.key]);
        if (Number.isFinite(v)) max = Math.max(max, v);
      }
      return max;
    });
  }, [chartData, seriesMeta]);

  const chartConfig = useMemo(() => {
    return seriesMeta.reduce((acc, s) => {
      acc[s.key] = { label: s.label, color: s.color };
      return acc;
    }, {} as ChartConfig);
  }, [seriesMeta]);

  if (error || chartData.length === 0) {
    return (
      <ChartContainer
        appearance="soft"
        title={tPage("charts.zoneDistribution.title")}
        isLoading={isLoading}
      >
        <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
          {tPaceChart("noData")}
        </div>
      </ChartContainer>
    );
  }

  const margin = { top: 12, right: 12, bottom: 26, left: 42 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, size.height - margin.top - margin.bottom);
  const slotW = plotW / Math.max(1, chartData.length);
  const seriesCount = Math.max(1, seriesMeta.length);
  const groupPad = Math.max(6, slotW * 0.16);
  const barGap = seriesCount > 1 ? 3 : 0;
  const rawBarW =
    (slotW - groupPad * 2 - barGap * (seriesCount - 1)) / seriesCount;
  const barW = Math.max(4, Math.min(48, rawBarW));
  const groupW = barW * seriesCount + barGap * (seriesCount - 1);

  const yToPx = (val: number) =>
    margin.top + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  const hoveredRow = hoverIdx != null ? chartData[hoverIdx] : null;
  const hoverX =
    hoverIdx != null ? margin.left + hoverIdx * slotW + slotW / 2 : 0;

  return (
    <ChartContainer
      appearance="soft"
      title={tPage("charts.zoneDistribution.title")}
      isLoading={isLoading}
    >
      <StyledChartContainer config={chartConfig} className="aspect-auto h-full">
        <div
          ref={ref}
          className="relative h-full w-full select-none tabular-nums"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <svg
            role="img"
            aria-label={tPage("charts.zoneDistribution.title")}
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            className="block h-full w-full overflow-visible"
          >
            {/* Horizontal grid lines & Y axis labels */}
            {Y_TICKS.map((tick) => {
              const y = yToPx(tick);
              return (
                <g key={tick}>
                  <line
                    x1={margin.left}
                    x2={margin.left + plotW}
                    y1={y}
                    y2={y}
                    stroke="var(--chart-grid)"
                    strokeDasharray="3 3"
                    strokeOpacity={0.7}
                  />
                  <text
                    x={margin.left - 8}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--muted-foreground)"
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Zone bar groups */}
            {chartData.map((row, zoneIdx) => {
              const slotLeft = margin.left + zoneIdx * slotW;
              const groupLeft = slotLeft + (slotW - groupW) / 2;
              const maxVal = Number(maxByZoneIdx[zoneIdx] ?? 0);
              const fill = zoneColors[zoneIdx] ?? tokenPalette["slate-400"];
              return (
                <g
                  key={`${String(row.zone)}-${zoneIdx}`}
                  onMouseEnter={() => setHoverIdx(zoneIdx)}
                >
                  <rect
                    x={slotLeft}
                    y={margin.top}
                    width={slotW}
                    height={plotH}
                    fill="transparent"
                  />
                  {seriesMeta.map((s, sIdx) => {
                    const v = Number(row[s.key] ?? 0);
                    const safeV = Number.isFinite(v) ? Math.max(0, v) : 0;
                    const y = yToPx(safeV);
                    const h = Math.max(0, margin.top + plotH - y);
                    const x = groupLeft + sIdx * (barW + barGap);
                    const opacity =
                      maxVal > 0 && Number.isFinite(v)
                        ? v >= maxVal - 1e-9
                          ? 1
                          : 0.6
                        : 1;
                    if (h <= 0) return null;
                    return (
                      <path
                        key={s.key}
                        d={buildRoundedRectPath(x, y, barW, h, [4, 4, 0, 0])}
                        fill={fill}
                        fillOpacity={opacity}
                      />
                    );
                  })}
                  <text
                    x={slotLeft + slotW / 2}
                    y={margin.top + plotH + 16}
                    textAnchor="middle"
                    fontSize={11}
                    fill="var(--muted-foreground)"
                  >
                    {String(row.zone)}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredRow && hoverIdx != null ? (
            <SvgTooltipPortal
              x={hoverX}
              y={margin.top + 8}
              containerWidth={size.width}
              containerHeight={size.height}
            >
              <div className="rounded-popover bg-popover p-3 shadow-popover">
                <div className="mb-2 text-sm font-medium text-popover-foreground">
                  {String(hoveredRow.zone)}
                </div>
                <div className="space-y-1 text-mobile-caption pc:text-xs">
                  {seriesMeta.map((s) => {
                    const val = Number(hoveredRow[s.key]);
                    if (!Number.isFinite(val)) return null;
                    return (
                      <div
                        key={s.key}
                        className="flex items-center justify-between gap-6"
                      >
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-sm"
                            style={{ backgroundColor: s.color }}
                          />
                          {s.label}
                        </span>
                        <span className="font-mono font-medium tabular-nums text-foreground">
                          {val.toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </SvgTooltipPortal>
          ) : null}
        </div>
      </StyledChartContainer>
    </ChartContainer>
  );
}

export default PaceZonesChart;
