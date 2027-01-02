"use client";

import { comparisonClass } from "@/lib/overview-comparison";

import { ChartRetry } from "@/components/charts/ChartRetry";
import { chartReadDenied } from "@/api/chart-read";
import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useStore, type SportType } from "@/lib/store";
import { resolveUserZoneSetting, useUserZones } from "@/hooks/useUserZones";
import { useFitnessStatus } from "@/api/usePMC";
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
import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import {
  ChartSettings,
  ChartTitle,
  HomeChartDialog,
  useChartPreference,
  useChartSettings,
} from "./HomeChartControls";
import { PeriodTabs } from "./HomePeriodTrend";
import { HomeComparisonPlot, HomeComparisonPlaceholder } from "./HomeComparisonPlot";
import { formatZoneIntensity } from "@shared/zone-intensity";

export type SportZonesRangeId =
  | "6m"
  | "1y"
  | "7d"
  | "14d"
  | "30d"
  | "90d"
  | "ytd";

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
  if (range === "6m" || range === "1y") {
    return {
      mode: "range",
      startDate: end
        .subtract(range === "6m" ? 6 : 12, "month")
        .add(1, "day")
        .startOf("day")
        .toISOString(),
      endDate: end.toISOString(),
    };
  }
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
    startDate: end
      .subtract(days - 1, "day")
      .startOf("day")
      .toISOString(),
    endDate: end.toISOString(),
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
    const loGap =
      loNum != null && Number.isFinite(loNum) && loNum > 0 ? loNum : undefined;
    const hiGap =
      hiNum != null && Number.isFinite(hiNum) && hiNum > 0 ? hiNum : undefined;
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

function formatLocalZoneEffectiveDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = dayjs(iso);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

function toApiSport(sport: string): SportType {
  if (sport === "CYCLING") return "CYCLING";
  if (sport === "SWIM") return "SWIM";
  return "RUN";
}

