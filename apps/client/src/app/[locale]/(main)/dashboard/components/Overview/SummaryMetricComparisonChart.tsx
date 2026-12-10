"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  palette as tokenPalette,
  withAlpha as tokenAlpha,
} from "@trainingloadai/design-tokens/colors";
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

function formatCompactDuration(seconds: number): { value: string; unit: string } {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { value: "0m", unit: "" };
  }
  const totalMin = Math.round(seconds / 60);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) {
    return { value: `${hours}h ${mins}m`, unit: "" };
  }
  return { value: `${mins}m`, unit: "" };
}

export function formatMetricDisplay(
  metricKey: OverviewSummaryKey,
  value: number,
  systemUnit: "metric" | "imperial",
  sportType?: ChartSportType,
): { value: string; unit: string } {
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
    return formatCompactDuration(value);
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
    // Faster pace = fewer seconds per km/100m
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
  active,
  payload,
  metricKey,
  sportType,
  locale,
  systemUnit,
  primaryColor,
  currentLabel,
  comparisonLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SummaryComparisonPoint }>;
  metricKey: OverviewSummaryKey;
  sportType?: ChartSportType;
  locale: string;
  systemUnit: "metric" | "imperial";
  primaryColor: string;
  currentLabel: string;
  comparisonLabel: string;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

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
      : formatMetricDisplay(metricKey, currentSummary, systemUnit, sportType);
  const previousFormatted =
    previousSummary == null
      ? null
      : formatMetricDisplay(metricKey, previousSummary, systemUnit, sportType);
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

  return (
    <div className="flex h-full flex-col">
      {/* Compact high-contrast KPI header */}
      {!hideHeader ? (
        <div
          data-testid="summary-metric-kpi-header"
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1 pb-2 pt-1"
        >
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span
              data-testid="summary-metric-primary-value"
              className="shrink-0 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-foreground md:text-2xl"
            >
              {currentFormatted?.value ?? "—"}
            </span>
            {currentFormatted?.unit ? (
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">
                {currentFormatted.unit}
              </span>
            ) : null}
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
        className="relative min-h-0 flex-1"
        role="img"
        aria-label={ariaLabel}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          {additive ? (
            <BarChart
              accessibilityLayer
              data={chartData}
              barCategoryGap="28%"
              barGap={2}
              margin={{ top: 14, right: 14, bottom: 0, left: 10 }}
            >
              <defs>
                <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={primaryColor} stopOpacity={0.95} />
                  <stop offset="100%" stopColor={primaryColor} stopOpacity={0.5} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              <XAxis
                dataKey="time"
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                height={22}
                interval="preserveStartEnd"
                minTickGap={18}
                tickFormatter={(value: string) => formatDate(value, locale)}
                tick={{ fill: "currentColor", opacity: 0.45, fontSize: 10 }}
              />
              <YAxis
                mirror
                width={1}
                axisLine={false}
                tickLine={false}
                tickMargin={4}
                tickCount={4}
                domain={[0, "auto"]}
                tickFormatter={(value: number) =>
                  formatAxisTick(metricKey, value, systemUnit, sportType)
                }
                tick={{
                  fill: "currentColor",
                  opacity: 0.45,
                  fontSize: 10,
                  dy: -6,
                  textAnchor: "start",
                }}
              />
              <Tooltip
                cursor={{ fill: "currentColor", fillOpacity: 0.04 }}
                content={({ active, payload }) => (
                  <SummaryTooltip
                    active={active}
                    payload={
                      payload as Array<{ payload?: SummaryComparisonPoint }>
                    }
                    metricKey={metricKey}
                    sportType={sportType}
                    locale={locale}
                    systemUnit={systemUnit}
                    primaryColor={primaryColor}
                    currentLabel={t("current")}
                    comparisonLabel={t("comparison")}
                  />
                )}
              />
              <Bar
                dataKey="previous"
                fill="currentColor"
                fillOpacity={0.12}
                maxBarSize={12}
                radius={[3, 3, 1, 1]}
                animationDuration={300}
                animationEasing="ease-out"
              />
              <Bar
                dataKey="current"
                fill={`url(#${barGradId})`}
                maxBarSize={14}
                radius={[4, 4, 1, 1]}
                animationDuration={300}
                animationEasing="ease-out"
              />
            </BarChart>
          ) : (
            <ComposedChart
              accessibilityLayer
              data={chartData}
              margin={{ top: 14, right: 18, bottom: 0, left: 16 }}
            >
              <defs>
                <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={primaryColor} stopOpacity={0.2} />
                  <stop offset="100%" stopColor={primaryColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              <XAxis
                dataKey="time"
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                height={22}
                padding={{ left: 20, right: 16 }}
                interval="preserveStartEnd"
                minTickGap={18}
                tickFormatter={(value: string) => formatDate(value, locale)}
                tick={{ fill: "currentColor", opacity: 0.45, fontSize: 10 }}
              />
              <YAxis
                mirror
                width={1}
                axisLine={false}
                tickLine={false}
                tickMargin={4}
                tickCount={4}
                domain={
                  isPaceMetric
                    ? ["dataMin * 0.92", "dataMax * 1.08"]
                    : ["dataMin - 10", "dataMax + 10"]
                }
                tickFormatter={(value: number) =>
                  formatAxisTick(metricKey, value, systemUnit, sportType)
                }
                tick={{
                  fill: "currentColor",
                  opacity: 0.45,
                  fontSize: 10,
                  dy: -6,
                  textAnchor: "start",
                }}
              />
              <Tooltip
                cursor={{
                  stroke: "currentColor",
                  strokeOpacity: 0.14,
                  strokeWidth: 1,
                }}
                content={({ active, payload }) => (
                  <SummaryTooltip
                    active={active}
                    payload={
                      payload as Array<{ payload?: SummaryComparisonPoint }>
                    }
                    metricKey={metricKey}
                    sportType={sportType}
                    locale={locale}
                    systemUnit={systemUnit}
                    primaryColor={primaryColor}
                    currentLabel={t("current")}
                    comparisonLabel={t("comparison")}
                  />
                )}
              />
              {previousSummary == null ? null : (
                <ReferenceLine
                  y={previousSummary}
                  stroke={comparisonColor}
                  strokeDasharray="3 4"
                  strokeOpacity={0.42}
                  ifOverflow="extendDomain"
                />
              )}
              <Area
                type="monotone"
                dataKey="current"
                stroke={primaryColor}
                strokeWidth={2}
                fill={`url(#${areaGradId})`}
                connectNulls
                dot={{
                  r: 2.5,
                  fill: primaryColor,
                  stroke: "var(--card)",
                  strokeWidth: 1.5,
                }}
                activeDot={{
                  r: 4,
                  fill: primaryColor,
                  stroke: "var(--card)",
                  strokeWidth: 2,
                }}
                animationDuration={300}
                animationEasing="ease-out"
              />
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
