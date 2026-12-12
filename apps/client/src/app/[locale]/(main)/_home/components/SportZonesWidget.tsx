"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useStore, type SportType } from "@/lib/store";
import { resolveUserZoneSetting, useUserZones } from "@/hooks/useUserZones";
import { useDashboardPMC } from "@/api/usePMC";
import { usePaceZonesDistribution } from "@/api/use-pace";
import { usePowerZonesDistribution } from "@/api/use-power";
import {
  useHeartRateZones,
  useHeartRateZonesDistribution,
} from "@/api/use-heart-rate";
import type { Time } from "@/components/DateSelector/types";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { PureZoneDistributionList } from "@/components/metric-cards/PureZoneDistributionList";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { cn } from "@/lib/utils";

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

function formatZoneRange(
  zoneType: "PACE" | "POWER" | "HEART_RATE",
  sportType: string,
  min?: number,
  max?: number,
  systemUnit: "metric" | "imperial" = "metric",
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
    const factor = systemUnit === "imperial" ? 0.621371 : 1;
    const unit = systemUnit === "imperial" ? "mph" : "km/h";
    const loDisp = loNum * factor;
    const hiDisp = hiNum * factor;
    return hiNum > 0
      ? `${loDisp.toFixed(0)}–${hiDisp.toFixed(0)} ${unit}`
      : `${loDisp.toFixed(0)}+ ${unit}`;
  }
  const isSwim = sportType === "SWIM";
  const paceFactor =
    systemUnit === "imperial" ? (isSwim ? 0.9144 : 1.609344) : 1;
  const unit = isSwim
    ? systemUnit === "imperial"
      ? "/100yd"
      : "/100m"
    : systemUnit === "imperial"
      ? "/mi"
      : "/km";
  const lo = formatSecondsPerUnit(loNum * paceFactor);
  const hi = hiNum > 0 ? formatSecondsPerUnit(hiNum * paceFactor) : "";
  return hi ? `${lo}–${hi}${unit}` : `${lo}${unit}`;
}

function toApiSport(sport: string): SportType {
  if (sport === "CYCLING") return "CYCLING";
  if (sport === "SWIM") return "SWIM";
  return "RUN";
}

