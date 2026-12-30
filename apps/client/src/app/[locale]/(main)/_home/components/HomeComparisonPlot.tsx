"use client";

import { inlineAxisInset, useTickWidth } from "@/components/charts/svg/inline-axis";

import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { OverviewBarGradient } from "@/components/charts/svg/OverviewBarGradient";
import {
  buildRoundedRectPath,
  computeNiceTicks,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import {
  MetricPrimaryValue,
  type FormattedMetricDisplay,
} from "../../dashboard/components/Overview/SummaryMetricComparisonChart";

type ValueFormat = {
  format: (v: number) => string;
  primary?: (v: number) => FormattedMetricDisplay;
};

export function HomeMetricValue({
  value,
  format,
  primary,
}: ValueFormat & { value: number | null }) {
  const formatted =
    value == null
      ? null
      : (primary?.(value) ?? { value: format(value), unit: "" });
  return (
    <div className="flex flex-wrap items-baseline gap-x-1 pb-1 tabular-nums">
      <MetricPrimaryValue
        formatted={formatted}
        className="text-3xl font-semibold leading-[1.15] tracking-tight pc:in-data-overview-column:text-display"
        unitClassName="text-sm font-medium leading-none tracking-normal text-muted-foreground pc:in-data-overview-column:text-caption"
      />
    </div>
  );
}

export type PlotPoint = {
  label: string;
  color?: string;
  caption?: string;
  previousCaption?: string;
  value: number | null;
  previous?: number | null;
  interval?: readonly [number, number] | null;
  extremeOnly?: boolean;
  parts?: Record<string, number>;
};

export function HomeComparisonFrame({
  summary,
  children,
}: {
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 grow flex-col gap-3 tabular-nums">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {summary}
      </div>
      {children}
    </div>
  );
}

// Reserve the same responsive readout and plotting area while a period has
// no drawable series. Never render a previous period's points underneath.
export function HomeComparisonPlaceholder({
  hasLegend,
  children,
  summary = <span aria-hidden="true" className="text-2xl text-muted-foreground">—</span>,
}: {
  children: ReactNode;
  summary?: ReactNode;
  hasLegend?: boolean;
}) {
  return (
    <HomeComparisonFrame summary={summary}>
      {hasLegend && <div aria-hidden="true" className="h-4 shrink-0" />}
      <div className="relative flex min-h-40 grow items-center justify-center text-center text-caption text-muted-foreground in-[[role=dialog]]:min-h-56">
        {children}
      </div>
    </HomeComparisonFrame>
  );
}

export function HomeComparisonPlot({
  points,
  color,
  format,
  primary,
  axis = format,
  maxValue,
  bars,
  reverse,
  intervals,
  stacks,
  summary,
  reference,
  previousLabel,
  selectedIndex,
  initialIndex,
  showValues,
  barMaxWidth = overviewBars.barMaxWidth,
  onSelect,
}: ValueFormat & {
  points: PlotPoint[];
  color: string;
  maxValue?: number;
  axis?: (v: number) => string;
  bars?: boolean;
  reverse?: boolean;
  intervals?: { minStep: number };
  stacks?: { key: string; color: string; label: string }[];
  summary: ReactNode;
  reference?: boolean;
  previousLabel?: string;
  selectedIndex?: number | null;
  initialIndex?: number;
  showValues?: boolean;
  barMaxWidth?: number;
  onSelect?: (index: number | null) => void;
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(
    initialIndex != null && initialIndex >= 0 ? initialIndex : null,
  );
  const selection = selectedIndex === undefined ? pinned : selectedIndex;
  const index = hover ?? selection;
  const active = index != null ? points[index] : undefined;
  const values = points
    .flatMap((p) => [p.value, p.previous, ...(p.interval ?? [])])
    .filter((v): v is number => v != null && Number.isFinite(v));
  const min = Math.min(...values),
    max = Math.max(...values);
  const base = bars && !reverse && !intervals;
  // Floating ranges already supply both bounds. Padding by a percentage of
  // the reading can push a narrow range over its ceiling and flatten the bars.
  const padding = intervals
    ? Math.max(0, intervals.minStep - (max - min) / 2)
    : Math.max((max - min) * 0.15, max * 0.03, 0.01);
  // At the upper limit, move the spare space below the observations.
  const overflow = intervals && maxValue != null && max <= maxValue
    ? Math.max(0, max + padding - maxValue)
    : 0;
  // Keep discrete axes integral. At 7 sessions a four-tick scale would
  // otherwise choose 2.5 as its step and mislabel the grid after rounding.
  const discrete = base && values.every(Number.isInteger);
  const domain = computeNiceTicks(
    base || !values.length ? 0 : Math.max(0, min - padding - overflow),
    !values.length || max === 0 ? 1 : max + (base ? 0 : padding) - overflow,
    discrete && max > 0 && max < 10 ? Math.min(6, max + 1) : 4,
    discrete,
  );
  const {
    min: low,
    max: high,
    ticks,
  } = maxValue != null && max <= maxValue && domain.max > maxValue
    ? computeNiceTicks(0, maxValue, 5)
    : domain;
  const labels = (reverse ? ticks : ticks.slice().reverse()).map(axis);
  const { ref, size } = useSvgChartSize(320, 132);
  const uid = useId().replace(/:/g, "");
  const ratio = (v: number) => (reverse ? v - low : high - v) / (high - low);
  const y = (v: number) => size.height * ratio(v);
  const paired = bars && !reference && points.some((p) => p.previous != null);
  const tickWidth = useTickWidth(ref, labels, size.width);
  const radiusAtEdge = bars ? barMaxWidth * (paired ? 0.5 + overviewBars.pairedOffsetFactor : 0.5) : 5;
  const inset = inlineAxisInset(size.width, points.length, tickWidth + radiusAtEdge + 6);
  const slot = (size.width - inset) / Math.max(1, points.length);
  const x = (i: number) => (i + 0.5) * slot;
  const width = Math.min(
    slot * (paired ? overviewBars.pairedWidthFactor : overviewBars.barWidthFactor),
    barMaxWidth,
  );
  const radius = overviewBars.barRadius;
  const colors = bars
    ? [
        ...new Set(
          stacks
            ? stacks.map((s) => s.color)
            : points.map((p) => p.color ?? color),
        ),
      ]
    : [];
  const fill = (ink: string) => `url(#bar-${uid}-${colors.indexOf(ink)})`;
  const barLeft = (i: number, previous = false) => {
    const p = points[i];
    const offset = paired && p.value && p.previous ? width * overviewBars.pairedOffsetFactor : 0;
    return x(i) - width / 2 + (previous ? -offset : offset);
  };
  const line = (key: "value" | "previous") =>
    points
      .flatMap((p, i) => (p[key] == null ? [] : [x(i) + "," + y(p[key])]))
      .join(" ");
  const prior = previousLabel ?? t("previousPeriod");
  const pointValue = (p: PlotPoint) =>
    p.value == null ? "—" : format(p.value);
  const stride = Math.ceil(points.length / 7);
  return (
    <HomeComparisonFrame
      summary={
        !active ? (
          summary
        ) : (
          <>
            <div className="min-w-0">
              <HomeMetricValue
                value={active.value}
                format={format}
                primary={primary}
              />
              <div className="text-caption text-muted-foreground">
                {active.caption ?? active.label}
              </div>
            </div>
            {active.previous != null && (
              <div className="ms-auto text-right text-sm font-medium">
                <div className="text-caption text-muted-foreground">
                  {prior} {active.previousCaption}
                </div>
                {format(active.previous)}
              </div>
            )}
          </>
        )
      }
    >
      {stacks && (
        <div className="flex flex-wrap gap-3 text-caption text-muted-foreground">
          {stacks.map((s) => (
            <span key={s.key} className="flex items-center gap-1">
              <i
                className="size-2 rounded-sm"
                style={{ backgroundColor: s.color }}
              />
              {s.label}{" "}
              {active
                ? (active.parts?.[s.key] ?? "—")
                : points.reduce((sum, p) => sum + (p.parts?.[s.key] ?? 0), 0)}
            </span>
          ))}
        </div>
      )}
      <div
        className={
          "flex min-h-40 grow gap-3 pb-6 in-[[role=dialog]]:min-h-56 " +
          (showValues ? "pt-6" : "pt-1")
        }
      >
        <div
          ref={ref}
          className="relative min-w-0 grow"
          onPointerLeave={() => setHover(null)}
        >
          <svg
            className="absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
            viewBox={`0 0 ${size.width} ${size.height}`}
            preserveAspectRatio="none"
          >
            <defs>
              {colors.map((ink, i) => (
                <OverviewBarGradient
                  key={ink}
                  id={`bar-${uid}-${i}`}
                  color={ink}
                />
              ))}
            </defs>
            {ticks.map((v) => (
              <line
                key={v}
                x2={size.width}
                y1={y(v)}
                y2={y(v)}
                stroke="currentColor"
                opacity=".12"
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {points.map((p, i) =>
              p.previous == null || reference ? null : (
                <path
                  key={i}
                  d={buildRoundedRectPath(
                    barLeft(i, true),
                    y(p.previous),
                    width,
                    size.height - y(p.previous),
                    [radius, radius, 0, 0],
                  )}
                  className="fill-muted-foreground/20 dark:fill-muted-foreground/30"
                />
              ),
            )}
            {bars ? (
              stacks ? (
                stacks.map((s, j) => (
                  <g
                    key={s.key}
                    data-chart-bar-series="stacked"
                    data-series-key={s.key}
                    data-series-fill={s.color}
                    fill={fill(s.color)}
                  >
                    {points.map((p, i) => {
                      const start = stacks
                        .slice(0, j)
                        .reduce(
                          (sum, part) => sum + (p.parts?.[part.key] ?? 0),
                          0,
                        );
                      const h = p.parts?.[s.key] ?? 0;
                      const top = y(start + h);
                      const cap = stacks
                        .slice(j + 1)
                        .some((part) => p.parts?.[part.key])
                        ? 0
                        : radius;
                      return h ? (
                        <path
                          key={i}
                          d={buildRoundedRectPath(
                            barLeft(i),
                            top,
                            width,
                            y(start) - top,
                            [cap, cap, 0, 0],
                          )}
                        />
                      ) : null;
                    })}
                  </g>
                ))
              ) : (
                points.map((p, i) => {
                  if ((p.value == null || intervals) && !p.interval)
                    return null;
                  const top = y(p.interval?.[1] ?? p.value!);
                  const paint = fill(p.color ?? color);
                  if (p.interval) {
                    return (
                      <rect
                        key={i}
                        x={barLeft(i)}
                        y={top}
                        width={width}
                        height={Math.max(2, y(p.interval[0]) - top)}
                        rx={width / 4}
                        fill={paint}
                        opacity={active ? (index === i ? 0.75 : 0.3) : 0.55}
                      />
                    );
                  }
                  return (
                    <path
                      key={i}
                      d={buildRoundedRectPath(
                        barLeft(i),
                        top,
                        width,
                        size.height - top,
                        [radius, radius, 0, 0],
                      )}
                      fill={paint}
                      opacity={active && index !== i ? 0.5 : 1}
                    />
                  );
                })
              )
            ) : (
              <polyline
                points={line("value")}
                fill="none"
                stroke={color}
                strokeWidth={2.25}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {reference && (
              <polyline
                points={line("previous")}
                stroke="currentColor"
                opacity=".6"
                fill="none"
                strokeWidth={1.5}
                strokeDasharray="5 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          <div className="absolute inset-0 flex" style={{right:inset}}>
            {points.map((p, i) => (
              <button
                key={i}
                data-chart-point
                type="button"
                aria-pressed={selection === i}
                aria-label={[
                  p.caption ?? p.label,
                  pointValue(p),
                  p.previous != null &&
                    [prior, p.previousCaption, format(p.previous)]
                      .filter(Boolean)
                      .join(" "),
                ]
                  .filter(Boolean)
                  .join(" ")}
                className="relative min-w-0 flex-1"
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHover(i);
                }}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => {
                  setHover(null);
                  if (selectedIndex === undefined)
                    setPinned(pinned === i ? null : i);
                  onSelect?.(selection === i ? null : i);
                }}
              >
                {index === i && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-1/2 border-s border-dashed border-muted-foreground/55"
                  />
                )}
                {(!bars || intervals) && p.value != null && (
                  <i
                    aria-hidden="true"
                    className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${intervals ? "size-2" : "size-1.5"}`}
                    style={{
                      top: ratio(p.value) * 100 + "%",
                      backgroundColor: p.extremeOnly ? "var(--card)" : color,
                      outline: intervals
                        ? `1.5px solid ${p.extremeOnly ? color : "var(--card)"}`
                        : undefined,
                    }}
                  />
                )}
                {showValues && p.value != null && (
                  <span
                    className="absolute left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap pb-1 text-caption font-medium"
                    style={{
                      top:
                        ratio(Math.max(p.value, p.previous ?? 0)) * 100 + "%",
                    }}
                  >
                    {format(p.value)}
                  </span>
                )}
                {i % stride === 0 && (
                  <span
                    className={
                      "absolute top-full mt-1.5 whitespace-nowrap text-[0.6875rem] font-normal text-muted-foreground " +
                      (points.length > 7 && i === 0
                        ? "left-0"
                        : points.length > 7 && i === points.length - 1
                          ? "right-0"
                          : "left-1/2 -translate-x-1/2")
                    }
                  >
                    {p.label}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 right-0.5 flex flex-col items-end justify-between whitespace-nowrap text-[0.6875rem] font-normal leading-none text-muted-foreground">
            {labels.map((label, i) => (
              <span key={i} data-chart-y="" className="flex h-0 items-center">
                {label === labels[i - 1] ? null : label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </HomeComparisonFrame>
  );
}
