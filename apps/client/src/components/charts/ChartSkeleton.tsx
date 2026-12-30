"use client";

import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";

export type ChartSkeletonVariant = "area" | "bar" | "zones";

/**
 * Retains the last non-empty value while a new range is fetching,
 * so charts smoothly animate between ranges instead of flashing skeletons.
 */
export function useRetainedData<T>(value: T, isEmpty: boolean): T {
  const ref = useRef<T>(value);
  if (!isEmpty) {
    ref.current = value;
  }
  useEffect(() => {
    if (!isEmpty) {
      ref.current = value;
    }
  }, [isEmpty, value]);
  return isEmpty ? ref.current : value;
}

/**
 * Mounts only the active state and dims the chart subtly
 * during range refetches without unmounting the chart canvas.
 */
export function SmoothChartFrame({
  isInitialLoading,
  isRefetching = false,
  isEmpty = false,
  skeleton,
  empty,
  className,
  children,
}: {
  isInitialLoading: boolean;
  isRefetching?: boolean;
  isEmpty?: boolean;
  skeleton: React.ReactNode;
  empty?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn("relative h-full w-full min-h-0", className)}
      aria-busy={isInitialLoading || isRefetching || undefined}
    >
      {isInitialLoading ? (
        <div aria-hidden="true" className="absolute inset-0">
          {skeleton}
        </div>
      ) : (
        <div
          className={cn(
            "h-full w-full transition-opacity duration-300 ease-out",
            isRefetching ? "opacity-60" : "opacity-100",
          )}
        >
          {isEmpty ? empty : children}
        </div>
      )}
    </div>
  );
}

const BAR_HEIGHTS = [38, 62, 48, 82, 54, 70, 44, 90, 64, 52, 76, 42];
const WEEKLY_BAR_HEIGHTS = [42, 76, 36, 58, 48, 84, 30];
const ZONE_WIDTHS = [24, 62, 44, 28, 16, 12];

function SummaryStripSkeleton({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-foreground/15" />
          <span className="h-2.5 w-8 rounded-full bg-foreground/[0.06]" />
          <span className="h-3 w-10 rounded-full bg-foreground/[0.10]" />
        </div>
      ))}
    </div>
  );
}

function GridlinesWithInnerTicks() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-3 bottom-6 flex flex-col justify-between"
    >
      {[0, 1, 2].map((idx) => (
        <div key={idx} className="relative flex items-center">
          <span className="mb-3 h-2 w-6 rounded-full bg-foreground/[0.07]" />
          <span className="absolute inset-x-0 bottom-0 h-px bg-foreground/[0.05]" />
        </div>
      ))}
    </div>
  );
}

function XAxisTicksSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      className="mt-2 flex items-center justify-around px-1"
    >
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="h-2 w-7 rounded-full bg-foreground/[0.06]"
        />
      ))}
    </div>
  );
}

