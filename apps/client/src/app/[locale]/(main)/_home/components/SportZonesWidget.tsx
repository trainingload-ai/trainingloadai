"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { SportType } from "@/lib/store";
import { useUserZones } from "@/hooks/useUserZones";
import { useDashboardPMC } from "@/api/usePMC";
import { usePaceZonesDistribution } from "@/api/use-pace";
import { usePowerZonesDistribution } from "@/api/use-power";
import { useHeartRateZonesDistribution } from "@/api/use-heart-rate";
import type { Time } from "@/components/DateSelector/types";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { cn, formatter } from "@/lib/utils";

const DAY_OPTIONS: readonly (7 | 14 | 30)[] = [7, 14, 30];

const DEFAULT_ZONE_COLORS = [
  tokenPalette["slate-400"],
  tokenPalette["sky-400"],
  tokenPalette["green-500"],
  tokenPalette["amber-500"],
  tokenPalette["red-500"],
  tokenPalette["purple-500"],
  tokenPalette["pink-500"],
];

type ZoneBarRow = {
  name: string;
  range: string;
  color: string;
  durationSec: number;
  percent: number;
};

function formatSecondsPerUnit(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function formatDurationShort(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0m";
  return formatter("elTimeS", Math.round(sec));
}

function formatZoneRange(
  zoneType: "PACE" | "POWER" | "HEART_RATE",
  sportType: string,
  min?: number,
  max?: number,
): string {
  if (min == null && max == null) return "";
  const loNum = min ?? 0;
  const hiNum = max ?? 0;
  if (zoneType === "POWER") {
    return hiNum > 0
      ? `${Math.round(loNum)}–${Math.round(hiNum)}W`
      : `${Math.round(loNum)}+W`;
  }
  if (zoneType === "HEART_RATE") {
    return hiNum > 0
      ? `${Math.round(loNum)}–${Math.round(hiNum)} bpm`
      : `${Math.round(loNum)}+ bpm`;
  }
  if (sportType === "CYCLING") {
    return hiNum > 0
      ? `${loNum.toFixed(0)}–${hiNum.toFixed(0)} km/h`
      : `${loNum.toFixed(0)}+ km/h`;
  }
  const unit = sportType === "SWIM" ? "/100m" : "/km";
  const lo = formatSecondsPerUnit(loNum);
  const hi = hiNum > 0 ? formatSecondsPerUnit(hiNum) : "";
  return hi ? `${lo}–${hi}${unit}` : `${lo}${unit}`;
}

function toApiSport(sport: string): SportType {
  if (sport === "CYCLING") return "CYCLING";
  if (sport === "SWIM") return "SWIM";
  return "RUN";
}

export function SportZonesWidget({
  metricKey,
  sportType,
}: {
  metricKey: string;
  sportType?: HomeWidgetSportFilter;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const [days, setDays] = useState<7 | 14 | 30>(7);

  const meta = useMemo(() => {
    switch (metricKey) {
      case "paceZonesCycling":
        return {
          title: zh ? "骑行配速区间" : "Cycling Speed Zones",
          sport: "CYCLING",
          zoneType: "PACE" as const,
        };
      case "paceZonesSwim":
        return {
          title: zh ? "游泳配速区间" : "Swimming Pace Zones",
          sport: "SWIM",
          zoneType: "PACE" as const,
        };
      case "powerZonesCycling":
        return {
          title: zh ? "骑行功率区间" : "Cycling Power Zones",
          sport: "CYCLING",
          zoneType: "POWER" as const,
        };
      case "hrZones": {
        const effectiveSport =
          sportType && sportType !== "all" ? sportType : "all";
        const sportPrefix =
          effectiveSport === "CYCLING"
            ? zh
              ? "骑行"
              : "Cycling "
            : effectiveSport === "SWIM"
              ? zh
                ? "游泳"
                : "Swimming "
              : effectiveSport === "RUN"
                ? zh
                  ? "跑步"
                  : "Running "
                : "";
        return {
          title: zh ? `${sportPrefix}心率区间` : `${sportPrefix}HR Zones`,
          sport: effectiveSport,
          zoneType: "HEART_RATE" as const,
        };
      }
      case "paceZonesRun":
      default:
        return {
          title: zh ? "跑步配速区间" : "Running Pace Zones",
          sport: "RUN",
          zoneType: "PACE" as const,
        };
    }
  }, [metricKey, sportType, zh]);

  const timeRanges = useMemo<Time[]>(() => {
    const end = dayjs().endOf("day");
    const start = end.subtract(days - 1, "day").startOf("day");
    return [
      {
        mode: "range",
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
    ];
  }, [days]);

  const paceDist = usePaceZonesDistribution(
    meta.zoneType === "PACE" ? timeRanges : null,
    toApiSport(meta.sport),
  );
  const powerDist = usePowerZonesDistribution(
    meta.zoneType === "POWER" ? timeRanges : null,
    toApiSport(meta.sport),
  );
  const hrDist = useHeartRateZonesDistribution(
    meta.zoneType === "HEART_RATE" ? timeRanges : null,
    meta.sport === "all" ? "all" : toApiSport(meta.sport),
  );
  const { data: allZones } = useUserZones();
  const { fitnessData } = useDashboardPMC();

  const isLoading =
    (meta.zoneType === "PACE" && paceDist.isLoading) ||
    (meta.zoneType === "POWER" && powerDist.isLoading) ||
    (meta.zoneType === "HEART_RATE" && hrDist.isLoading);

  const rows: ZoneBarRow[] = useMemo(() => {
    const distZones =
      meta.zoneType === "PACE"
        ? paceDist.data?.[0]?.zones
        : meta.zoneType === "POWER"
          ? powerDist.data?.[0]?.zones
          : hrDist.data?.[0]?.zones;

    if (Array.isArray(distZones) && distZones.length > 0) {
      const totalSec = distZones.reduce(
        (sum, z) => sum + (Number(z.duration) || 0),
        0,
      );
      return distZones.slice(0, 6).map((z, idx) => {
        const dur = Number(z.duration) || 0;
        const pct =
          typeof z.percent === "number"
            ? z.percent
            : totalSec > 0
              ? (dur / totalSec) * 100
              : 0;
        return {
          name: z.name || `Z${idx + 1}`,
          range: formatZoneRange(meta.zoneType, meta.sport, z.min, z.max),
          color: z.color || DEFAULT_ZONE_COLORS[idx % DEFAULT_ZONE_COLORS.length],
          durationSec: dur,
          percent: Math.min(100, Math.max(0, pct)),
        };
      });
    }

    const fallbackSport = meta.sport === "all" ? "RUN" : meta.sport;
    const matched = allZones?.find(
      (z) =>
        z.sportType?.toUpperCase() === fallbackSport &&
        z.zoneType?.toUpperCase() === meta.zoneType,
    );
    if (matched && Array.isArray(matched.zones) && matched.zones.length > 0) {
      return matched.zones.slice(0, 6).map((z, idx) => ({
        name: z.name || `Z${idx + 1}`,
        range: formatZoneRange(meta.zoneType, fallbackSport, z.min, z.max),
        color: z.color || DEFAULT_ZONE_COLORS[idx % DEFAULT_ZONE_COLORS.length],
        durationSec: 0,
        percent: 0,
      }));
    }

    if (
      fallbackSport === "RUN" &&
      meta.zoneType === "PACE" &&
      Array.isArray(fitnessData?.paceZones) &&
      fitnessData.paceZones.length > 0
    ) {
      return fitnessData.paceZones.slice(0, 6).map((z, idx) => ({
        name: z.name || `Z${idx + 1}`,
        range: `${formatSecondsPerUnit(z.fastestPaceSecPerKm ?? 0)}–${formatSecondsPerUnit(z.slowestPaceSecPerKm ?? 0)}/km`,
        color: DEFAULT_ZONE_COLORS[idx % DEFAULT_ZONE_COLORS.length],
        durationSec: 0,
        percent: 0,
      }));
    }

    return [];
  }, [
    allZones,
    fitnessData?.paceZones,
    hrDist.data,
    meta.sport,
    meta.zoneType,
    paceDist.data,
    powerDist.data,
  ]);

  const retainedRows = useRetainedData(rows, rows.length === 0);
  const displayRows = isLoading && retainedRows.length > 0 ? retainedRows : rows;
  const isInitialLoading = isLoading && displayRows.length === 0;
  const isRefetching = isLoading && displayRows.length > 0;
  const totalDurationSec = displayRows.reduce((s, r) => s + r.durationSec, 0);

  return (
    <div className="flex h-[288px] flex-col overflow-hidden rounded-surface bg-neutral-100 dark:bg-muted/45">
      {/* Card Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 p-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-xs font-semibold text-foreground sm:text-sm">
            {meta.title}
          </span>
          {totalDurationSec > 0 ? (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {formatDurationShort(totalDurationSec)}
            </span>
          ) : null}
        </div>
        <div className="inline-flex shrink-0 items-center rounded-lg bg-foreground/[0.05] p-0.5 text-[11px]">
          {DAY_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setDays(option)}
              className={cn(
                "rounded-md px-2 py-0.5 transition-all",
                days === option
                  ? "bg-background font-medium text-foreground shadow-xs dark:bg-foreground/15"
                  : "text-muted-foreground/80 hover:text-foreground",
              )}
            >
              {zh ? `${option}天` : `${option}d`}
            </button>
          ))}
        </div>
      </div>

      {/* ActivityZoneTable-style compact zone distribution table */}
      <SmoothChartFrame
        isInitialLoading={isInitialLoading}
        isRefetching={isRefetching}
        isEmpty={!isLoading && displayRows.length === 0}
        className="flex-1"
        skeleton={<ChartSkeleton variant="zones" rowCount={5} />}
        empty={
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <span>{zh ? "暂未配置该运动区间" : "No zones configured"}</span>
            <Link
              href="/settings"
              className="text-foreground underline-offset-4 hover:underline"
            >
              {zh ? "前往设置配置区间 →" : "Configure in settings →"}
            </Link>
          </div>
        }
      >
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden border-t border-border/50">
          <div className="grid shrink-0 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_56px] items-center bg-muted/45 px-2 py-1.5 text-[11px] font-medium text-muted-foreground dark:bg-muted/30">
            <div>{zh ? "区间" : "Zone"}</div>
            <div>{zh ? "占比分布" : "Distribution"}</div>
            <div className="text-right">{zh ? "时长" : "Time"}</div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            {displayRows.map((row) => {
              const safePercent = Math.min(100, Math.max(0, row.percent));
              return (
                <div
                  key={row.name}
                  className="relative grid min-h-0 flex-1 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_56px] items-center border-t border-border/40 bg-card/60 px-2 py-0.5 text-xs dark:bg-card/40"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 opacity-[0.04] dark:opacity-[0.08]"
                    style={{ backgroundColor: row.color }}
                  />
                  <div className="relative z-[1] flex min-w-0 items-center gap-2 pr-2">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium leading-tight text-foreground">
                        {row.name}
                      </div>
                      {row.range ? (
                        <div className="truncate text-[10px] tabular-nums leading-tight text-muted-foreground">
                          {row.range}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="relative z-[1] pr-2">
                    <div className="relative h-[22px] w-full overflow-hidden rounded-xs">
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 opacity-10 dark:opacity-[0.16]"
                        style={{ backgroundColor: row.color }}
                      />
                      {safePercent > 0 ? (
                        <div
                          aria-label={`${row.name} ${safePercent.toFixed(1)}%`}
                          className="absolute inset-y-0 left-0 overflow-hidden rounded-xs transition-[width] duration-300"
                          role="img"
                          style={{ width: `${safePercent}%` }}
                        >
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 opacity-25"
                            style={{ backgroundColor: row.color }}
                          />
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 opacity-40"
                            style={{
                              backgroundImage: `repeating-linear-gradient(118deg, transparent 0, transparent 9px, ${row.color} 9px, ${row.color} 11px)`,
                            }}
                          />
                        </div>
                      ) : null}
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-end px-2 text-[11px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
                        {`${safePercent.toFixed(1)}%`}
                      </div>
                    </div>
                  </div>
                  <div className="relative z-[1] text-right text-[11px] tabular-nums text-foreground/80">
                    {row.durationSec > 0 ? formatDurationShort(row.durationSec) : "–"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </SmoothChartFrame>
    </div>
  );
}
