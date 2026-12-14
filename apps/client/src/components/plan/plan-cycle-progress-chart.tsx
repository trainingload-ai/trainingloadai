"use client";
import { sectionHeaderClassName } from "@/components/ui/section-header";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import {
  buildRoundedRectPath,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { cn } from "@/lib/utils";

export type PlanCycleProgressChartPoint = {
  key: string;
  label: string;
  selectionKey: string;
  completed?: number;
  missed?: number;
  skipped?: number;
  moved?: number;
  pending?: number;
};

const STATUSES = [
  "completed",
  "missed",
  "skipped",
  "moved",
  "pending",
] as const;
type Status = (typeof STATUSES)[number];

const STATUS_STYLE = {
  completed: {
    light: tokenPalette["emerald-500"],
    dark: tokenPalette["emerald-400"],
    opacity: 0.75,
    swatch: "text-palette-emerald-500 dark:text-palette-emerald-400",
  },
  missed: {
    light: tokenVisual.cycle.base,
    dark: tokenPalette["amber-400"],
    opacity: 1,
    swatch: "text-visual-cycle-base dark:text-palette-amber-400",
  },
  skipped: {
    light: tokenPalette["slate-400"],
    dark: tokenPalette["slate-400"],
    opacity: 0.5,
    swatch: "text-palette-slate-400",
  },
  moved: {
    light: tokenPalette["sky-400"],
    dark: tokenPalette["sky-300"],
    opacity: 0.65,
    swatch: "text-palette-sky-400 dark:text-palette-sky-300",
  },
  pending: {
    light: tokenVisual.cycle.inactive,
    dark: tokenPalette["slate-400"],
    opacity: 0.18,
    swatch: "text-visual-cycle-inactive dark:text-palette-slate-400",
  },
} satisfies Record<
  Status,
  {
    light: string;
    dark: string;
    opacity: number;
    swatch: string;
  }
>;

function StatusSwatch({ status }: { status: Status }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex size-2.5 shrink-0 overflow-hidden rounded-micro",
        STATUS_STYLE[status].swatch,
      )}
    >
      <span
        className="absolute inset-0 bg-current"
        style={{
          opacity: status === "missed" ? 0.16 : STATUS_STYLE[status].opacity,
        }}
      />
      {status === "missed" && (
        <svg viewBox="0 0 10 10" className="relative size-full" fill="none">
          <path
            d="M-2 5L5-2 M0 10L10 0 M5 12L12 5"
            stroke="currentColor"
            strokeOpacity=".65"
          />
        </svg>
      )}
    </span>
  );
}

