"use client";

import { useTranslations } from "next-intl";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";

import { useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HealthIntradayResponse } from "@/api/health-data";
import type { HealthRange } from "@/components/metrics/metric-chart-policy";
import {
  getMetricColor,
  getMetricComparisonColor,
} from "@/lib/chart-data-utils";
import {
  formatHealthDate as formatDate,
  formatHealthDuration as formatDuration,
  getHealthBaselineStatus,
  getHealthHrvReference,
  getHealthHrvValueStatus,
  buildSleepTrendPoints,
  type HealthBaseline,
  type HealthChartPoint,
  type HealthOverviewCard,
  type HealthHrvReferenceStatus,
} from "./health-overview-model";
import { getHealthValueColorClass } from "./health-value-colors";

import {
  SleepIntradayTimeline,
  SLEEP_STAGE_COLORS,
} from "./SleepTimelineChart";

type SleepHoverStage =
  | "unclassifiedSleep"
  | "core"
  | "deep"
  | "rem"
  | "awake"
  | "total"
  | "average"
  | "previous";

type ComparisonPoint = HealthChartPoint & {
  rollingAverage?: number;
  averageSampleCount?: number;
  averageCore?: number;
  averageDeep?: number;
  averageRem?: number;
  averageAwake?: number;
  trendBoundary?: boolean;
  comparisonValue?: number;
  comparisonMin?: number;
  comparisonMax?: number;
  timestamp?: number;
};

function formatTime(value: string | number, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatPointValue(
  card: HealthOverviewCard,
  value: number,
  locale: string,
) {
  if (card.key === "sleep") return formatDuration(value, locale);
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: card.key === "spo2" || card.key === "hrv" ? 1 : 0,
  }).format(value);
  return card.latestUnit ? `${formatted} ${card.latestUnit}` : formatted;
}

function formatAxisValue(
  card: HealthOverviewCard,
  value: number,
  locale: string,
) {
  if (!Number.isFinite(value)) return "";
  if (card.key === "sleep") {
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "hour",
      unitDisplay: "narrow",
    }).format(Math.round(value / 3600));
  }
  return new Intl.NumberFormat(locale, {
    notation: Math.abs(value) >= 1000 ? "compact" : "standard",
    maximumFractionDigits: card.key === "spo2" ? 1 : 0,
  }).format(value);
}

