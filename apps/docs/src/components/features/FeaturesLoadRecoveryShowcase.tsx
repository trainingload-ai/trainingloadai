"use client";

import { useId, useMemo, useState } from "react";
import { HeartRateIcon, LoadIcon } from "@/components/icons/client-icons";
import { cn } from "@/lib/utils";
import styles from "./features-overview.module.css";

export type FeaturesLoadRecoveryCopy = {
  loadCard: {
    eyebrow: string;
    title: string;
    viewsLabel: string;
    views: string[];
    metrics: Array<{ label: string; value: string; delta: string }>;
  };
  recoveryCard: {
    eyebrow: string;
    title: string;
    sleepLabel: string;
    sleepValue: string;
    sleepStages: Array<{ label: string; value: string }>;
    signals: Array<{ label: string; value: string; status: string }>;
  };
};

interface PmcSamplePoint {
  dateLabel: string;
  ctl: number;
  atl: number;
  tsb: number;
  tss: number;
}

/**
 * Realistic 30-day endurance build block matching apps/client PurePmcDualPanelChart:
 * mid-week threshold sessions, weekend long runs/rides, and Monday recovery dips,
 * finishing at CTL 68, ATL 74, TSB -6.
 */
const PMC_SERIES_30D: readonly PmcSamplePoint[] = [
  { dateLabel: "04/01", ctl: 58.2, atl: 55.4, tsb: 2.8, tss: 48 },
  { dateLabel: "04/02", ctl: 58.9, atl: 62.1, tsb: -3.2, tss: 92 },
  { dateLabel: "04/03", ctl: 59.1, atl: 60.4, tsb: -1.3, tss: 54 },
  { dateLabel: "04/04", ctl: 59.8, atl: 66.8, tsb: -7.0, tss: 105 },
  { dateLabel: "04/05", ctl: 59.5, atl: 61.5, tsb: -2.0, tss: 36 },
  { dateLabel: "04/06", ctl: 61.0, atl: 74.2, tsb: -13.2, tss: 148 },
  { dateLabel: "04/07", ctl: 60.7, atl: 68.0, tsb: -7.3, tss: 34 },
  { dateLabel: "04/08", ctl: 60.3, atl: 60.8, tsb: -0.5, tss: 18 },
  { dateLabel: "04/09", ctl: 61.1, atl: 67.5, tsb: -6.4, tss: 108 },
  { dateLabel: "04/10", ctl: 61.4, atl: 65.1, tsb: -3.7, tss: 56 },
  { dateLabel: "04/11", ctl: 62.2, atl: 71.8, tsb: -9.6, tss: 116 },
  { dateLabel: "04/12", ctl: 61.9, atl: 66.2, tsb: -4.3, tss: 32 },
  { dateLabel: "04/13", ctl: 63.4, atl: 78.6, tsb: -15.2, tss: 158 },
  { dateLabel: "04/14", ctl: 63.1, atl: 71.4, tsb: -8.3, tss: 30 },
  { dateLabel: "04/15", ctl: 62.7, atl: 63.9, tsb: -1.2, tss: 22 },
  { dateLabel: "04/16", ctl: 63.5, atl: 70.6, tsb: -7.1, tss: 112 },
  { dateLabel: "04/17", ctl: 63.8, atl: 68.1, tsb: -4.3, tss: 58 },
  { dateLabel: "04/18", ctl: 64.7, atl: 75.4, tsb: -10.7, tss: 124 },
  { dateLabel: "04/19", ctl: 64.3, atl: 69.0, tsb: -4.7, tss: 28 },
  { dateLabel: "04/20", ctl: 65.9, atl: 81.2, tsb: -15.3, tss: 164 },
  { dateLabel: "04/21", ctl: 65.6, atl: 73.8, tsb: -8.2, tss: 35 },
  { dateLabel: "04/22", ctl: 65.1, atl: 66.0, tsb: -0.9, tss: 16 },
  { dateLabel: "04/23", ctl: 65.9, atl: 72.5, tsb: -6.6, tss: 114 },
  { dateLabel: "04/24", ctl: 66.2, atl: 70.1, tsb: -3.9, tss: 60 },
  { dateLabel: "04/25", ctl: 67.1, atl: 77.6, tsb: -10.5, tss: 128 },
  { dateLabel: "04/26", ctl: 66.8, atl: 71.2, tsb: -4.4, tss: 30 },
  { dateLabel: "04/27", ctl: 68.1, atl: 82.0, tsb: -13.9, tss: 152 },
  { dateLabel: "04/28", ctl: 67.8, atl: 75.1, tsb: -7.3, tss: 38 },
  { dateLabel: "04/29", ctl: 68.2, atl: 77.0, tsb: -8.8, tss: 92 },
  { dateLabel: "04/30", ctl: 68.0, atl: 74.0, tsb: -6.0, tss: 58 },
];

