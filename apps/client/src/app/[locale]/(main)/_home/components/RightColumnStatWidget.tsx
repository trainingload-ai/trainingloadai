"use client";

import { ChartRetry } from "@/components/charts/ChartRetry";
import { chartRetryAction } from "@/api/chart-read";
import { useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity01Icon,
  ArrowRight01Icon,
  BatteryCharging01Icon,
  Clock01Icon,
  DashboardSpeed01Icon,
  Dumbbell01Icon,
  FastWindIcon,
  FireIcon,
  FlashIcon,
  FootprintsIcon,
  HealthIcon,
  Moon02Icon,
  MountainIcon,
  Route02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import type { HomeWidgetItem } from "@shared/home-workbench";
import {
  useDashboardRolling7dSummaryPair,
  useDashboardWeeklySummaryPair,
  useStrengthSummary,
  type StrengthSummaryBucket,
  type WeeklySummaryKey,
} from "@/api/charts";
import { formatValue } from "@/hooks/useFormatterBySettings";
import { useChartPalette } from "@/hooks/useChartPalette";
import { getMetricProgressColors } from "@/lib/chart-data-utils";
import { useStore } from "@/lib/store";
import { clamp } from "@/lib/utils";
import { MetricProgressBar } from "@/components/charts/MetricProgressBar";
import {
  formatHealthCardValue,
  type HealthCardKey,
  type HealthOverviewCard,
} from "@/components/health/health-overview-model";
import {
  HealthMetricCardEmpty,
  useHealthOverviewCopy,
} from "@/components/health/HealthOverviewSection";
import { MetricDetailDialog } from "@/components/metrics/MetricDetailDialog";
import {
  ChartSkeleton,
  MetricMiniCardSkeleton,
} from "@/components/charts/ChartSkeleton";
import {
  ChartSettings,
  useChartPreference,
  useChartSettings,
} from "./HomeChartControls";
import { HomeHealthTrend } from "./HomeHealthTrend";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

const SummaryMetricChart = dynamic(
  () => import("./HomeActivityTrend").then((m) => m.HomeActivityTrend),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-surface bg-surface p-3">
        <ChartSkeleton variant="bar" className="h-[260px]" />
      </div>
    ),
  },
);

const ACTIVITY_TO_WEEKLY_KEY: Record<string, WeeklySummaryKey> = {
  distance: "weekDistance",
  duration: "weekDuration",
  count: "weekCount",
  speed: "weekSpeed",
  power: "weekPower",
  heartRate: "weekHeartRate",
  climb: "weekClimb",
  calories: "weekCalories",
};

const KG_TO_LB = 2.20462;
const METERS_TO_FEET = 3.28084;
const METERS_PER_MILE = 1609.344;
const METERS_PER_YARD = 0.9144;
const METERS_PER_100_YARDS = 91.44;

export function formatRightColumnActivityMetric(args: {
  metricKey: string;
  raw: number;
  sportType?: HomeWidgetItem["sportType"];
  systemUnit: "metric" | "imperial";
  sessionsUnit: string;
}): { value: string; unit: string } {
  const { metricKey, raw, sportType, systemUnit, sessionsUnit } = args;
  if (!Number.isFinite(raw)) {
    return { value: "-", unit: "" };
  }

  switch (metricKey) {
    case "distance": {
      if (sportType === "SWIM") {
        const display =
          systemUnit === "imperial"
            ? Math.round(raw / METERS_PER_YARD)
            : Math.round(raw);
        return {
          value: display.toLocaleString(),
          unit: systemUnit === "imperial" ? "yd" : "m",
        };
      }
      const kmOrMi =
        systemUnit === "imperial" ? raw / METERS_PER_MILE : raw / 1000;
      const decimals = kmOrMi >= 100 ? 0 : 1;
      return {
        value: kmOrMi.toFixed(decimals),
        unit: systemUnit === "imperial" ? "mi" : "km",
      };
    }
    case "speed": {
      if (sportType === "RUN") {
        const unit = systemUnit === "imperial" ? "/mi" : "/km";
        if (raw <= 0) return { value: "-", unit };
        return {
          value: formatValue(raw, "pace", systemUnit),
          unit,
        };
      }
      if (sportType === "SWIM") {
        const unit = systemUnit === "imperial" ? "/100yd" : "/100m";
        if (raw <= 0) return { value: "-", unit };
        const dist = systemUnit === "imperial" ? METERS_PER_100_YARDS : 100;
        const totalSec = Math.round(dist / raw);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return {
          value: `${mins}:${secs < 10 ? "0" : ""}${secs}`,
          unit,
        };
      }
      return {
        value: formatValue(raw, "speed", systemUnit),
        unit: systemUnit === "imperial" ? "mph" : "km/h",
      };
    }
    case "power":
      return { value: Math.round(raw).toLocaleString(), unit: "W" };
    case "heartRate":
      return { value: Math.round(raw).toLocaleString(), unit: "bpm" };
    case "climb": {
      const display =
        systemUnit === "imperial"
          ? Math.round(raw * METERS_TO_FEET)
          : Math.round(raw);
      return {
        value: display.toLocaleString(),
        unit: systemUnit === "imperial" ? "ft" : "m",
      };
    }
    case "calories":
      return { value: Math.round(raw).toLocaleString(), unit: "kcal" };
    case "count":
      return { value: Math.round(raw).toLocaleString(), unit: sessionsUnit };
    case "duration":
      return { value: formatValue(raw, "duration", systemUnit), unit: "" };
    default:
      return {
        value: formatValue(raw, metricKey, systemUnit),
        unit: "",
      };
  }
}