function HealthTooltip({
  active,
  card,
  locale,
  point,
  intraday,
  baseline,
  sleepStage,
}: {
  active?: boolean;
  sleepStage?: SleepHoverStage | null;
  card: HealthOverviewCard;
  locale: string;
  point?: ComparisonPoint & { time?: string };
  intraday?: boolean;
  baseline?: HealthBaseline | null;
}) {
  const t = useTranslations("HealthOverview");
  if (!active || !point) return null;
  const labels = {
    current: t("chart.current"),
    previous: t("chart.previous"),
    range: t("chart.range"),
    baseline: t("chart.baseline"),
    totalSleep: t("chart.sleepDuration"),
    timeInBed: t("timeInBed"),
    unclassifiedSleep: t("unclassifiedSleep"),
    core: t("chart.core"),
    deep: t("chart.deep"),
    rem: t("chart.rem"),
    awake: t("chart.awake"),
  };
  const rows: Array<{
    color: string;
    label: string;
    value: string;
    hrvStatus?: HealthHrvReferenceStatus;
  }> = [];
  const accentColor = getMetricColor(card.key);
  const comparisonColor = getMetricComparisonColor(card.key);

  if (card.chartKind === "sleep") {
    if (!sleepStage || point.trendBoundary) return null;
    if (sleepStage === "previous") {
      if (point.comparisonValue != null)
        rows.push({
          color: comparisonColor,
          label: labels.previous,
          value: formatDuration(point.comparisonValue, locale),
        });
    } else if (sleepStage === "total") {
      if (point.value != null)
        rows.push({
          color: tokenVisual.sleep.average,
          label:
            point.sleepValueKind === "timeInBed"
              ? labels.timeInBed
              : labels.totalSleep,
          value: formatDuration(point.value, locale),
        });
    } else if (sleepStage === "average") {
      if (point.rollingAverage != null)
        rows.push({
          color: tokenVisual.sleep.average,
          label: t("chart.recentAverage"),
          value: formatDuration(point.rollingAverage, locale),
        });
    } else {
      const average = {
        core: point.averageCore,
        deep: point.averageDeep,
        rem: point.averageRem,
        awake: point.averageAwake,
        unclassifiedSleep:
          point.rollingAverage == null
            ? undefined
            : Math.max(
                0,
                point.rollingAverage -
                  (point.averageCore ?? 0) -
                  (point.averageDeep ?? 0) -
                  (point.averageRem ?? 0),
              ),
      }[sleepStage];
      const actual =
        sleepStage === "unclassifiedSleep" &&
        point.sleepValueKind === "timeInBed"
          ? point.value
          : point[sleepStage];
      const color =
        sleepStage === "unclassifiedSleep"
          ? tokenPalette["slate-400"]
          : tokenVisual.sleep[sleepStage];
      const label =
        sleepStage === "unclassifiedSleep" &&
        point.sleepValueKind === "timeInBed"
          ? labels.timeInBed
          : labels[sleepStage];
      if (actual != null)
        rows.push({ color, label, value: formatDuration(actual, locale) });
      if (average != null)
        rows.push({
          color,
          label: t("chart.recentAverage"),
          value: formatDuration(average, locale),
        });
    }
  } else {
    if (point.value != null) {
      const hrvStatus =
        card.key === "hrv"
          ? getHealthHrvValueStatus(point.value, baseline)
          : undefined;
      rows.push({
        color: accentColor,
        label: hrvStatus
          ? `${labels.current} · ${t(`overview.${hrvStatus === "building" ? "buildingBaseline" : `${hrvStatus}Baseline`}`)}`
          : labels.current,
        value: formatPointValue(card, point.value, locale),
        hrvStatus,
      });
    }
    if (point.comparisonValue != null) {
      rows.push({
        color: comparisonColor,
        label: labels.previous,
        value: formatPointValue(card, point.comparisonValue, locale),
      });
    }
    if (card.chartKind === "range" && point.min != null && point.max != null) {
      rows.push({
        color: accentColor,
        label: labels.range,
        value: `${formatPointValue(card, point.min, locale)} – ${formatPointValue(card, point.max, locale)}`,
      });
    }
  }

  if (baseline) {
    rows.push({
      color: comparisonColor,
      label: labels.baseline,
      value: `${formatPointValue(card, baseline.lower, locale)} – ${formatPointValue(card, baseline.upper, locale)}`,
    });
  }

  if (rows.length === 0) return null;
  return (
    <div className="grid min-w-32 gap-2 rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
      <div className="font-medium">
        {intraday && point.time
          ? formatTime(point.time, locale)
          : formatDate(point.date, locale, true)}
      </div>
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-4"
        >
          <span className="flex items-center gap-2 text-muted-foreground">
            <span
              className={`h-2.5 w-2.5 rounded-micro ${row.hrvStatus ? getHealthValueColorClass("hrv", row.hrvStatus) : ""}`}
              style={{
                backgroundColor: row.hrvStatus ? "currentColor" : row.color,
              }}
            />
            {row.label}
          </span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function alignDailyPoints(
  currentPoints: HealthChartPoint[],
  previousPoints: HealthChartPoint[],
): ComparisonPoint[] {
  return currentPoints.map((point, index) => {
    const previous = previousPoints[index];
    return {
      ...point,
      comparisonValue: previous?.value,
      comparisonMin: previous?.min,
      comparisonMax: previous?.max,
    };
  });
}

function alignIntradayPoints(intraday: HealthIntradayResponse) {
  const length = Math.max(intraday.current.length, intraday.previous.length);
  if (length === 0) return [];
  return Array.from({ length }, (_, index) => {
    const currentIndex =
      length === 1
        ? 0
        : Math.round((index / (length - 1)) * (intraday.current.length - 1));
    const previousIndex =
      length === 1
        ? 0
        : Math.round((index / (length - 1)) * (intraday.previous.length - 1));
    const current = intraday.current[currentIndex];
    const previous = intraday.previous[previousIndex];
    return {
      date: intraday.currentDate,
      time: current?.time ?? previous?.time ?? intraday.currentDate,
      value: current?.value,
      comparisonValue: previous?.value,
    };
  });
}

function averagePointValue(values: Array<number | undefined>) {
  let total = 0;
  let count = 0;
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue;
    total += value;
    count += 1;
  }
  return count > 0 ? total / count : undefined;
}

function LatestValueSummary({
  card,
  locale,
  currentPoints,
  previousPoints,
  intraday,
  hidePrimaryValue = false,
}: {
  card: HealthOverviewCard;
  locale: string;
  currentPoints: HealthChartPoint[];
  previousPoints: HealthChartPoint[];
  intraday?: HealthIntradayResponse;
  hidePrimaryValue?: boolean;
}) {
  const current =
    averagePointValue(intraday?.current.map((point) => point.value) ?? []) ??
    averagePointValue(currentPoints.map((point) => point.value));
  const previous =
    averagePointValue(intraday?.previous.map((point) => point.value) ?? []) ??
    averagePointValue(previousPoints.map((point) => point.value));
  const delta = current != null && previous != null ? current - previous : null;
  const arrow =
    delta == null || Math.abs(delta) < 0.05 ? "→" : delta > 0 ? "↑" : "↓";
  const date = intraday?.currentDate ?? currentPoints.at(-1)?.date;
  const t = useTranslations("HealthOverview");

  const hrvReference =
    card.key === "hrv" ? getHealthHrvReference(card, current, date) : null;
  const valueColor = getHealthValueColorClass(card.key, hrvReference?.status);
  const hrvStatusLabel = hrvReference
    ? t(
        `overview.${hrvReference.status === "building" ? "buildingBaseline" : `${hrvReference.status}Baseline`}`,
      )
    : null;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
      {!hidePrimaryValue ? (
        <div className="flex items-baseline gap-2">
          <span
            className={`font-mono text-4xl font-semibold tabular-nums ${valueColor}`}
            data-health-value={card.key}
          >
            {current == null
              ? "—"
              : new Intl.NumberFormat(locale, {
                  maximumFractionDigits: card.key === "hrv" ? 1 : 0,
                }).format(hrvReference?.value ?? current)}
          </span>
          <span className="text-sm text-muted-foreground">{card.latestUnit}</span>
        </div>
      ) : null}
      {hrvStatusLabel ? (
        <p
          className={`text-mobile-caption pc:text-xs ${valueColor}`}
          data-health-status={hrvReference?.status}
        >
          {hrvStatusLabel}
          {hrvReference?.baseline ? (
            <span className="ml-2 text-muted-foreground">
              {new Intl.NumberFormat(locale, {
                maximumFractionDigits: 1,
              }).format(hrvReference.baseline.lower)}
              –
              {new Intl.NumberFormat(locale, {
                maximumFractionDigits: 1,
              }).format(hrvReference.baseline.upper)}{" "}
              {card.latestUnit}
            </span>
          ) : null}
        </p>
      ) : null}
      <div className="flex items-center gap-2 text-mobile-caption pc:text-xs text-muted-foreground">
        <span
          className="inline-flex min-w-7 items-center justify-center rounded-badge bg-muted px-2 py-1 font-mono text-body font-semibold text-foreground"
          aria-hidden="true"
        >
          {arrow}
        </span>
        <span>
          {delta == null
            ? t("chart.noPreviousDay")
            : t("chart.comparison", {
                value: new Intl.NumberFormat(locale, {
                  minimumFractionDigits: Math.abs(delta) >= 10 ? 0 : 1,
                  maximumFractionDigits: Math.abs(delta) >= 10 ? 0 : 1,
                }).format(Math.abs(delta)),
                unit: card.latestUnit,
              })}
        </span>
      </div>
      {date ? (
        <time
          dateTime={date}
          className="text-caption text-muted-foreground"
        >
          {formatDate(date.slice(0, 10), locale, true)}
        </time>
      ) : null}
    </div>
  );
}

