"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { averageSeries, volumeSeries } from "@shared/home-trend";
import { useStore, type SportType } from "@/lib/store";
import { getLocalIanaTimezone, useChartSummaryRows } from "@/api/charts";
import { useChartPalette } from "@/hooks/useChartPalette";
import {
  formatMetricDisplay,
  formatDeltaBadge,
} from "../../dashboard/components/Overview/SummaryMetricComparisonChart";
import { isAdditiveSummaryMetric } from "../../dashboard/components/Overview/summary-comparison-model";
import { volumeOptions } from "./home-chart-options";
import { useChartPreference } from "./HomeChartControls";
import {
  HomePeriodTrend,
  PeriodTabs,
  TrendPlot,
  periodPoints,
  trendReadState,
  type Period,
} from "./HomePeriodTrend";
import { resolveHomeWidgetTitle } from "./home-workbench-titles";

type Metric =
  | "count"
  | "duration"
  | "distance"
  | "speed"
  | "power"
  | "heartRate"
  | "climb"
  | "calories";
type Sport = "RUN" | "SWIM" | "CYCLING";
export function HomeActivityTrend({
  metricKey,
  sportTypeOverride = "all",
  fallbackSportType = "RUN",
  appearance,
  title,
  weekly,
  comparison,
}: {
  metricKey: Metric;
  title?: string;
  weekly?: boolean;
  comparison?: ReturnType<typeof useChartPreference>;
  sportTypeOverride?: Sport | "all";
  fallbackSportType?: Sport;
  appearance: "soft" | "canvas";
}) {
  const zh = useLocale().startsWith("zh");
  const t = useTranslations("V2HomePage.workbenchWidgets");
  const [selected, setSelected] = useState(fallbackSportType);
  const legacy = metricKey === "speed" && sportTypeOverride === "all";
  const sportType = legacy ? selected : sportTypeOverride;
  const volume = isAdditiveSummaryMetric(metricKey);
  const options: Metric[] =
    volume && appearance !== "canvas"
      ? volumeOptions(metricKey, sportType)
      : [metricKey];
  const local = useChartPreference(metricKey, options, !volume);
  const preference = comparison ?? local;
  const key = preference.metric as Metric;
  const name = (metric: Metric) =>
    resolveHomeWidgetTitle(
      {
        id: metric,
        span: 1,
        type: "activity_chart",
        metricKey: metric,
        sportType,
      },
      t,
      zh,
    );
  const sportNames = useTranslations("sportType");
  const sports = legacy ? (
    <PeriodTabs
      value={selected}
      onChange={setSelected}
      items={[
        { key: "RUN", label: sportNames("run") },
        { key: "CYCLING", label: sportNames("cycling") },
        { key: "SWIM", label: sportNames("swim") },
      ]}
    />
  ) : null;
  return (
    <HomePeriodTrend
      weekly={weekly}
      preference={preference}
      title={metricKey === key && !legacy && title ? title : name(key)}
      options={options.map((metric) => ({ key: metric, label: name(metric) }))}
      canvas={appearance === "canvas"}
      extra={sports}
    >
      {(period) => (
        <ActivitySeries
          key={key + sportType}
          period={period}
          metric={key}
          sport={sportType}
        />
      )}
    </HomePeriodTrend>
  );
}

function ActivitySeries({
  period,
  metric,
  sport,
}: {
  period: Period;
  metric: Metric;
  sport: SportType;
}) {
  const locale = useLocale();
  const { systemUnit } = useStore();
  const tUnits = useTranslations("V2HomePage.workbenchUnits");
  const { getMetricColor } = useChartPalette();
  const request = (page: Period["current"]) => ({
    mode: page.mode,
    days: page.mode === "day" ? page.days : undefined,
    endDate: page.through,
    sportType: sport,
    timezone: getLocalIanaTimezone(),
  });
  // Rolling windows are adjacent and fit in the endpoint's 90-day limit.
  // Calendar comparisons can have gaps and use different bucket boundaries.
  const combined = period.compare && typeof period.range === "number";
  const now = useChartSummaryRows(metric, {
    ...request(period.current),
    ...(combined ? { days: period.current.days * 2 } : {}),
  });
  const prior = useChartSummaryRows(
    metric,
    period.compare && !combined ? request(period.previous) : undefined,
  );
  const bars = isAdditiveSummaryMetric(metric);
  const aggregate = bars ? volumeSeries : averageSeries;
  const current = aggregate(period.current, now.data ?? []);
  const state = trendReadState(
    [now],
    period.compare && !combined ? [prior] : [],
  );
  const previous =
    period.compare && !state.comparisonPending && !state.comparisonError
      ? aggregate(period.previous, (combined ? now.data : prior.data) ?? [])
      : undefined;
  const points = periodPoints(period, locale).map((p, i) => ({
    ...p,
    value: current.points.find((row) => row.x === i)?.value ?? null,
    previous: previous?.points.find((row) => row.x === i)?.value,
  }));
  const primary = (v: number) => {
    const result = formatMetricDisplay(metric, v, systemUnit, sport, locale);
    return metric === "count"
      ? { ...result, unit: tUnits("sessions") }
      : result;
  };
  const display = (v: number) => {
    const { value, unit } = primary(v);
    return unit ? value + " " + unit : value;
  };
  return (
    <TrendPlot
      period={period}
      points={points}
      color={getMetricColor(metric)}
      bars={bars}
      format={display}
      primary={primary}
      axis={(v) => (v === 0 ? "0" : primary(v).value)}
      total={current.summary}
      previousTotal={previous?.summary ?? null}
      delta={
        formatDeltaBadge(
          metric,
          current.summary,
          previous?.summary ?? null,
          systemUnit,
          sport,
        ) ?? undefined
      }
      {...state}
    />
  );
}
