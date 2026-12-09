"use client";

import { useEffect, useRef } from "react";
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
 * Crossfades cleanly from initial skeleton to loaded chart and dims subtly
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
    <div className={cn("relative h-full w-full min-h-0", className)}>
      <div
        aria-hidden={!isInitialLoading}
        className={cn(
          "absolute inset-0 transition-opacity duration-300 ease-out",
          isInitialLoading
            ? "opacity-100"
            : "pointer-events-none opacity-0",
        )}
      >
        {skeleton}
      </div>
      {!isInitialLoading ? (
        <div
          className={cn(
            "h-full w-full transition-opacity duration-300 ease-out",
            isRefetching ? "opacity-60" : "opacity-100",
          )}
        >
          {isEmpty ? empty : children}
        </div>
      ) : null}
    </div>
  );
}

const BAR_HEIGHTS = [38, 62, 48, 82, 54, 70, 44, 90, 64, 52, 76, 42];
const ZONE_WIDTHS = [24, 62, 44, 28, 16, 12];

function SummaryStripSkeleton({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-1.5">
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
          <span className="mb-2.5 h-2 w-6 rounded-full bg-foreground/[0.07]" />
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
      className="mt-2 flex items-center justify-between px-1"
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
  className,
}: {
  variant?: ChartSkeletonVariant;
  summaryCount?: number;
  rowCount?: number;
  className?: string;
}) {
  if (variant === "zones") {
    const rows = Array.from({ length: rowCount });
    return (
      <div
        aria-busy="true"
        className={cn(
          "flex h-full min-h-0 flex-1 animate-pulse flex-col overflow-hidden border-t border-border/50",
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
                className="grid min-h-0 flex-1 grid-cols-[minmax(88px,112px)_minmax(0,1fr)_56px] items-center border-t border-border/40 bg-card/40 px-2 py-0.5"
              >
                <div className="flex items-center gap-2 pr-2">
                  <span className="h-2 w-2 shrink-0 rounded-[1px] bg-foreground/[0.12]" />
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
    return (
      <div
        aria-busy="true"
        className={cn("flex h-full min-h-0 flex-col animate-pulse", className)}
      >
        <SummaryStripSkeleton count={summaryCount} />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <GridlinesWithInnerTicks />
          <div className="relative z-[1] flex min-h-0 flex-1 items-end gap-1.5 px-1 pt-5 pb-1">
            {BAR_HEIGHTS.map((pct, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-sm bg-foreground/[0.08]"
                style={{ height: `${pct}%` }}
              />
            ))}
          </div>
          <XAxisTicksSkeleton count={6} />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      className={cn("flex h-full min-h-0 flex-col animate-pulse", className)}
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
                id="tlChartSkeletonArea"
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
              fill="url(#tlChartSkeletonArea)"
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