const WINDOW_COUNTS = [7, 14, 30] as const;

const SLEEP_STAGE_BAR_COLORS = [
  "var(--visual-sleep-deep)",
  "var(--visual-sleep-core)",
  "var(--visual-sleep-rem)",
] as const;

const SLEEP_STAGE_BAR_WIDTHS = ["21%", "54%", "25%"] as const;

const RECOVERY_SPARKLINES: readonly {
  values: readonly number[];
  color: string;
  baselineBand?: readonly [number, number];
}[] = [
  // HRV personal baseline (ms) — steady balanced trend inside personal band
  {
    values: [56, 58, 61, 59, 63, 62, 66, 61, 65, 64, 67, 63, 65, 64],
    color: "var(--chart-recovery)",
    baselineBand: [58, 68],
  },
  // Resting Heart Rate (bpm) — calm slight downward adaptation
  {
    values: [49, 48, 49, 48, 47, 48, 47, 47, 46, 47, 46, 46, 47, 46],
    color: "var(--chart-danger)",
  },
  // Body Battery (/100) — healthy daily recharge peaks
  {
    values: [76, 82, 74, 85, 81, 69, 84, 89, 82, 86, 78, 87, 90, 88],
    color: "var(--chart-fitness)",
  },
  // SpO2 & low stress — stable high plateau
  {
    values: [97, 98, 98, 97, 98, 99, 98, 98, 98, 97, 98, 99, 98, 98],
    color: "var(--chart-fatigue)",
  },
];

