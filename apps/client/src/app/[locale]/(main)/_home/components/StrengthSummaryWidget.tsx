"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  rollingWindows,
  strengthCalendarReads,
  strengthSeries,
} from "@shared/home-trend";
import {
  useStrengthHistory,
  useStrengthSummary,
  type StrengthSummaryResponse,
} from "@/api/charts";
import { useStore } from "@/lib/store";
import { useChartPalette } from "@/hooks/useChartPalette";
import { useChartPreference } from "./HomeChartControls";
import {
  HomePeriodTrend,
  TrendPlot,
  periodPoints,
  trendReadState,
  type Period,
} from "./HomePeriodTrend";

type Metric = "totalVolumeKg" | "sessions" | "totalSets";

export function StrengthSummaryWidget({
  metricKey,
  appearance = "card",
  comparison,
}: {
  metricKey?: string;
  comparison?: ReturnType<typeof useChartPreference>;
  appearance?: "card" | "canvas";
}) {
  const metric =
    metricKey === "sessions" || metricKey === "totalSets"
      ? metricKey
      : "totalVolumeKg";
  const local = useChartPreference(metric);
  const preference = comparison ?? local;
  const names = useTranslations("V2HomePage.workbenchWidgets");
  return (
    <HomePeriodTrend
      preference={preference}
      title={names(metric)}
      canvas={appearance === "canvas"}
    >
      {(period) =>
        typeof period.range === "number" ? (
          <RecentStrength
            metric={metric}
            period={period}
            days={period.range as 7 | 14 | 30}
          />
        ) : (
          <CalendarStrength metric={metric} period={period} />
        )
      }
    </HomePeriodTrend>
  );
}

type Props = { metric: Metric; period: Period };
function RecentStrength({
  metric,
  period,
  days,
}: Props & { days: 7 | 14 | 30 }) {
  const query = useStrengthSummary(days, true);
  const data = query.isPlaceholderData ? undefined : query.data;
  const rows = data?.daily ?? [];
  const window = data?.range?.to ?? rows.at(-1)?.date;
  // Use the response date for demo dashboards that run on a fixed calendar.
  const page =
    window && window !== period.current.through
      ? { ...period, ...rollingWindows(days, window) }
      : period;
  const needsPrior = period.compare && !!data && !data.earlierDaily;
  const prior = useStrengthSummary(days, needsPrior, page.previous.through);
  return (
    <StrengthSeries
      metric={metric}
      period={page}
      rows={rows}
      previous={
        period.compare
          ? (data?.earlierDaily ??
            (prior.isPlaceholderData ? undefined : prior.data?.daily))
          : undefined
      }
      total={data?.current?.[metric]}
      priorTotal={period.compare ? data?.previous?.[metric] : undefined}
      {...trendReadState([query], needsPrior ? [prior] : [])}
    />
  );
}

function CalendarStrength({ period, metric }: Props) {
  const { currentEnds, previousEnds, reuseCurrent } = strengthCalendarReads(
    period,
    period.compare,
  );
  const current = useStrengthHistory(currentEnds);
  const previous = useStrengthHistory(previousEnds);
  const rows = current.flatMap((q) => q.data?.daily ?? []);
  const state = trendReadState(current, previous);
  return (
    <StrengthSeries
      metric={metric}
      period={period}
      rows={rows}
      previous={
        period.compare && !state.comparisonPending && !state.comparisonError
          ? reuseCurrent
            ? rows
            : previous.flatMap((q) => q.data?.daily ?? [])
          : undefined
      }
      {...state}
    />
  );
}

type Days = StrengthSummaryResponse["daily"];
function StrengthSeries({
  period,
  metric,
  rows,
  previous,
  total,
  priorTotal,
  ...state
}: Props &
  ReturnType<typeof trendReadState> & {
    rows: Days;
    previous?: Days;
    total?: number;
    priorTotal?: number;
  }) {
  const { systemUnit } = useStore();
  const locale = useLocale();
  const labels = useTranslations("V2HomePage.overviewChart");
  const t = useTranslations("V2HomePage.workbenchUnits");
  const { colors } = useChartPalette();
  const imperial = systemUnit === "imperial";
  const unit =
    metric === "sessions"
      ? t("sessions")
      : metric === "totalSets"
        ? t("sets")
        : imperial
          ? "lb"
          : "kg";
  const factor = metric === "totalVolumeKg" && imperial ? 2.20462 : 1;
  const current = strengthSeries(period.current, rows);
  const prior = previous
    ? strengthSeries(period.previous, previous)
    : undefined;
  const points = periodPoints(period, locale).map((p, i) => {
    const row = current[i];
    return {
      ...p,
      value: row?.[metric] ?? null,
      previous: prior?.[i]?.[metric],
      parts: row
        ? {
            warmupSets: row.warmupSets,
            workingSets: row.workingSets,
            failureSets: row.failureSets,
          }
        : undefined,
    };
  });
  const value =
    total ?? current.reduce((sum, p) => sum + (p?.[metric] ?? 0), 0);
  const past =
    priorTotal ??
    prior?.reduce((sum, p) => sum + (p?.[metric] ?? 0), 0) ??
    null;
  const hasSessions =
    current.some((d) => d && d.sessions > 0) ||
    prior?.some((d) => d && d.sessions > 0);
  const empty = !value && !past && !hasSessions;
  const percent = past ? Math.round(((value - past) / past) * 100) : null;
  const stacks =
    metric === "totalSets"
      ? [
          {
            key: "warmupSets",
            label: labels("setTypeWarmup"),
            color: colors.fitness,
          },
          {
            key: "workingSets",
            label: labels("setTypeWork"),
            color: colors.fatigue,
          },
          {
            key: "failureSets",
            label: labels("setTypeFailure"),
            color: colors.warning,
          },
        ]
      : undefined;
  const format = (v: number) => Math.round(v * factor).toLocaleString(locale);
  return (
    <TrendPlot
      {...state}
      bars
      points={points}
      period={period}
      stacks={stacks}
      total={empty ? null : value}
      previousTotal={empty ? null : past}
      delta={
        percent == null ? undefined : {
          text: (percent > 0 ? "+" : "") + percent + "%",
          tone: percent > 0 ? "positive" : percent < 0 ? "negative" : "neutral",
        }
      }
      color={metric === "sessions" ? colors.recovery : colors.warning}
      format={(v) => format(v) + " " + unit}
      primary={(v) => ({ value: format(v), unit })}
      axis={format}
    />
  );
}
