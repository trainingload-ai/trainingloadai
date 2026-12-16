"use client";

import { Fragment, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  palette as tokenPalette,
  withAlpha as tokenAlpha,
} from "@trainingloadai/design-tokens/colors";
import {
  buildAreaPath,
  buildMonotonePath,
  buildRoundedRectPath,
  computeNiceTicks,
  selectTickIndices,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { OverviewSummaryKey } from "./overview-model";
import {
  bucketAdditiveComparisonPoints,
  comparisonDelta,
  isAdditiveSummaryMetric,
  summarizeComparisonSeries,
  type SummaryComparisonPoint,
} from "./summary-comparison-model";

type ChartSportType = "all" | "RUN" | "CYCLING" | "SWIM" | string;

function formatDate(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatDateRange(
  start: string,
  end: string | undefined,
  locale: string,
) {
  const startLabel = formatDate(start, locale);
  if (!end || end === start) return startLabel;
  return `${startLabel}–${formatDate(end, locale)}`;
}

function formatPaceFromSpeed(
  metersPerSec: number,
  sportType: ChartSportType | undefined,
  systemUnit: "metric" | "imperial",
): { value: string; unit: string } | null {
  if (!Number.isFinite(metersPerSec) || metersPerSec <= 0) return null;
  if (sportType === "RUN") {
    const dist = systemUnit === "imperial" ? 1609.34 : 1000;
    const totalSec = Math.round(dist / metersPerSec);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return {
      value: `${mins}:${secs < 10 ? "0" : ""}${secs}`,
      unit: systemUnit === "imperial" ? "/mi" : "/km",
    };
  }
  if (sportType === "SWIM") {
    const dist = systemUnit === "imperial" ? 91.44 : 100;
    const totalSec = Math.round(dist / metersPerSec);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return {
      value: `${mins}:${secs < 10 ? "0" : ""}${secs}`,
      unit: systemUnit === "imperial" ? "/100yd" : "/100m",
    };
  }
  return null;
}

export type FormattedMetricPart = {
  value: string;
  unit?: string;
};

export type FormattedMetricDisplay = {
  value: string;
  unit: string;
  parts?: FormattedMetricPart[];
  accessibleLabel?: string;
};

function formatAccessibleDuration(
  hours: number,
  minutes: number,
  locale?: string,
): string {
  const safeLocale = locale || "en";
  try {
    const DurationFormatCtor = (
      Intl as typeof Intl & {
        DurationFormat?: new (
          loc: string,
          opts?: {
            style?: "long" | "short" | "narrow" | "digital";
            minutesDisplay?: "auto" | "always";
          },
        ) => { format: (input: { hours?: number; minutes?: number }) => string };
      }
    ).DurationFormat;
    if (typeof DurationFormatCtor === "function") {
      const formatter = new DurationFormatCtor(safeLocale, {
        style: "long",
        minutesDisplay: hours === 0 && minutes === 0 ? "always" : "auto",
      });
      const result =
        hours > 0 && minutes > 0
          ? formatter.format({ hours, minutes })
          : hours > 0
            ? formatter.format({ hours })
            : formatter.format({ minutes });
      if (result) return result;
    }
  } catch {
    // Fallback to clean localized text below when Intl.DurationFormat is unavailable.
  }
  const zh = safeLocale.toLowerCase().startsWith("zh");
  if (zh) {
    if (hours > 0 && minutes > 0) return `${hours}小时${minutes}分钟`;
    if (hours > 0) return `${hours}小时`;
    return `${minutes}分钟`;
  }
  const hLabel = hours === 1 ? "hour" : "hours";
  const mLabel = minutes === 1 ? "minute" : "minutes";
  if (hours > 0 && minutes > 0) return `${hours} ${hLabel} ${minutes} ${mLabel}`;
  if (hours > 0) return `${hours} ${hLabel}`;
  return `${minutes} ${mLabel}`;
}

function formatCompactDuration(
  seconds: number,
  locale?: string,
): FormattedMetricDisplay {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return {
      value: "0m",
      unit: "",
      parts: [{ value: "0", unit: "m" }],
      accessibleLabel: formatAccessibleDuration(0, 0, locale),
    };
  }
  const totalMin = Math.round(seconds / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0 && mins > 0) {
    return {
      value: `${hours}h ${mins}m`,
      unit: "",
      parts: [
        { value: String(hours), unit: "h" },
        { value: String(mins), unit: "m" },
      ],
      accessibleLabel: formatAccessibleDuration(hours, mins, locale),
    };
  }
  if (hours > 0) {
    return {
      value: `${hours}h`,
      unit: "",
      parts: [{ value: String(hours), unit: "h" }],
      accessibleLabel: formatAccessibleDuration(hours, 0, locale),
    };
  }
  return {
    value: `${mins}m`,
    unit: "",
    parts: [{ value: String(mins), unit: "m" }],
    accessibleLabel: formatAccessibleDuration(0, mins, locale),
  };
}

export function MetricPrimaryValue({
  formatted,
  as = "span",
  className,
  unitClassName,
}: {
  formatted: FormattedMetricDisplay | null;
  as?: "span" | "p";
  className: string;
  unitClassName: string;
}) {
  const Tag = as;
  if (formatted?.parts?.length) {
    return (
      <Tag
        data-testid="summary-metric-primary-value"
        aria-label={formatted.accessibleLabel}
        className={cn("inline-flex items-baseline", className)}
      >
        {formatted.parts.map((part, index) => (
          <Fragment key={`${part.unit ?? "val"}-${index}`}>
            {index > 0 ? <span aria-hidden="true" className="whitespace-pre">{" "}</span> : null}
            <span aria-hidden="true">{part.value}</span>
            {part.unit ? (
              <span
                aria-hidden="true"
                data-testid="summary-metric-unit"
                className={cn("ml-1", unitClassName)}
              >
                {part.unit}
              </span>
            ) : null}
          </Fragment>
        ))}
      </Tag>
    );
  }
  return (
    <>
      <Tag data-testid="summary-metric-primary-value" className={className}>
        {formatted?.value ?? "—"}
      </Tag>
      {formatted?.unit ? (
        <span
          data-testid="summary-metric-unit"
          className={cn("shrink-0 whitespace-nowrap", unitClassName)}
        >
          {formatted.unit}
        </span>
      ) : null}
    </>
  );
}

export function formatMetricDisplay(
  metricKey: OverviewSummaryKey,
  value: number,
  systemUnit: "metric" | "imperial",
  sportType?: ChartSportType,
  locale?: string,
): FormattedMetricDisplay {
  if (!Number.isFinite(value)) return { value: "—", unit: "" };

  if (metricKey === "speed") {
    const pace = formatPaceFromSpeed(value, sportType, systemUnit);
    if (pace) return pace;
    return {
      value: formatValue(value, "speed", systemUnit),
      unit: systemUnit === "imperial" ? "mph" : "km/h",
    };
  }

  if (metricKey === "duration") {
    return formatCompactDuration(value, locale);
  }

  if (metricKey === "distance") {
    if (sportType === "SWIM") {
      const display =
        systemUnit === "imperial"
          ? Math.round(value / 0.9144)
          : Math.round(value);
      return {
        value: display.toLocaleString(),
        unit: systemUnit === "imperial" ? "yd" : "m",
      };
    }
    const kmOrMi =
      systemUnit === "imperial" ? value / 1609.34 : value / 1000;
    const decimals = kmOrMi >= 100 ? 0 : 1;
    return {
      value: kmOrMi.toFixed(decimals),
      unit: systemUnit === "imperial" ? "mi" : "km",
    };
  }

  if (
    metricKey === "climb" ||
    metricKey === "power" ||
    metricKey === "heartRate" ||
    metricKey === "calories" ||
    metricKey === "count"
  ) {
    const rawNum =
      metricKey === "climb" && systemUnit === "imperial"
        ? Math.round(value * 3.28084)
        : Math.round(value);
    return {
      value: rawNum.toLocaleString(),
      unit: getUnit(metricKey, systemUnit),
    };
  }

  return {
    value: formatValue(value, metricKey, systemUnit),
    unit: getUnit(metricKey, systemUnit),
  };
}

function formatAxisTick(
  metricKey: OverviewSummaryKey,
  value: number,
  systemUnit: "metric" | "imperial",
  sportType?: ChartSportType,
): string {
  if (!Number.isFinite(value)) return "";
  if (metricKey === "speed") {
    const pace = formatPaceFromSpeed(value, sportType, systemUnit);
    if (pace) return pace.value;
    const spd =
      systemUnit === "imperial" ? value * 2.236936 : value * 3.6;
    return String(Math.round(spd));
  }
  if (metricKey === "duration") {
    if (value <= 0) return "0";
    const hours = value / 3600;
    if (hours >= 1) {
      return Number.isInteger(hours)
        ? `${hours}h`
        : `${hours.toFixed(1)}h`;
    }
    return `${Math.round(value / 60)}m`;
  }
  if (metricKey === "distance") {
    if (value <= 0) return "0";
    if (sportType === "SWIM") {
      const display =
        systemUnit === "imperial"
          ? Math.round(value / 0.9144)
          : Math.round(value);
      return String(display);
    }
    const kmOrMi =
      systemUnit === "imperial" ? value / 1609.34 : value / 1000;
    return kmOrMi >= 10 ? String(Math.round(kmOrMi)) : kmOrMi.toFixed(1);
  }
  if (metricKey === "climb") {
    const display =
      systemUnit === "imperial"
        ? Math.round(value * 3.28084)
        : Math.round(value);
    return String(display);
  }
  return String(Math.round(value));
}

export function formatDeltaBadge(
  metricKey: OverviewSummaryKey,
  current: number | null,
  previous: number | null,
  systemUnit: "metric" | "imperial",
  sportType?: ChartSportType,
): { text: string; tone: "positive" | "negative" | "neutral" } | null {
  if (current == null || previous == null) return null;

  if (metricKey === "speed" && (sportType === "RUN" || sportType === "SWIM")) {
    if (current <= 0 || previous <= 0) return null;
    const dist =
      sportType === "SWIM"
        ? systemUnit === "imperial"
          ? 91.44
          : 100
        : systemUnit === "imperial"
          ? 1609.34
          : 1000;
    const curSec = Math.round(dist / current);
    const prevSec = Math.round(dist / previous);
    const diffSec = curSec - prevSec;
    if (diffSec === 0) return { text: "0s", tone: "neutral" };
    const absSec = Math.abs(diffSec);
    const mins = Math.floor(absSec / 60);
    const secs = absSec % 60;
    const timeStr =
      mins > 0 ? `${mins}:${secs < 10 ? "0" : ""}${secs}` : `${secs}s`;
    return {
      text: `${diffSec < 0 ? "-" : "+"}${timeStr}`,
      tone: diffSec < 0 ? "positive" : "negative",
    };
  }

  const delta = comparisonDelta(current, previous);
  if (delta == null) return null;
  if (Math.abs(delta) < Number.EPSILON) {
    return { text: "0%", tone: "neutral" };
  }

  if (previous > 0) {
    const pct = Math.round((delta / previous) * 100);
    if (pct === 0) return { text: "0%", tone: "neutral" };
    return {
      text: `${pct > 0 ? "+" : ""}${pct}%`,
      tone: pct > 0 ? "positive" : "negative",
    };
  }

  const formatted = formatMetricDisplay(
    metricKey,
    Math.abs(delta),
    systemUnit,
    sportType,
  );
  return {
    text: `${delta > 0 ? "+" : "-"}${formatted.value}${formatted.unit ? ` ${formatted.unit}` : ""}`,
    tone: delta > 0 ? "positive" : "negative",
  };
}

function SummaryTooltip({
  point,
  metricKey,
  sportType,
  locale,
  systemUnit,
  primaryColor,
  currentLabel,
  comparisonLabel,
}: {
  point: SummaryComparisonPoint;
  metricKey: OverviewSummaryKey;
  sportType?: ChartSportType;
  locale: string;
  systemUnit: "metric" | "imperial";
  primaryColor: string;
  currentLabel: string;
  comparisonLabel: string;
}) {
  const rows = [
    {
      color: primaryColor,
      date: formatDateRange(point.time, point.timeEnd, locale),
      label: currentLabel,
      value: point.current,
    },
    {
      color: tokenAlpha(tokenPalette["slate-400"], 0.55),
      date: formatDateRange(point.previousTime, point.previousTimeEnd, locale),
      label: comparisonLabel,
      value: point.previous,
    },
  ];

  return (
    <div className="min-w-[152px] rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
      <div className="space-y-1">
        {rows.map((row) => {
          const formatted =
            row.value == null
              ? null
              : formatMetricDisplay(
                  metricKey,
                  row.value,
                  systemUnit,
                  sportType,
                );
          return (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4"
            >
              <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span className="truncate">
                  {row.label} · {row.date}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">
                {formatted
                  ? `${formatted.value}${formatted.unit ? ` ${formatted.unit}` : ""}`
                  : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SummaryMetricComparisonChart({
  data,
  metricKey,
  sportType,
  primaryColor,
  comparisonColor,
  hideHeader = false,
}: {
  data: SummaryComparisonPoint[];
  metricKey: OverviewSummaryKey;
  sportType?: ChartSportType;
  primaryColor: string;
  comparisonColor: string;
  hideHeader?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const locale = useLocale();
  const t = useTranslations("dashboard");
  const { systemUnit } = useStore();
  const { ref, size } = useSvgChartSize(420, 180);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const additive = isAdditiveSummaryMetric(metricKey);
  const chartData = additive ? bucketAdditiveComparisonPoints(data) : data;
  const currentSummary = summarizeComparisonSeries(
    metricKey,
    data.map((point) => point.current),
  );
  const previousSummary = summarizeComparisonSeries(
    metricKey,
    data.map((point) => point.previous),
  );
  const currentFormatted =
    currentSummary == null
      ? null
      : formatMetricDisplay(metricKey, currentSummary, systemUnit, sportType, locale);
  const previousFormatted =
    previousSummary == null
      ? null
      : formatMetricDisplay(metricKey, previousSummary, systemUnit, sportType, locale);
  const deltaBadge = formatDeltaBadge(
    metricKey,
    currentSummary,
    previousSummary,
    systemUnit,
    sportType,
  );
  const ariaLabel = [
    `${t("current")}: ${currentFormatted?.value ?? "—"} ${currentFormatted?.unit ?? ""}`,
    `${t("comparison")}: ${previousFormatted?.value ?? "—"} ${previousFormatted?.unit ?? ""}`,
    deltaBadge?.text ?? null,
  ]
    .filter(Boolean)
    .join(". ");

  const barGradId = `tlSumBar-${uid}`;
  const areaGradId = `tlSumArea-${uid}`;
  const isPaceMetric =
    metricKey === "speed" && (sportType === "RUN" || sportType === "SWIM");

  const margin = additive
    ? { top: 14, right: 14, bottom: 22, left: 10 }
    : { top: 14, right: 18, bottom: 22, left: 16 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, size.height - margin.top - margin.bottom);

  const vals = chartData.flatMap((pt) => [
    ...(pt.current != null && Number.isFinite(pt.current) ? [pt.current] : []),
    ...(additive && pt.previous != null && Number.isFinite(pt.previous)
      ? [pt.previous]
      : []),
  ]);
  if (!additive && previousSummary != null && Number.isFinite(previousSummary)) {
    vals.push(previousSummary);
  }
  const rawMin = vals.length ? Math.min(...vals) : 0;
  const rawMax = vals.length ? Math.max(...vals) : 10;
  const domainLo = additive
    ? 0
    : isPaceMetric
      ? rawMin * 0.92
      : rawMin - 10;
  const domainHi = additive
    ? Math.max(1, rawMax)
    : isPaceMetric
      ? rawMax * 1.08
      : rawMax + 10;

  const { min: yMin, max: yMax, ticks: yTicks } = computeNiceTicks(
    domainLo,
    domainHi,
    4,
  );
  const ySpan = Math.max(1e-6, yMax - yMin);
  const yPos = (val: number) =>
    margin.top + plotH - ((val - yMin) / ySpan) * plotH;

  const slotW = plotW / Math.max(1, chartData.length);
  const xPos = (idx: number) => {
    if (additive) {
      return margin.left + idx * slotW + slotW / 2;
    }
    if (chartData.length <= 1) return margin.left + plotW / 2;
    return margin.left + 16 + (idx / (chartData.length - 1)) * Math.max(1, plotW - 32);
  };

  const xTickIndices = selectTickIndices(chartData.length, plotW, 48, true);
  const hoveredPoint = hoverIdx != null ? chartData[hoverIdx] : null;

  // Non-additive connected points (connectNulls behavior)
  const areaPoints = !additive
    ? chartData
        .map((pt, idx) =>
          pt.current != null && Number.isFinite(pt.current)
            ? { x: xPos(idx), y: yPos(pt.current), idx }
            : null,
        )
        .filter((p): p is { x: number; y: number; idx: number } => p !== null)
    : [];

  return (
    <div className="flex h-full flex-col">
      {/* Compact high-contrast KPI header */}
      {!hideHeader ? (
        <div
          data-testid="summary-metric-kpi-header"
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1 pb-2 pt-1"
        >
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <MetricPrimaryValue
              formatted={currentFormatted}
              className="shrink-0 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-foreground md:text-2xl"
              unitClassName="text-xs font-medium text-muted-foreground"
            />
            {deltaBadge ? (
              <span
                className={cn(
                  "ml-1 inline-flex shrink-0 items-center whitespace-nowrap rounded-badge px-2 py-1 text-caption font-medium tabular-nums",
                  deltaBadge.tone === "positive"
                    ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                    : deltaBadge.tone === "negative"
                      ? "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                      : "bg-foreground/[0.06] text-muted-foreground",
                )}
              >
                {deltaBadge.text}
              </span>
            ) : null}
          </div>
          {previousFormatted ? (
            <div
              data-testid="summary-metric-comparison-value"
              className="flex min-w-0 max-w-full items-center gap-2 text-caption text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/25"
              />
              <span className="shrink-0">{t("comparison")}</span>
              <span className="truncate font-medium tabular-nums text-foreground/75">
                {previousFormatted.value}
                {previousFormatted.unit ? ` ${previousFormatted.unit}` : ""}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Chart canvas */}
      <div
        ref={ref}
        data-testid={
          additive ? "summary-metric-bar-chart" : "summary-metric-area-chart"
        }
        className="relative min-h-0 flex-1 select-none tabular-nums"
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          aria-hidden="true"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity={0.95} />
              <stop offset="100%" stopColor={primaryColor} stopOpacity={0.5} />
            </linearGradient>
            <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primaryColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={primaryColor} stopOpacity={0} />
            </linearGradient>
          </defs>

          {/* Horizontal grid & inner Y ticks */}
          {yTicks.map((tick) => {
            const y = yPos(tick);
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.05}
                />
                <text
                  x={margin.left + 4}
                  y={y - 4}
                  textAnchor="start"
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={0.45}
                >
                  {formatAxisTick(metricKey, tick, systemUnit, sportType)}
                </text>
              </g>
            );
          })}

          {additive ? (
            <>
              {/* Hover bar band */}
              {hoverIdx != null ? (
                <rect
                  x={margin.left + hoverIdx * slotW + 1}
                  y={margin.top}
                  width={Math.max(0, slotW - 2)}
                  height={plotH}
                  fill="currentColor"
                  fillOpacity={0.04}
                />
              ) : null}

              {/* Paired comparison bars */}
              {chartData.map((pt, idx) => {
                const cx = xPos(idx);
                const prevW = Math.max(3, Math.min(12, slotW * 0.3));
                const currW = Math.max(4, Math.min(14, slotW * 0.34));
                const gap = 2;
                const totalW = prevW + gap + currW;
                const startX = cx - totalW / 2;
                const prevVal = pt.previous ?? 0;
                const currVal = pt.current ?? 0;
                const prevY = yPos(Math.max(0, prevVal));
                const prevH = Math.max(0, margin.top + plotH - prevY);
                const currY = yPos(Math.max(0, currVal));
                const currH = Math.max(0, margin.top + plotH - currY);

                return (
                  <g key={`${pt.time}-${idx}`}>
                    {prevH > 0 ? (
                      <path
                        d={buildRoundedRectPath(
                          startX,
                          prevY,
                          prevW,
                          prevH,
                          [3, 3, 1, 1],
                        )}
                        fill="currentColor"
                        fillOpacity={0.12}
                      />
                    ) : null}
                    {currH > 0 ? (
                      <path
                        d={buildRoundedRectPath(
                          startX + prevW + gap,
                          currY,
                          currW,
                          currH,
                          [4, 4, 1, 1],
                        )}
                        fill={`url(#${barGradId})`}
                      />
                    ) : null}
                  </g>
                );
              })}
            </>
          ) : (
            <>
              {/* Previous period average reference line */}
              {previousSummary != null ? (
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={yPos(previousSummary)}
                  y2={yPos(previousSummary)}
                  stroke={comparisonColor}
                  strokeDasharray="3 4"
                  strokeOpacity={0.42}
                />
              ) : null}

              {/* Hover vertical cursor */}
              {hoverIdx != null ? (
                <line
                  x1={xPos(hoverIdx)}
                  x2={xPos(hoverIdx)}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  stroke="currentColor"
                  strokeOpacity={0.14}
                  strokeWidth={1}
                />
              ) : null}

              {/* Area & line */}
              {areaPoints.length >= 2 ? (
                <path
                  d={buildAreaPath(areaPoints, margin.top + plotH, true)}
                  fill={`url(#${areaGradId})`}
                />
              ) : null}
              {areaPoints.length >= 2 ? (
                <path
                  d={buildMonotonePath(areaPoints)}
                  fill="none"
                  stroke={primaryColor}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              ) : null}
              {areaPoints.map((pt) => {
                const isActive = hoverIdx === pt.idx;
                return (
                  <circle
                    key={pt.idx}
                    cx={pt.x}
                    cy={pt.y}
                    r={isActive ? 4 : 2.5}
                    fill={primaryColor}
                    stroke="var(--card)"
                    strokeWidth={isActive ? 2 : 1.5}
                  />
                );
              })}
            </>
          )}

          {/* X axis labels */}
          {xTickIndices.map((idx) => (
            <text
              key={`${chartData[idx]?.time ?? idx}-${idx}`}
              x={xPos(idx)}
              y={margin.top + plotH + 15}
              textAnchor="middle"
              fontSize={10}
              fill="currentColor"
              fillOpacity={0.45}
            >
              {chartData[idx] ? formatDate(chartData[idx].time, locale) : ""}
            </text>
          ))}

          {/* Hover targets */}
          {chartData.map((pt, idx) => {
            const cx = xPos(idx);
            const halfW = additive
              ? slotW / 2
              : chartData.length <= 1
                ? plotW / 2
                : plotW / (chartData.length - 1) / 2;
            return (
              <rect
                key={`hit-${pt.time}-${idx}`}
                x={Math.max(margin.left, cx - halfW)}
                y={margin.top}
                width={Math.min(plotW, halfW * 2)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>

        {hoveredPoint && hoverIdx != null ? (
          <SvgTooltipPortal
            x={xPos(hoverIdx)}
            y={margin.top + 4}
            containerWidth={size.width}
            containerHeight={size.height}
          >
            <SummaryTooltip
              point={hoveredPoint}
              metricKey={metricKey}
              sportType={sportType}
              locale={locale}
              systemUnit={systemUnit}
              primaryColor={primaryColor}
              currentLabel={t("current")}
              comparisonLabel={t("comparison")}
            />
          </SvgTooltipPortal>
        ) : null}
      </div>
    </div>
  );
}
