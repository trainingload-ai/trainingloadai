"use client";

import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn, formatter } from "@/lib/utils";
import { resolveMetricColorToken } from "./metric-card-color";

export interface PureZoneRow {
  key: string;
  name: string;
  rangeLabel: string;
  color?: string;
  colorToken?: string;
  durationSec?: number;
  percent?: number;
  comparisonPercent?: number;
}

function formatDurationShort(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0m";
  return formatter("elTimeS", Math.round(sec));
}

export function PureZoneDistributionList({
  mode,
  rows,
  density = "page",
  labels,
  className,
}: {
  mode: "distribution" | "ranges";
  rows: PureZoneRow[];
  density?: "page" | "embedded";
  labels: {
    zone: string;
    distribution: string;
    time: string;
    range: string;
  };
  className?: string;
}) {
  const palette = useChartPalette();
  const isCompact = density === "embedded";

  if (mode === "ranges") {
    return (
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-control",
          className,
        )}
      >
        <div className="grid shrink-0 grid-cols-[minmax(84px,120px)_minmax(0,1fr)] items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground">
          <div>{labels.zone}</div>
          <div className="text-right">{labels.range}</div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {rows.map((row) => {
            const color =
              row.color ?? resolveMetricColorToken(row.colorToken, palette);
            return (
              <div
                key={row.key}
                className={cn(
                  "relative grid grid-cols-[minmax(84px,120px)_minmax(0,1fr)] items-center bg-card px-2 text-caption",
                  isCompact ? "py-1" : "py-2",
                )}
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
                  <span className="truncate text-xs font-medium text-foreground">
                    {row.name}
                  </span>
                </div>
                <div className="relative z-[1] text-right text-caption font-medium tabular-nums text-foreground">
                  {row.rangeLabel || "—"}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-1 flex-col overflow-hidden",
        className,
      )}
    >
      <div
        className={cn(
          "grid shrink-0 items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground",
          isCompact
            ? "grid-cols-[minmax(68px,92px)_minmax(0,1fr)_48px]"
            : "grid-cols-[minmax(84px,112px)_minmax(0,1fr)_56px]",
        )}
      >
        <div>{labels.zone}</div>
        <div>{labels.distribution}</div>
        <div className="text-right">{labels.time}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {rows.map((row) => {
          const color =
            row.color ?? resolveMetricColorToken(row.colorToken, palette);
          const safePercent = Math.min(100, Math.max(0, row.percent ?? 0));
          return (
            <div
              key={row.key}
              className={cn(
                "relative grid min-h-0 flex-1 items-center bg-card px-2 text-caption",
                isCompact
                  ? "grid-cols-[minmax(68px,92px)_minmax(0,1fr)_48px] py-1"
                  : "grid-cols-[minmax(84px,112px)_minmax(0,1fr)_56px] py-1",
              )}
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
                    {row.name}
                  </div>
                  {row.rangeLabel ? (
                    <div className="truncate text-caption tabular-nums leading-tight text-muted-foreground">
                      {row.rangeLabel}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="relative z-[1] pr-2">
                <ZoneProgressBar
                  percent={safePercent}
                  color={color}
                  ariaLabel={`${row.name} ${safePercent.toFixed(1)}%`}
                  valueLabel={`${safePercent.toFixed(1)}%`}
                />
              </div>
              <div className="relative z-[1] text-right text-caption tabular-nums text-foreground">
                {row.durationSec && row.durationSec > 0
                  ? formatDurationShort(row.durationSec)
                  : "–"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
