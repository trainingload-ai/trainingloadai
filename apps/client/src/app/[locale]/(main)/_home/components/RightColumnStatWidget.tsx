"use client";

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
  HealthMetricCard,
  HealthMetricCardEmpty,
  useHealthOverviewCopy,
} from "@/components/health/HealthOverviewSection";
import { MetricDetailDialog } from "@/components/metrics/MetricDetailDialog";
import {
  ChartSkeleton,
  MetricMiniCardSkeleton,
} from "@/components/charts/ChartSkeleton";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

const SummaryMetricChart = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/dashboard/components/Overview/OverviewMetricCharts"
    ).then((m) => m.SummaryMetricChart),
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
  title,
  healthCard,
  healthReferenceDate,
  healthLoading = false,
  healthError = false,
  onRetryHealth,
  fallbackSportType = "RUN",
}: {
  widget: HomeWidgetItem;
  title: string;
  healthCard?: HealthOverviewCard;
  healthReferenceDate?: string;
  healthLoading?: boolean;
  healthError?: boolean;
  onRetryHealth?: () => void;
  fallbackSportType?: "RUN" | "CYCLING" | "SWIM";
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tUnits = useTranslations("V2HomePage.workbenchUnits");
  const tError = useTranslations("ErrorBoundary");
  const { systemUnit } = useStore();
  const { scheme } = useChartPalette();
  const healthCopy = useHealthOverviewCopy();
  const [chartOpen, setChartOpen] = useState(false);

  const isActivity = widget.type === "activity_chart";
  const isStrength = widget.type === "strength_summary";
  const isHealth = widget.type === "health_metric";

  const effectiveActivitySport =
    isActivity &&
    widget.metricKey === "speed" &&
    (!widget.sportType || widget.sportType === "all")
      ? fallbackSportType
      : (widget.sportType ?? "all");

  // HOME-26 A: Right-column activity cards (C52-C61) use rolling 7 days vs prior 7 days
  // so their values match the rolling 7-day detail chart opened on click.
  const rolling7dQuery = useDashboardRolling7dSummaryPair(
    effectiveActivitySport,
    isActivity,
  );
  const strengthQuery = useStrengthSummary(7, isStrength);
  const strength30Query = useStrengthSummary(30, isStrength);

  const isInitialLoading =
    (isHealth && healthLoading && !healthCard) ||
    (isActivity && rolling7dQuery.isPending && !rolling7dQuery.data) ||
    (isStrength && strengthQuery.isPending && !strengthQuery.data);

  if (isInitialLoading) {
    return <MetricMiniCardSkeleton />;
  }

  // HOME-27 / HOME-17: Surface explicit retry instead of fabricating 0 or "-" on first-load error.
  const isInitialError =
    (isActivity && rolling7dQuery.isError && !rolling7dQuery.data) ||
    (isStrength && strengthQuery.isError && !strengthQuery.data) ||
    (isHealth && healthError && !healthCard);

  if (isInitialError) {
    const handleRetry = () => {
      if (isActivity) void rolling7dQuery.refetch();
      else if (isStrength) {
        void strengthQuery.refetch();
        void strength30Query.refetch();
      } else if (isHealth) {
        onRetryHealth?.();
      }
    };
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col justify-between gap-2 rounded-card bg-card p-4 text-left shadow-card"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="truncate text-body font-medium text-foreground">
            {title}
          </span>
          <HugeIcon
            icon={getWidgetIcon(widget.metricKey)}
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption text-muted-foreground">
            {tError("loadFailed")}
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="shrink-0 rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
          >
            {tError("retry")}
          </button>
        </div>
      </div>
    );
  }

  const widgetIcon = getWidgetIcon(widget.metricKey);
  const resolvedMetricKey =
    isStrength && (!widget.metricKey || widget.metricKey === "overview")
      ? "totalVolumeKg"
      : (widget.metricKey ?? "distance");
  const barColors = getMetricProgressColors(resolvedMetricKey, scheme);

  let displayValue = "-";
  let displayUnit = "";
  let valueAccessory: string | null = null;
  let percent = 0;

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
      valueAccessory = healthCard.latestDate || null;
      const cur = healthCard.latestValue ?? 0;
      const histValues = (healthCard.points ?? [])
        .map((p) => p.value)
        .filter(
          (v): v is number =>
            typeof v === "number" && Number.isFinite(v) && v > 0,
        );
      const maxVal = Math.max(cur, ...histValues);
      percent =
        maxVal > 0 ? clamp(Math.round((cur / maxVal) * 100), 0, 100) : 0;
    } else {
      displayValue = "-";
    }
  } else if (isActivity && widget.metricKey) {
    const weeklyKey = ACTIVITY_TO_WEEKLY_KEY[widget.metricKey];
    const isAverageActivityMetric =
      widget.metricKey === "speed" ||
      widget.metricKey === "power" ||
      widget.metricKey === "heartRate";
    const raw = weeklyKey
      ? rolling7dQuery.data?.[weeklyKey]?.current
      : undefined;
    const prev = weeklyKey
      ? rolling7dQuery.data?.[weeklyKey]?.previous
      : undefined;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const formatted = formatRightColumnActivityMetric({
        metricKey: widget.metricKey,
        raw,
        sportType: effectiveActivitySport,
        systemUnit,
        sessionsUnit: tUnits("sessions"),
      });
      displayValue = formatted.value;
      displayUnit = formatted.unit;
      const maxVal = Math.max(
        raw,
        typeof prev === "number" && Number.isFinite(prev) ? prev : 0,
      );
      percent =
        maxVal > 0 ? clamp(Math.round((raw / maxVal) * 100), 0, 100) : 0;
    } else if (isAverageActivityMetric) {
      // HOME-05: Missing sensor readings render as "-" rather than 0 W / 0 bpm.
      displayValue = "-";
      displayUnit = "";
      percent = 0;
    } else {
      displayValue = "0";
      const zeroFormatted = formatRightColumnActivityMetric({
        metricKey: widget.metricKey,
        raw: 0,
        sportType: effectiveActivitySport,
        systemUnit,
        sessionsUnit: tUnits("sessions"),
      });
      displayUnit = zeroFormatted.unit;
    }
    valueAccessory = zh ? "近 7 天" : "7d";
  } else if (isStrength) {
    const current = strengthQuery.data?.current;
    const previous = strengthQuery.data?.previous;
    const daily30 = strength30Query.data?.daily;
    const field: "sessions" | "totalSets" | "totalVolumeKg" =
      resolvedMetricKey === "sessions"
        ? "sessions"
        : resolvedMetricKey === "totalSets"
          ? "totalSets"
          : "totalVolumeKg";

    if (current) {
      if (field === "sessions") {
        displayValue = String(current.sessions);
        displayUnit = tUnits("sessions");
        percent = computeStrengthWeeklyPercent({
          current: current.sessions,
          previous: previous?.sessions ?? 0,
          daily30,
          field,
        });
      } else if (field === "totalSets") {
        displayValue = String(current.totalSets);
        displayUnit = tUnits("sets");
        percent = computeStrengthWeeklyPercent({
          current: current.totalSets,
          previous: previous?.totalSets ?? 0,
          daily30,
          field,
        });
      } else {
        const displayVolume =
          systemUnit === "imperial"
            ? Math.round(current.totalVolumeKg * KG_TO_LB)
            : Math.round(current.totalVolumeKg);
        displayValue = displayVolume.toLocaleString();
        displayUnit = systemUnit === "imperial" ? "lb" : "kg";
        percent = computeStrengthWeeklyPercent({
          current: current.totalVolumeKg,
          previous: previous?.totalVolumeKg ?? 0,
          daily30,
          field,
        });
      }
    } else {
      displayValue = "0";
      displayUnit =
        field === "sessions"
          ? tUnits("sessions")
          : field === "totalSets"
            ? tUnits("sets")
            : systemUnit === "imperial"
              ? "lb"
              : "kg";
    }
    valueAccessory = zh ? "近 7 天" : "7d";
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setChartOpen(true)}
        className="group flex h-full w-full flex-col justify-between gap-2 rounded-card bg-card p-4 text-left shadow-card transition-colors hover:bg-muted/60"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="truncate text-body font-medium text-foreground">
            {title}
          </span>
          <HugeIcon
            icon={widgetIcon}
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1">
            <span className="text-display font-semibold leading-none tabular-nums tracking-tight text-foreground">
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
          <MetricProgressBar
            percent={percent}
            fillColor={barColors.fill}
            trackColor={barColors.track}
            ariaLabel={`${title} ${displayValue === "-" ? "" : `${percent}%`}`.trim()}
            ariaValueNow={displayValue === "-" ? 0 : percent}
            valueLabel={displayValue === "-" ? "—" : `${percent}%`}
          />
          <HugeIcon
            icon={ArrowRight01Icon}
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </button>

      <MetricDetailDialog
        open={chartOpen}
        onOpenChange={setChartOpen}
        title={title}
      >
        {isActivity && widget.metricKey ? (
          <SummaryMetricChart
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
            height="h-[220px] md:h-[260px]"
          />
        ) : isHealth && widget.metricKey ? (
          healthCard ? (
            <HealthMetricCard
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
            metricKey={widget.metricKey ?? "totalVolumeKg"}
            appearance="canvas"
          />
        ) : null}
      </MetricDetailDialog>
    </>
  );
}
