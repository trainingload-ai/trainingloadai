"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { useChartPalette } from "@/hooks/useChartPalette";
import {
  computePmcLoadBarAxisMax,
  computeTsbPanelDomain,
  resolveTsbBarColor,
} from "@/app/[locale]/(main)/_home/components/pmc-dual-panel-model";
import {
  SimpleUplotChart,
  type SimpleUplotRefLine,
  type SimpleUplotSeries,
  type SimpleUplotXBand,
  type SimpleUplotYBand,
} from "@/components/charts/uplot/SimpleUplotChart";
import { MinimalTooltipCard } from "./MetricCardShell";

export interface PurePmcDualPanelPoint {
  key: string;
  label: string;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  load: number | null;
  projected?: boolean;
}

export function PurePmcDualPanelChart({
  points,
  density = "page",
  heightPx,
  labels,
  optimalTsbBand = [-30, -10],
}: {
  points: PurePmcDualPanelPoint[];
  density?: "page" | "embedded";
  heightPx?: number;
  optimalTsbBand?: [number, number];
  labels: {
    ctl: string;
    atl: string;
    tsb: string;
    load: string;
    loadUnit?: string;
    tsbPanelTitle: string;
    optimalBandLabel: string;
  };
}) {
  const [hoveredPanel, setHoveredPanel] = useState<"top" | "bottom" | null>(
    null,
  );
  const { colors } = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const syncKey = `pure-pmc-dual-${uid}`;

  const chartData = useMemo(
    () =>
      points.map((pt) => ({
        ...pt,
        ctlSolid: pt.projected ? null : pt.ctl,
        atlSolid: pt.projected ? null : pt.atl,
        ctlProjected: pt.projected ? pt.ctl : null,
        atlProjected: pt.projected ? pt.atl : null,
      })),
    [points],
  );

  // Bridge projection lines smoothly from the last historical point
  const bridgedData = useMemo(() => {
    const firstProjIdx = chartData.findIndex((p) => p.projected);
    if (firstProjIdx <= 0) return chartData;
    return chartData.map((row, idx) =>
      idx === firstProjIdx - 1
        ? { ...row, ctlProjected: row.ctl, atlProjected: row.atl }
        : row,
    );
  }, [chartData]);

  const projectedIndices = useMemo(() => {
    const first = points.findIndex((p) => p.projected);
    if (first < 0) return null;
    let last = first;
    for (let i = points.length - 1; i >= first; i--) {
      if (points[i].projected) {
        last = i;
        break;
      }
    }
    return { first, last };
  }, [points]);

  const tsbDomain = useMemo(
    () =>
      computeTsbPanelDomain(
        points.flatMap((p) => (p.tsb != null ? [p.tsb] : [])),
      ),
    [points],
  );
  const loadAxisMax = useMemo(
    () =>
      computePmcLoadBarAxisMax(
        points.flatMap((p) => (p.load != null ? [p.load] : [])),
      ),
    [points],
  );

  const isCompact = density === "embedded";
  const resolvedHeight = heightPx ?? (isCompact ? 210 : 260);
  const [bandLow, bandHigh] = optimalTsbBand;

  const xValues = useMemo(
    () => bridgedData.map((_, idx) => idx),
    [bridgedData],
  );
  const xLabels = useMemo(
    () => bridgedData.map((pt) => pt.label),
    [bridgedData],
  );

  const topSeries = useMemo<SimpleUplotSeries[]>(() => {
    const list: SimpleUplotSeries[] = [
      {
        key: "load",
        label: labels.load,
        values: bridgedData.map((pt) => pt.load),
        type: "bars",
        scale: "y2",
        color: colors.actual,
        ...overviewBars,
        // Keep the load backdrop lighter than the fitness and fatigue lines.
        fillOpacity: 0.27,
        gradientBottomOpacity: 0.105,
        barMaxWidth: 10,
      },
      {
        key: "ctlSolid",
        label: labels.ctl,
        values: bridgedData.map((pt) => pt.ctlSolid),
        type: "area",
        scale: "y",
        color: colors.fitness,
        width: 2,
        fillOpacity: 0.18,
        gradientBottomOpacity: 0,
        spline: true,
      },
      {
        key: "atlSolid",
        label: labels.atl,
        values: bridgedData.map((pt) => pt.atlSolid),
        type: "line",
        scale: "y",
        color: colors.fatigue,
        width: 1.75,
        spline: true,
      },
    ];
    if (projectedIndices) {
      list.push(
        {
          key: "ctlProjected",
          label: labels.ctl,
          values: bridgedData.map((pt) => pt.ctlProjected),
          type: "line",
          scale: "y",
          color: colors.fitness,
          width: 2,
          dash: [4, 3],
          spline: true,
        },
        {
          key: "atlProjected",
          label: labels.atl,
          values: bridgedData.map((pt) => pt.atlProjected),
          type: "line",
          scale: "y",
          color: colors.fatigue,
          width: 1.5,
          dash: [4, 3],
          spline: true,
        },
      );
    }
    return list;
  }, [
    bridgedData,
    colors.actual,
    colors.fatigue,
    colors.fitness,
    labels.atl,
    labels.ctl,
    labels.load,
    projectedIndices,
  ]);

  const topXBands = useMemo<SimpleUplotXBand[] | undefined>(
    () =>
      projectedIndices
        ? [
            {
              x1: projectedIndices.first,
              x2: projectedIndices.last,
              fill: colors.fitness,
              opacity: 0.06,
            },
          ]
        : undefined,
    [colors.fitness, projectedIndices],
  );

  const bottomSeries = useMemo<SimpleUplotSeries[]>(
    () => [
      {
        key: "tsbBar",
        label: labels.tsb,
        values: bridgedData.map((pt) => pt.tsb),
        type: "bars",
        color: colors.form,
        barColors: bridgedData.map((entry) =>
          entry.tsb != null ? resolveTsbBarColor(entry.tsb, colors) : colors.form,
        ),
        barOpacities: bridgedData.map((entry) =>
          entry.projected ? 0.25 : 0.45,
        ),
        ...overviewBars,
        gradientBottomOpacity: 0.175,
        barMaxWidth: 8,
      },
      {
        key: "tsbLine",
        label: labels.tsb,
        values: bridgedData.map((pt) => pt.tsb),
        type: "line",
        color: colors.form,
        width: 1.5,
        spline: true,
      },
    ],
    [bridgedData, colors, labels.tsb],
  );

  const bottomYBands = useMemo<SimpleUplotYBand[]>(() => {
    const bands: SimpleUplotYBand[] = [
      {
        y1: bandLow,
        y2: bandHigh,
        fill: colors.recovery,
        opacity: 0.12,
      },
    ];
    if (tsbDomain[0] < bandLow) {
      bands.push({
        y1: tsbDomain[0],
        y2: bandLow,
        fill: colors.danger,
        opacity: 0.08,
      });
    }
    return bands;
  }, [bandHigh, bandLow, colors.danger, colors.recovery, tsbDomain]);

  const bottomRefLines = useMemo<SimpleUplotRefLine[]>(
    () => [
      {
        y: 0,
        stroke: "var(--muted-foreground)",
        dash: [3, 3],
        opacity: 0.35,
      },
    ],
    [],
  );

  const renderUnifiedTooltip = useCallback(
    (idx: number) => {
      const pt = bridgedData[idx];
      if (!pt) return null;
      const fmt = (v: number | null) =>
        v == null ? "—" : Number.isInteger(v) ? String(v) : v.toFixed(1);
      return (
        <MinimalTooltipCard
          compact={isCompact}
          header={pt.key}
          rows={[
            { label: labels.ctl, value: fmt(pt.ctl), color: colors.fitness },
            { label: labels.atl, value: fmt(pt.atl), color: colors.fatigue },
            { label: labels.tsb, value: fmt(pt.tsb), color: colors.form },
            {
              label: labels.load,
              value:
                pt.load != null
                  ? `${Math.round(pt.load)} ${labels.loadUnit ?? "TSS"}`
                  : "—",
              color: colors.actual,
            },
          ]}
        />
      );
    },
    [
      bridgedData,
      colors.actual,
      colors.fatigue,
      colors.fitness,
      colors.form,
      isCompact,
      labels.atl,
      labels.ctl,
      labels.load,
      labels.loadUnit,
      labels.tsb,
    ],
  );

  return (
    <div
      className="flex max-h-full min-h-0 w-full flex-col gap-1"
      style={{ height: resolvedHeight }}
      onMouseLeave={() => setHoveredPanel(null)}
    >
      {/* Top panel: TSS bars + CTL/ATL curves */}
      <div
        className="min-h-0 flex-[3]"
        onMouseEnter={() => setHoveredPanel("top")}
      >
        <SimpleUplotChart
          testId="pmc-dual-top-panel"
          xValues={xValues}
          xLabels={xLabels}
          hideXAxis
          series={topSeries}
          xBands={topXBands}
          syncKey={syncKey}
          yAxis={{
            side: "inner",
            tickCount: isCompact ? 3 : 4,
            formatTick: (v) => String(Math.round(v)),
          }}
          y2Axis={{
            side: "none",
            domain: [0, loadAxisMax],
          }}
          padding={[6, 4, 2, 4]}
          showTooltip={hoveredPanel !== "bottom"}
          renderTooltip={renderUnifiedTooltip}
        />
      </div>

      {/* Bottom panel: independent TSB axis with optimal & danger bands */}
      <div
        className="flex min-h-0 flex-[2] flex-col"
        onMouseEnter={() => setHoveredPanel("bottom")}
      >
        <div className="flex items-center justify-between px-1 text-caption leading-none text-muted-foreground">
          <span>{labels.tsbPanelTitle}</span>
          <span>{labels.optimalBandLabel}</span>
        </div>
        <div className="min-h-0 flex-1">
          <SimpleUplotChart
            testId="pmc-dual-bottom-panel"
            xValues={xValues}
            xLabels={xLabels}
            xAxisSize={22}
            xAxisSpace={isCompact ? 60 : 56}
            series={bottomSeries}
            yBands={bottomYBands}
            refLines={bottomRefLines}
            syncKey={syncKey}
            yAxis={{
              side: "inner",
              domain: tsbDomain,
              ticks: isCompact ? [-30, 0, 10] : [-30, -10, 0, 10],
              formatTick: (v) => String(Math.round(v)),
            }}
            padding={[4, 4, 2, 4]}
            showTooltip={hoveredPanel === "bottom"}
            renderTooltip={renderUnifiedTooltip}
          />
        </div>
      </div>
    </div>
  );
}