import { resolveSportZonesMeta, sportZoneOptions } from "./home-chart-options";
export { resolveSportZonesMeta } from "./home-chart-options";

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
  const { systemUnit } = useStore();
  const t = useTranslations("V2HomePage.overviewChart");
  const [days, setDays] = useState<SportZonesRangeId>("7d");
  const [detail, setDetail] = useState<SportZonesRangeId>();
  const range = detail ?? days;
  const base = resolveSportZonesMeta(metricKey, sportType);
  const options = sportZoneOptions(base);
  const pref = useChartPreference(
    base.titleKey,
    options.map((item) => item.titleKey),
  );
  const settings = useChartSettings();
  const meta = resolveSportZonesMeta(pref.metric);
  const title = tWidgets(meta.titleKey);
  const today = dayjs().format("YYYY-MM-DD");
  const timeRanges = useMemo<Time[]>(() => {
    const current = buildSportZonesTimeRange(range, today);
    if (!pref.compare || current.mode !== "range") return [current];
    const end = dayjs(current.startDate).subtract(1, "millisecond");
    const previous = buildSportZonesTimeRange(range, end.format("YYYY-MM-DD"));
    if (previous.mode === "range" && (range === "6m" || range === "1y")) {
      previous.startDate = dayjs(today)
        .subtract(range === "6m" ? 12 : 24, "month")
        .add(1, "day")
        .startOf("day")
        .toISOString();
    }
    return [current, previous];
  }, [range, today, pref.compare]);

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
  const needsFallback = activeDistSucceeded && !activeDist.isPlaceholderData && !distZones?.length;
  const needsHr = needsFallback && meta.zoneType === "HEART_RATE";
  const needsPace = needsFallback && meta.zoneType === "PACE" && meta.sport === "RUN";
  const resolvedHrQuery = useHeartRateZones(
    undefined,
    meta.sport === "all" ? "UNKNOWN" : toApiSport(meta.sport),
    needsHr,
  );
  const zonesQuery = useUserZones(needsFallback);
  const fitnessQuery = useFitnessStatus(needsPace);
  const allZones = zonesQuery.data;
  const fitnessData = fitnessQuery.data;
  const sources = [
    activeDist,
    ...(needsFallback ? [zonesQuery] : []),
    ...(needsHr ? [resolvedHrQuery] : []),
    ...(needsPace ? [fitnessQuery] : []),
  ];
  const isLoading = sources.some((q) => q.isLoading);
  const isFetching = sources.some((q) => q.isFetching);
  const failures = sources.filter((q) => q.isError || q.isPaused);

  const zoneColorFor = (
    zone: { color?: string; order?: number },
    idx: number,
  ) => {
    if (zone.color) return zone.color;
    const orderIdx =
      typeof zone.order === "number" &&
      Number.isFinite(zone.order) &&
      zone.order > 0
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
        const order =
          "order" in z ? (z.order as number | undefined) : undefined;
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

  const isDistError = failures.some((q) => chartReadDenied(q.error)) ||
    (failures.length > 0 && !distZones?.length &&
      (!rows.length || activeDist.isError || activeDist.isPaused));
  const snapshot = useRetainedData(
    {
      rows,
      intensity: activeDist.data?.[0]?.intensity,
      previous: activeDist.data?.[1]?.zones,
      truncatedByZoneChange: activeDist.data?.[0]?.truncatedByZoneChange,
      zoneEffectiveFrom: activeDist.data?.[0]?.zoneEffectiveFrom,
      metric: meta.titleKey,
    },
    (isLoading || isFetching) && rows.length === 0 && !isDistError,
  );
  const displayRows = snapshot.metric === meta.titleKey ? snapshot.rows : [];
  const previous =
    pref.compare && snapshot.metric === meta.titleKey
      ? snapshot.previous
      : undefined;
  const priorTotal =
    previous?.reduce((sum, z) => sum + (z.duration ?? 0), 0) ?? 0;
  const total = displayRows.reduce((sum, z) => sum + z.durationSec, 0);
  const intensity = formatZoneIntensity(snapshot.intensity, total, systemUnit);
  const effectiveDateLabel =
    snapshot.metric === meta.titleKey &&
    snapshot.truncatedByZoneChange === true
      ? formatLocalZoneEffectiveDate(snapshot.zoneEffectiveFrom)
      : null;
  const compared = displayRows.map((row, i) => {
    const before = previous?.find((z) =>
      z.name ? z.name === row.name : "order" in z && z.order === i + 1,
    );
    return {
      ...row,
      comparisonPercent:
        before?.percent ??
        (before?.duration != null && priorTotal > 0
          ? (before.duration / priorTotal) * 100
          : undefined),
    };
  });
  const isInitialLoading = !isDistError && (activeDist.isPlaceholderData || isLoading);
  const isRefetching = isFetching && displayRows.length > 0;

  const translateOrFallback = (
    key: string,
    zhFallback: string,
    enFallback: string,
  ) => {
    const value = tAnalytics(key);
    return value && value !== key ? value : zh ? zhFallback : enFallback;
  };
  const translateWithDate = (
    key: "zonesTruncatedSinceDate" | "zonesActiveSinceDatePendingActivity",
    date: string,
    zhFallback: string,
    enFallback: string,
  ) => {
    const value = tAnalytics(key, { date });
    if (value && value !== key) return value;
    return (zh ? zhFallback : enFallback).replace("{date}", date);
  };
  const zoneEffectiveNotice = effectiveDateLabel
    ? total > 0
      ? translateWithDate(
          "zonesTruncatedSinceDate",
          effectiveDateLabel,
          "仅统计 {date} 区间更新后的活动",
          "Showing activities since zone update on {date}",
        )
      : translateWithDate(
          "zonesActiveSinceDatePendingActivity",
          effectiveDateLabel,
          "新区间已于 {date} 生效，将在下次活动后开始累计",
          "New zones active since {date}; time will accumulate after your next activity",
        )
    : null;

  const periods = SPORT_ZONES_RANGE_OPTIONS.slice(0, 3).map((option) => ({
    key: option.id,
    label: translateOrFallback(
      option.labelKey,
      option.id.replace("d", "天"),
      option.id,
    ),
  }));
  const detailPeriods = [
    ...periods,
    { key: "6m" as const, label: t("rangeSixMonths") },
    { key: "1y" as const, label: t("rangeOneYear") },
  ];
  const format = (sec: number) =>
    [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, Math.round(sec) % 60]
      .map((v, i) => (i ? String(v).padStart(2, "0") : String(v)))
      .join(":");
  const delta = priorTotal ? Math.round((total / priorTotal - 1) * 100) : null;
  // Zone definitions alone do not make a distribution. Keep their ranges on
  // the card and plot the detail only when at least one series has readings.
  const emptyDistribution = displayRows.length > 0 && !compared.some(
    (row) => row.durationSec > 0 || row.percent > 0 || (row.comparisonPercent ?? 0) > 0,
  );
  const zoneCount = meta.zoneType === "POWER" ? 7 : 5;
  const blank = isDistError || (!isLoading && !displayRows.length);
  const message = (expanded: boolean) =>
    isDistError ? (
          <ChartRetry
            role="alert"
            className="h-full min-h-48"
            offline={failures.every((query) => query.isPaused)}
            retrying={failures.some((query) => query.isFetching)}
            onRetry={() => {
              for (const query of failures) {
                if (!query.isPaused && !query.isFetching) void query.refetch({ cancelRefetch: false });
              }
            }}
          />
        ) : expanded && emptyDistribution ? (
          <div className="flex min-h-56 items-center justify-center px-4 text-center text-caption text-muted-foreground">
            {zoneEffectiveNotice ? (
              <p data-testid="zone-effective-window-notice">
                {zoneEffectiveNotice}
              </p>
            ) : (
              translateOrFallback(
                "noDataInRange",
                "所选时间范围内暂无数据",
                "No data in this range",
              )
            )}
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
        );
  const frame = (expanded: boolean) => {
    if (expanded && (isInitialLoading || blank || emptyDistribution)) {
      return (
        <div className="flex flex-col gap-4">
          {isInitialLoading ? (
            <div aria-hidden="true" className="min-h-15" />
          ) : null}
          <HomeComparisonPlaceholder>
            {isInitialLoading ? (
              <ChartSkeleton variant="bar" barCount={zoneCount} className="absolute inset-0 w-full" />
            ) : message(true)}
          </HomeComparisonPlaceholder>
        </div>
      );
    }
    return (
    <SmoothChartFrame
      isInitialLoading={isInitialLoading}
      isRefetching={isRefetching}
      isEmpty={blank}
      className="flex flex-1 flex-col"
      skeleton={<ChartSkeleton variant="zones" rowCount={zoneCount} />}
      empty={message(false)}
    >
      {expanded ? (
        <div className="flex flex-col gap-4">
          {intensity ? (
            <figure
              data-testid="zone-polarization-strip"
              aria-label={tAnalytics("zonePolarizationLabel")}
              className="grid gap-2"
            >
              <div
                aria-hidden="true"
                className="flex h-2 overflow-hidden rounded-full bg-muted"
              >
                {intensity.bands.map((b) => (
                  <span
                    key={b.level}
                    data-polarization-band={b.level}
                    style={{
                      width: b.width + "%",
                      backgroundColor:
                        tokenPalette[
                          b.level === "low"
                            ? "sky-400"
                            : b.level === "mid"
                              ? "amber-500"
                              : "red-500"
                        ],
                    }}
                  />
                ))}
              </div>
              <figcaption className="grid gap-1">
                <div className="grid grid-cols-3 text-center tabular-nums">
                  {intensity.bands.map((b) => (
                    <div key={b.level}>
                      <strong className="text-lg">{b.percent}%</strong>
                      <div className="text-caption text-muted-foreground">
                        {tAnalytics(
                          b.level === "low"
                            ? "zoneIntensityLow"
                            : b.level === "mid"
                              ? "zoneIntensityMid"
                              : "zoneIntensityHigh",
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <p
                  data-testid="zone-intensity-basis"
                  className="text-center text-caption tabular-nums text-muted-foreground"
                >
                  {tAnalytics("zoneIntensityEstimated")} ·{" "}
                  {intensity.basis ?? tAnalytics("zoneIntensityVariable")}
                </p>
              </figcaption>
            </figure>
          ) : null}
          <HomeComparisonPlot
            key={range}
            showValues
            barMaxWidth={overviewBars.zoneBarMaxWidth}
            bars
            color={tokenPalette["sky-400"]}
            format={(v) => Math.round(v) + "%"}
            points={compared.map((row, i) => ({
              label: "Z" + (i + 1),
              caption: [row.name, row.range, format(row.durationSec)]
                .filter(Boolean)
                .join(" · "),
              color: row.color,
              value: row.percent,
              previous: row.comparisonPercent,
            }))}
            summary={
              <>
                <div>
                  <strong className="text-2xl">{format(total)}</strong>
                  <div className="text-caption text-muted-foreground">
                    {tAnalytics("zoneTimeColumn")}
                  </div>
                </div>
                {pref.compare && delta != null && (
                  <div className="text-right text-sm">
                    <div className="text-caption text-muted-foreground">
                      <i className="mr-1 inline-block size-2.5 rounded-sm bg-muted-foreground/40" />
                      {t("previousPeriod")}
                    </div>
                    {format(priorTotal)}{" "}
                    <span className={comparisonClass(locale,delta)}>
                      {delta > 0 ? "+" : ""}{delta}%
                    </span>
                  </div>
                )}
              </>
            }
          />
          {zoneEffectiveNotice ? (
            <p
              data-testid="zone-effective-window-notice"
              className="text-center text-caption text-muted-foreground"
            >
              {zoneEffectiveNotice}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <PureZoneDistributionList
            mode="distribution"
            density="page"
            className="h-auto min-h-0 flex-1"
            comparisonLabel={pref.compare ? t("previousPeriod") : undefined}
            systemUnit={systemUnit}
            rows={compared.map((row, idx) => ({
              key: `${idx}-${row.name}`,
              name: row.name,
              rangeLabel: row.range,
              color: row.color,
              durationSec: row.durationSec,
              percent: row.percent,
              comparisonPercent: row.comparisonPercent,
            }))}
            labels={{
              zone: translateOrFallback("zoneColumn", "区间", "Zone"),
              distribution: pref.compare
                ? t("chartPeriod")
                : translateOrFallback(
                    "zoneDistributionColumn",
                    "占比分布",
                    "Distribution",
                  ),
              time: translateOrFallback("zoneTimeColumn", "时长", "Time"),
              range: translateOrFallback("zoneRangeColumn", "范围", "Range"),
            }}
          />
          {zoneEffectiveNotice ? (
            <p
              data-testid="zone-effective-window-notice"
              className="shrink-0 px-3 py-2 text-caption text-muted-foreground"
            >
              {zoneEffectiveNotice}
            </p>
          ) : null}
        </div>
      )}
    </SmoothChartFrame>
    );
  };
  return (
    <>
      <article
        className="relative flex h-full min-h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card"
        {...settings.events}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          <ChartTitle title={title} onClick={() => setDetail(days)} />
          <PeriodTabs
            label={title}
            value={days}
            items={periods}
            onChange={setDays}
          />
        </div>
        <ChartSettings
          title={title}
          settings={settings}
          preference={pref}
          options={options.map((m) => ({
            key: m.titleKey,
            label: tWidgets(m.titleKey),
          }))}
        />
        {/* Reserve the table header, one two-line label per expected zone, and any footer notice. */}
        <div
          className="flex min-h-0 flex-1 flex-col"
          style={{
            minHeight: `${2 + zoneCount * 2.375 + (zoneEffectiveNotice ? 2 : 0)}rem`,
          }}
        >
          {frame(false)}
        </div>
      </article>
      <HomeChartDialog
        title={title}
        open={!!detail}
        onOpenChange={(show) => !show && setDetail(undefined)}
      >
        <PeriodTabs<SportZonesRangeId>
          expanded
          value={range}
          items={detailPeriods}
          onChange={setDetail}
        />
        {frame(true)}
      </HomeChartDialog>
    </>
  );
}