interface Point2D {
  x: number;
  y: number;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline (matches apps/client SvgChartPrimitives)
 * so daily training load curves stay smooth without artificial overshoot.
 */
function buildMonotonePath(points: readonly Point2D[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = points[i + 1].x - points[i].x;
    const dyi = points[i + 1].y - points[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slope.push(dxi === 0 ? 0 : dyi / dxi);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slope[0];
  tangents[n - 1] = slope[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
  }

  const segments: string[] = [
    `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`,
  ];
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3;
    const cp1x = points[i].x + step;
    const cp1y = points[i].y + tangents[i] * step;
    const cp2x = points[i + 1].x - step;
    const cp2y = points[i + 1].y - tangents[i + 1] * step;
    segments.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`,
    );
  }
  return segments.join(" ");
}

function resolveTsbColor(tsb: number): string {
  if (tsb < -25) return "var(--chart-danger)";
  if (tsb <= -8) return "var(--chart-recovery)";
  if (tsb < 5) return "var(--chart-form)";
  return "var(--chart-fitness)";
}

function RecoveryMiniSparkline({
  values,
  color,
  baselineBand,
  gradientId,
}: {
  values: readonly number[];
  color: string;
  baselineBand?: readonly [number, number];
  gradientId: string;
}) {
  const width = 84;
  const height = 28;
  const padX = 3;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const allVals = baselineBand
    ? [...values, baselineBand[0], baselineBand[1]]
    : values;
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const pad = Math.max(0.5, (maxVal - minVal) * 0.16);
  const yMin = minVal - pad;
  const yMax = maxVal + pad;
  const span = Math.max(1e-4, yMax - yMin);

  const toY = (v: number) => padY + innerH - ((v - yMin) / span) * innerH;
  const points: Point2D[] = values.map((v, idx) => ({
    x: padX + (idx / Math.max(1, values.length - 1)) * innerW,
    y: toY(v),
  }));

  const linePath = buildMonotonePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(height - 1).toFixed(1)} L ${first.x.toFixed(1)} ${(height - 1).toFixed(1)} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-7 w-[84px] shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {baselineBand ? (
        <rect
          x={padX}
          y={toY(baselineBand[1])}
          width={innerW}
          height={Math.max(2, toY(baselineBand[0]) - toY(baselineBand[1]))}
          rx={2}
          fill={color}
          fillOpacity={0.1}
        />
      ) : null}
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={last.x}
        cy={last.y}
        r="2.5"
        fill={color}
        stroke="var(--surface)"
        strokeWidth="1.25"
      />
    </svg>
  );
}

const PMC_METRIC_DOT_COLORS = [
  "var(--chart-fitness)",
  "var(--chart-fatigue)",
  "var(--chart-form)",
] as const;

const PMC_METRIC_DELTA_COLORS = [
  "var(--chart-fitness)",
  "var(--chart-fatigue)",
  "var(--chart-recovery)",
] as const;

const RECOVERY_STATUS_COLORS = [
  "var(--chart-recovery)",
  "var(--chart-fitness)",
  "var(--chart-recovery)",
  "var(--muted-foreground)",
] as const;

export function FeaturesLoadRecoveryShowcase({
  copy,
}: {
  copy: FeaturesLoadRecoveryCopy;
}) {
  const uid = useId().replace(/:/g, "");
  const [windowIndex, setWindowIndex] = useState<number>(2); // Default: 30d

  const visiblePoints = useMemo(() => {
    const count = WINDOW_COUNTS[windowIndex] ?? 30;
    return PMC_SERIES_30D.slice(-count);
  }, [windowIndex]);

  // Dual-panel SVG coordinate geometry (no inner card box — drawn directly on single-layer surface)
  const chart = useMemo(() => {
    const W = 440;
    const padL = 6;
    const padR = 6;
    const plotW = W - padL - padR;

    // Top panel: TSS bars + CTL area/line + ATL line
    const topY0 = 8;
    const topH = 104;
    const topY1 = topY0 + topH;

    // Bottom panel: TSB zero-axis + optimal band + bars + form line
    const botY0 = 128;
    const botH = 44;
    const botY1 = botY0 + botH;

    const n = visiblePoints.length;
    const stepX = plotW / Math.max(1, n - 1);
    const xAt = (i: number) => padL + (n <= 1 ? plotW / 2 : i * stepX);

    const loadValues = visiblePoints.flatMap((p) => [p.ctl, p.atl]);
    const yMinTop = Math.floor((Math.min(...loadValues) - 6) / 10) * 10;
    const yMaxTop = Math.ceil((Math.max(...loadValues) + 5) / 10) * 10;
    const spanTop = Math.max(10, yMaxTop - yMinTop);
    const yTop = (v: number) => topY1 - ((v - yMinTop) / spanTop) * topH;

    const maxTss = 185;
    const tssBarWidth = Math.max(3, Math.min(8, (plotW / Math.max(n, 7)) * 0.44));

    const ctlPts: Point2D[] = visiblePoints.map((p, i) => ({
      x: xAt(i),
      y: yTop(p.ctl),
    }));
    const atlPts: Point2D[] = visiblePoints.map((p, i) => ({
      x: xAt(i),
      y: yTop(p.atl),
    }));

    const ctlLine = buildMonotonePath(ctlPts);
    const atlLine = buildMonotonePath(atlPts);
    const ctlArea = `${ctlLine} L ${ctlPts[n - 1].x.toFixed(1)} ${topY1} L ${ctlPts[0].x.toFixed(1)} ${topY1} Z`;

    const tssBars = visiblePoints.map((p, i) => {
      const barH = Math.max(2, (p.tss / maxTss) * (topH * 0.62));
      return {
        x: xAt(i) - tssBarWidth / 2,
        y: topY1 - barH,
        w: tssBarWidth,
        h: barH,
      };
    });

    const topGridTicks = [yMinTop, Math.round((yMinTop + yMaxTop) / 2), yMaxTop];

    // Bottom TSB panel domain: [-20, 8]
    const tsbMin = -20;
    const tsbMax = 8;
    const tsbSpan = tsbMax - tsbMin;
    const yBot = (v: number) => botY1 - ((v - tsbMin) / tsbSpan) * botH;
    const zeroY = yBot(0);
    const optimalTopY = yBot(-8);
    const optimalBotY = yBot(-18);

    const tsbPts: Point2D[] = visiblePoints.map((p, i) => ({
      x: xAt(i),
      y: yBot(p.tsb),
    }));
    const tsbLine = buildMonotonePath(tsbPts);
    const tsbBars = visiblePoints.map((p, i) => {
      const py = yBot(p.tsb);
      return {
        x: xAt(i) - tssBarWidth / 2,
        y: Math.min(py, zeroY),
        w: tssBarWidth,
        h: Math.max(1.5, Math.abs(py - zeroY)),
        color: resolveTsbColor(p.tsb),
      };
    });

    // 4 clean evenly spaced date ticks
    const tickIndices =
      n <= 7
        ? [0, 2, 4, n - 1]
        : [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1];
    const dateTicks: Array<{
      x: number;
      label: string;
      anchor: "start" | "middle" | "end";
    }> = tickIndices.map((idx) => ({
      x: xAt(idx),
      label: visiblePoints[idx]?.dateLabel ?? "",
      anchor: idx === 0 ? "start" : idx === n - 1 ? "end" : "middle",
    }));

    return {
      W,
      H: 190,
      padL,
      padR,
      topY1,
      botY1,
      ctlPts,
      atlPts,
      ctlLine,
      atlLine,
      ctlArea,
      tssBars,
      topGridTicks,
      yTop,
      zeroY,
      optimalTopY,
      optimalBotY,
      tsbLine,
      tsbBars,
      dateTicks,
    };
  }, [visiblePoints]);

  const ctlGradId = `${uid}-pmc-ctl-fill`;

  return (
    <div className="mt-10 grid gap-6 md:mt-14 lg:grid-cols-2 lg:gap-8">
      {/* Left Card: Single-layer borderless client-authentic PMC Dual-Panel Card (padding: 20px, 0 border, 0 nested box) */}
      <article
        className={`${styles.tonalTile} flex min-w-0 flex-col justify-between p-5`}
        data-testid="features-pmc-card"
      >
        <div>
          {/* Compact client metric header + interactive 7d | 14d | 30d segmented capsule */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-start gap-x-5 gap-y-2.5 sm:gap-x-6">
              {copy.loadCard.metrics.map((metric, idx) => (
                <div key={metric.label} className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          PMC_METRIC_DOT_COLORS[idx] ?? "var(--chart-fitness)",
                      }}
                    />
                    <span>{metric.label}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5">
                    <span className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                      {metric.value}
                    </span>
                    <span
                      className="font-mono text-[11px] font-semibold tabular-nums"
                      style={{
                        color:
                          PMC_METRIC_DELTA_COLORS[idx] ?? "var(--chart-fitness)",
                      }}
                    >
                      {metric.delta}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div
              role="group"
              aria-label={copy.loadCard.viewsLabel}
              className="inline-flex items-center gap-0.5 rounded-control bg-muted/85 p-0.5"
            >
              {copy.loadCard.views.map((windowLabel, idx) => {
                const isSelected = idx === windowIndex;
                return (
                  <button
                    key={windowLabel}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setWindowIndex(idx)}
                    className={cn(
                      "rounded-compact px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isSelected
                        ? "bg-card text-foreground shadow-card"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {windowLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct-on-surface dual-panel PMC chart (TSS bars + CTL area/spline + ATL spline + TSB zero-axis panel) */}
          <div aria-hidden="true" className="mt-5">
            <svg
              viewBox={`0 0 ${chart.W} ${chart.H}`}
              className="h-[196px] w-full overflow-visible"
              fill="none"
            >
              <defs>
                <linearGradient id={ctlGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="var(--chart-fitness)"
                    stopOpacity="0.22"
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--chart-fitness)"
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>

              {/* Top panel subtle horizontal gridlines & inner ticks */}
              {chart.topGridTicks.map((tick) => {
                const y = chart.yTop(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={chart.padL}
                      x2={chart.W - chart.padR}
                      y1={y}
                      y2={y}
                      stroke="var(--chart-grid)"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={chart.padL + 2}
                      y={y - 3}
                      fontSize="9.5"
                      fill="var(--muted-foreground)"
                      fillOpacity="0.65"
                      className="font-mono tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Daily training load (TSS) subtle background bars */}
              {chart.tssBars.map((bar, i) => (
                <rect
                  key={`tss-${i}`}
                  x={bar.x}
                  y={bar.y}
                  width={bar.w}
                  height={bar.h}
                  rx="1.5"
                  fill="var(--chart-actual)"
                  fillOpacity="0.16"
                />
              ))}

              {/* CTL (Fitness) smooth area fill & spline */}
              <path d={chart.ctlArea} fill={`url(#${ctlGradId})`} />
              <path
                d={chart.ctlLine}
                stroke="var(--chart-fitness)"
                strokeWidth="2.15"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* ATL (Fatigue) smooth responsive spline */}
              <path
                d={chart.atlLine}
                stroke="var(--chart-fatigue)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Endpoint dots matching client styling */}
              <circle
                cx={chart.atlPts[chart.atlPts.length - 1].x}
                cy={chart.atlPts[chart.atlPts.length - 1].y}
                r="3"
                fill="var(--chart-fatigue)"
                stroke="var(--surface)"
                strokeWidth="1.5"
              />
              <circle
                cx={chart.ctlPts[chart.ctlPts.length - 1].x}
                cy={chart.ctlPts[chart.ctlPts.length - 1].y}
                r="3.5"
                fill="var(--chart-fitness)"
                stroke="var(--surface)"
                strokeWidth="1.5"
              />

              {/* Bottom panel: TSB optimal zone band + zero reference line + bars + form spline */}
              <rect
                x={chart.padL}
                y={chart.optimalTopY}
                width={chart.W - chart.padL - chart.padR}
                height={Math.max(2, chart.optimalBotY - chart.optimalTopY)}
                rx="2"
                fill="var(--chart-recovery)"
                fillOpacity="0.1"
              />
              <line
                x1={chart.padL}
                x2={chart.W - chart.padR}
                y1={chart.zeroY}
                y2={chart.zeroY}
                stroke="var(--muted-foreground)"
                strokeOpacity="0.32"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={chart.padL + 2}
                y={chart.zeroY - 3}
                fontSize="9"
                fill="var(--muted-foreground)"
                fillOpacity="0.65"
                className="font-mono tabular-nums"
              >
                0
              </text>

              {chart.tsbBars.map((bar, i) => (
                <rect
                  key={`tsb-${i}`}
                  x={bar.x}
                  y={bar.y}
                  width={bar.w}
                  height={bar.h}
                  rx="1.25"
                  fill={bar.color}
                  fillOpacity="0.42"
                />
              ))}
              <path
                d={chart.tsbLine}
                stroke="var(--chart-form)"
                strokeWidth="1.45"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Date axis labels */}
              {chart.dateTicks.map((tick, idx) => (
                <text
                  key={`${tick.label}-${idx}`}
                  x={tick.x}
                  y={chart.H - 2}
                  textAnchor={tick.anchor}
                  fontSize="9.5"
                  fill="var(--muted-foreground)"
                  fillOpacity="0.68"
                  className="font-mono tabular-nums"
                >
                  {tick.label}
                </text>
              ))}
            </svg>
          </div>
        </div>

        <div className="mt-5 border-t border-divider pt-4">
          <h3 className="inline-flex items-center gap-2 font-display text-base font-bold tracking-[-0.015em] text-foreground sm:text-lg">
            <LoadIcon
              className="size-4 shrink-0"
              style={{ color: "var(--chart-fitness)" }}
              aria-hidden="true"
            />
            <span>{copy.loadCard.eyebrow}</span>
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">
            {copy.loadCard.title}
          </p>
        </div>
      </article>

      {/* Right Card: Single-layer borderless 24x7 Recovery Card (padding: 20px, 0 border, 0 nested boxes) */}
      <article
        className={`${styles.tonalTile} flex min-w-0 flex-col justify-between p-5`}
        data-testid="features-recovery-card"
      >
        <div>
          {/* Top Sleep Stage Segmented Bar directly on card surface (no nested box) */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {copy.recoveryCard.sleepLabel}
              </span>
              <span className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {copy.recoveryCard.sleepValue}
              </span>
            </div>

            <div
              aria-hidden="true"
              className="mt-3 flex h-3.5 w-full gap-[2px] overflow-hidden rounded-compact bg-track"
            >
              {copy.recoveryCard.sleepStages.map((stage, index) => (
                <span
                  key={stage.label}
                  className="h-full first:rounded-l-compact last:rounded-r-compact"
                  style={{
                    width: SLEEP_STAGE_BAR_WIDTHS[index] ?? "33%",
                    backgroundColor:
                      SLEEP_STAGE_BAR_COLORS[index] ??
                      "var(--visual-sleep-core)",
                  }}
                />
              ))}
            </div>

            <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
              {copy.recoveryCard.sleepStages.map((stage, index) => (
                <span
                  key={stage.label}
                  className="inline-flex items-center gap-1.5 text-muted-foreground tabular-nums"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{
                      backgroundColor:
                        SLEEP_STAGE_BAR_COLORS[index] ??
                        "var(--visual-sleep-core)",
                    }}
                  />
                  <span>{stage.label}</span>
                  <span className="font-semibold text-foreground">
                    {stage.value}
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* Minimal borderless 2x2 recovery metrics separated by hairline dividers + smooth sparklines (no inner boxes) */}
          <div className="mt-5 grid grid-cols-1 divide-y divide-divider border-t border-divider sm:grid-cols-2 sm:divide-y-0">
            {copy.recoveryCard.signals.map((signal, idx) => {
              const spark =
                RECOVERY_SPARKLINES[idx] ?? RECOVERY_SPARKLINES[0];
              const isSecondRow = idx >= 2;
              const isRightCol = idx % 2 === 1;
              return (
                <div
                  key={signal.label}
                  className={cn(
                    "flex items-center justify-between gap-3 py-3.5",
                    isSecondRow && "sm:border-t sm:border-divider",
                    isRightCol ? "sm:border-l sm:border-divider sm:pl-4" : "sm:pr-4",
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium text-muted-foreground">
                      {signal.label}
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="whitespace-nowrap font-display text-base font-bold text-foreground tabular-nums">
                        {signal.value}
                      </span>
                      <span
                        className="shrink-0 text-[11px] font-semibold"
                        style={{
                          color:
                            RECOVERY_STATUS_COLORS[idx] ??
                            "var(--chart-recovery)",
                        }}
                      >
                        {signal.status}
                      </span>
                    </div>
                  </div>
                  <RecoveryMiniSparkline
                    values={spark.values}
                    color={spark.color}
                    baselineBand={spark.baselineBand}
                    gradientId={`${uid}-recovery-spark-${idx}`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 border-t border-divider pt-4">
          <h3 className="inline-flex items-center gap-2 font-display text-base font-bold tracking-[-0.015em] text-foreground sm:text-lg">
            <HeartRateIcon
              className="size-4 shrink-0"
              style={{ color: "var(--chart-recovery)" }}
              aria-hidden="true"
            />
            <span>{copy.recoveryCard.eyebrow}</span>
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">
            {copy.recoveryCard.title}
          </p>
        </div>
      </article>
    </div>
  );
}
