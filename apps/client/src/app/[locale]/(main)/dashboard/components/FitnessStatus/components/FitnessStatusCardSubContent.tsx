"use client";

import React from "react";
import { cn } from "@/lib/utils";
import type { WeeklySummaryKey } from "@/api/charts";
import type {
  ACRatioZone,
  FitnessStatusData,
  IntensityZone,
  MonotonyZone,
  PMCExtremes,
  TsbZone,
} from "@/api/usePMC";
import {
  getSemanticDeltaTextClass,
  getSemanticDeltaTone,
} from "@/lib/chart-data-utils";
import { useChartPalette } from "@/hooks/useChartPalette";
import type { FitnessStatCard } from "./SortableFitnessStatCard";
import {
  AC_RATIO_DOMAIN,
  INTENSITY_DOMAIN,
  MONOTONY_DOMAIN,
  TSB_DOMAIN,
  getVo2MaxDomain,
  stripStatusRangeSuffix,
} from "../fitness-thresholds";
import {
  getACRatioStatus,
  getIntensityStatus,
  getMonotonyStatus,
  getTsbStatus,
} from "../util";
import {
  MetricSparkline,
  RangeGauge,
  StatusPill,
  type StatusPillTone,
} from "./RangeGauge";

function formatSignedDelta(delta: number): string {
  if (Math.abs(delta) < 0.05) return "0.0";
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`;
}

export function FitnessStatusCardHeaderBadge({
  statKey,
  t,
  fitnessData,
  tsbZone,
  acRatioZone,
  monotonyZone,
  intensityZone,
  atlDelta7d,
  ctlDelta7d,
}: {
  statKey: FitnessStatCard["key"];
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  fitnessData: FitnessStatusData | undefined;
  tsbZone: TsbZone;
  acRatioZone: ACRatioZone;
  monotonyZone: MonotonyZone;
  intensityZone?: IntensityZone;
  atlDelta7d?: number | null;
  ctlDelta7d?: number | null;
}) {
  if (statKey === "vo2Max") {
    const vo2MaxValue = fitnessData?.vo2Max;
    if (vo2MaxValue == null || !Number.isFinite(vo2MaxValue)) return null;
    const thresholds = fitnessData?.vo2MaxClassification?.thresholds ?? {
      fair: 30,
      good: 35,
      veryGood: 40,
      excellent: 50,
    };
    const level =
      fitnessData?.vo2MaxClassification?.level ??
      (vo2MaxValue >= thresholds.excellent
        ? "EXCELLENT"
        : vo2MaxValue >= thresholds.veryGood
          ? "VERY_GOOD"
          : vo2MaxValue >= thresholds.good
            ? "GOOD"
            : vo2MaxValue >= thresholds.fair
              ? "FAIR"
              : "POOR");
    const tone: StatusPillTone =
      level === "EXCELLENT"
        ? "peak"
        : level === "VERY_GOOD"
          ? "info"
          : level === "GOOD"
            ? "positive"
            : level === "FAIR"
              ? "warning"
              : "danger";
    return <StatusPill label={t(`vo2Max.level.${level}`)} tone={tone} />;
  }

  if (statKey === "atl" || statKey === "ctl") {
    const delta = statKey === "atl" ? atlDelta7d : ctlDelta7d;
    if (delta == null || !Number.isFinite(delta)) return null;
    const tone: StatusPillTone =
      statKey === "ctl"
        ? delta > 0.2
          ? "positive"
          : delta < -0.2
            ? "warning"
            : "neutral"
        : delta > 5
          ? "warning"
          : "neutral";
    return <StatusPill label={`7d ${formatSignedDelta(delta)}`} tone={tone} />;
  }

  if (statKey === "tsb") {
    if (fitnessData?.tsb == null || !Number.isFinite(fitnessData.tsb)) {
      return null;
    }
    const label = stripStatusRangeSuffix(getTsbStatus(t, fitnessData.tsb));
    const tone: StatusPillTone =
      tsbZone === "danger"
        ? "danger"
        : tsbZone === "optimal"
          ? "positive"
          : tsbZone === "fresh"
            ? "info"
            : tsbZone === "peak"
              ? "peak"
              : tsbZone === "transition"
                ? "warning"
                : "neutral";
    return <StatusPill label={label} tone={tone} />;
  }

  if (statKey === "acRatio") {
    if (fitnessData?.acRatio == null || !Number.isFinite(fitnessData.acRatio)) {
      return null;
    }
    const label = stripStatusRangeSuffix(
      getACRatioStatus(t, fitnessData.acRatio),
    );
    const tone: StatusPillTone =
      acRatioZone === "optimal"
        ? "positive"
        : acRatioZone === "low"
          ? "info"
          : acRatioZone === "high"
            ? "warning"
            : "danger";
    return <StatusPill label={label} tone={tone} />;
  }

  if (statKey === "monotony") {
    if (
      fitnessData?.monotony == null ||
      !Number.isFinite(fitnessData.monotony) ||
      monotonyZone === "none"
    ) {
      return null;
    }
    const label = stripStatusRangeSuffix(
      getMonotonyStatus(t, fitnessData.monotony),
    );
    const tone: StatusPillTone =
      monotonyZone === "low"
        ? "positive"
        : monotonyZone === "moderate"
          ? "warning"
          : "danger";
    return <StatusPill label={label} tone={tone} />;
  }

  if (statKey === "intensity") {
    if (
      fitnessData?.intensity == null ||
      !Number.isFinite(fitnessData.intensity)
    ) {
      return null;
    }
    const label = stripStatusRangeSuffix(
      getIntensityStatus(t, fitnessData.intensity),
    );
    const tone: StatusPillTone =
      intensityZone === "high"
        ? "danger"
        : intensityZone === "optimal"
          ? "positive"
          : "info";
    return <StatusPill label={label} tone={tone} />;
  }

  return null;
}

export function FitnessStatusCardSparkline({
  statKey,
  atlSeries14d,
  ctlSeries14d,
}: {
  statKey: FitnessStatCard["key"];
  atlSeries14d?: number[];
  ctlSeries14d?: number[];
}) {
  const { colors } = useChartPalette();
  if (statKey === "atl" && atlSeries14d && atlSeries14d.length >= 2) {
    return (
      <MetricSparkline
        values={atlSeries14d}
        color={colors.fatigue}
        ariaLabel="ATL 14d trend"
      />
    );
  }
  if (statKey === "ctl" && ctlSeries14d && ctlSeries14d.length >= 2) {
    return (
      <MetricSparkline
        values={ctlSeries14d}
        color={colors.fitness}
        ariaLabel="CTL 14d trend"
      />
    );
  }
  return null;
}

export function FitnessStatusCardSubContent({
  stat,
  t,
  locale = "zh",
  weeklySummaryPair,
  formatWeeklyValue,
  fitnessData,
  pmcExtremes,
  atlPercent,
  ctlPercent,
  tsbZone,
  tsbDomainMin = TSB_DOMAIN.min,
  tsbDomainMax = TSB_DOMAIN.max,
  acRatioZone,
  monotonyZone,
  intensityZone,
}: {
  stat: FitnessStatCard;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  locale?: string;
  weeklySummaryPair:
    | Record<
        WeeklySummaryKey,
        { current: number | undefined; previous: number | undefined }
      >
    | null
    | undefined;
  formatWeeklyValue: (key: WeeklySummaryKey, v: number | undefined) => string;
  fitnessData: FitnessStatusData | undefined;
  pmcExtremes?: PMCExtremes;
  atlPercent: number;
  ctlPercent: number;
  tsbZone: TsbZone;
  tsbDomainMin?: number;
  tsbDomainMax?: number;
  tsbFillPercent?: number;
  acRatioZone: ACRatioZone;
  acRatioFillPercent?: number;
  monotonyZone: MonotonyZone;
  monotonyFillPercent?: number;
  intensityZone?: IntensityZone;
}) {
  const { colors } = useChartPalette();
  const isZh = locale.startsWith("zh");

  if (stat.key.startsWith("week")) {
    const key = stat.key as WeeklySummaryKey;
    const summary = weeklySummaryPair?.[key];
    const prev = summary?.previous;
    const cur = summary?.current;
    const diff = (cur ?? 0) - (prev ?? 0);
    const pct =
      prev && prev > 0 ? (diff / prev) * 100 : cur && cur > 0 ? 100 : 0;
    const deltaTone =
      key === "weekHeartRate"
        ? "neutral"
        : getSemanticDeltaTone(pct, {
            higherIsBetter: true,
            neutralTolerance: 0.5,
          });
    const pctTextClass = getSemanticDeltaTextClass(deltaTone);
    const pctLabel =
      Math.abs(pct) < 0.05
        ? "0.0%"
        : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
    return (
      <div className="flex w-full items-center justify-between text-caption tabular-nums text-muted-foreground">
        <span className="truncate">
          {t("previousWeekLabel")} {formatWeeklyValue(key, prev)}
        </span>
        <span className="truncate text-right">
          {t("changeLabel")}
          <span className={cn("font-medium", pctTextClass)}>{pctLabel}</span>
        </span>
      </div>
    );
  }

  if (stat.key === "vo2Max") {
    const vo2MaxValue =
      fitnessData?.vo2Max !== undefined && Number.isFinite(fitnessData.vo2Max)
        ? fitnessData.vo2Max
        : undefined;
    if (vo2MaxValue === undefined) {
      return (
        <p className="text-mobile-caption text-muted-foreground pc:text-xs">
          {stat.description}
        </p>
      );
    }

    const thresholds = fitnessData?.vo2MaxClassification?.thresholds ?? {
      fair: 30,
      good: 35,
      veryGood: 40,
      excellent: 50,
    };
    const domain = getVo2MaxDomain(thresholds);
    const level =
      fitnessData?.vo2MaxClassification?.level ??
      (vo2MaxValue >= thresholds.excellent
        ? "EXCELLENT"
        : vo2MaxValue >= thresholds.veryGood
          ? "VERY_GOOD"
          : vo2MaxValue >= thresholds.good
            ? "GOOD"
            : vo2MaxValue >= thresholds.fair
              ? "FAIR"
              : "POOR");

    const cursorColor =
      level === "EXCELLENT"
        ? colors.fatigue
        : level === "VERY_GOOD"
          ? colors.fitness
          : level === "GOOD"
            ? colors.recovery
            : level === "FAIR"
              ? colors.warning
              : colors.danger;

    return (
      <RangeGauge
        min={domain.min}
        max={domain.max}
        value={vo2MaxValue}
        cursorColor={cursorColor}
        ariaLabel={`VO2max ${vo2MaxValue.toFixed(1)}`}
        segments={[
          { from: domain.min, to: thresholds.fair, color: colors.danger },
          { from: thresholds.fair, to: thresholds.good, color: colors.warning },
          {
            from: thresholds.good,
            to: thresholds.veryGood,
            color: colors.recovery,
          },
          {
            from: thresholds.veryGood,
            to: thresholds.excellent,
            color: colors.fitness,
          },
          { from: thresholds.excellent, to: domain.max, color: colors.fatigue },
        ]}
        ticks={[
          { value: thresholds.fair, label: String(thresholds.fair) },
          { value: thresholds.good, label: String(thresholds.good) },
          { value: thresholds.veryGood, label: String(thresholds.veryGood) },
          { value: thresholds.excellent, label: String(thresholds.excellent) },
        ]}
      />
    );
  }

  if (stat.key === "atl" || stat.key === "ctl") {
    const percent = stat.key === "atl" ? atlPercent : ctlPercent;
    const peak = stat.key === "atl" ? pmcExtremes?.atl : pmcExtremes?.ctl;
    const fillColor = stat.key === "atl" ? colors.fatigue : colors.fitness;
    const hasPeak = typeof peak === "number" && Number.isFinite(peak) && peak > 0;
    const peakText = hasPeak
      ? isZh
        ? `历史峰值 ${Math.round(peak)} · ${percent}%`
        : `Peak ${Math.round(peak)} · ${percent}%`
      : `${percent}%`;

    return (
      <div className="flex w-full flex-col gap-2">
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-track">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: `${percent}%`,
              backgroundColor: fillColor,
            }}
          />
        </div>
        <div className="flex items-center justify-between text-caption leading-none tabular-nums text-muted-foreground">
          <span>{peakText}</span>
        </div>
      </div>
    );
  }

  if (stat.key === "tsb") {
    const cursorColor =
      tsbZone === "danger"
        ? colors.danger
        : tsbZone === "optimal"
          ? colors.recovery
          : tsbZone === "fresh"
            ? colors.fitness
            : tsbZone === "peak"
              ? colors.fatigue
              : tsbZone === "transition"
                ? colors.warning
                : colors.form;

    return (
      <RangeGauge
        min={tsbDomainMin}
        max={tsbDomainMax}
        value={fitnessData?.tsb}
        cursorColor={cursorColor}
        zeroAxis
        ariaLabel={`TSB ${fitnessData?.tsb ?? ""}`}
        segments={[
          { from: tsbDomainMin, to: -30, color: colors.danger },
          { from: -30, to: -10, color: colors.recovery },
          { from: -10, to: 5, color: colors.form },
          { from: 5, to: 15, color: colors.fitness },
          { from: 15, to: 25, color: colors.fatigue },
          { from: 25, to: tsbDomainMax, color: colors.warning },
        ]}
        ticks={[
          { value: -30, label: "-30" },
          { value: -10, label: "-10" },
          { value: 0, label: "0", emphasize: true },
          { value: 10, label: "+10" },
          { value: 25, label: "+25" },
        ]}
      />
    );
  }

  if (stat.key === "acRatio") {
    const cursorColor =
      acRatioZone === "optimal"
        ? colors.recovery
        : acRatioZone === "low"
          ? colors.fitness
          : acRatioZone === "high"
            ? colors.warning
            : colors.danger;

    return (
      <RangeGauge
        min={AC_RATIO_DOMAIN.min}
        max={AC_RATIO_DOMAIN.max}
        value={fitnessData?.acRatio}
        cursorColor={cursorColor}
        ariaLabel={`ACWR ${fitnessData?.acRatio ?? ""}`}
        segments={[
          { from: AC_RATIO_DOMAIN.min, to: 0.8, color: colors.fitness },
          { from: 0.8, to: 1.3, color: colors.recovery },
          { from: 1.3, to: 1.5, color: colors.warning },
          { from: 1.5, to: AC_RATIO_DOMAIN.max, color: colors.danger },
        ]}
        ticks={[
          { value: 0.8, label: "0.8" },
          { value: 1.3, label: "1.3" },
          { value: 1.5, label: "1.5" },
        ]}
      />
    );
  }

  if (stat.key === "monotony") {
    const cursorColor =
      monotonyZone === "low"
        ? colors.recovery
        : monotonyZone === "moderate"
          ? colors.warning
          : colors.danger;

    return (
      <RangeGauge
        min={MONOTONY_DOMAIN.min}
        max={MONOTONY_DOMAIN.max}
        value={fitnessData?.monotony}
        cursorColor={cursorColor}
        caption={isZh ? "单调指数 0–1" : "Monotony index 0–1"}
        ariaLabel={`Monotony ${fitnessData?.monotony ?? ""}`}
        segments={[
          { from: 0, to: 0.6, color: colors.recovery },
          { from: 0.6, to: 0.8, color: colors.warning },
          { from: 0.8, to: 1.0, color: colors.danger },
        ]}
        ticks={[
          { value: 0, label: "0" },
          { value: 0.6, label: "0.6" },
          { value: 0.8, label: "0.8" },
          { value: 1.0, label: "1.0" },
        ]}
      />
    );
  }

  if (stat.key === "intensity") {
    const cursorColor =
      intensityZone === "high"
        ? colors.danger
        : intensityZone === "optimal"
          ? colors.recovery
          : colors.fitness;

    return (
      <RangeGauge
        min={INTENSITY_DOMAIN.min}
        max={INTENSITY_DOMAIN.max}
        value={fitnessData?.intensity}
        cursorColor={cursorColor}
        ariaLabel={`Strain ${fitnessData?.intensity ?? ""}`}
        segments={[
          { from: 0, to: 600, color: colors.fitness },
          { from: 600, to: 1000, color: colors.recovery },
          { from: 1000, to: INTENSITY_DOMAIN.max, color: colors.danger },
        ]}
        ticks={[
          { value: 600, label: "600" },
          { value: 1000, label: "1000" },
        ]}
      />
    );
  }

  return (
    <p className="text-mobile-caption text-muted-foreground pc:text-xs">
      {stat.description}
    </p>
  );
}