export function computeStrengthWeeklyPercent(args: {
  current: number;
  previous: number;
  daily30?: ReadonlyArray<StrengthSummaryBucket & { date: string }>;
  field: "sessions" | "totalSets" | "totalVolumeKg";
}): number {
  const { current, previous, daily30, field } = args;
  if (!Number.isFinite(current) || current <= 0) return 0;

  let rollingPeak = 0;
  if (daily30 && daily30.length >= 7) {
    let windowSum = 0;
    for (let i = 0; i < daily30.length; i += 1) {
      const val = Number(daily30[i]?.[field] ?? 0);
      windowSum += Number.isFinite(val) ? val : 0;
      if (i >= 7) {
        const drop = Number(daily30[i - 7]?.[field] ?? 0);
        windowSum -= Number.isFinite(drop) ? drop : 0;
      }
      if (i >= 6 && windowSum > rollingPeak) {
        rollingPeak = windowSum;
      }
    }
  }

  const safePrev = Number.isFinite(previous) && previous > 0 ? previous : 0;
  const maxVal = Math.max(current, safePrev, rollingPeak);
  return maxVal > 0 ? clamp(Math.round((current / maxVal) * 100), 0, 100) : 0;
}

function getWidgetIcon(metricKey?: string): HugeIconData {
  switch (metricKey) {
    case "sleep":
      return Moon02Icon;
    case "hrv":
    case "restingHeartRate":
    case "heartRate":
      return HealthIcon;
    case "bodyBattery":
      return BatteryCharging01Icon;
    case "spo2":
      return FastWindIcon;
    case "steps":
      return FootprintsIcon;
    case "distance":
      return Route02Icon;
    case "duration":
      return Clock01Icon;
    case "speed":
      return DashboardSpeed01Icon;
    case "power":
      return FlashIcon;
    case "climb":
      return MountainIcon;
    case "calories":
      return FireIcon;
    case "overview":
    case "sessions":
    case "totalSets":
    case "totalVolumeKg":
      return Dumbbell01Icon;
    default:
      return Activity01Icon;
  }
}

