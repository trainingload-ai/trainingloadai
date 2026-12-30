"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity01Icon,
  ArrowRight01Icon,
  DashboardSpeed01Icon,
  FireIcon,
  FlashIcon,
  HealthIcon,
  WeightScale01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { chartReadDenied, chartRetryAction } from "@/api/chart-read";
import { HomeMetricRetry } from "./HomeMetricRetry";
import { SportType } from "@/api/activities";
import { getUserFitnessMetricAutoHistory } from "@/api/settings";
import { getBodyWeightHistory } from "@/api/health-data";
import { useSimpleApiQuery } from "@/hooks/useApiQuery";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useChartPalette } from "@/hooks/useChartPalette";
import { getMetricProgressColors } from "@/lib/chart-data-utils";
import { useStore } from "@/lib/store";
import { clamp } from "@/lib/utils";
import { MetricProgressBar } from "@/components/charts/MetricProgressBar";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import type { MetricKey } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-types";
import { getFitnessMetricType } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-model";
import { buildMetricDocsLinks } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/fitness-status-model";
import { MetricMiniCardSkeleton } from "@/components/charts/ChartSkeleton";

const MetricHistoryDialog = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/dashboard/components/FitnessStatus/MetricHistoryDialog"
    ).then((module) => module.MetricHistoryDialog),
  { ssr: false },
);

const HISTORY_KEY_MAP: Partial<Record<string, MetricKey>> = {
  ftp: "ftp",
  cp: "cp",
  wPrime: "wPrime",
  pmax: "pMax",
  tp: "tp",
  cs: "cs",
  dPrime: "dPrime",
  aerobicThresholdPace: "aetPace",
  lthr: "lthr",
  maxHeartRate: "maxHr",
  weight: "weight",
};

const KG_TO_LB = 2.20462;
const METERS_TO_FEET = 3.28084;
const METERS_PER_MILE = 1609.344;
const METERS_PER_100_YARDS = 91.44;

function formatPaceFromSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "-";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function toPaceSeconds(
  raw: number | undefined,
  sport: SportType | undefined,
  systemUnit: "metric" | "imperial" = "metric",
): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  if (sport === SportType.SWIM) {
    const secPer100m = raw < 10 ? 100 / raw : raw;
    return systemUnit === "imperial"
      ? secPer100m * (METERS_PER_100_YARDS / 100)
      : secPer100m;
  }
  const secPerKm = raw < 20 ? 1000 / raw : raw;
  return systemUnit === "imperial"
    ? secPerKm * (METERS_PER_MILE / 1000)
    : secPerKm;
}

function formatSpeedOrPace(
  raw: number | undefined,
  sport: SportType | undefined,
  systemUnit: "metric" | "imperial" = "metric",
): { value: string; unit: string; sec: number | null } {
  const unit =
    sport === SportType.SWIM
      ? systemUnit === "imperial"
        ? "/100yd"
        : "/100m"
      : systemUnit === "imperial"
        ? "/mi"
        : "/km";
  const sec = toPaceSeconds(raw, sport, systemUnit);
  if (sec == null) {
    return {
      value: "-",
      unit,
      sec: null,
    };
  }
  return {
    value: formatPaceFromSec(sec),
    unit,
    sec,
  };
}

function toSportType(filter?: HomeWidgetSportFilter): SportType | undefined {
  if (filter === "RUN") return SportType.RUN;
  if (filter === "CYCLING") return SportType.CYCLING;
  if (filter === "SWIM") return SportType.SWIM;
  return undefined;
}

