"use client";

import { comparisonClass } from "@/lib/overview-comparison";

import React from "react";
import { useLocale } from "next-intl";
import { clamp, cn } from "@/lib/utils";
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
import {
  MetricProgressBar,
  resolveCssProgressColor,
} from "@/components/charts/MetricProgressBar";
import type { FitnessStatCard } from "./SortableFitnessStatCard";
import {
  AC_RATIO_DOMAIN,
  INTENSITY_DOMAIN,
  MONOTONY_DOMAIN,
  TSB_DOMAIN,
  stripStatusRangeSuffix,
  toTrackPercent,
} from "../fitness-thresholds";
import {
  getACRatioStatus,
  getIntensityStatus,
  getMonotonyStatus,
  getTsbStatus,
} from "../util";
import {
  MetricSparkline,
  StatusPill,
  type StatusPillTone,
} from "./RangeGauge";

const FITNESS_STATUS_BAR_CONTAINER_CLASSNAME =
  "relative h-4 w-full overflow-hidden rounded-micro bg-card ring-1 ring-inset ring-foreground/8 dark:bg-surface dark:ring-foreground/12";

function formatSignedDelta(delta: number): string {
  if (Math.abs(delta) < 0.05) return "0.0";
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`;
}

function SegmentedTrack({
  segments,
  dividers = [],
  fillPercent,
  fillColor,
  showIndicatorLine = false,
  ariaLabel,
  rightOverlay,
}: {
  segments: Array<{ left: number; width: number; color: string }>;
  dividers?: number[];
  fillPercent: number;
  fillColor?: string;
  showIndicatorLine?: boolean;
  ariaLabel?: string;
  rightOverlay?: React.ReactNode;
}) {
  const safeFill = clamp(fillPercent, 0, 100);
  return (
    <div
      className={FITNESS_STATUS_BAR_CONTAINER_CLASSNAME}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safeFill)}
    >
      {segments.map((seg, index) => (
        <div
          key={`${seg.left}-${seg.width}-${index}`}
          className="absolute top-0 h-4"
          style={{
            left: `${seg.left}%`,
            width: `${seg.width}%`,
            backgroundColor: resolveCssProgressColor(seg.color),
          }}
        />
      ))}
      {dividers.map((pos, index) => (
        <div
          key={`divider-${pos}-${index}`}
          className="absolute top-0 h-4 w-px bg-card/85 dark:bg-foreground/15"
          style={{ left: `${pos}%` }}
        />
      ))}
      {fillColor && safeFill > 0 ? (
        <div
          data-metric-bar-fill={fillColor}
          className="absolute left-0 top-0 h-4 rounded-micro transition-[width] duration-300"
          style={{
            width: `${safeFill}%`,
            backgroundColor: resolveCssProgressColor(fillColor),
          }}
        />
      ) : null}
      {showIndicatorLine ? (
        <div
          className="absolute top-0 h-4 w-px bg-foreground/50 dark:bg-foreground/45"
          style={{ left: `${safeFill}%` }}
        />
      ) : null}
      {rightOverlay}
    </div>
  );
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
  const locale = useLocale();
  const zh = locale.startsWith("zh");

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
    const warning = statKey === "atl" && delta > 5;
    const direction = !warning && /^(zh|en)(-|$)/i.test(locale);
    return (
      <StatusPill
        className={direction ? comparisonClass(locale,delta) : undefined}
        label={`${zh ? "7天" : "7d"} ${formatSignedDelta(delta)}`}
        tone={direction ? "neutral" : tone}
      />
    );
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
  weeklySummaryPair,
  formatWeeklyValue,
  fitnessData,
  atlPercent,
  ctlPercent,
  tsbZone,
  tsbDomainMin = TSB_DOMAIN.min,
  tsbDomainMax = TSB_DOMAIN.max,
  tsbFillPercent,
  acRatioZone,
  acRatioFillPercent,
  monotonyZone,
  monotonyFillPercent,
  intensityZone,
}: {
  stat: FitnessStatCard;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  locale?: string;
  weeklySummaryPair:
    | Record<
        WeeklySummaryKey,
        {
          current: number | null | undefined;
          previous: number | null | undefined;
        }
      >
    | null
    | undefined;
  formatWeeklyValue: (
    key: WeeklySummaryKey,
    v: number | null | undefined,
  ) => string;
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
  const { progressColors } = useChartPalette();
  const locale = useLocale();

  if (stat.key.startsWith("week")) {
    const key = stat.key as WeeklySummaryKey;
    const summary = weeklySummaryPair?.[key];
    const prev = summary?.previous;
    const cur = summary?.current;
    const hasPrev = typeof prev === "number" && Number.isFinite(prev);
    const hasCur = typeof cur === "number" && Number.isFinite(cur);
    const isAvgWeekly =
      key === "weekSpeed" || key === "weekPower" || key === "weekHeartRate";
    // HOME-05: Hide percentage change when prior sensor readings are missing.
    const canComputePct =
      hasCur && hasPrev && (!isAvgWeekly || prev > 0) && (prev > 0 || !isAvgWeekly);
    const diff = (hasCur ? cur : 0) - (hasPrev ? prev : 0);
    const pct = canComputePct
      ? prev > 0
        ? (diff / prev) * 100
        : cur > 0
          ? 100
          : 0
      : null;
    const deltaTone =
      pct === null || key === "weekHeartRate"
        ? "neutral"
        : getSemanticDeltaTone(pct, {
            higherIsBetter: true,
            neutralTolerance: 0.5,
          });
    const pctTextClass = comparisonClass(locale,pct,getSemanticDeltaTextClass(deltaTone));
    const pctLabel =
      pct === null
        ? null
        : Math.abs(pct) < 0.05
          ? "0.0%"
          : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
    return (
      <div className="flex w-full items-center justify-between text-caption tabular-nums text-muted-foreground">
        <span className="truncate">
          {t("previousWeekLabel")} {formatWeeklyValue(key, prev ?? undefined)}
        </span>
        {pctLabel ? (
          <span className="truncate text-right">
            {t("changeLabel")}
            <span className={cn("font-medium", pctTextClass)}>{pctLabel}</span>
          </span>
        ) : null}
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

    const vo2DomainMin = 0;
    const vo2DomainMax = Math.max(60, thresholds.excellent + 10);

    const seg1 =
      ((thresholds.fair - vo2DomainMin) / (vo2DomainMax - vo2DomainMin)) * 100;
    const seg2 =
      ((thresholds.good - thresholds.fair) / (vo2DomainMax - vo2DomainMin)) *
      100;
    const seg3 =
      ((thresholds.veryGood - thresholds.good) /
        (vo2DomainMax - vo2DomainMin)) *
      100;
    const seg4 =
      ((thresholds.excellent - thresholds.veryGood) /
        (vo2DomainMax - vo2DomainMin)) *
      100;
    const seg5 = Math.max(0, 100 - seg1 - seg2 - seg3 - seg4);

    const m1 = seg1;
    const m2 = seg1 + seg2;
    const m3 = seg1 + seg2 + seg3;
    const m4 = seg1 + seg2 + seg3 + seg4;

    const vo2FillPercent = clamp(
      ((vo2MaxValue - vo2DomainMin) / (vo2DomainMax - vo2DomainMin)) * 100,
      0,
      100,
    );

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

    const fillColor =
      level === "EXCELLENT"
        ? progressColors.fatigue.fill
        : level === "VERY_GOOD"
          ? progressColors.fitness.fill
          : level === "GOOD"
            ? progressColors.optimal.fill
            : level === "FAIR"
              ? progressColors.warning.fill
              : progressColors.danger.fill;

    return (
      <div className="flex flex-1 items-center gap-2">
        <SegmentedTrack
          ariaLabel={`VO2max ${vo2MaxValue.toFixed(1)}`}
          fillPercent={vo2FillPercent}
          fillColor={fillColor}
          showIndicatorLine
          dividers={[m1, m2, m3, m4]}
          segments={[
            { left: 0, width: seg1, color: progressColors.danger.track },
            { left: m1, width: seg2, color: progressColors.warning.track },
            { left: m2, width: seg3, color: progressColors.optimal.track },
            { left: m3, width: seg4, color: progressColors.fitness.track },
            { left: m4, width: seg5, color: progressColors.fatigue.track },
          ]}
        />
      </div>
    );
  }

  if (stat.key === "atl" || stat.key === "ctl") {
    const percent = stat.key === "atl" ? atlPercent : ctlPercent;
    const tone =
      stat.key === "atl" ? progressColors.fatigue : progressColors.fitness;
    return (
      <div className="flex flex-1 items-center gap-2">
        <MetricProgressBar
          ring
          ariaLabel={`${stat.key.toUpperCase()} ${percent}%`}
          percent={percent}
          fillColor={tone.fill}
          trackColor={tone.track}
          valueLabel={`${percent}%`}
        />
      </div>
    );
  }

  if (stat.key === "tsb") {
    const fillColor =
      tsbZone === "danger"
        ? progressColors.danger.fill
        : tsbZone === "optimal"
          ? progressColors.optimal.fill
          : tsbZone === "neutral"
            ? progressColors.neutral.fill
            : tsbZone === "fresh"
              ? progressColors.fitness.fill
              : tsbZone === "peak"
                ? progressColors.fatigue.fill
                : progressColors.warning.fill;

    const span = tsbDomainMax - tsbDomainMin || 1;
    const seg1 = ((-30 - tsbDomainMin) / span) * 100;
    const seg2 = ((-10 - -30) / span) * 100;
    const seg3 = ((5 - -10) / span) * 100;
    const seg4 = ((15 - 5) / span) * 100;
    const seg5 = ((25 - 15) / span) * 100;
    const seg6 = Math.max(0, 100 - seg1 - seg2 - seg3 - seg4 - seg5);

    const m1 = seg1;
    const m2 = m1 + seg2;
    const m3 = m2 + seg3;
    const m4 = m3 + seg4;
    const m5 = m4 + seg5;

    const resolvedFill =
      tsbFillPercent ??
      (fitnessData?.tsb !== undefined
        ? toTrackPercent(fitnessData.tsb, tsbDomainMin, tsbDomainMax)
        : 0);

    return (
      <div className="flex flex-1 items-center gap-2">
        <SegmentedTrack
          ariaLabel={`TSB ${fitnessData?.tsb ?? ""}`}
          fillPercent={resolvedFill}
          fillColor={fillColor}
          dividers={[m1, m2, m3, m4, m5]}
          segments={[
            { left: 0, width: seg1, color: progressColors.danger.track },
            { left: m1, width: seg2, color: progressColors.optimal.track },
            { left: m2, width: seg3, color: progressColors.neutral.track },
            { left: m3, width: seg4, color: progressColors.fitness.track },
            { left: m4, width: seg5, color: progressColors.fatigue.track },
            { left: m5, width: seg6, color: progressColors.warning.track },
          ]}
        />
      </div>
    );
  }

  if (stat.key === "acRatio") {
    const fillColor =
      acRatioZone === "optimal"
        ? progressColors.optimal.fill
        : acRatioZone === "high"
          ? progressColors.warning.fill
          : acRatioZone === "danger"
            ? progressColors.danger.fill
            : progressColors.fitness.fill;

    const resolvedFill =
      acRatioFillPercent ??
      (fitnessData?.acRatio !== undefined
        ? toTrackPercent(
            fitnessData.acRatio,
            AC_RATIO_DOMAIN.min,
            AC_RATIO_DOMAIN.max,
          )
        : 0);

    return (
      <div className="flex flex-1 items-center gap-2">
        <SegmentedTrack
          ariaLabel={`ACWR ${fitnessData?.acRatio ?? ""}`}
          fillPercent={resolvedFill}
          fillColor={fillColor}
          dividers={[40, 65, 75]}
          segments={[
            { left: 0, width: 40, color: progressColors.fitness.track },
            { left: 40, width: 25, color: progressColors.optimal.track },
            { left: 65, width: 10, color: progressColors.warning.track },
            { left: 75, width: 25, color: progressColors.danger.track },
          ]}
        />
      </div>
    );
  }

  if (stat.key === "monotony") {
    const fillColor =
      monotonyZone === "low"
        ? progressColors.optimal.fill
        : monotonyZone === "moderate"
          ? progressColors.warning.fill
          : monotonyZone === "high"
            ? progressColors.danger.fill
            : undefined;

    const resolvedFill =
      monotonyFillPercent ??
      (fitnessData?.monotony !== undefined
        ? toTrackPercent(
            fitnessData.monotony,
            MONOTONY_DOMAIN.min,
            MONOTONY_DOMAIN.max,
          )
        : 0);

    return (
      <div className="flex flex-1 items-center gap-2">
        <SegmentedTrack
          ariaLabel={`Monotony ${fitnessData?.monotony ?? ""}`}
          fillPercent={resolvedFill}
          fillColor={fillColor}
          dividers={[60, 80]}
          segments={[
            { left: 0, width: 60, color: progressColors.optimal.track },
            { left: 60, width: 20, color: progressColors.warning.track },
            { left: 80, width: 20, color: progressColors.danger.track },
          ]}
        />
      </div>
    );
  }

  if (stat.key === "intensity") {
    const intensityValue = fitnessData?.intensity;
    if (intensityValue === undefined || !Number.isFinite(intensityValue)) {
      return (
        <p className="text-mobile-caption text-muted-foreground pc:text-xs">
          {stat.description}
        </p>
      );
    }

    const fillColor =
      intensityZone === "high"
        ? progressColors.danger.fill
        : intensityZone === "optimal"
          ? progressColors.optimal.fill
          : progressColors.fitness.fill;
    const seg1 = (600 / INTENSITY_DOMAIN.max) * 100;
    const seg2 = ((1000 - 600) / INTENSITY_DOMAIN.max) * 100;
    const seg3 = Math.max(0, 100 - seg1 - seg2);
    const fillPercent = toTrackPercent(
      intensityValue,
      INTENSITY_DOMAIN.min,
      INTENSITY_DOMAIN.max,
    );

    return (
      <div className="flex flex-1 items-center gap-2">
        <SegmentedTrack
          ariaLabel={`Strain ${intensityValue}`}
          fillPercent={fillPercent}
          fillColor={fillColor}
          dividers={[seg1, seg1 + seg2]}
          segments={[
            { left: 0, width: seg1, color: progressColors.fitness.track },
            { left: seg1, width: seg2, color: progressColors.optimal.track },
            {
              left: seg1 + seg2,
              width: seg3,
              color: progressColors.danger.track,
            },
          ]}
        />
      </div>
    );
  }

  return (
    <p className="text-mobile-caption text-muted-foreground pc:text-xs">
      {stat.description}
    </p>
  );
}
