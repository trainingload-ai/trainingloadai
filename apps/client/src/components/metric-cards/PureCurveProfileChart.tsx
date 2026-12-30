"use client";

import { useId, useMemo, useState } from "react";
import type { CurveProfileBody } from "@shared/coach-metric-card";
import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import {
  buildAreaPath,
  buildMonotonePath,
  computeNiceTicks,
  selectTickIndices,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import { MinimalTooltipCard } from "./MetricCardShell";
import { resolveMetricColorToken } from "./metric-card-color";
import { analyzePowerProfileFromCurveBody } from "./power-profile-model";
import {
  PowerProfileBadgePopover,
  PurePowerProfileBandChart,
  PurePowerProfileTable,
  type PowerProfileCopy,
} from "./PurePowerProfileChart";

function formatPaceSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

export function computeCurveComparisonDeltaPct(
  currentValue: number | null | undefined,
  comparisonValue: number | null | undefined,
  yAxisReversed = false,
): number | null {
  if (
    currentValue == null ||
    comparisonValue == null ||
    !Number.isFinite(currentValue) ||
    !Number.isFinite(comparisonValue) ||
    currentValue <= 0 ||
    comparisonValue <= 0
  ) {
    return null;
  }
  // For reversed pace axes (lower seconds = faster), invert the sign so negative
  // always indicates slower/below PB and 0% means matching PB.
  const rawPct = yAxisReversed
    ? ((comparisonValue - currentValue) / comparisonValue) * 100
    : ((currentValue - comparisonValue) / comparisonValue) * 100;
  return Number.isFinite(rawPct) ? rawPct : null;
}

export function formatCurveComparisonDeltaPct(deltaPct: number): string {
  const rounded = Math.round(deltaPct * 10) / 10;
  if (Math.abs(rounded) < 0.05) return "0.0%";
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

export interface CurveInlineAnnotation {
  key: string;
  label: string;
  compactLabel?: string;
}

const CANONICAL_POWER_ANNOTATIONS = ["5s", "1m", "5m", "20m", "60m"] as const;
const CANONICAL_HR_ANNOTATIONS = ["1m", "5m", "20m", "60m"] as const;
const CANONICAL_RUN_PACE_ANNOTATIONS = ["1k", "1mi", "5k", "10k", "21.1k"] as const;
const CANONICAL_SWIM_PACE_ANNOTATIONS = [
  "100m",
  "400m_swim",
  "400m",
  "1500m_swim",
  "1500m",
] as const;

export function deriveDefaultCurveAnnotations(
  body: CurveProfileBody,
): CurveInlineAnnotation[] {
  if (body.curveVariant !== "area") return [];
  const validSegments = body.segments.filter(
    (seg): seg is typeof seg & { value: number } =>
      seg.value != null && Number.isFinite(seg.value),
  );
  if (validSegments.length === 0) return [];

  const byKey = new Map(validSegments.map((s) => [s.key, s]));
  const unitLower = (body.valueUnit || "").trim().toLowerCase();
  const isSwimPace = unitLower.includes("100");

  let preferredKeys: readonly string[] = [];
  if (body.valueFormat === "pace_sec") {
    preferredKeys = isSwimPace
      ? CANONICAL_SWIM_PACE_ANNOTATIONS
      : CANONICAL_RUN_PACE_ANNOTATIONS;
  } else if (unitLower === "w" || unitLower === "watts") {
    preferredKeys = CANONICAL_POWER_ANNOTATIONS;
  } else if (unitLower === "bpm") {
    preferredKeys = CANONICAL_HR_ANNOTATIONS;
  }

  let selected = preferredKeys
    .map((key) => byKey.get(key))
    .filter((s): s is (typeof validSegments)[number] => s != null);

  if (body.valueFormat === "pace_sec" && selected.length > 4) {
    selected = selected.filter((s) => s.key !== "1mi").slice(0, 4);
  }

  if (selected.length === 0) {
    if (validSegments.length <= 4) {
      selected = validSegments;
    } else {
      const last = validSegments.length - 1;
      const picks = new Set([
        0,
        Math.round(last / 3),
        Math.round((last * 2) / 3),
        last,
      ]);
      selected = validSegments.filter((_, idx) => picks.has(idx));
    }
  }

  return selected.map((seg) => {
    if (body.valueFormat === "pace_sec") {
      const text = formatPaceSec(seg.value);
      return { key: seg.key, label: text };
    }
    if (unitLower === "w" || unitLower === "watts") {
      const rounded = Math.round(seg.value);
      return {
        key: seg.key,
        label: `${rounded} W`,
        compactLabel: `${rounded}W`,
      };
    }
    if (unitLower === "bpm") {
      const rounded = Math.round(seg.value);
      return {
        key: seg.key,
        label: `${rounded} bpm`,
        compactLabel: String(rounded),
      };
    }
    return {
      key: seg.key,
      label: seg.displayValue || String(Math.round(seg.value)),
    };
  });
}

export function PureCurveProfileChart({
  body,
  density = "page",
  heightPx,
  annotations,
  autoAnnotate = false,
  inlineRightAxis = false,
  powerProfileCopy,
  highlightedKey = null,
  onHoverKeyChange,
  labels,
}: {
  body: CurveProfileBody;
  density?: "page" | "embedded";
  heightPx?: number;
  annotations?: readonly CurveInlineAnnotation[];
  autoAnnotate?: boolean;
  inlineRightAxis?:boolean;
  powerProfileCopy?: PowerProfileCopy;
  highlightedKey?: string | null;
  onHoverKeyChange?: (key: string | null) => void;
  labels: {
    profile: string;
    level: string;
    value: string;
    primary: string;
    comparison?: string;
    comparisonDelta?: string;
  };
}) {
  const palette = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const gradId = `pureCurveFill-${uid}`;
  const isCompact = density === "embedded";
  const effectiveAnnotations = useMemo(() => {
    if (annotations && annotations.length > 0) return annotations;
    if (autoAnnotate) return deriveDefaultCurveAnnotations(body);
    return undefined;
  }, [annotations, autoAnnotate, body]);
  const hasAnnotations = Boolean(
    effectiveAnnotations && effectiveAnnotations.length > 0,
  );
  const resolvedHeight =
    heightPx ?? (isCompact ? (hasAnnotations ? 172 : 156) : 200);
  const { ref, size } = useSvgChartSize(420, resolvedHeight);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [profileViewMode, setProfileViewMode] = useState<"chart" | "table">(
    "chart",
  );

  const profileAnalysis = useMemo(
    () =>
      body.curveVariant === "profile_bars"
        ? analyzePowerProfileFromCurveBody(body)
        : null,
    [body],
  );

  const strokeColor = resolveMetricColorToken(
    body.segments[0]?.colorToken ?? (body.yAxisReversed ? "speed" : "power"),
    palette,
  );
  const hasComparison = useMemo(
    () => body.segments.some((s) => s.comparisonValue != null),
    [body.segments],
  );
  const chartData = useMemo(
    () =>
      body.segments.map((seg) => ({
        key: seg.key,
        label: seg.label,
        value: seg.value,
        comparisonValue: seg.comparisonValue ?? null,
        displayValue: seg.displayValue,
        accessoryText: seg.accessoryText,
      })),
    [body.segments],
  );

  if (body.curveVariant === "profile_bars") {
    if (profileAnalysis && powerProfileCopy) {
      return (
        <div
          data-testid="coach-power-profile-view"
          className="flex min-h-0 flex-1 flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <PowerProfileBadgePopover
              analysis={profileAnalysis}
              copy={powerProfileCopy}
            />
            <div
              role="group"
              aria-label={labels.primary}
              data-testid="power-profile-mode-toggle"
              className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption"
            >
              {(["chart", "table"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={profileViewMode === mode}
                  onClick={() => setProfileViewMode(mode)}
                  className={cn(
                    "rounded-control px-2 py-1 transition-all",
                    profileViewMode === mode
                      ? "bg-card font-medium text-foreground shadow-card"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode === "chart"
                    ? powerProfileCopy.viewChart
                    : powerProfileCopy.viewTable}
                </button>
              ))}
            </div>
          </div>
          {profileViewMode === "table" ? (
            <div data-testid="power-profile-reference-table">
              <PurePowerProfileTable
                analysis={profileAnalysis}
                copy={powerProfileCopy}
              />
            </div>
          ) : (
            <PurePowerProfileBandChart
              analysis={profileAnalysis}
              copy={powerProfileCopy}
              title={labels.primary}
              density={density}
            />
          )}
        </div>
      );
    }

    return (
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-control",
          !isCompact && "h-full",
        )}
      >
        <div className="grid shrink-0 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_60px] items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground">
          <div>{labels.profile}</div>
          <div>{labels.level}</div>
          <div className="text-right">{labels.value}</div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {body.segments.map((seg) => {
            const color = resolveMetricColorToken(seg.colorToken, palette);
            const safePct = Math.min(100, Math.max(0, seg.percentOfMax ?? 0));
            const barText = seg.accessoryText || `${Math.round(safePct)}%`;
            return (
              <div
                key={seg.key}
                className="relative grid min-h-0 flex-1 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_60px] items-center bg-card px-2 py-1 text-caption"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-0 opacity-[0.04] dark:opacity-[0.08]"
                  style={{ backgroundColor: color }}
                />
                <div className="relative z-[1] flex min-w-0 items-center gap-2 pr-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium leading-tight text-foreground">
                      {seg.label}
                    </div>
                    {seg.subtitle ? (
                      <div className="truncate text-caption leading-tight text-muted-foreground">
                        {seg.subtitle}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="relative z-[1] pr-2">
                  <ZoneProgressBar
                    percent={safePct}
                    color={color}
                    ariaLabel={`${seg.label} ${barText}`}
                    valueLabel={barText}
                  />
                </div>
                <div className="relative z-[1] text-right text-caption font-medium tabular-nums text-foreground">
                  {seg.displayValue}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const allVals = chartData.flatMap((d) => [
    ...(d.value != null && Number.isFinite(d.value) ? [d.value] : []),
    ...(d.comparisonValue != null && Number.isFinite(d.comparisonValue)
      ? [d.comparisonValue]
      : []),
  ]);
  const rawMin = allVals.length ? Math.min(...allVals) : 0;
  const rawMax = allVals.length ? Math.max(...allVals) : 100;
  const padLo = body.yAxisReversed ? 15 : 10;
  const padHi = body.yAxisReversed ? 15 : 5;
  const { min: yMin, max: yMax, ticks: yTicks } = computeNiceTicks(
    rawMin - padLo,
    rawMax + padHi,
    isCompact ? 3 : 4,
  );
  const ySpan = Math.max(1e-6, yMax - yMin);

  const formatTick = (tick: number) =>
    body.valueFormat === "pace_sec" ? formatPaceSec(tick) : String(Math.round(tick));
  // A 10px tabular digit is at most 0.7em. Keep the last point clear of the
  // longest formatted label while extending the grid to the card edge.
  const labelClearance = Math.max(12, ...yTicks.map(t => formatTick(t).length * 7)) + 6;
  const margin = {
    top: hasAnnotations ? 28 : 14,
    right: inlineRightAxis ? labelClearance : hasAnnotations ? 16 : 12,
    bottom: 22,
    left: inlineRightAxis ? 16 : hasAnnotations ? 12 : 10,
  };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, resolvedHeight - margin.top - margin.bottom);

  const xPos = (idx: number) =>
    chartData.length <= 1
      ? margin.left + plotW / 2
      : margin.left + (idx / (chartData.length - 1)) * plotW;

  const yPos = (val: number) => {
    const ratio = (val - yMin) / ySpan;
    return body.yAxisReversed
      ? margin.top + ratio * plotH
      : margin.top + plotH - ratio * plotH;
  };

  const primaryPoints = chartData.map((d, idx) =>
    d.value != null && Number.isFinite(d.value)
      ? { x: xPos(idx), y: yPos(d.value) }
      : null,
  );
  const comparisonPoints = hasComparison
    ? chartData.map((d, idx) =>
        d.comparisonValue != null && Number.isFinite(d.comparisonValue)
          ? { x: xPos(idx), y: yPos(d.comparisonValue) }
          : null,
      )
    : [];

  const areaPath = buildAreaPath(primaryPoints, margin.top + plotH, true);
  const linePath = buildMonotonePath(primaryPoints);
  const compPath = hasComparison ? buildMonotonePath(comparisonPoints) : "";

  const xTickIndices = isCompact
    ? selectTickIndices(chartData.length, plotW, 44, true)
    : chartData.map((_, i) => i);

  const linkedIdx = useMemo(() => {
    if (!highlightedKey) return null;
    const found = chartData.findIndex((d) => d.key === highlightedKey);
    return found >= 0 ? found : null;
  }, [chartData, highlightedKey]);

  const effectiveIdx = hoverIdx ?? linkedIdx;
  const hoveredPoint = effectiveIdx != null ? chartData[effectiveIdx] : null;
  const activeSvgPt = effectiveIdx != null ? primaryPoints[effectiveIdx] : null;
  const activeCompPt =
    effectiveIdx != null ? comparisonPoints[effectiveIdx] ?? null : null;
  const activeDeltaPct = hoveredPoint
    ? computeCurveComparisonDeltaPct(
        hoveredPoint.value,
        hoveredPoint.comparisonValue,
        Boolean(body.yAxisReversed),
      )
    : null;

  const annotationNodes = useMemo(() => {
    if (!effectiveAnnotations || effectiveAnnotations.length === 0) return [];
    const byKey = new Map(effectiveAnnotations.map((item) => [item.key, item]));
    const isNarrow = size.width < 430;
    const rawNodes: Array<{
      idx: number;
      key: string;
      text: string;
      x: number;
      y: number;
      textX: number;
      textY: number;
      textAnchor: "start" | "middle" | "end";
    }> = [];

    chartData.forEach((pt, idx) => {
      const ann = byKey.get(pt.key);
      const svgPt = primaryPoints[idx];
      if (!ann || !svgPt) return;
      const text = isNarrow && ann.compactLabel ? ann.compactLabel : ann.label;
      let textAnchor: "start" | "middle" | "end" = "middle";
      let textX = svgPt.x;
      if (svgPt.x <= margin.left + 34) {
        textAnchor = "start";
        textX = margin.left + 4;
      } else if (svgPt.x >= size.width - margin.right - 34) {
        textAnchor = "end";
        textX = size.width - margin.right - 4;
      }
      // Prefer placing label cleanly above the point; flip below if near top edge.
      let textY = svgPt.y - 10;
      if (textY < 13) {
        textY = Math.min(margin.top + plotH - 6, svgPt.y + 18);
      }
      rawNodes.push({
        idx,
        key: pt.key,
        text,
        x: svgPt.x,
        y: svgPt.y,
        textX,
        textY,
        textAnchor,
      });
    });

    // Guard against adjacent label collisions on narrower screens by staggering Y.
    const minHorizontalGap = isNarrow ? 44 : 54;
    for (let i = 1; i < rawNodes.length; i++) {
      const prev = rawNodes[i - 1]!;
      const curr = rawNodes[i]!;
      if (
        Math.abs(curr.textX - prev.textX) < minHorizontalGap &&
        Math.abs(curr.textY - prev.textY) < 14
      ) {
        const belowY = curr.y + 18;
        if (belowY <= margin.top + plotH - 4) {
          curr.textY = belowY;
        } else {
          curr.textY = Math.max(12, prev.textY - 14);
        }
      }
    }

    return rawNodes;
  }, [effectiveAnnotations, chartData, margin.left, margin.right, margin.top, plotH, primaryPoints, size.width]);

  const leftEdgeAnnotationY = annotationNodes.find(
    (node) => node.textAnchor === "start",
  )?.textY;

  return (
    <div
      ref={ref}
      data-chart-kind="curve-profile"
      data-active-key={hoveredPoint?.key ?? undefined}
      className="relative w-full select-none tabular-nums"
      style={{ height: resolvedHeight }}
      onMouseLeave={() => {
        setHoverIdx(null);
        onHoverKeyChange?.(null);
      }}
    >
      <svg
        role="img"
        aria-label={labels.primary}
        width={size.width}
        height={resolvedHeight}
        viewBox={`0 0 ${size.width} ${resolvedHeight}`}
        className="block h-full w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
            <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
          </linearGradient>
        </defs>

        {/* Horizontal grid lines + inner Y axis labels */}
        {yTicks.map((tick) => {
          const y = yPos(tick);
          const collidesWithLeftAnnotation =
            leftEdgeAnnotationY != null &&
            Math.abs(y - 4 - leftEdgeAnnotationY) < 14;
          return (
            <g key={tick}>
              <line
                x1={margin.left}
                x2={inlineRightAxis ? size.width - 2 : margin.left + plotW}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              {inlineRightAxis || !collidesWithLeftAnnotation ? (
                <text
                  x={inlineRightAxis ? size.width - 3 : margin.left + 4}
                  y={inlineRightAxis ? y + 3 : y - 4}
                  textAnchor={inlineRightAxis ? "end" : "start"}
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={inlineRightAxis ? 0.75 : 0.45}
                >
                  {formatTick(tick)}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Area fill & curves */}
        {areaPath ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}
        {linePath ? (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {compPath ? (
          <path
            d={compPath}
            fill="none"
            stroke={palette.plannedDashedStroke}
            strokeWidth={1.5}
            strokeDasharray="4 3"
            strokeLinecap="round"
          />
        ) : null}

        {/* Inline annotated anchor dots & compact value labels */}
        {annotationNodes.map((node) => {
          const isHoveredNode = effectiveIdx === node.idx;
          const dimOtherLabels = effectiveIdx != null && !isHoveredNode;
          return (
            <g
              key={`ann-${node.key}`}
              data-curve-annotation={node.key}
              className="pointer-events-none"
            >
              <circle
                cx={node.x}
                cy={node.y}
                r={isHoveredNode ? 4.5 : 3.5}
                fill={strokeColor}
                stroke="var(--card)"
                strokeWidth={2}
              />
              {!isHoveredNode ? (
                <text
                  x={node.textX}
                  y={node.textY}
                  textAnchor={node.textAnchor}
                  fontSize={10.5}
                  fontWeight={600}
                  fill="currentColor"
                  fillOpacity={dimOtherLabels ? 0.35 : 0.88}
                  stroke="var(--card)"
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  style={{ paintOrder: "stroke" }}
                >
                  {node.text}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Single-point marker */}
        {chartData.length === 1 && primaryPoints[0] && annotationNodes.length === 0 ? (
          <circle
            cx={primaryPoints[0].x}
            cy={primaryPoints[0].y}
            r={3.5}
            fill={strokeColor}
            stroke="var(--card)"
            strokeWidth={2}
          />
        ) : null}

        {/* Active hover / linked vertical line & dots */}
        {effectiveIdx != null ? (
          <line
            x1={xPos(effectiveIdx)}
            x2={xPos(effectiveIdx)}
            y1={margin.top}
            y2={margin.top + plotH}
            stroke="currentColor"
            strokeOpacity={0.14}
            strokeWidth={1}
          />
        ) : null}
        {activeCompPt ? (
          <circle
            cx={activeCompPt.x}
            cy={activeCompPt.y}
            r={3.5}
            fill={palette.plannedDashedStroke}
            stroke="var(--card)"
            strokeWidth={2}
          />
        ) : null}
        {activeSvgPt ? (
          <>
            <circle
              cx={activeSvgPt.x}
              cy={activeSvgPt.y}
              r={7}
              fill={strokeColor}
              fillOpacity={0.16}
            />
            <circle
              cx={activeSvgPt.x}
              cy={activeSvgPt.y}
              r={4}
              fill={strokeColor}
              stroke="var(--card)"
              strokeWidth={2}
            />
          </>
        ) : null}

        {/* X axis ticks */}
        {xTickIndices.map((idx) => (
          <text
            key={chartData[idx]?.label ?? idx}
            x={xPos(idx)}
            y={margin.top + plotH + 16}
            textAnchor="middle"
            fontSize={10}
            fill="currentColor"
            fillOpacity={effectiveIdx === idx ? 0.9 : 0.45}
            fontWeight={effectiveIdx === idx ? 600 : 400}
          >
            {chartData[idx]?.label}
          </text>
        ))}

        {/* Hover columns */}
        {chartData.map((pt, idx) => {
          const cx = xPos(idx);
          const halfW =
            chartData.length <= 1
              ? plotW / 2
              : plotW / (chartData.length - 1) / 2;
          return (
            <rect
              key={`hit-${pt.label}-${idx}`}
              x={Math.max(margin.left, cx - halfW)}
              y={margin.top}
              width={Math.min(plotW, halfW * 2)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => {
                setHoverIdx(idx);
                onHoverKeyChange?.(pt.key);
              }}
            />
          );
        })}
      </svg>

      {hoveredPoint && effectiveIdx != null ? (
        <SvgTooltipPortal
          x={xPos(effectiveIdx)}
          y={Math.min(
            activeSvgPt ? activeSvgPt.y - 16 : margin.top + 8,
            Math.max(
              8,
              resolvedHeight - (hoveredPoint.comparisonValue != null ? 112 : 76),
            ),
          )}
          containerWidth={size.width}
          containerHeight={resolvedHeight}
        >
          <MinimalTooltipCard
            compact={isCompact}
            header={hoveredPoint.label}
            rows={[
              {
                label: labels.primary,
                value: hoveredPoint.displayValue,
                color: strokeColor,
              },
              ...(hoveredPoint.comparisonValue != null
                ? [
                    {
                      label: body.comparisonLabel || labels.comparison || "",
                      value:
                        body.valueFormat === "pace_sec"
                          ? `${formatPaceSec(hoveredPoint.comparisonValue)} ${body.valueUnit}`
                          : `${Math.round(hoveredPoint.comparisonValue)} ${body.valueUnit}`.trim(),
                      color: palette.plannedDashedStroke,
                    },
                  ]
                : []),
              ...(activeDeltaPct != null
                ? [
                    {
                      label: labels.comparisonDelta || "Δ",
                      value: formatCurveComparisonDeltaPct(activeDeltaPct),
                    },
                  ]
                : []),
              ...(hoveredPoint.accessoryText
                ? [{ label: "Date", value: hoveredPoint.accessoryText }]
                : []),
            ]}
          />
        </SvgTooltipPortal>
      ) : null}
    </div>
  );
}