export function PlanCycleProgressChart({
  data,
  labels,
  ariaLabel,
  currentKey,
  currentPositionLabel,
  selectedKey,
  onPointSelect,
  action,
  className,
}: {
  data: PlanCycleProgressChartPoint[];
  labels: Record<Status, string>;
  ariaLabel: string;
  currentKey?: string;
  currentPositionLabel?: string;
  selectedKey: string;
  onPointSelect: (key: string) => void;
  action?: ReactNode;
  className?: string;
}) {
  const t = useTranslations("V2PlanPage.weekStrip");
  const tSummary = useTranslations("PlanSummary");
  const patternId = `cycle-missed-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const viewportRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const { ref: chartRef, size } = useSvgChartSize(420, 128);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const totals = Object.fromEntries(
    STATUSES.map((status) => [
      status,
      data.reduce((sum, point) => sum + (point[status] ?? 0), 0),
    ]),
  ) as Record<Status, number>;
  const total = STATUSES.reduce((sum, status) => sum + totals[status], 0);
  const maxTotal = Math.max(
    1,
    ...data.map((point) =>
      STATUSES.reduce((sum, status) => sum + (point[status] ?? 0), 0),
    ),
  );
  const tickStep = Math.max(1, Math.ceil(maxTotal / 3));
  const axisMax = Math.ceil(maxTotal / tickStep) * tickStep;
  const ticks = Array.from(
    { length: axisMax / tickStep + 1 },
    (_, index) => index * tickStep,
  );
  const currentPoint = data.find((point) => point.selectionKey === currentKey);
  const selectedPoint = data.find(
    (point) => point.selectionKey === selectedKey,
  );
  const weekWidth = Math.max(
    72,
    ...data.map((point) => point.label.length * 7 + 24),
  );
  const config = Object.fromEntries(
    STATUSES.map((status) => [
      status,
      {
        label: labels[status],
        theme: {
          light: STATUS_STYLE[status].light,
          dark: STATUS_STYLE[status].dark,
        },
      },
    ]),
  ) satisfies ChartConfig;

  useEffect(() => {
    const viewport = viewportRef.current;
    const button = selectedRef.current;
    if (!viewport || !button) return;
    const revealSelection = () => {
      const viewportBounds = viewport.getBoundingClientRect();
      const buttonBounds = button.getBoundingClientRect();
      if (
        buttonBounds.left < viewportBounds.left ||
        buttonBounds.right > viewportBounds.right
      ) {
        viewport.scrollLeft +=
          buttonBounds.left -
          viewportBounds.left -
          (viewport.clientWidth - buttonBounds.width) / 2;
      }
    };
    revealSelection();
    const observer = new ResizeObserver(revealSelection);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [selectedKey, data.length]);

  const chartHeight = 128;
  const margin = { top: 12, right: 44, bottom: 2, left: 12 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, chartHeight - margin.top - margin.bottom);
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.max(6, Math.min(22, slotW * 0.45));
  const yToPx = (val: number) =>
    margin.top + plotH - (Math.max(0, val) / Math.max(1, axisMax)) * plotH;

  const hoveredPoint = hoverIdx != null ? data[hoverIdx] : null;
  const hoverX =
    hoverIdx != null ? margin.left + hoverIdx * slotW + slotW / 2 : 0;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex flex-col tabular-nums", className)}
    >
      <div className={cn(sectionHeaderClassName, "flex-wrap gap-x-4 gap-y-2")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
          <h2 className="text-body font-semibold text-foreground">
            {ariaLabel}
          </h2>
          <span>
            {tSummary("completionHint", { done: totals.completed, total })}
          </span>
          {currentPoint && (
            <button
              type="button"
              onClick={() => onPointSelect(currentPoint.selectionKey)}
              className="inline-flex items-center gap-2 rounded-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t("viewWeek", { week: currentPoint.selectionKey })}
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-palette-violet-600 dark:bg-palette-violet-400"
              />
              {currentPositionLabel ??
                t("currentPosition", {
                  current: currentPoint.selectionKey,
                  total: data.length,
                })}
            </button>
          )}
        </div>
        {action}
      </div>
      <div className="overflow-hidden rounded-card bg-card shadow-card">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-4 text-caption text-muted-foreground">
          {STATUSES.filter((status) => totals[status] > 0).map((status) => (
            <span key={status} className="inline-flex items-center gap-2">
              <StatusSwatch status={status} />
              {labels[status]}
              <span className="text-foreground">{totals[status]}</span>
            </span>
          ))}
          <span className="ml-auto hidden sm:inline">{t("sessionsUnit")}</span>
        </div>
        <div ref={viewportRef} className="overflow-x-auto overscroll-x-contain">
          <div style={{ minWidth: Math.max(280, data.length * weekWidth + 56) }}>
            <ChartContainer
              config={config}
              className="aspect-auto h-[128px] w-full cursor-pointer rounded-none bg-transparent dark:bg-transparent"
            >
              <div
                ref={chartRef}
                className="relative h-full w-full select-none"
                onMouseLeave={() => setHoverIdx(null)}
              >
                <svg
                  aria-hidden="true"
                  width={size.width}
                  height={chartHeight}
                  viewBox={`0 0 ${size.width} ${chartHeight}`}
                  className="block h-full w-full overflow-visible"
                >
                  <defs>
                    <pattern
                      id={patternId}
                      width="6"
                      height="6"
                      patternUnits="userSpaceOnUse"
                    >
                      <rect
                        width="6"
                        height="6"
                        fill="var(--color-missed)"
                        fillOpacity={0.1}
                      />
                      <path
                        d="M-1 1L1-1 M0 6L6 0 M5 7L7 5"
                        stroke="var(--color-missed)"
                        strokeWidth={1.5}
                        strokeOpacity={0.42}
                      />
                    </pattern>
                  </defs>

                  {/* Horizontal grid lines + right Y ticks */}
                  {ticks.map((tickVal) => {
                    const y = yToPx(tickVal);
                    return (
                      <g key={tickVal}>
                        <line
                          x1={margin.left}
                          x2={margin.left + plotW}
                          y1={y}
                          y2={y}
                          stroke="var(--chart-grid)"
                          strokeOpacity={0.45}
                        />
                        <text
                          x={margin.left + plotW + 10}
                          y={y + 3}
                          textAnchor="start"
                          fontSize={11}
                          fill="var(--muted-foreground)"
                        >
                          {tickVal}
                        </text>
                      </g>
                    );
                  })}

                  {/* Stacked status bars */}
                  {data.map((point, idx) => {
                    const slotLeft = margin.left + idx * slotW;
                    const cx = slotLeft + slotW / 2;
                    const topStatus = [...STATUSES]
                      .reverse()
                      .find((key) => (point[key] ?? 0) > 0);
                    let cumulative = 0;

                    return (
                      <g
                        key={point.selectionKey}
                        onMouseEnter={() => setHoverIdx(idx)}
                        onClick={() => onPointSelect(point.selectionKey)}
                      >
                        <rect
                          x={slotLeft}
                          y={margin.top}
                          width={slotW}
                          height={plotH}
                          fill={
                            hoverIdx === idx
                              ? "var(--muted-foreground)"
                              : "transparent"
                          }
                          fillOpacity={hoverIdx === idx ? 0.04 : 0}
                        />
                        {STATUSES.map((status) => {
                          const count = point[status] ?? 0;
                          if (count <= 0) return null;
                          const bottomY = yToPx(cumulative);
                          cumulative += count;
                          const topY = yToPx(cumulative);
                          const segH = Math.max(0, bottomY - topY);
                          if (segH <= 0) return null;
                          const isTop = status === topStatus;
                          return (
                            <path
                              key={status}
                              d={buildRoundedRectPath(
                                cx - barW / 2,
                                topY,
                                barW,
                                segH,
                                isTop ? [2, 2, 0, 0] : [0, 0, 0, 0],
                              )}
                              fill={
                                status === "missed"
                                  ? `url(#${patternId})`
                                  : `var(--color-${status})`
                              }
                              fillOpacity={STATUS_STYLE[status].opacity}
                              stroke={`var(--color-${status})`}
                              strokeOpacity={0.25}
                              strokeWidth={0.75}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>

                {hoveredPoint && hoverIdx != null ? (
                  <SvgTooltipPortal
                    x={hoverX}
                    y={margin.top}
                    containerWidth={size.width}
                    containerHeight={chartHeight}
                  >
                    <div className="min-w-36 rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
                      <div className="mb-2 flex items-center justify-between gap-4 font-medium">
                        {hoveredPoint.label}
                        {hoveredPoint.selectionKey === currentKey && (
                          <span className="font-normal text-muted-foreground">
                            {t("state.current")}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {STATUSES.filter(
                          (status) => (hoveredPoint[status] ?? 0) > 0,
                        ).map((status) => (
                          <div
                            key={status}
                            className="flex items-center justify-between gap-6"
                          >
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <StatusSwatch status={status} />
                              {labels[status]}
                            </span>
                            <span className="font-medium">
                              {hoveredPoint[status]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </SvgTooltipPortal>
                ) : null}
              </div>
            </ChartContainer>
            <div
              className="grid pb-1 pl-3 pr-11"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))`,
              }}
            >
              {data.map((point) => {
                const isCurrent = point.selectionKey === currentKey;
                const isSelected = point.selectionKey === selectedKey;
                return (
                  <button
                    key={point.selectionKey}
                    ref={isSelected ? selectedRef : undefined}
                    type="button"
                    aria-label={t("viewWeek", { week: point.selectionKey })}
                    aria-current={isCurrent ? "step" : undefined}
                    aria-pressed={isSelected}
                    onClick={() => onPointSelect(point.selectionKey)}
                    className="flex min-h-8 min-w-0 items-center justify-center rounded-md text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        "whitespace-nowrap rounded-control px-2 py-1 transition-colors",
                        isSelected
                          ? "bg-muted font-medium text-foreground"
                          : "text-muted-foreground hover:bg-surface hover:text-foreground",
                        isCurrent &&
                          "text-palette-violet-600 dark:text-palette-violet-400",
                      )}
                    >
                      {point.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {selectedPoint &&
          `${selectedPoint.label}：${STATUSES.map((status) => `${labels[status]} ${selectedPoint[status] ?? 0}`).join("，")}`}
      </p>
    </div>
  );
}
