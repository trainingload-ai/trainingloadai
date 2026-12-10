"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  ChevronRight,
  Flame,
  Gauge,
  HeartPulse,
  Scale,
  Zap,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SportType } from "@/api/activities";
import { getUserFitnessMetricAutoHistory } from "@/api/settings";
import { getBodyWeightHistory } from "@/api/health-data";
import { useSimpleApiQuery } from "@/hooks/useApiQuery";
import { useUserProfile } from "@/hooks/useUserProfile";
import { clamp } from "@/lib/utils";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import type { MetricKey } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-types";
import { getFitnessMetricType } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-model";
import { MetricHistoryDialog } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/MetricHistoryDialog";
import { buildMetricDocsLinks } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/fitness-status-model";
import { MetricMiniCardSkeleton } from "@/components/charts/ChartSkeleton";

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

type BarPalette = { track: string; fill: string };

const BAR_PALETTES: Record<"power" | "pace" | "hr" | "body", BarPalette> = {
  power: {
    track: "bg-[hsl(var(--violet-500)/0.16)] dark:bg-[hsl(var(--violet-500)/0.28)]",
    fill: "bg-[hsl(var(--violet-500)/0.85)] dark:bg-[hsl(var(--violet-500)/0.95)]",
  },
  pace: {
    track: "bg-[hsl(var(--sky-500)/0.16)] dark:bg-[hsl(var(--sky-500)/0.28)]",
    fill: "bg-[hsl(var(--sky-500)/0.85)] dark:bg-[hsl(var(--sky-500)/0.95)]",
  },
  hr: {
    track: "bg-[hsl(var(--red-400)/0.16)] dark:bg-[hsl(var(--red-400)/0.28)]",
    fill: "bg-[hsl(var(--red-400)/0.85)] dark:bg-[hsl(var(--red-400)/0.95)]",
  },
  body: {
    track: "bg-[hsl(var(--emerald-500)/0.16)] dark:bg-[hsl(var(--emerald-500)/0.28)]",
    fill: "bg-[hsl(var(--emerald-500)/0.85)] dark:bg-[hsl(var(--emerald-500)/0.95)]",
  },
};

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
): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  if (sport === SportType.SWIM) {
    return raw < 10 ? 100 / raw : raw;
  }
  return raw < 20 ? 1000 / raw : raw;
}

