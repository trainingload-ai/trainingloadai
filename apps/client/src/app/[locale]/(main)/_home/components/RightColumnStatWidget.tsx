"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity,
  BatteryCharging,
  ChevronRight,
  Clock,
  Dumbbell,
  Flame,
  Footprints,
  Gauge,
  HeartPulse,
  Moon,
  Mountain,
  Route,
  Wind,
  Zap,
} from "lucide-react";
import { useLocale } from "next-intl";
import type { HomeWidgetItem } from "@shared/home-workbench";
import {
  useDashboardWeeklySummaryPair,
  useStrengthSummary,
  type WeeklySummaryKey,
} from "@/api/charts";
import { formatValue } from "@/hooks/useFormatterBySettings";
import { useStore } from "@/lib/store";
import { clamp } from "@/lib/utils";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

const SummaryMetricChart = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/dashboard/components/Overview/OverviewMetricCharts"
    ).then((m) => m.SummaryMetricChart),
  { ssr: false },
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

const ACTIVITY_FORMAT_TYPE: Record<string, string> = {
  distance: "distance",
  duration: "duration",
  count: "count",
  speed: "speed",
  power: "power",
  heartRate: "heartRate",
  climb: "climb",
  calories: "calories",
};

const HEALTH_UNITS: Record<string, string> = {
  sleep: "",
  hrv: "ms",
  restingHeartRate: "bpm",
  stress: "",
  bodyBattery: "%",
  spo2: "%",
  steps: "",
};

function getWidgetIcon(metricKey?: string) {
  switch (metricKey) {
    case "sleep":
      return Moon;
    case "hrv":
    case "restingHeartRate":
    case "heartRate":
      return HeartPulse;
    case "bodyBattery":
      return BatteryCharging;
    case "spo2":
      return Wind;
    case "steps":
      return Footprints;
    case "distance":
      return Route;
    case "duration":
      return Clock;
    case "speed":
      return Gauge;
    case "power":
      return Zap;
    case "climb":
      return Mountain;
    case "calories":
      return Flame;
    case "overview":
    case "sessions":
    case "totalSets":
    case "totalVolumeKg":
      return Dumbbell;
    default:
      return Activity;
  }
}