export function RightColumnStatWidget({
  widget,
  weekly = false,
  title,
  healthCard,
  healthReferenceDate,
  healthLoading = false,
  healthError = false,
  healthOffline,
  healthRetrying,
  onRetryHealth,
  fallbackSportType = "RUN",
}: {
  widget: HomeWidgetItem;
  weekly?: boolean;
  title: string;
  healthCard?: HealthOverviewCard;
  healthReferenceDate?: string;
  healthLoading?: boolean;
  healthError?: boolean;
  healthOffline?: boolean;
  healthRetrying?: boolean;
  onRetryHealth?: () => void;
  fallbackSportType?: "RUN" | "CYCLING" | "SWIM";
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tChart = useTranslations("V2HomePage.overviewChart");
  const tUnits = useTranslations("V2HomePage.workbenchUnits");
  const { systemUnit } = useStore();
  const { scheme } = useChartPalette();
  const healthCopy = useHealthOverviewCopy();
  const [chartOpen, setChartOpen] = useState(false);

  const isActivity = widget.type === "activity_chart";
  const isStrength = widget.type === "strength_summary";
  const isHealth = widget.type === "health_metric";

  const resolvedMetricKey =
    isStrength && (!widget.metricKey || widget.metricKey === "overview")
      ? "totalVolumeKg"
      : (widget.metricKey ?? "distance");
  const preference = useChartPreference(resolvedMetricKey);
  const settings = useChartSettings();
  const effectiveActivitySport =
    isActivity &&
    widget.metricKey === "speed" &&
    (!widget.sportType || widget.sportType === "all")
      ? fallbackSportType
      : (widget.sportType ?? "all");

  const rolling = useDashboardRolling7dSummaryPair(
    effectiveActivitySport,
    isActivity && !weekly,
  );
  const week = useDashboardWeeklySummaryPair(
    effectiveActivitySport,
    isActivity && weekly,
  );
  const activityQuery = weekly ? week : rolling;
  const strengthQuery = useStrengthSummary(7, isStrength);
  const strength30Query = useStrengthSummary(
    30,
    isStrength && !preference.compare,
  );

  const isInitialLoading =
    (isHealth && healthLoading && !healthCard) ||
    (isActivity && activityQuery.isPending && !activityQuery.isPaused && !activityQuery.data) ||
    (isStrength && strengthQuery.isPending && !strengthQuery.isPaused && !strengthQuery.data);

  if (isInitialLoading) {
    return <MetricMiniCardSkeleton className="min-h-28" />;
  }

  const retry = isHealth
    ? healthError && onRetryHealth && { onRetry: onRetryHealth, offline: healthOffline, retrying: healthRetrying }
    : chartRetryAction(isActivity ? [activityQuery] :
        preference.compare ? [strengthQuery] : [strengthQuery, strength30Query]);

  if (retry) {
    return (
      <div
        className="flex h-full min-h-28 w-full flex-col justify-between gap-2 rounded-card bg-card p-4 text-left shadow-card"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span data-home-widget-title className="truncate text-body font-medium text-foreground">
            {title}
          </span>
          <HugeIcon
            icon={getWidgetIcon(widget.metricKey)}
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <ChartRetry role="alert" className="grow justify-center" compact {...retry} />
      </div>
    );
  }

  const widgetIcon = getWidgetIcon(widget.metricKey);
  const barColors = getMetricProgressColors(resolvedMetricKey, scheme);

  let displayValue = "-";
  let displayUnit = "";
  let valueAccessory: string | null = null;
  let percent: number | null = null;
  let context: string | null = null;

  if (isHealth) {
    if (healthCard && Number.isFinite(healthCard.latestValue)) {
      displayValue = formatHealthCardValue(healthCard, locale);
      switch (healthCard.key) {
        case "hrv":
          displayUnit = "ms";
          break;
        case "restingHeartRate":
          displayUnit = "bpm";
          break;
        case "bodyBattery":
        case "spo2":
          displayUnit = "%";
          break;
        case "steps":
          displayUnit = tUnits("steps");
          break;
        default:
          displayUnit = "";
          break;
      }
      const last = healthCard.points?.find(
        (p) => p.date === healthCard.latestDate,
      );
      valueAccessory = last?.extreme
        ? tChart(last.extreme === "peak" ? "readingPeak" : "readingLow")
        : healthCard.key === "bodyBattery"
          ? tChart("batteryLatest")
          : null;
      context = healthCard.latestDate;
    }
  } else if (isActivity && widget.metricKey) {
    const weeklyKey = ACTIVITY_TO_WEEKLY_KEY[widget.metricKey];
    const isAverageActivityMetric =
      widget.metricKey === "speed" ||
      widget.metricKey === "power" ||
      widget.metricKey === "heartRate";
    const raw = weeklyKey
      ? activityQuery.data?.[weeklyKey]?.current
      : undefined;
    const prev = weeklyKey
      ? activityQuery.data?.[weeklyKey]?.previous
      : undefined;
    const format = (value: number | null | undefined) =>
      typeof value === "number" &&
      Number.isFinite(value) &&
      (!isAverageActivityMetric || value > 0)
        ? formatRightColumnActivityMetric({
            metricKey: resolvedMetricKey,
            raw: value,
            sportType: effectiveActivitySport,
            systemUnit,
            sessionsUnit: tUnits("sessions"),
          })
        : null;
    const current = format(raw);
    const previous = format(prev);
    displayValue = current?.value ?? "-";
    displayUnit = current?.unit ?? "";
    valueAccessory = weekly ? null : zh ? "近 7 天" : "7d";
    context = [
      isAverageActivityMetric && tChart("healthAverage"),
      preference.compare &&
        tChart("previousPeriod") +
          " " +
          (previous
            ? [previous.value, previous.unit].filter(Boolean).join(" ")
            : "—"),
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (isStrength) {
    const current = strengthQuery.data?.current;
    const previous = strengthQuery.data?.previous;
    const daily30 = preference.compare ? undefined : strength30Query.data?.daily;
    const field: "sessions" | "totalSets" | "totalVolumeKg" =
      resolvedMetricKey === "sessions"
        ? "sessions"
        : resolvedMetricKey === "totalSets"
          ? "totalSets"
          : "totalVolumeKg";

    const amount = (value: number) =>
      Math.round(
        value *
          (field === "totalVolumeKg" && systemUnit === "imperial"
            ? KG_TO_LB
            : 1),
      ).toLocaleString(locale);
    displayUnit =
      field === "sessions"
        ? tUnits("sessions")
        : field === "totalSets"
          ? tUnits("sets")
          : systemUnit === "imperial"
            ? "lb"
            : "kg";
    displayValue = current ? amount(current[field]) : "-";
    if (preference.compare && previous) {
      context = [
        tChart("previousPeriod"),
        amount(previous[field]),
        displayUnit,
      ].join(" ");
    } else if (
      !preference.compare &&
      current &&
      daily30 &&
      daily30.length >= 7 &&
      daily30.some((day) => day[field] > 0)
    ) {
      percent = computeStrengthWeeklyPercent({
        current: current[field],
        previous: previous?.[field] ?? 0,
        daily30,
        field,
      });
      context = tChart("strengthPeakShare");
    }
    valueAccessory = zh ? "近 7 天" : "7d";
  }

  return (
    <>
      <div className="relative h-full" {...(isHealth ? {} : settings.events)}>
        <button
          data-chart-title
          type="button"
          aria-haspopup="dialog"
          onClick={() => setChartOpen(true)}
          className="group flex h-full min-h-28 w-full flex-col justify-between gap-2 rounded-card bg-card p-4 text-left shadow-card transition-colors hover:bg-muted/60"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span data-home-widget-title className="truncate text-body font-medium text-foreground">
              {title}
            </span>
            <HugeIcon
              icon={widgetIcon}
              className="size-4 shrink-0"
              color={barColors.fill}
              aria-hidden="true"
            />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span className="text-display font-semibold leading-none tabular-nums tracking-tight text-foreground pc:text-title">
                {displayValue}
              </span>
              {displayUnit && displayValue !== "-" ? (
                <span className="text-caption font-normal text-muted-foreground">
                  {displayUnit}
                </span>
              ) : null}
            </div>
            {valueAccessory ? (
              <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                {valueAccessory}
              </span>
            ) : null}
          </div>
          <div className="flex w-full items-center gap-2">
            <div className="flex min-h-4 min-w-0 grow flex-col gap-1 text-caption tabular-nums text-muted-foreground">
              {context}
              {percent != null && (
                <MetricProgressBar
                  percent={percent}
                  fillColor={barColors.fill}
                  trackColor={barColors.track}
                  ariaLabel={[context, percent + "%"].join(" ")}
                  valueLabel={percent + "%"}
                />
              )}
            </div>
            <HugeIcon
              icon={ArrowRight01Icon}
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
        </button>
        {!isHealth && (
          <ChartSettings
            title={title}
            settings={settings}
            preference={preference}
          />
        )}
      </div>
      <MetricDetailDialog
        open={chartOpen}
        onOpenChange={setChartOpen}
        title={title}
      >
        {isActivity && widget.metricKey ? (
          <SummaryMetricChart
            weekly={weekly}
            comparison={preference}
            metricKey={
              widget.metricKey as
                | "count"
                | "duration"
                | "distance"
                | "speed"
                | "power"
                | "heartRate"
                | "climb"
                | "calories"
            }
            sportTypeOverride={widget.sportType}
            fallbackSportType={fallbackSportType}
            appearance="canvas"
          />
        ) : isHealth && widget.metricKey ? (
          healthCard ? (
            <HomeHealthTrend
              card={healthCard}
              span={2}
              referenceDate={healthReferenceDate}
              locale={locale}
              copy={healthCopy}
              height="h-[220px] md:h-[260px]"
              appearance="canvas"
            />
          ) : (
            <HealthMetricCardEmpty
              metricKey={widget.metricKey as HealthCardKey}
              copy={healthCopy}
              height="h-[220px] md:h-[260px]"
              appearance="canvas"
            />
          )
        ) : isStrength ? (
          <StrengthSummaryWidget
            comparison={preference}
            metricKey={widget.metricKey ?? "totalVolumeKg"}
            appearance="canvas"
          />
        ) : null}
      </MetricDetailDialog>
    </>
  );
}
