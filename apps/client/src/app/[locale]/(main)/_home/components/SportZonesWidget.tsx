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
import { useChartPalette } from "@/hooks/useChartPalette";
import { PureZoneDistributionList } from "@/components/metric-cards/PureZoneDistributionList";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { cn } from "@/lib/utils";

export type SportZonesRangeId = "7d" | "14d" | "30d" | "90d" | "ytd";

export const SPORT_ZONES_RANGE_OPTIONS: ReadonlyArray<{
  readonly id: SportZonesRangeId;
  readonly labelKey:
    | "range7d"
    | "range14d"
    | "range30d"
    | "range90d"
    | "rangeYtd";
}> = [
  { id: "7d", labelKey: "range7d" },
  { id: "14d", labelKey: "range14d" },
  { id: "30d", labelKey: "range30d" },
  { id: "90d", labelKey: "range90d" },
  { id: "ytd", labelKey: "rangeYtd" },
];

export function buildSportZonesTimeRange(
  range: SportZonesRangeId,
  today: string,
): Time {
  const end = dayjs(today).endOf("day");
  if (range === "ytd") {
    return {
      mode: "range",
      startDate: end.startOf("year").toISOString(),
      endDate: end.toISOString(),
    };
  }
  const days =
    range === "90d" ? 90 : range === "30d" ? 30 : range === "14d" ? 14 : 7;
  return {
    mode: "range",
    startDate: end.subtract(days - 1, "day").startOf("day").toISOString(),
    endDate: end.toISOString(),
  };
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

/**
 * Compute 3-band intensity polarization (Low / Moderate / High) when there are
 * at least 3 zones and positive accumulated duration.
 */
export function computeZonePolarization(
  rows: ReadonlyArray<{ durationSec: number }>,
): ZonePolarizationBreakdown | null {
  if (rows.length < 3) return null;
  const safeDurations = rows.map((r) =>
    Number.isFinite(r.durationSec) && r.durationSec > 0 ? r.durationSec : 0,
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
  let remainder = 100 - floors.reduce((s, v) => s + v, 0);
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

export type ZoneRangeBoundUnit =
  | "SEC_PER_KM"
  | "SEC_PER_100M"
  | "KMH"
  | "SEC_PER_M"
  | "PERCENT";

export function formatZoneRange(
  zoneType: "PACE" | "POWER" | "HEART_RATE",
  sportType: string,
  min?: number,
  max?: number,
  systemUnit: "metric" | "imperial" = "metric",
  boundUnit?: ZoneRangeBoundUnit,
): string {
  if (min == null && max == null) return "";
  if (boundUnit === "PERCENT") {
    const loPct = min != null && Number.isFinite(min) ? Math.round(min) : null;
    const hiPct = max != null && Number.isFinite(max) ? Math.round(max) : null;
    if (loPct != null && hiPct != null && hiPct > 0) {
      return `${loPct}–${hiPct}%`;
    }
    if (loPct != null) return `${loPct}%+`;
    if (hiPct != null) return `≤${hiPct}%`;
    return "";
  }

  let loNum = min;
  let hiNum = max;
  if (zoneType === "PACE" && boundUnit === "SEC_PER_M") {
    const loGap = loNum != null && Number.isFinite(loNum) && loNum > 0 ? loNum : undefined;
    const hiGap = hiNum != null && Number.isFinite(hiNum) && hiNum > 0 ? hiNum : undefined;
    if (sportType === "CYCLING") {
      const sLow = hiGap != null ? 3.6 / hiGap : undefined;
      const sHigh = loGap != null ? 3.6 / loGap : undefined;
      loNum = sLow != null && sHigh != null ? Math.min(sLow, sHigh) : sLow;
      hiNum = sLow != null && sHigh != null ? Math.max(sLow, sHigh) : sHigh;
    } else {
      const scale = sportType === "SWIM" ? 100 : 1000;
      loNum = loGap != null ? loGap * scale : undefined;
      hiNum = hiGap != null ? hiGap * scale : undefined;
    }
  }

  const safeLo = loNum ?? 0;
  const safeHi = hiNum ?? 0;
  if (zoneType === "POWER") {
    return safeHi > 0
      ? `${Math.round(safeLo)}–${Math.round(safeHi)}W`
      : `${Math.round(safeLo)}+W`;
  }
  if (zoneType === "HEART_RATE") {
    return safeHi > 0
      ? `${Math.round(safeLo)}–${Math.round(safeHi)} bpm`
      : `${Math.round(safeLo)}+ bpm`;
  }
  if (sportType === "CYCLING") {
    const factor = systemUnit === "imperial" ? 1 / 1.609344 : 1;
    const unit = systemUnit === "imperial" ? "mph" : "km/h";
    const loDisp = safeLo * factor;
    const hiDisp = safeHi * factor;
    return safeHi > 0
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
  const lo = formatSecondsPerUnit(safeLo * paceFactor);
  const hi = safeHi > 0 ? formatSecondsPerUnit(safeHi * paceFactor) : "";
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
  const tAnalytics = useTranslations("V2HomePage.deepAnalytics");
  const tError = useTranslations("ErrorBoundary");
  const { systemUnit } = useStore();
  const { progressColors } = useChartPalette();
  const [range, setRange] = useState<SportZonesRangeId>("7d");

  const meta = useMemo(
    () => resolveSportZonesMeta(metricKey, sportType),
    [metricKey, sportType],
  );
  const title = tWidgets(meta.titleKey);

  const today = dayjs().format("YYYY-MM-DD");
  const timeRanges = useMemo<Time[]>(
    () => [buildSportZonesTimeRange(range, today)],
    [range, today],
  );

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
  const activeDist =
    meta.zoneType === "PACE"
      ? paceDist
      : meta.zoneType === "POWER"
        ? powerDist
        : hrDist;
  const distZones = activeDist.data?.[0]?.zones;
  // HOME-08: Only fall back to configured zone ranges on a confirmed empty success,
  // never when the distribution query failed or is still pending.
  const distIsSuccess: boolean | undefined = activeDist.isSuccess;
  const activeDistSucceeded =
    distIsSuccess === true ||
    (distIsSuccess === undefined &&
      !activeDist.isLoading &&
      !activeDist.isError &&
      activeDist.data !== undefined);
  const needsFallback = activeDistSucceeded && !distZones?.length;
  const resolvedHrQuery = useHeartRateZones(
    undefined,
    meta.sport === "all" ? "UNKNOWN" : toApiSport(meta.sport),
    needsFallback && meta.zoneType === "HEART_RATE",
  );
  const { data: allZones } = useUserZones();
  const { fitnessData } = useDashboardPMC();

  const isLoading =
    activeDist.isLoading ||
    (needsFallback && meta.zoneType === "HEART_RATE" && resolvedHrQuery.isLoading);
  const isFetching =
    activeDist.isFetching ||
    (needsFallback && meta.zoneType === "HEART_RATE" && resolvedHrQuery.isFetching);
  const isDistError = activeDist.isError && !distZones?.length;

  const zoneColorFor = (zone: { color?: string; order?: number }, idx: number) => {
    if (zone.color) return zone.color;
    const orderIdx =
      typeof zone.order === "number" && Number.isFinite(zone.order) && zone.order > 0
        ? Math.floor(zone.order) - 1
        : idx;
    return DEFAULT_ZONE_COLORS[orderIdx % DEFAULT_ZONE_COLORS.length];
  };

  const rows: ZoneBarRow[] = useMemo(() => {
    if (Array.isArray(distZones) && distZones.length > 0) {
      const totalSec = distZones.reduce(
        (sum, z) => sum + (Number(z.duration) || 0),
        0,
      );
      // HOME-07: Preserve all valid zones (e.g. 7-zone power) so total time & % conserve 100%.
      return distZones.map((z, idx) => {
        const dur = Number(z.duration) || 0;
        const pct =
          typeof z.percent === "number"
            ? z.percent
            : totalSec > 0
              ? (dur / totalSec) * 100
              : 0;
        const boundUnit =
          "boundUnit" in z
            ? (z.boundUnit as ZoneRangeBoundUnit | undefined)
            : undefined;
        const order = "order" in z ? (z.order as number | undefined) : undefined;
        return {
          name: z.name || `Z${order ?? idx + 1}`,
          range: formatZoneRange(
            meta.zoneType,
            meta.sport,
            z.min,
            z.max,
            systemUnit,
            boundUnit,
          ),
          color: zoneColorFor({ color: z.color, order }, idx),
          durationSec: dur,
          percent: Math.min(100, Math.max(0, pct)),
        };
      });
    }

    if (!needsFallback) return [];

    if (
      meta.zoneType === "HEART_RATE" &&
      Array.isArray(resolvedHrQuery.data?.zones) &&
      resolvedHrQuery.data.zones.length > 0
    ) {
      return resolvedHrQuery.data.zones.map((z, idx) => {
        const zoneOrder =
          typeof (z as { order?: number }).order === "number"
            ? (z as { order?: number }).order
            : undefined;
        return {
          name: z.name || `Z${zoneOrder ?? idx + 1}`,
          range: formatZoneRange(
            "HEART_RATE",
            meta.sport,
            z.min,
            z.max,
            systemUnit,
          ),
          color: zoneColorFor(z, idx),
          durationSec: 0,
          percent: 0,
        };
      });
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
      const matchedBoundUnit: ZoneRangeBoundUnit | undefined =
        matched.benchmark && matched.benchmark !== "CUSTOM"
          ? "PERCENT"
          : undefined;
      return matched.zones.map((z, idx) => {
        const zoneOrder =
          typeof (z as { order?: number }).order === "number"
            ? (z as { order?: number }).order
            : undefined;
        return {
          name: z.name || `Z${zoneOrder ?? idx + 1}`,
          range: formatZoneRange(
            meta.zoneType,
            fallbackSport,
            z.min,
            z.max,
            systemUnit,
            matchedBoundUnit,
          ),
          color: zoneColorFor(z, idx),
          durationSec: 0,
          percent: 0,
        };
      });
    }

    if (
      fallbackSport === "RUN" &&
      meta.zoneType === "PACE" &&
      Array.isArray(fitnessData?.paceZones) &&
      fitnessData.paceZones.length > 0
    ) {
      return fitnessData.paceZones.map((z, idx) => ({
        name: z.name || `Z${z.order ?? idx + 1}`,
        range: formatZoneRange(
          "PACE",
          "RUN",
          z.fastestPaceSecPerKm ?? 0,
          z.slowestPaceSecPerKm ?? 0,
          systemUnit,
        ),
        color: zoneColorFor({ order: z.order }, idx),
        durationSec: 0,
        percent: 0,
      }));
    }

    return [];
  }, [
    allZones,
    distZones,
    fitnessData?.paceZones,
    meta.sport,
    meta.zoneType,
    needsFallback,
    resolvedHrQuery.data?.zones,
    systemUnit,
  ]);

  const retainedRows = useRetainedData(
    rows,
    (isLoading || isFetching) && rows.length === 0 && !isDistError,
  );
  const displayRows =
    !isDistError && (isLoading || isFetching) && retainedRows.length > 0
      ? retainedRows
      : rows;
  const isInitialLoading = isLoading && displayRows.length === 0;
  const isRefetching = isFetching && displayRows.length > 0;
  const polarization = useMemo(
    () => computeZonePolarization(displayRows),
    [displayRows],
  );
  const lowColor = progressColors?.fitness?.fill ?? tokenPalette["sky-400"];
  const midColor = progressColors?.warning?.fill ?? tokenPalette["amber-500"];
  const highColor = progressColors?.danger?.fill ?? tokenPalette["red-500"];

  const translateOrFallback = (
    key: string,
    zhFallback: string,
    enFallback: string,
  ) => {
    const value = tAnalytics(key);
    return value && value !== key ? value : zh ? zhFallback : enFallback;
  };

  return (
    <article className="flex min-h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card">
      {/* Card Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 p-2">
        <span className="min-w-0 truncate text-xs font-semibold text-foreground sm:text-sm">
          {title}
        </span>
        <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
          {SPORT_ZONES_RANGE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={range === option.id}
              onClick={() => setRange(option.id)}
              className={cn(
                "rounded-control px-2 py-1 transition-all",
                range === option.id
                  ? "bg-card font-medium text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {translateOrFallback(
                option.labelKey,
                option.id === "ytd"
                  ? "今年"
                  : `${option.id.replace("d", "")}天`,
                option.id === "ytd" ? "YTD" : option.id,
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ActivityZoneTable-style compact zone distribution table */}
      <SmoothChartFrame
        isInitialLoading={isInitialLoading}
        isRefetching={isRefetching}
        isEmpty={isDistError || (!isLoading && displayRows.length === 0)}
        className="flex flex-1 flex-col"
        skeleton={<ChartSkeleton variant="zones" rowCount={5} />}
        empty={
          isDistError ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-2 text-center text-caption text-muted-foreground"
            >
              <span>{tError("loadFailed")}</span>
              <button
                type="button"
                onClick={() => void activeDist.refetch()}
                className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {tError("retry")}
              </button>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-caption text-muted-foreground">
              <span>
                {translateOrFallback(
                  "noZonesConfigured",
                  "暂未配置该运动区间",
                  "No zones configured",
                )}
              </span>
              <Link
                href="/settings"
                className="text-foreground underline-offset-4 hover:underline"
              >
                {translateOrFallback(
                  "configureZonesInSettings",
                  "前往设置配置区间 →",
                  "Configure in settings →",
                )}
              </Link>
            </div>
          )
        }
      >
        {polarization ? (
          <div
            data-testid="zone-polarization-strip"
            className="shrink-0 px-3 pb-2"
          >
            <div
              role="img"
              aria-label={`${translateOrFallback("zonePolarizationLabel", "强度极化分布", "Intensity Polarization")}: ${polarization.lowZoneTag} ${polarization.lowPct}%, ${polarization.midZoneTag} ${polarization.midPct}%, ${polarization.highZoneTag} ${polarization.highPct}%`}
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
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-caption tabular-nums">
              <div className="flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: lowColor }}
                />
                <span className="text-muted-foreground">
                  {translateOrFallback("zoneIntensityLow", "低强度", "Low")}{" "}
                  {polarization.lowZoneTag}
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
                  {translateOrFallback("zoneIntensityMid", "中强度", "Moderate")}{" "}
                  {polarization.midZoneTag}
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
                  {translateOrFallback("zoneIntensityHigh", "高强度", "High")}{" "}
                  {polarization.highZoneTag}
                </span>
                <span className="font-semibold text-foreground">
                  {polarization.highPct}%
                </span>
              </div>
            </div>
          </div>
        ) : null}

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
            zone: translateOrFallback("zoneColumn", "区间", "Zone"),
            distribution: translateOrFallback(
              "zoneDistributionColumn",
              "占比分布",
              "Distribution",
            ),
            time: translateOrFallback("zoneTimeColumn", "时长", "Time"),
            range: translateOrFallback("zoneRangeColumn", "范围", "Range"),
          }}
        />
      </SmoothChartFrame>
    </article>
  );
}
