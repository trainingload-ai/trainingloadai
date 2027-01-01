"use client";

import { formatZoneIntensity, type ZoneIntensity } from "@shared/zone-intensity";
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

export interface ZonePolarizationLabels {
  title: string;
  estimated?: string;
  variable?: string;
  low: string;
  mid: string;
  high: string;
}

export function resolvePrimaryZoneKey<
  T extends Pick<PureZoneRow, "key" | "percent">,
>(rows: readonly T[]): string | null {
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
  intensity,
  systemUnit,
  polarizationLabels,
  comparisonLabel,
  labels,
  className,
}: {
  mode: "distribution" | "ranges";
  rows: PureZoneRow[];
  density?: "page" | "embedded";
  intensity?: ZoneIntensity;
  systemUnit?: "metric" | "imperial";
  polarizationLabels?: ZonePolarizationLabels;
  comparisonLabel?: string;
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
  const distributionColumns = isCompact
    ? "grid-cols-[minmax(68px,92px)_minmax(0,1fr)_minmax(56px,auto)]"
    : "grid-cols-[minmax(84px,128px)_minmax(64px,1fr)_minmax(64px,auto)]";

  const polarization = mode === "distribution" && polarizationLabels
    ? formatZoneIntensity(intensity, rows.reduce((sum, row) => sum + (row.durationSec ?? 0), 0), systemUnit)
    : null;

  if (mode === "ranges") {
    const total = Math.max(1, rows.length);
    return (
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-control",
          !isCompact && "h-full",
          className,
        )}
      >
        <div className="grid shrink-0 grid-cols-[minmax(88px,132px)_minmax(0,1fr)] items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground">
          <div>{labels.zone}</div>
          <div className="text-right">{labels.range}</div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {rows.map((row, index) => {
            const color =
              row.color ?? resolveMetricColorToken(row.colorToken, palette);
            const tierPercent = Math.round(((index + 1) / total) * 100);
            const rangeText = row.rangeLabel || "—";
            return (
              <div
                key={row.key}
                className={cn(
                  "relative grid grid-cols-[minmax(88px,132px)_minmax(0,1fr)] items-center bg-card px-2 text-caption",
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
                <div className="relative z-[1]">
                  <ZoneProgressBar
                    percent={tierPercent}
                    color={color}
                    ariaLabel={`${row.name} ${rangeText}`}
                    valueLabel={rangeText}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const primaryZoneKey = resolvePrimaryZoneKey(rows);
  const colors = {
    low: palette.progressColors?.fitness?.fill ?? tokenPalette["sky-400"],
    mid: palette.progressColors?.warning?.fill ?? tokenPalette["amber-500"],
    high: palette.progressColors?.danger?.fill ?? tokenPalette["red-500"],
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden",
        !isCompact && "h-full",
        className,
      )}
    >
      {polarization && polarizationLabels ? (
        <figure
          data-testid="zone-polarization-strip"
          aria-label={polarizationLabels.title}
          className={cn("shrink-0 pb-2", isCompact ? "px-2" : "px-3")}
        >
          <div aria-hidden="true" className="flex h-2 w-full overflow-hidden rounded-full bg-track">
            {polarization.bands.map(({ level, width }) => width > 0 && (
              <span
                key={level}
                data-polarization-band={level}
                className="h-full transition-all duration-200"
                style={{ width: `${width}%`, backgroundColor: colors[level] }}
              />
            ))}
          </div>
          <figcaption className="mt-2 text-caption tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              {polarization.bands.map(({ level, percent }) => (
                <div key={level} className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: colors[level] }}
                  />
                  <span className="text-muted-foreground">{polarizationLabels[level]}</span>
                  <span className="font-semibold text-foreground">{percent}%</span>
                </div>
              ))}
            </div>
            {polarizationLabels.estimated && <div className="mt-1 text-muted-foreground">
              {polarizationLabels.estimated} · {polarization.basis ?? polarizationLabels.variable}
            </div>}
          </figcaption>
        </figure>
      ) : null}

      <div
        className={cn(
          "grid shrink-0 items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground",
          distributionColumns,
        )}
      >
        <div>{labels.zone}</div>
        <div className={comparisonLabel ? "pe-4 text-end" : undefined}>{labels.distribution}</div>
        <div className="text-right">{comparisonLabel ?? labels.time}</div>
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
                "relative grid min-h-0 flex-1 items-center px-2 py-1 text-caption",
                isPrimary ? "bg-surface/60" : "bg-card",
                distributionColumns,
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
                  ariaLabel={`${row.name} ${Number(safePercent.toFixed(1))}%`}
                  valueLabel={`${Number(safePercent.toFixed(1))}%`}
                />
              </div>
              <div
                className={cn(
                  "relative z-[1] whitespace-nowrap text-right text-caption tabular-nums text-foreground",
                  comparisonLabel && "text-muted-foreground",
                  isPrimary && !comparisonLabel && "font-semibold",
                )}
              >
                {comparisonLabel ? (row.comparisonPercent == null ? "—" : Number(row.comparisonPercent.toFixed(1)) + "%") :
                  row.durationSec && row.durationSec > 0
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