function BaselineDot({
  cx,
  cy,
  value,
  baseline,
  accentColor,
  metricKey,
  date,
  radius = 3.75,
}: {
  cx?: number;
  cy?: number;
  value?: number;
  baseline?: HealthBaseline | null;
  accentColor: string;
  metricKey?: HealthOverviewCard["key"];
  date?: string;
  radius?: number;
}) {
  if (cx == null || cy == null || value == null) return null;
  const status = baseline ? getHealthBaselineStatus(value, baseline) : null;
  const hrvStatus =
    metricKey === "hrv" ? getHealthHrvValueStatus(value, baseline) : undefined;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={radius}
      className={
        hrvStatus ? getHealthValueColorClass("hrv", hrvStatus) : undefined
      }
      fill={
        hrvStatus
          ? "currentColor"
          : status === "within"
            ? accentColor
            : "hsl(var(--amber-500))"
      }
      data-health-point-status={hrvStatus}
      data-health-point-date={date}
      stroke="var(--card)"
      strokeWidth={1.5}
    />
  );
}

export function HealthMetricMiniChart({
  card,
  locale,
  rangeDays,
  currentPoints,
  previousPoints,
  baseline,
  intraday,
  sleepByDay = false,
  span,
  hideLatestPrimaryValue = false,
}: {
  card: HealthOverviewCard;
  locale: string;
  rangeDays: HealthRange;
  currentPoints: HealthChartPoint[];
  previousPoints: HealthChartPoint[];
  baseline?: HealthBaseline | null;
  intraday?: HealthIntradayResponse;
  sleepByDay?: boolean;
  span?: 1 | 2;
  hideLatestPrimaryValue?: boolean;
}) {
  const t = useTranslations("HealthOverview");
  const [hoveredSleepStage, setHoveredSleepStage] =
    useState<SleepHoverStage | null>(null);
  const [sleepChartWidth, setSleepChartWidth] = useState(0);
  const hasIntraday = intraday != null && intraday.current.length > 0;
  if (rangeDays === "latest" && card.key === "sleep" && hasIntraday) {
    return (
      <SleepIntradayTimeline intraday={intraday!} locale={locale} span={span} />
    );
  }
  if (
    rangeDays === "latest" &&
    (card.key === "hrv" || card.key === "restingHeartRate")
  ) {
    return (
      <LatestValueSummary
        card={card}
        locale={locale}
        currentPoints={currentPoints}
        previousPoints={previousPoints}
        intraday={card.key === "hrv" ? undefined : intraday}
        hidePrimaryValue={hideLatestPrimaryValue}
      />
    );
  }

  const isIntraday = rangeDays === "latest" && hasIntraday;
  const hrvIntraday = isIntraday && card.key === "hrv";
  const usesPersonalBaseline =
    rangeDays !== "latest" &&
    (card.key === "hrv" || card.key === "restingHeartRate");
  const sleepTrend =
    card.chartKind === "sleep" && rangeDays !== "latest" && !sleepByDay;
  const trendPoints = sleepTrend
    ? buildSleepTrendPoints(currentPoints, card.points).map((point) => ({
        ...point,
        timestamp: Date.parse(`${point.date}T00:00:00Z`),
      }))
    : [];
  const boundary = (point: (typeof trendPoints)[number], side: number) => ({
    ...point,
    timestamp: point.timestamp + side * 43_200_000,
    trendBoundary: true,
    value: 0,
    core: 0,
    deep: 0,
    rem: 0,
    awake: 0,
    unclassifiedSleep: 0,
  });
  const data = sleepTrend
    ? trendPoints.length
      ? [
          boundary(trendPoints[0], -1),
          ...trendPoints,
          boundary(trendPoints.at(-1)!, 1),
        ]
      : []
    : usesPersonalBaseline
      ? currentPoints
      : hrvIntraday
        ? intraday!.current.map((point) => ({
            date: intraday!.currentDate,
            time: point.time,
            timestamp: Date.parse(point.time),
            value: point.value,
          }))
        : isIntraday
          ? alignIntradayPoints(intraday!)
          : alignDailyPoints(currentPoints, previousPoints);
  const accentColor = getMetricColor(card.key);
  const comparisonColor = getMetricComparisonColor(card.key);
  const yDomain: [number | "auto", number | "auto"] =
    card.chartKind === "bar" || card.chartKind === "sleep"
      ? [0, "auto"]
      : ["auto", "auto"];
  const common = {
    data,
    margin: { top: 14, right: 18, bottom: 4, left: 12 },
  };
  const xPadding =
    card.chartKind === "bar" || card.chartKind === "sleep"
      ? undefined
      : { left: 16, right: 14 };
  const axis = [
    <CartesianGrid
      key="grid"
      vertical={false}
      stroke="currentColor"
      strokeOpacity={0.05}
    />,
    <XAxis
      key="x-axis"
      dataKey={
        hrvIntraday || sleepTrend ? "timestamp" : isIntraday ? "time" : "date"
      }
      type={hrvIntraday || sleepTrend ? "number" : "category"}
      domain={hrvIntraday || sleepTrend ? ["dataMin", "dataMax"] : undefined}
      ticks={
        sleepTrend ? trendPoints.map((point) => point.timestamp) : undefined
      }
      padding={xPadding}
      axisLine={false}
      tickLine={false}
      tickMargin={7}
      height={24}
      minTickGap={28}
      tickFormatter={(value: string | number) =>
        isIntraday
          ? formatTime(value, locale)
          : formatDate(
              sleepTrend
                ? new Date(value).toISOString().slice(0, 10)
                : String(value),
              locale,
            )
      }
      tick={{ fill: "currentColor", opacity: 0.45, fontSize: 10 }}
    />,
    <YAxis
      key="y-axis"
      mirror
      width={1}
      axisLine={false}
      tickLine={false}
      tickMargin={4}
      domain={yDomain}
      tickFormatter={(value: number) => formatAxisValue(card, value, locale)}
      tick={{
        fill: "currentColor",
        opacity: 0.45,
        fontSize: 10,
        dy: -6,
        textAnchor: "start",
      }}
    />,
  ];
  const tooltip = (
    <Tooltip
      cursor={{
        stroke: "var(--muted-foreground)",
        strokeDasharray: "3 3",
        strokeOpacity: 0.45,
      }}
      content={({ active, payload }) => (
        <HealthTooltip
          active={active}
          card={card}
          locale={locale}
          point={payload?.[0]?.payload as ComparisonPoint | undefined}
          intraday={isIntraday}
          baseline={usesPersonalBaseline ? baseline : undefined}
          sleepStage={hoveredSleepStage}
        />
      )}
    />
  );
  const showDailyDots =
    card.chartKind === "sleep" || card.key === "hrv" || data.length === 1;
  const comparisonLine = (
    <Line
      type="monotone"
      dataKey="comparisonValue"
      stroke={comparisonColor}
      strokeWidth={1.5}
      strokeDasharray="5 4"
      dot={showDailyDots ? { r: 3, fill: comparisonColor } : false}
      activeDot={{ r: 4, strokeWidth: 2 }}
      connectNulls={false}
      isAnimationActive={false}
    />
  );

  if (card.chartKind === "sleep") {
    const sleepTablePoints: ComparisonPoint[] = sleepTrend ? trendPoints : data;
    return (
      <div
        className="h-full"
        onFocusCapture={(event) => {
          if ((event.target as Element).matches(":focus-visible"))
            setHoveredSleepStage(sleepTrend ? "average" : "total");
        }}
        onKeyDownCapture={(event) => {
          if (event.key.startsWith("Arrow"))
            setHoveredSleepStage(sleepTrend ? "average" : "total");
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setHoveredSleepStage(null);
        }}
      >
        <table className="sr-only">
          <caption>
            {t("chart.sleep")}
            {sleepTrend ? ` · ${t("chart.recentAverage")}` : ""}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("chart.current")}</th>
              <th scope="col">{t("chart.sleep")}</th>
              <th scope="col">{t("unclassifiedSleep")}</th>
              <th scope="col">
                {t(sleepTrend ? "chart.recentAverage" : "chart.previous")}
              </th>
              {(["core", "deep", "rem", "awake"] as const).map((stage) => (
                <th key={stage} scope="col">
                  {t(`chart.${stage}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sleepTablePoints.map((point) => (
              <tr key={point.date}>
                <th scope="row">{formatDate(point.date, locale, true)}</th>
                <td>
                  {point.sleepValueKind === "timeInBed"
                    ? t("timeInBed")
                    : t("chart.sleepDuration")}{" "}
                  {point.value == null
                    ? "—"
                    : formatDuration(point.value, locale)}
                </td>
                <td>
                  {point.unclassifiedSleep == null
                    ? "—"
                    : formatDuration(point.unclassifiedSleep, locale)}
                </td>
                <td>
                  {(sleepTrend
                    ? point.rollingAverage
                    : point.comparisonValue) == null
                    ? "—"
                    : formatDuration(
                        (sleepTrend
                          ? point.rollingAverage
                          : point.comparisonValue)!,
                        locale,
                      )}
                </td>
                {(["core", "deep", "rem", "awake"] as const).map((stage) => {
                  const average = {
                    core: point.averageCore,
                    deep: point.averageDeep,
                    rem: point.averageRem,
                    awake: point.averageAwake,
                  }[stage];
                  return (
                    <td key={stage}>
                      {point[stage] == null
                        ? "—"
                        : formatDuration(point[stage]!, locale)}
                      {average == null
                        ? ""
                        : ` · ${t("chart.recentAverage")}: ${formatDuration(average, locale)}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          minHeight={0}
          onResize={(width) => setSleepChartWidth(width)}
        >
          <ComposedChart
            {...common}
            barCategoryGap="24%"
            barSize={
              sleepTrend
                ? Math.max(
                    8,
                    Math.min(
                      52,
                      ((sleepChartWidth - 62) /
                        Math.max(1, trendPoints.length)) *
                        0.45,
                    ),
                  )
                : undefined
            }
            accessibilityLayer
          >
            {axis}
            {tooltip}
            {sleepTrend ? (
              <Area
                dataKey={(
                  point: ReturnType<typeof buildSleepTrendPoints>[number],
                ) =>
                  point.rollingAverage == null
                    ? undefined
                    : Math.max(
                        0,
                        point.rollingAverage -
                          (point.averageCore ?? 0) -
                          (point.averageDeep ?? 0) -
                          (point.averageRem ?? 0),
                      )
                }
                stackId="sleep-average"
                type="monotone"
                fill={tokenPalette["slate-400"]}
                fillOpacity={0.14}
                stroke="none"
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : null}
            {sleepTrend
              ? (
                  [
                    "averageCore",
                    "averageDeep",
                    "averageRem",
                    "averageAwake",
                  ] as const
                ).map((key, index) => (
                  <Area
                    key={key}
                    dataKey={key}
                    stackId="sleep-average"
                    type="monotone"
                    fill={
                      [
                        SLEEP_STAGE_COLORS.core,
                        SLEEP_STAGE_COLORS.deep,
                        SLEEP_STAGE_COLORS.rem,
                        SLEEP_STAGE_COLORS.awake,
                      ][index]
                    }
                    fillOpacity={0.16}
                    stroke="none"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))
              : null}
            {!sleepTrend ? (
              <Bar
                dataKey="comparisonValue"
                onMouseEnter={() => setHoveredSleepStage("previous")}
                onMouseLeave={() => setHoveredSleepStage(null)}
                fill={comparisonColor}
                radius={[3, 3, 0, 0]}
              />
            ) : null}
            <Bar
              dataKey={(point: HealthChartPoint) =>
                point.sleepValueKind === "timeInBed"
                  ? point.value
                  : point.unclassifiedSleep
              }
              stackId="sleep"
              onMouseEnter={() => setHoveredSleepStage("unclassifiedSleep")}
              onMouseLeave={() => setHoveredSleepStage(null)}
              fill={tokenPalette["slate-400"]}
            />
            <Bar
              dataKey="core"
              onMouseEnter={() => setHoveredSleepStage("core")}
              onMouseLeave={() => setHoveredSleepStage(null)}
              stackId="sleep"
              fill={SLEEP_STAGE_COLORS.core}
            />
            <Bar
              dataKey="deep"
              onMouseEnter={() => setHoveredSleepStage("deep")}
              onMouseLeave={() => setHoveredSleepStage(null)}
              stackId="sleep"
              fill={SLEEP_STAGE_COLORS.deep}
            />
            <Bar
              dataKey="rem"
              onMouseEnter={() => setHoveredSleepStage("rem")}
              onMouseLeave={() => setHoveredSleepStage(null)}
              stackId="sleep"
              fill={SLEEP_STAGE_COLORS.rem}
            />
            <Bar
              dataKey="awake"
              stroke="var(--chart-grid)"
              strokeWidth={0.6}
              onMouseEnter={() => setHoveredSleepStage("awake")}
              onMouseLeave={() => setHoveredSleepStage(null)}
              stackId="sleep"
              fill={SLEEP_STAGE_COLORS.awake}
              radius={[3, 3, 0, 0]}
            />
            {sleepTrend ? (
              <Line
                dataKey="rollingAverage"
                onMouseEnter={() => setHoveredSleepStage("average")}
                onMouseLeave={() => setHoveredSleepStage(null)}
                name={t("chart.recentAverage")}
                type="monotone"
                stroke={tokenVisual.sleep.average}
                strokeWidth={2}
                dot={(props) =>
                  props.payload?.trendBoundary ? (
                    <g key={props.key} />
                  ) : (
                    <circle
                      key={props.key}
                      cx={props.cx}
                      cy={props.cy}
                      r={3}
                      fill={tokenVisual.sleep.average}
                    />
                  )
                }
                activeDot={{ r: 4 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (usesPersonalBaseline) {
    const latestValue =
      card.key === "hrv"
        ? averagePointValue(currentPoints.map((point) => point.value))
        : currentPoints.at(-1)?.value;
    const status =
      latestValue == null || baseline == null
        ? null
        : card.key === "hrv"
          ? getHealthHrvValueStatus(latestValue, baseline)
          : getHealthBaselineStatus(latestValue, baseline);
    const statusLabel =
      baseline == null || status == null || status === "building"
        ? t("chart.buildingBaseline")
        : status === "within"
          ? t("chart.withinBaseline")
          : status === "above"
            ? t("chart.aboveBaseline")
            : t("chart.belowBaseline");
    return (
      <div className="h-full">
        {card.key === "hrv" ? (
          <table className="sr-only">
            <caption>
              {t("overview.hrv")} · {t("chart.baseline")}
              {baseline
                ? ` ${formatPointValue(card, baseline.lower, locale)} – ${formatPointValue(card, baseline.upper, locale)}`
                : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("chart.current")}</th>
                <th scope="col">{t("overview.hrv")}</th>
                <th scope="col">{t("chart.baseline")}</th>
              </tr>
            </thead>
            <tbody>
              {currentPoints.map((point) => {
                const pointStatus = getHealthHrvValueStatus(
                  point.value,
                  baseline,
                );
                return (
                  <tr key={point.date}>
                    <th scope="row">{formatDate(point.date, locale, true)}</th>
                    <td>
                      {point.value == null
                        ? "—"
                        : formatPointValue(card, point.value, locale)}
                    </td>
                    <td>
                      {t(
                        `overview.${pointStatus === "building" ? "buildingBaseline" : `${pointStatus}Baseline`}`,
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}
        <div className="h-full" role="img" aria-label={statusLabel}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
            <ComposedChart {...common}>
              {axis}
              {tooltip}
              {baseline ? (
                <ReferenceArea
                  y1={baseline.lower}
                  y2={baseline.upper}
                  fill={accentColor}
                  fillOpacity={0.1}
                  strokeOpacity={0}
                  ifOverflow="extendDomain"
                />
              ) : null}
              {baseline ? (
                <ReferenceLine
                  y={baseline.center}
                  stroke={accentColor}
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                  ifOverflow="extendDomain"
                />
              ) : null}
              <Line
                type="linear"
                dataKey="value"
                stroke="transparent"
                strokeWidth={0}
                dot={(props) => (
                  <BaselineDot
                    key={props.key}
                    cx={props.cx}
                    cy={props.cy}
                    value={props.payload?.value}
                    baseline={baseline}
                    accentColor={accentColor}
                    metricKey={card.key}
                    date={props.payload?.date}
                  />
                )}
                activeDot={(input: unknown) => {
                  const props = input as {
                    key?: string | number;
                    cx?: number;
                    cy?: number;
                    payload?: HealthChartPoint;
                  };
                  return (
                    <BaselineDot
                      key={props.key}
                      cx={props.cx}
                      cy={props.cy}
                      value={props.payload?.value}
                      baseline={baseline}
                      accentColor={accentColor}
                      metricKey={card.key}
                      date={props.payload?.date}
                      radius={5}
                    />
                  );
                }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (card.chartKind === "range") {
    return (
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <ComposedChart {...common} barCategoryGap="45%">
          {axis}
          {tooltip}
          <Bar
            dataKey="range"
            fill={`${accentColor}35`}
            radius={[4, 4, 4, 4]}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={accentColor}
            strokeWidth={2}
            dot={data.length === 1 ? { r: 3, fill: accentColor } : false}
            activeDot={{ r: 4, strokeWidth: 2 }}
            connectNulls={false}
            isAnimationActive={false}
          />
          {comparisonLine}
        </ComposedChart>
      </ResponsiveContainer>
    );
  }

  if (card.chartKind === "bar") {
    return (
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <BarChart {...common} barCategoryGap="25%">
          {axis}
          {tooltip}
          <Bar
            dataKey="comparisonValue"
            fill={comparisonColor}
            radius={[3, 3, 0, 0]}
          />
          <Bar dataKey="value" fill={accentColor} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
      <LineChart {...common}>
        {axis}
        {tooltip}
        <Line
          type="monotone"
          dataKey="value"
          stroke={hrvIntraday ? "transparent" : accentColor}
          strokeWidth={2}
          dot={showDailyDots ? { r: 3, fill: accentColor } : false}
          activeDot={{ r: 4, strokeWidth: 2 }}
          connectNulls={false}
          isAnimationActive={false}
        />
        {comparisonLine}
      </LineChart>
    </ResponsiveContainer>
  );
}