function formatSpeedOrPace(
  raw: number | undefined,
  sport: SportType | undefined,
): { value: string; unit: string; sec: number | null } {
  const sec = toPaceSeconds(raw, sport);
  if (sec == null) {
    return {
      value: "-",
      unit: sport === SportType.SWIM ? "/100m" : "/km",
      sec: null,
    };
  }
  return {
    value: formatPaceFromSec(sec),
    unit: sport === SportType.SWIM ? "/100m" : "/km",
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
  const resolvedSport = toSportType(sportType);
  const { data: profile, isPending } = useUserProfile(resolvedSport);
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
  let paletteKey: keyof typeof BAR_PALETTES = "power";
  let Icon = Activity;

  const weight = profile?.weight;
  const prefix = sportTag ? `${sportTag} ` : "";

  switch (metricKey) {
    case "ftp": {
      title = `${prefix}FTP`;
      Icon = Zap;
      paletteKey = "power";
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
      Icon = Zap;
      paletteKey = "power";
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
      Icon = Flame;
      paletteKey = "power";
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
      Icon = Zap;
      paletteKey = "power";
      if (profile?.Pmax && profile.Pmax > 0) {
        currentNumeric = profile.Pmax;
        value = String(Math.round(profile.Pmax));
        unit = "W";
      }
      break;
    }
    case "tp": {
      title = zh ? `${prefix}阈值配速 (TP)` : `${prefix}Threshold Pace`;
      Icon = Gauge;
      paletteKey = "pace";
      isLowerBetter = true;
      const formatted = formatSpeedOrPace(profile?.tp, resolvedSport);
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
      Icon = Gauge;
      paletteKey = "pace";
      isLowerBetter = true;
      const formatted = formatSpeedOrPace(profile?.cs, resolvedSport);
      value = formatted.value;
      unit = formatted.unit;
      currentNumeric = formatted.sec;
      break;
    }
    case "dPrime": {
      title = `${prefix}D'`;
      Icon = Flame;
      paletteKey = "pace";
      if (profile?.dPrime && profile.dPrime > 0) {
        currentNumeric = profile.dPrime;
        value = String(Math.round(profile.dPrime));
        unit = "m";
      }
      break;
    }
    case "aerobicThresholdPace": {
      title = zh ? "有氧阈值配速 (AeT)" : "Aerobic Threshold";
      Icon = Gauge;
      paletteKey = "pace";
      isLowerBetter = true;
      if (
        profile?.aerobicThresholdPaceSec &&
        profile.aerobicThresholdPaceSec > 0
      ) {
        currentNumeric = profile.aerobicThresholdPaceSec;
        value = formatPaceFromSec(profile.aerobicThresholdPaceSec);
        unit = "/km";
      }
      break;
    }
    case "lthr": {
      title = zh ? `${prefix}乳酸阈值心率` : `${prefix}LTHR`;
      Icon = HeartPulse;
      paletteKey = "hr";
      if (profile?.lthr && profile.lthr > 0) {
        currentNumeric = profile.lthr;
        value = String(Math.round(profile.lthr));
        unit = "bpm";
      }
      break;
    }
    case "maxHeartRate": {
      title = zh ? `${prefix}最大心率` : `${prefix}Max HR`;
      Icon = HeartPulse;
      paletteKey = "hr";
      if (profile?.maxHeartRate && profile.maxHeartRate > 0) {
        currentNumeric = profile.maxHeartRate;
        value = String(Math.round(profile.maxHeartRate));
        unit = "bpm";
      }
      break;
    }
    case "weight": {
      title = zh ? "体重" : "Weight";
      Icon = Scale;
      paletteKey = "body";
      if (profile?.weight && profile.weight > 0) {
        currentNumeric = profile.weight;
        value = Number(profile.weight).toFixed(1);
        unit = "kg";
      }
      break;
    }
    default:
      break;
  }

  const percent = useMemo(() => {
    if (currentNumeric == null || currentNumeric <= 0) return 0;
    const histValues = (historyQuery.data ?? [])
      .map((r) => (isLowerBetter ? toPaceSeconds(r.value, resolvedSport) : r.value))
      .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
    if (isLowerBetter) {
      const best = Math.min(currentNumeric, ...histValues);
      if (best <= 0) return 100;
      return clamp(Math.round((best / currentNumeric) * 100), 0, 100);
    }
    const maxVal = Math.max(currentNumeric, ...histValues);
    if (maxVal <= 0) return 0;
    return clamp(Math.round((currentNumeric / maxVal) * 100), 0, 100);
  }, [currentNumeric, historyQuery.data, isLowerBetter, resolvedSport]);

  const colors = BAR_PALETTES[paletteKey];
  const resolvedHistoryKey: MetricKey = historyKey ?? "ftp";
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

  if (isPending) {
    return <MetricMiniCardSkeleton />;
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
          <Icon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1">
            <span className="text-display font-semibold leading-none tabular-nums tracking-tight text-foreground">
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
          <div className="relative h-4 w-full flex-1 overflow-hidden rounded-micro bg-muted dark:bg-white/[0.08]">
            <div className={`absolute left-0 top-0 h-4 w-full ${colors.track}`} />
            <div
              className={`absolute left-0 top-0 h-4 rounded-micro transition-[width] duration-300 ${colors.fill}`}
              style={{ width: `${percent}%` }}
            />
            <span className="absolute right-1 top-1/2 -translate-y-1/2 text-caption font-medium tabular-nums text-background dark:text-foreground">
              {value === "-" ? "—" : `${percent}%`}
            </span>
          </div>
          <ChevronRight
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </button>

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
        headerAction={
          <Link
            href="/settings"
            onClick={() => setChartOpen(false)}
            className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {tFitness("editInSettings")}
          </Link>
        }
      />
    </>
  );
}