export function ThresholdMetricWidget({
  metricKey,
  sportType,
}: {
  metricKey: string;
  sportType?: HomeWidgetSportFilter;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tFitness = useTranslations("dashboard.fitnessStatus");
  const { systemUnit } = useStore();
  const { scheme } = useChartPalette();
  const resolvedSport = toSportType(sportType);
  const profileQuery = useUserProfile(resolvedSport);
  const { data: profile, isPending } = profileQuery;
  const [chartOpen, setChartOpen] = useState(false);
  const historyKey = HISTORY_KEY_MAP[metricKey];

  const historyQuery = useSimpleApiQuery<Array<{ value: number }>>(
    [
      "threshold-historical-max",
      historyKey ?? metricKey,
      String(resolvedSport ?? SportType.UNKNOWN),
    ],
    async () => {
      if (!historyKey) return [];
      if (historyKey === "weight") {
        const res = await getBodyWeightHistory(365);
        return res.points.map((p) => ({ value: p.value }));
      }
      if (historyKey === "dPrime") {
        const rows = await getUserFitnessMetricAutoHistory(
          "CS",
          resolvedSport ?? SportType.UNKNOWN,
        );
        return rows
          .filter(
            (r): r is typeof r & { value2: number } =>
              typeof r.value2 === "number" && Number.isFinite(r.value2) && r.value2 > 0,
          )
          .map((r) => ({ value: r.value2 }));
      }
      const rows = await getUserFitnessMetricAutoHistory(
        getFitnessMetricType(historyKey),
        resolvedSport ?? SportType.UNKNOWN,
      );
      return rows.map((r) => ({ value: r.value }));
    },
    {
      enabled: Boolean(historyKey),
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  );

  const sportTag =
    sportType === "RUN"
      ? zh
        ? "跑步"
        : "Run"
      : sportType === "CYCLING"
        ? zh
          ? "骑行"
          : "Cycling"
        : sportType === "SWIM"
          ? zh
            ? "游泳"
            : "Swim"
          : "";

  let title = metricKey;
  let value = "-";
  let unit = "";
  let currentNumeric: number | null = null;
  let isLowerBetter = false;
  let valueAccessory: string | null = null;
  let metricIcon: HugeIconData = Activity01Icon;

  const weight = profile?.weight;
  const prefix = sportTag ? `${sportTag} ` : "";

  switch (metricKey) {
    case "ftp": {
      title = `${prefix}FTP`;
      metricIcon = FlashIcon;
      if (profile?.ftp && profile.ftp > 0) {
        currentNumeric = profile.ftp;
        value = String(Math.round(profile.ftp));
        unit = "W";
        if (weight && weight > 0) {
          valueAccessory = `${(profile.ftp / weight).toFixed(2)} W/kg`;
        }
      }
      break;
    }
    case "cp": {
      title = `${prefix}CP`;
      metricIcon = FlashIcon;
      if (profile?.cp && profile.cp > 0) {
        currentNumeric = profile.cp;
        value = String(Math.round(profile.cp));
        unit = "W";
        if (weight && weight > 0) {
          valueAccessory = `${(profile.cp / weight).toFixed(2)} W/kg`;
        }
      }
      break;
    }
    case "wPrime": {
      title = `${prefix}W'`;
      metricIcon = FireIcon;
      if (profile?.wPrime && profile.wPrime > 0) {
        currentNumeric = profile.wPrime;
        if (profile.wPrime >= 1000) {
          value = (profile.wPrime / 1000).toFixed(1);
          unit = "kJ";
        } else {
          value = String(Math.round(profile.wPrime));
          unit = "J";
        }
      }
      break;
    }
    case "pmax": {
      title = `${prefix}Pmax`;
      metricIcon = FlashIcon;
      if (profile?.Pmax && profile.Pmax > 0) {
        currentNumeric = profile.Pmax;
        value = String(Math.round(profile.Pmax));
        unit = "W";
      }
      break;
    }
    case "tp": {
      title = zh ? `${prefix}阈值配速 (TP)` : `${prefix}Threshold Pace`;
      metricIcon = DashboardSpeed01Icon;
      isLowerBetter = true;
      const formatted = formatSpeedOrPace(
        profile?.tp,
        resolvedSport,
        systemUnit,
      );
      value = formatted.value;
      unit = formatted.unit;
      currentNumeric = formatted.sec;
      break;
    }
    case "cs": {
      title =
        resolvedSport === SportType.SWIM
          ? zh
            ? "游泳 CSS"
            : "Swim CSS"
          : zh
            ? `${prefix}临界速度 (CS)`
            : `${prefix}Critical Speed`;
      metricIcon = DashboardSpeed01Icon;
      isLowerBetter = true;
      const formatted = formatSpeedOrPace(
        profile?.cs,
        resolvedSport,
        systemUnit,
      );
      value = formatted.value;
      unit = formatted.unit;
      currentNumeric = formatted.sec;
      break;
    }
    case "dPrime": {
      title = `${prefix}D'`;
      metricIcon = FireIcon;
      if (profile?.dPrime && profile.dPrime > 0) {
        currentNumeric = profile.dPrime;
        const displayVal =
          systemUnit === "imperial"
            ? Math.round(profile.dPrime * METERS_TO_FEET)
            : Math.round(profile.dPrime);
        value = String(displayVal);
        unit = systemUnit === "imperial" ? "ft" : "m";
      }
      break;
    }
    case "aerobicThresholdPace": {
      title = zh ? "有氧阈值配速 (AeT)" : "Aerobic Threshold";
      metricIcon = DashboardSpeed01Icon;
      isLowerBetter = true;
      if (
        profile?.aerobicThresholdPaceSec &&
        profile.aerobicThresholdPaceSec > 0
      ) {
        const displaySec =
          systemUnit === "imperial"
            ? profile.aerobicThresholdPaceSec * (METERS_PER_MILE / 1000)
            : profile.aerobicThresholdPaceSec;
        currentNumeric = displaySec;
        value = formatPaceFromSec(displaySec);
        unit = systemUnit === "imperial" ? "/mi" : "/km";
      }
      break;
    }
    case "lthr": {
      title = zh ? `${prefix}乳酸阈值心率` : `${prefix}LTHR`;
      metricIcon = HealthIcon;
      if (profile?.lthr && profile.lthr > 0) {
        currentNumeric = profile.lthr;
        value = String(Math.round(profile.lthr));
        unit = "bpm";
      }
      break;
    }
    case "maxHeartRate": {
      title = zh ? `${prefix}最大心率` : `${prefix}Max HR`;
      metricIcon = HealthIcon;
      if (profile?.maxHeartRate && profile.maxHeartRate > 0) {
        currentNumeric = profile.maxHeartRate;
        value = String(Math.round(profile.maxHeartRate));
        unit = "bpm";
      }
      break;
    }
    case "weight": {
      title = zh ? "体重" : "Weight";
      metricIcon = WeightScale01Icon;
      if (profile?.weight && profile.weight > 0) {
        currentNumeric = profile.weight;
        const displayWeight =
          systemUnit === "imperial"
            ? Number(profile.weight) * KG_TO_LB
            : Number(profile.weight);
        value = displayWeight.toFixed(1);
        unit = systemUnit === "imperial" ? "lb" : "kg";
      }
      break;
    }
    default:
      break;
  }

  const percent = useMemo(() => {
    if (currentNumeric == null || currentNumeric <= 0) return 0;
    const histValues = (historyQuery.data ?? [])
      .map((r) =>
        isLowerBetter ? toPaceSeconds(r.value, resolvedSport, systemUnit) : r.value,
      )
      .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
    if (histValues.length === 0) return null;
    if (isLowerBetter) {
      const best = Math.min(currentNumeric, ...histValues);
      if (best <= 0) return 100;
      return clamp(Math.round((best / currentNumeric) * 100), 0, 100);
    }
    const maxVal = Math.max(currentNumeric, ...histValues);
    if (maxVal <= 0) return 0;
    return clamp(Math.round((currentNumeric / maxVal) * 100), 0, 100);
  }, [currentNumeric, historyQuery.data, isLowerBetter, resolvedSport, systemUnit]);

  const resolvedHistoryKey: MetricKey = historyKey ?? "ftp";
  const barColors = getMetricProgressColors(resolvedHistoryKey, scheme);
  const description = useMemo(() => {
    const detailsKey = `${resolvedHistoryKey}.details`;
    const translated = tFitness(detailsKey);
    return translated === detailsKey ? undefined : translated;
  }, [resolvedHistoryKey, tFitness]);
  const docsLinks = useMemo(
    () =>
      buildMetricDocsLinks({
        key: resolvedHistoryKey,
        title,
        locale,
        t: tFitness,
      }),
    [locale, resolvedHistoryKey, tFitness, title],
  );

  const retry = chartRetryAction([profileQuery, historyQuery]);
  if (retry) {
    return (
      <HomeMetricRetry
        title={title}
        value={
          !chartRetryAction([profileQuery]) &&
          value !== "-" &&
          !chartReadDenied(historyQuery.error)
            ? [value, unit].filter(Boolean).join(" ")
            : undefined
        }
        {...retry}
      />
    );
  }

  if (isPending) {
    return <MetricMiniCardSkeleton className="min-h-28" />;
  }

  const showPercent = value !== "-" && percent != null;
  return (
    <>
      <button
        type="button"
        onClick={() => setChartOpen(true)}
        className="group flex h-full min-h-28 w-full flex-col justify-between gap-2 rounded-card bg-card p-4 text-left shadow-card transition-colors hover:bg-muted/60"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span data-home-widget-title className="truncate text-body font-medium text-foreground">
            {title}
          </span>
          <HugeIcon
            icon={metricIcon}
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1">
            <span className="text-display font-semibold leading-none tabular-nums tracking-tight text-foreground pc:text-title">
              {value}
            </span>
            {unit && value !== "-" ? (
              <span className="text-caption font-normal text-muted-foreground">
                {unit}
              </span>
            ) : null}
          </div>
          {valueAccessory ? (
            <span className="shrink-0 text-caption font-medium tabular-nums text-muted-foreground">
              {valueAccessory}
            </span>
          ) : null}
        </div>
        <div className="flex w-full items-center gap-2">
          {historyKey && historyQuery.isPending ? (
            <div
              aria-busy="true"
              className="h-4 flex-1 animate-pulse rounded-control bg-muted motion-reduce:animate-none"
            />
          ) : (
            <MetricProgressBar
              percent={percent ?? 0}
              fillColor={barColors.fill}
              trackColor={barColors.track}
              ariaLabel={`${title} ${showPercent ? `${percent}%` : ""}`.trim()}
              ariaValueNow={percent ?? 0}
              valueLabel={showPercent ? `${percent}%` : "—"}
            />
          )}
          <HugeIcon
            icon={ArrowRight01Icon}
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </button>

      {chartOpen ? (
        <MetricHistoryDialog
          open={chartOpen}
          onOpenChange={setChartOpen}
          metricKey={resolvedHistoryKey}
          title={title}
          currentValue={value}
          unit={unit}
          valueAccessory={valueAccessory}
          fallbackCurrentValue={currentNumeric}
          sportTypeOverride={sportType}
          defaultRangeDays="90"
          allowedRangeDays={["30", "90", "180", "365"]}
          description={description}
          links={docsLinks}
          mobileSheet
        />
      ) : null}
    </>
  );
}