export function ChartSkeleton({
  variant = "area",
  summaryCount = 0,
  rowCount = 5,
  barCount,
  className,
}: {
  variant?: ChartSkeletonVariant;
  summaryCount?: number;
  rowCount?: number;
  barCount?: number;
  className?: string;
}) {
  const gradientId = `tlChartSkeletonArea-${useId().replace(/:/g, "")}`;

  if (variant === "zones") {
    const rows = Array.from({ length: rowCount });
    return (
      <div
        aria-busy="true"
        aria-hidden="true"
        className={cn(
          "flex h-full min-h-0 flex-1 motion-safe:animate-pulse flex-col overflow-hidden",
          className,
        )}
      >
        <div className="grid shrink-0 grid-cols-[minmax(88px,112px)_minmax(0,1fr)_56px] items-center bg-muted/45 px-2 py-2 dark:bg-muted/30">
          <span className="h-2.5 w-9 rounded-full bg-foreground/[0.08]" />
          <span className="h-2.5 w-14 rounded-full bg-foreground/[0.08]" />
          <span className="ml-auto h-2.5 w-8 rounded-full bg-foreground/[0.08]" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {rows.map((_, i) => {
            const barWidth = ZONE_WIDTHS[i % ZONE_WIDTHS.length];
            return (
              <div
                key={i}
                className="grid min-h-0 flex-1 grid-cols-[minmax(88px,112px)_minmax(0,1fr)_56px] items-center odd:bg-surface/60 px-2 py-1"
              >
                <div className="flex items-center gap-2 pr-2">
                  <span className="h-2 w-2 shrink-0 rounded-micro bg-foreground/[0.12]" />
                  <div className="space-y-1">
                    <div className="h-2.5 w-12 rounded-full bg-foreground/[0.09]" />
                    <div className="h-2 w-14 rounded-full bg-foreground/[0.05]" />
                  </div>
                </div>
                <div className="pr-2">
                  <div className="relative h-[22px] w-full overflow-hidden rounded-xs bg-foreground/[0.04]">
                    <div
                      className="h-full rounded-xs bg-foreground/[0.08]"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
                <div className="ml-auto h-2.5 w-9 rounded-full bg-foreground/[0.08]" />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (variant === "bar") {
    const heights =
      barCount === 7
        ? WEEKLY_BAR_HEIGHTS
        : barCount
          ? Array.from({ length: barCount }, (_, i) => BAR_HEIGHTS[i % BAR_HEIGHTS.length])
          : BAR_HEIGHTS;
    return (
      <div
        aria-busy="true"
        aria-hidden="true"
        className={cn(
          "flex h-full min-h-0 flex-col motion-safe:animate-pulse",
          className,
        )}
      >
        <SummaryStripSkeleton count={summaryCount} />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <GridlinesWithInnerTicks />
          {/* Give percentage heights a definite containing block in WebKit. */}
          <div className="absolute inset-x-1 top-5 bottom-5 grid auto-cols-fr grid-flow-col items-end justify-items-center">
            {heights.map((pct, i) => (
              <div
                key={i}
                data-skeleton-bar=""
                className="w-2/3 max-w-9 rounded-t-sm bg-foreground/[0.08]"
                style={{ height: `${pct}%` }}
              />
            ))}
          </div>
          <div className="mt-auto">
            <XAxisTicksSkeleton count={Math.min(barCount ?? 6, 7)} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        "flex h-full min-h-0 flex-col motion-safe:animate-pulse",
        className,
      )}
    >
      <SummaryStripSkeleton count={summaryCount} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <GridlinesWithInnerTicks />
        <div className="relative z-[1] min-h-0 flex-1 pt-4">
          <svg
            viewBox="0 0 320 120"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible text-foreground"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={gradientId}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.10" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <path
              d="M0,78 C36,68 58,42 96,48 C134,54 162,28 202,34 C242,40 278,22 320,30 L320,120 L0,120 Z"
              fill={`url(#${gradientId})`}
            />
            <path
              d="M0,78 C36,68 58,42 96,48 C134,54 162,28 202,34 C242,40 278,22 320,30"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.14"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
        <XAxisTicksSkeleton count={6} />
      </div>
    </div>
  );
}

/**
 * Geometry-matched skeleton for right-column KPI mini cards
 * (FitnessStatusStatCard, ThresholdMetricWidget, RightColumnStatWidget).
 */
export function MetricMiniCardSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        "flex h-[108px] w-full flex-col justify-between gap-2 rounded-card bg-card p-4 shadow-card motion-safe:animate-pulse",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="h-3.5 w-20 rounded-full bg-foreground/[0.08]" />
        <span className="h-4 w-12 rounded-badge bg-foreground/[0.06]" />
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="h-7 w-16 rounded-md bg-foreground/[0.10]" />
        <span className="h-3 w-12 rounded-full bg-foreground/[0.06]" />
      </div>
      <div className="flex items-center gap-2">
        <span className="h-4 flex-1 rounded-micro bg-foreground/[0.07]" />
        <span className="h-3 w-3 shrink-0 rounded-full bg-foreground/[0.06]" />
      </div>
    </div>
  );
}

/**
 * Geometry-matched skeleton for standard 288px home chart cards.
 */
export function ChartCardSkeleton({
  variant = "area",
  heightClassName = "h-[288px]",
  className,
}: {
  variant?: ChartSkeletonVariant;
  heightClassName?: string;
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        "flex flex-col overflow-hidden rounded-card bg-card p-3 shadow-card motion-safe:animate-pulse",
        heightClassName,
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
        <span className="h-4 w-24 rounded-full bg-foreground/[0.09]" />
        <span className="h-7 w-28 rounded-control bg-muted" />
      </div>
      <div className="min-h-0 flex-1">
        <ChartSkeleton variant={variant} className="px-1 pt-2 pb-1" />
      </div>
    </div>
  );
}

/**
 * Geometry-matched skeleton for the Home Weekly Load card (2 KPI blocks + 7-day chart).
 */
export function WeeklyLoadCardSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        "@container/weekly-load flex flex-col gap-3 rounded-card bg-card p-3 shadow-card @min-[480px]/weekly-load:p-4 motion-safe:animate-pulse",
        className,
      )}
    >
      <div className="flex min-h-8 items-center">
        <span className="h-4 w-20 rounded-full bg-foreground/[0.09]" />
      </div>
      <div className="grid grid-cols-1 gap-2 @min-[17rem]/weekly-load:grid-cols-2 @min-[480px]/weekly-load:gap-3">
        <div className="flex h-[118px] min-w-0 flex-col justify-between rounded-surface bg-surface p-2 @min-[480px]/weekly-load:h-[106px] @min-[480px]/weekly-load:p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="h-3 w-16 rounded-full bg-foreground/[0.07]" />
            <span className="h-3 w-10 rounded-full bg-foreground/[0.06]" />
          </div>
          <span className="h-6 w-14 rounded-md bg-foreground/[0.10]" />
          <span className="h-2 w-full rounded-full bg-foreground/[0.07]" />
        </div>
        <div className="flex h-[118px] min-w-0 flex-col justify-between rounded-surface bg-surface p-2 @min-[480px]/weekly-load:h-[106px] @min-[480px]/weekly-load:p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="h-3 w-16 rounded-full bg-foreground/[0.07]" />
            <span className="h-3 w-12 rounded-full bg-foreground/[0.07]" />
          </div>
          <div className="flex items-end justify-between gap-2 pt-2">
            {WEEKLY_BAR_HEIGHTS.map((pct, i) => (
              <span
                key={i}
                className="h-5 flex-1 rounded-t-sm bg-foreground/[0.08]"
                style={{ height: `${Math.max(8, Math.round(pct * 0.24))}px` }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="rounded-surface bg-surface px-3 pt-4 pb-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-12 rounded-full bg-foreground/[0.07]" />
            <span className="h-2.5 w-12 rounded-full bg-foreground/[0.07]" />
          </div>
          <span className="h-2.5 w-24 rounded-full bg-foreground/[0.06]" />
        </div>
        <div className="h-[130px] md:h-44">
          <ChartSkeleton variant="bar" barCount={7} />
        </div>
      </div>
    </div>
  );
}

/**
 * Geometry-matched skeleton for the Home Today Advice card body.
 */
export function TodayAdviceCardSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        "flex flex-col gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:px-5 pc:py-4 motion-safe:animate-pulse",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="h-4 w-2/5 rounded-full bg-foreground/[0.10]" />
        <span className="hidden h-4 w-24 rounded-full bg-foreground/[0.06] md:block" />
      </div>
      <div className="space-y-2">
        <span className="block h-3.5 w-full rounded-full bg-foreground/[0.07]" />
        <span className="block h-3.5 w-4/5 rounded-full bg-foreground/[0.06]" />
      </div>
    </div>
  );
}
