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

export function resolvePrimaryZoneKey(
  rows: readonly PureZoneRow[],
): string | null {
  let maxPercent = 0;
  let winnerKey: string | null = null;
  let tie = false;

  for (const row of rows) {
    const pct = Number.isFinite(row.percent) ? (row.percent ?? 0) : 0;
    if (pct <= 0) continue;
    if (pct > maxPercent + 1e-6) {
      maxPercent = pct;
      winnerKey = row.key;
      tie = false;
    } else if (Math.abs(pct - maxPercent) <= 1e-6) {
      tie = true;
    }
  }

  return !tie && maxPercent > 0 ? winnerKey : null;
}

function formatDurationShort(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "00:00";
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
          !isCompact && "h-full",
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
                  isCompact ? "py-1" : "min-h-0 flex-1 py-2",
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

  const primaryZoneKey = resolvePrimaryZoneKey(rows);

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden",
        !isCompact && "h-full",
        className,
      )}
    >
      <div
        className={cn(
          "grid shrink-0 items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground",
          isCompact
            ? "grid-cols-[minmax(68px,92px)_minmax(0,1fr)_minmax(56px,auto)]"
            : "grid-cols-[minmax(84px,112px)_minmax(0,1fr)_minmax(64px,auto)]",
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
          const isPrimary = primaryZoneKey === row.key;
          return (
            <div
              key={row.key}
              data-primary-zone={isPrimary ? "true" : undefined}
              className={cn(
                "relative grid min-h-0 flex-1 items-center px-2 text-caption",
                isPrimary ? "bg-surface/60" : "bg-card",
                isCompact
                  ? "grid-cols-[minmax(68px,92px)_minmax(0,1fr)_minmax(56px,auto)] py-1"
                  : "grid-cols-[minmax(84px,112px)_minmax(0,1fr)_minmax(64px,auto)] py-1",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-0",
                  isPrimary
                    ? "opacity-[0.10] dark:opacity-[0.16]"
                    : "opacity-[0.04] dark:opacity-[0.08]",
                )}
                style={{ backgroundColor: color }}
              />
              {isPrimary ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 z-[2] w-[3px]"
                  style={{ backgroundColor: color }}
                />
              ) : null}
              <div className="relative z-[1] flex min-w-0 items-center gap-2 pr-2">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0"
                  style={{ backgroundColor: color }}
                />
                <div className="min-w-0">
                  <div
                    className={cn(
                      "truncate text-xs leading-tight text-foreground",
                      isPrimary ? "font-semibold" : "font-medium",
                    )}
                  >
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
              <div
                className={cn(
                  "relative z-[1] whitespace-nowrap text-right text-caption tabular-nums text-foreground",
                  isPrimary && "font-semibold",
                )}
              >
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
