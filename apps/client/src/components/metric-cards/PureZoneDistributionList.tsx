"use client";

import { useMemo } from "react";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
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

export interface ZonePolarizationBreakdown {
  lowPct: number;
  midPct: number;
  highPct: number;
  lowWidth: number;
  midWidth: number;
  highWidth: number;
  lowZoneTag: string;
  midZoneTag: string;
  highZoneTag: string;
}

export interface ZonePolarizationLabels {
  title: string;
  low: string;
  mid: string;
  high: string;
}

/**
 * Compute 3-band intensity polarization (Low / Moderate / High) when there are
 * at least 3 zones and positive accumulated duration.
 */
export function computeZonePolarization(
  rows: ReadonlyArray<{ durationSec?: number }>,
): ZonePolarizationBreakdown | null {
  if (rows.length < 3) return null;
  const safeDurations = rows.map((r) =>
    r.durationSec != null && Number.isFinite(r.durationSec) && r.durationSec > 0
      ? r.durationSec
      : 0,
  );
  const totalSec = safeDurations.reduce((sum, d) => sum + d, 0);
  if (totalSec <= 0) return null;

  let lowSec: number;
  let midSec: number;
  let highSec: number;
  let lowZoneTag: string;
  let midZoneTag: string;
  let highZoneTag: string;

  if (rows.length === 3) {
    lowSec = safeDurations[0]!;
    midSec = safeDurations[1]!;
    highSec = safeDurations[2]!;
    lowZoneTag = "Z1";
    midZoneTag = "Z2";
    highZoneTag = "Z3";
  } else {
    lowSec = safeDurations[0]! + safeDurations[1]!;
    midSec = safeDurations[2]!;
    highSec = safeDurations.slice(3).reduce((sum, d) => sum + d, 0);
    lowZoneTag = "Z1–Z2";
    midZoneTag = "Z3";
    highZoneTag = rows.length > 5 ? "Z4+" : "Z4–Z5";
  }

  const raw = [
    (lowSec / totalSec) * 100,
    (midSec / totalSec) * 100,
    (highSec / totalSec) * 100,
  ];
  // Largest-remainder rounding so displayed integers always sum to 100.
  const floors = raw.map((v) => Math.floor(v));
  const remainder = 100 - floors.reduce((s, v) => s + v, 0);
  const order = raw
    .map((v, idx) => ({ idx, frac: v - floors[idx]! }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder; i++) {
    floors[order[i % order.length]!.idx]! += 1;
  }

  return {
    lowPct: floors[0]!,
    midPct: floors[1]!,
    highPct: floors[2]!,
    lowWidth: raw[0]!,
    midWidth: raw[1]!,
    highWidth: raw[2]!,
    lowZoneTag,
    midZoneTag,
    highZoneTag,
  };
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
  showPolarization = true,
  polarizationLabels,
  labels,
  className,
}: {
  mode: "distribution" | "ranges";
  rows: PureZoneRow[];
  density?: "page" | "embedded";
  showPolarization?: boolean;
  polarizationLabels?: ZonePolarizationLabels;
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

  const polarization = useMemo(
    () =>
      mode === "distribution" && showPolarization && polarizationLabels
        ? computeZonePolarization(rows)
        : null,
    [mode, polarizationLabels, rows, showPolarization],
  );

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
  const lowColor = palette.progressColors?.fitness?.fill ?? tokenPalette["sky-400"];
  const midColor = palette.progressColors?.warning?.fill ?? tokenPalette["amber-500"];
  const highColor = palette.progressColors?.danger?.fill ?? tokenPalette["red-500"];

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden",
        !isCompact && "h-full",
        className,
      )}
    >
      {polarization && polarizationLabels ? (
        <div
          data-testid="zone-polarization-strip"
          className={cn("shrink-0 pb-2", isCompact ? "px-2" : "px-3")}
        >
          <div
            role="img"
            aria-label={`${polarizationLabels.title}: ${polarization.lowZoneTag} ${polarization.lowPct}%, ${polarization.midZoneTag} ${polarization.midPct}%, ${polarization.highZoneTag} ${polarization.highPct}%`}
            className="flex h-2 w-full overflow-hidden rounded-full bg-track"
          >
            {polarization.lowWidth > 0 ? (
              <span
                data-polarization-band="low"
                className="h-full transition-all duration-200"
                style={{
                  width: `${polarization.lowWidth}%`,
                  backgroundColor: lowColor,
                }}
              />
            ) : null}
            {polarization.midWidth > 0 ? (
              <span
                data-polarization-band="mid"
                className="h-full transition-all duration-200"
                style={{
                  width: `${polarization.midWidth}%`,
                  backgroundColor: midColor,
                }}
              />
            ) : null}
            {polarization.highWidth > 0 ? (
              <span
                data-polarization-band="high"
                className="h-full transition-all duration-200"
                style={{
                  width: `${polarization.highWidth}%`,
                  backgroundColor: highColor,
                }}
              />
            ) : null}
          </div>
          <div
            className={cn(
              "mt-2 flex flex-wrap items-center justify-between gap-y-1 text-caption tabular-nums",
              isCompact ? "gap-x-2" : "gap-x-3",
            )}
          >
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: lowColor }}
              />
              <span className="text-muted-foreground">
                {polarizationLabels.low} {polarization.lowZoneTag}
              </span>
              <span className="font-semibold text-foreground">
                {polarization.lowPct}%
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: midColor }}
              />
              <span className="text-muted-foreground">
                {polarizationLabels.mid} {polarization.midZoneTag}
              </span>
              <span className="font-semibold text-foreground">
                {polarization.midPct}%
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: highColor }}
              />
              <span className="text-muted-foreground">
                {polarizationLabels.high} {polarization.highZoneTag}
              </span>
              <span className="font-semibold text-foreground">
                {polarization.highPct}%
              </span>
            </div>
          </div>
        </div>
      ) : null}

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