export function RightColumnStatWidget({
  widget,
  title,
  healthCard,
  healthReferenceDate,
}: {
  widget: HomeWidgetItem;
  title: string;
  healthCard?: HealthOverviewCard;
  healthReferenceDate?: string;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const { systemUnit } = useStore();
  const healthCopy = useHealthOverviewCopy();
  const [chartOpen, setChartOpen] = useState(false);

  const isActivity = widget.type === "activity_chart";
  const isStrength = widget.type === "strength_summary";
  const isHealth = widget.type === "health_metric";

  const weeklyPairQuery = useDashboardWeeklySummaryPair(
    widget.sportType ?? "all",
  );
  const strengthQuery = useStrengthSummary(7);

  const Icon = getWidgetIcon(widget.metricKey);

  let displayValue = "-";
  let displayUnit = "";
  let valueAccessory: string | null = null;
  let percent = 0;
  let barTrack =
    "bg-[hsl(var(--sky-500)/0.16)] dark:bg-[hsl(var(--sky-500)/0.28)]";
  let barFill =
    "bg-[hsl(var(--sky-500)/0.85)] dark:bg-[hsl(var(--sky-500)/0.95)]";

  if (isHealth) {
    barTrack =
      "bg-[hsl(var(--emerald-500)/0.16)] dark:bg-[hsl(var(--emerald-500)/0.28)]";
    barFill =
      "bg-[hsl(var(--emerald-500)/0.85)] dark:bg-[hsl(var(--emerald-500)/0.95)]";
    if (healthCard && Number.isFinite(healthCard.latestValue)) {
      displayValue = formatHealthCardValue(healthCard, locale);
      displayUnit = HEALTH_UNITS[healthCard.key] ?? "";
      valueAccessory = healthCard.latestDate || null;
      const cur = healthCard.latestValue ?? 0;
      const histValues = (healthCard.points ?? [])
        .map((p) => p.value)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
      const maxVal = Math.max(cur, ...histValues);
      percent = maxVal > 0 ? clamp(Math.round((cur / maxVal) * 100), 0, 100) : 0;
    } else {
      displayValue = "-";
    }
  } else if (isActivity && widget.metricKey) {
    const weeklyKey = ACTIVITY_TO_WEEKLY_KEY[widget.metricKey];
    const raw = weeklyKey ? weeklyPairQuery.data?.[weeklyKey]?.current : undefined;
    const prev = weeklyKey ? weeklyPairQuery.data?.[weeklyKey]?.previous : undefined;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const formatType = ACTIVITY_FORMAT_TYPE[widget.metricKey] ?? "count";
      const formatted = formatValue(
        raw,
        formatType as Parameters<typeof formatValue>[1],
        systemUnit,
      );
      displayValue = typeof formatted === "string" ? formatted : String(formatted);
      const maxVal = Math.max(raw, typeof prev === "number" && Number.isFinite(prev) ? prev : 0);
      percent = maxVal > 0 ? clamp(Math.round((raw / maxVal) * 100), 0, 100) : 0;
    } else {
      displayValue = "0";
    }
    valueAccessory = zh ? "近 7 天" : "7d";
  } else if (isStrength) {
    barTrack =
      "bg-[hsl(var(--amber-500)/0.16)] dark:bg-[hsl(var(--amber-500)/0.28)]";
    barFill =
      "bg-[hsl(var(--amber-500)/0.85)] dark:bg-[hsl(var(--amber-500)/0.95)]";
    const current = strengthQuery.data?.current;
    const previous = strengthQuery.data?.previous;
    if (current) {
      let curNum = 0;
      let prevNum = 0;
      if (widget.metricKey === "sessions") {
        curNum = current.sessions;
        prevNum = previous?.sessions ?? 0;
        displayValue = String(current.sessions);
        displayUnit = zh ? "次" : "sessions";
      } else if (widget.metricKey === "totalSets") {
        curNum = current.totalSets;
        prevNum = previous?.totalSets ?? 0;
        displayValue = String(current.totalSets);
        displayUnit = zh ? "组" : "sets";
      } else {
        curNum = current.totalVolumeKg;
        prevNum = previous?.totalVolumeKg ?? 0;
        displayValue = Math.round(current.totalVolumeKg).toLocaleString();
        displayUnit = "kg";
      }
      const maxVal = Math.max(curNum, prevNum);
      percent = maxVal > 0 ? clamp(Math.round((curNum / maxVal) * 100), 0, 100) : 0;
    } else {
      displayValue = "0";
    }
    valueAccessory = zh ? "近 7 天" : "7d";
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setChartOpen(true)}
        className="group flex w-full flex-col gap-1.5 rounded-surface bg-neutral-100 p-2 text-left transition-colors hover:bg-neutral-200 dark:bg-muted/45 dark:hover:bg-muted"
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {title}
          </span>
          <Icon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tabular-nums tracking-tight text-foreground">
              {displayValue}
            </span>
            {displayUnit ? (
              <span className="text-xs font-medium text-muted-foreground">
                {displayUnit}
              </span>
            ) : null}
          </div>
          {valueAccessory ? (
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {valueAccessory}
            </span>
          ) : null}
        </div>
        <div className="flex w-full items-center gap-2">
          <div className="relative h-4 w-full flex-1 overflow-hidden rounded-micro bg-muted ring-1 ring-inset ring-border/40 dark:bg-white/[0.08] dark:ring-white/12">
            <div className={`absolute left-0 top-0 h-4 w-full ${barTrack}`} />
            <div
              className={`absolute left-0 top-0 h-4 rounded-micro transition-[width] duration-300 ${barFill}`}
              style={{ width: `${percent}%` }}
            />
            <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[10px] font-medium tabular-nums text-background dark:text-foreground">
              {displayValue === "-" ? "—" : `${percent}%`}
            </span>
          </div>
          <ChevronRight
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </button>

      <Dialog open={chartOpen} onOpenChange={setChartOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="pt-1">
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
                title={title}
                appearance="soft"
                height="h-[300px]"
              />
            ) : isHealth && widget.metricKey ? (
              healthCard ? (
                <HealthMetricCard
                  card={healthCard}
                  span={2}
                  referenceDate={healthReferenceDate}
                  locale={locale}
                  copy={healthCopy}
                  height="h-[280px]"
                  appearance="soft"
                />
              ) : (
                <HealthMetricCardEmpty
                  metricKey={widget.metricKey as HealthCardKey}
                  copy={healthCopy}
                  height="h-[220px]"
                  appearance="soft"
                />
              )
            ) : isStrength ? (
              <StrengthSummaryWidget metricKey={widget.metricKey ?? "totalVolumeKg"} />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