export function resolveSportZonesMeta(
  metricKey: string,
  sportType?: HomeWidgetSportFilter,
): {
  titleKey:
    | "paceZonesRun"
    | "paceZonesCycling"
    | "paceZonesSwim"
    | "powerZonesCycling"
    | "hrZones"
    | "hrZonesRun"
    | "hrZonesCycling"
    | "hrZonesSwim";
  sport: "all" | "RUN" | "CYCLING" | "SWIM";
  zoneType: "PACE" | "POWER" | "HEART_RATE";
} {
  switch (metricKey) {
    case "paceZonesCycling":
      return {
        titleKey: "paceZonesCycling",
        sport: "CYCLING",
        zoneType: "PACE",
      };
    case "paceZonesSwim":
      return {
        titleKey: "paceZonesSwim",
        sport: "SWIM",
        zoneType: "PACE",
      };
    case "powerZonesCycling":
      return {
        titleKey: "powerZonesCycling",
        sport: "CYCLING",
        zoneType: "POWER",
      };
    case "hrZonesRun":
    case "runningHrZones":
      return {
        titleKey: "hrZonesRun",
        sport: "RUN",
        zoneType: "HEART_RATE",
      };
    case "hrZonesCycling":
    case "cyclingHrZones":
      return {
        titleKey: "hrZonesCycling",
        sport: "CYCLING",
        zoneType: "HEART_RATE",
      };
    case "hrZonesSwim":
    case "swimmingHrZones":
      return {
        titleKey: "hrZonesSwim",
        sport: "SWIM",
        zoneType: "HEART_RATE",
      };
    case "hrZones": {
      const effectiveSport =
        sportType && sportType !== "all" ? sportType : "all";
      const titleKey =
        effectiveSport === "RUN"
          ? "hrZonesRun"
          : effectiveSport === "CYCLING"
            ? "hrZonesCycling"
            : effectiveSport === "SWIM"
              ? "hrZonesSwim"
              : "hrZones";
      return {
        titleKey,
        sport: effectiveSport,
        zoneType: "HEART_RATE",
      };
    }
    case "paceZonesRun":
    default:
      return {
        titleKey: "paceZonesRun",
        sport: "RUN",
        zoneType: "PACE",
      };
  }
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
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");
  const { systemUnit } = useStore();
  const [days, setDays] = useState<7 | 14 | 30>(7);

  const meta = useMemo(
    () => resolveSportZonesMeta(metricKey, sportType),
    [metricKey, sportType],
  );
  const title = tWidgets(meta.titleKey);

  const today = dayjs().format("YYYY-MM-DD");
  const timeRanges = useMemo<Time[]>(() => {
    const end = dayjs(today).endOf("day");
    const start = end.subtract(days - 1, "day").startOf("day");
    return [
      {
        mode: "range",
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
    ];
  }, [days, today]);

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
  const resolvedHrQuery = useHeartRateZones(
    undefined,
    meta.sport === "all" ? "UNKNOWN" : toApiSport(meta.sport),
    meta.zoneType === "HEART_RATE",
  );
  const { data: allZones } = useUserZones();
  const { fitnessData } = useDashboardPMC();

  const isLoading =
    (meta.zoneType === "PACE" && paceDist.isLoading) ||
    (meta.zoneType === "POWER" && powerDist.isLoading) ||
    (meta.zoneType === "HEART_RATE" &&
      (hrDist.isLoading ||
        (!hrDist.data?.[0]?.zones?.length && resolvedHrQuery.isLoading)));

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
          range: formatZoneRange(
            meta.zoneType,
            meta.sport,
            z.min,
            z.max,
            systemUnit,
          ),
          color: z.color || DEFAULT_ZONE_COLORS[idx % DEFAULT_ZONE_COLORS.length],
          durationSec: dur,
          percent: Math.min(100, Math.max(0, pct)),
        };
      });
    }

    if (
      meta.zoneType === "HEART_RATE" &&
      Array.isArray(resolvedHrQuery.data?.zones) &&
      resolvedHrQuery.data.zones.length > 0
    ) {
      return resolvedHrQuery.data.zones.slice(0, 6).map((z, idx) => ({
        name: z.name || `Z${idx + 1}`,
        range: formatZoneRange(
          "HEART_RATE",
          meta.sport,
          z.min,
          z.max,
          systemUnit,
        ),
        color: z.color || DEFAULT_ZONE_COLORS[idx % DEFAULT_ZONE_COLORS.length],
        durationSec: 0,
        percent: 0,
      }));
    }

    const fallbackSport =
      meta.zoneType === "HEART_RATE"
        ? meta.sport === "all"
          ? "UNKNOWN"
          : meta.sport
        : meta.sport === "all"
          ? "RUN"
          : meta.sport;
    const matched = resolveUserZoneSetting(
      allZones,
      fallbackSport,
      meta.zoneType,
    );
    if (matched && Array.isArray(matched.zones) && matched.zones.length > 0) {
      return matched.zones.slice(0, 6).map((z, idx) => ({
        name: z.name || `Z${idx + 1}`,
        range: formatZoneRange(
          meta.zoneType,
          fallbackSport,
          z.min,
          z.max,
          systemUnit,
        ),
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
        range: formatZoneRange(
          "PACE",
          "RUN",
          z.fastestPaceSecPerKm ?? 0,
          z.slowestPaceSecPerKm ?? 0,
          systemUnit,
        ),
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
    resolvedHrQuery.data?.zones,
    systemUnit,
  ]);

  const retainedRows = useRetainedData(rows, isLoading && rows.length === 0);
  const displayRows = isLoading && retainedRows.length > 0 ? retainedRows : rows;
  const isInitialLoading = isLoading && displayRows.length === 0;
  const isRefetching = isLoading && displayRows.length > 0;

  return (
    <div className="flex h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card">
      {/* Card Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 p-2">
        <span className="min-w-0 truncate text-xs font-semibold text-foreground sm:text-sm">
          {title}
        </span>
        <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
          {DAY_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setDays(option)}
              className={cn(
                "rounded-control px-2 py-1 transition-all",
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
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-caption text-muted-foreground">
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
        <PureZoneDistributionList
          mode="distribution"
          density="page"
          rows={displayRows.map((row, idx) => ({
            key: `${idx}-${row.name}`,
            name: row.name,
            rangeLabel: row.range,
            color: row.color,
            durationSec: row.durationSec,
            percent: row.percent,
          }))}
          labels={{
            zone: zh ? "区间" : "Zone",
            distribution: zh ? "占比分布" : "Distribution",
            time: zh ? "时长" : "Time",
            range: zh ? "范围" : "Range",
          }}
        />
      </SmoothChartFrame>
    </div>
  );
}
