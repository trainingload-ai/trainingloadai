"use client";

import { chartReadDenied } from "@/api/chart-read";
import { useState, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { useHealthIntraday } from "@/api/health-data";
import { ChartRetry } from "@/components/charts/ChartRetry";
import { SleepSkeleton } from "@/components/health/SleepSkeleton";
import { BaselineSkeleton } from "@/components/health/BaselineSkeleton";
import { cn } from "@/lib/utils";
import { ChartSkeleton } from "@/components/charts/ChartSkeleton";
import { HealthMetricCard } from "@/components/health/HealthOverviewSection";
import {
  alignIntradaySeriesByTimeOfDay,
  buildHealthCardPeriod,
  formatHealthCardValue,
  formatHealthDate,
  getComparableHealthIntraday,
  getRecentHealthDate,
  type HealthChartPoint,
} from "@/components/health/health-overview-model";
import { useChartPalette } from "@/hooks/useChartPalette";
import { ChartTitle, HomeChartDialog } from "./HomeChartControls";
import { HomeComparisonPlaceholder, HomeComparisonPlot, HomeMetricValue } from "./HomeComparisonPlot";
import { PeriodTabs } from "./HomePeriodTrend";

type Props = ComponentProps<typeof HealthMetricCard>;
type Range = "latest" | "3" | "7";

type HealthPlaceholder = Pick<Props, "copy" | "appearance"> & {
  metricKey: Props["card"]["key"];
  loading?: boolean;
  offline?: boolean;
  retrying?: boolean;
  onRetry?: () => void;
};

function IntervalSkeleton({ range, intraday }: { range: Range; intraday: boolean }) {
  const offsets = [27, 18, 32, 14, 24, 16, 22];
  const count = range === "latest" ? 1 : Number(range);
  return (
    <div aria-hidden="true" className="flex w-full grow flex-col gap-3 motion-safe:animate-pulse">
      <div className="flex min-h-14 items-center justify-between">
        <div className="space-y-2">
          <div className="h-6 w-16 rounded bg-muted" />
          <div className="h-3 w-28 rounded bg-muted" />
        </div>
        <div className="space-y-2">
          <div className="h-3 w-16 rounded bg-muted" />
          <div className="ms-auto h-3 w-12 rounded bg-muted" />
        </div>
      </div>
      <div className="relative min-h-40 grow in-[[role=dialog]]:min-h-56">
        {intraday ? (
          <ChartSkeleton variant="area" className="absolute inset-0 w-full" />
        ) : (
          <div className="absolute inset-0 flex pe-8 pb-6 pt-1">
            {offsets.slice(0, count).map((top) => (
              <div key={top} className="relative flex-1">
                <div
                  data-skeleton-interval=""
                  className="absolute inset-x-0 mx-auto h-1/2 w-4 rounded bg-muted"
                  style={{ top: top + "%" }}
                />
                <div className="absolute inset-x-0 -bottom-5 mx-auto h-2 w-5 rounded bg-muted" />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function HomeHealthTrend(props: Props | HealthPlaceholder) {
  const { copy, appearance } = props;
  const key = "card" in props ? props.card.key : props.metricKey;
  const [expanded, setExpanded] = useState(false);
  const initial = key === "sleep" ? "latest" : "7";
  const [detailRange, setDetailRange] = useState<Range>(initial);
  const [range, setRange] = useState<Range>(initial);
  const baseline = key === "hrv" || key === "restingHeartRate";
  const singleReading =
    range === "latest" &&
    ["steps", "hrv", "restingHeartRate"].includes(key);
  const intervalMetric = key === "spo2" || key === "stress" || key === "bodyBattery";
  const special = key === "steps" || intervalMetric;
  const title = copy[key];
  const tabs = (
    value: Range,
    onChange: (range: Range) => void,
    expanded = false,
  ) => (
    <PeriodTabs<Range>
      label={[title, copy.range].filter(Boolean).join(" · ")}
      expanded={expanded}
      value={value}
      onChange={onChange}
      items={[
        { key: "latest", label: copy.latest },
        { key: "3", label: copy.rangeDays(3) },
        { key: "7", label: copy.rangeDays(7) },
      ]}
    />
  );
  const open = () => {
    setDetailRange(singleReading ? "7" : range);
    setExpanded(true);
  };
  const panel = (expanded: boolean) => {
    const current = expanded ? detailRange : range;
    const controls = tabs(
      current,
      expanded ? setDetailRange : setRange,
      expanded,
    );
    return (
      <>
        {expanded ? (
          controls
        ) : (
          <header className="flex flex-wrap items-center justify-between gap-2">
            <ChartTitle title={title} onClick={open} />
            {controls}
          </header>
        )}
        <div className={cn(
          "flex grow flex-col",
          baseline || key === "sleep"
            ? (expanded ? "min-h-[328px]" : "min-h-[232px]")
            : (expanded ? "min-h-[292px]" : "min-h-[228px]"),
        )}>
        {"metricKey" in props ? (
          <div
            aria-busy={props.loading || props.retrying || undefined}
            className="flex grow flex-col justify-center text-center text-caption text-muted-foreground"
          >
            {props.loading ? (
              baseline || (key === "steps" && current === "latest") ? (
                <BaselineSkeleton range={current} expanded={expanded} />
              ) : intervalMetric ? (
                <IntervalSkeleton
                  range={current}
                  intraday={current === "latest" && key !== "spo2"}
                />
              ) : key === "sleep" ? (
                <SleepSkeleton range={current} />
              ) : (
                <div className="relative min-h-48 w-full grow">
                  <ChartSkeleton
                    className="absolute inset-0 w-full"
                    variant="bar"
                    barCount={current === "3" ? 3 : 7}
                  />
                </div>
              )
            ) : (
              <HomeComparisonPlaceholder>
                {props.onRetry ? (
                  <ChartRetry onRetry={props.onRetry} offline={props.offline} retrying={props.retrying} />
                ) : current === "7" ? copy.noPeriodData : copy.noRecentData}
              </HomeComparisonPlaceholder>
            )}
          </div>
        ) : special ? (
          <HealthReadout {...props} range={current} />
        ) : (
          <HealthMetricCard
            {...props}
            overviewRange={current}
            height={expanded ? "h-[260px]" : "h-[164px]"}
          />
        )}
        </div>
      </>
    );
  };
  if (appearance === "canvas")
    return <div className="grid min-w-0 gap-3">{panel(true)}</div>;
  return (
    <>
      <article className="flex h-full min-w-0 flex-col gap-3 rounded-card bg-card p-3 shadow-card">
        {panel(false)}
      </article>
      <HomeChartDialog title={title} open={expanded} onOpenChange={setExpanded}>
        {panel(true)}
      </HomeChartDialog>
    </>
  );
}

function HealthReadout({
  card,
  copy,
  locale,
  referenceDate,
  range,
}: Props & { range: Range }) {
  const t = useTranslations("V2HomePage.overviewChart");
  const { getMetricColor } = useChartPalette();
  const color = getMetricColor(card.key);
  const latest = range === "latest";
  const steps = card.key === "steps";
  const battery = card.key === "bodyBattery";
  const oxygen = card.key === "spo2";
  const recent = getRecentHealthDate(
    card.latestDate,
    referenceDate ?? card.latestDate,
  );
  const intradayEnabled =
    latest && !!recent && (battery || card.key === "stress");
  const intraday = useHealthIntraday(
    battery ? "bodyBattery" : "stress",
    intradayEnabled,
    recent ?? undefined,
  );
  const daily =
    intradayEnabled &&
    recent &&
    !intraday.isError && !intraday.isPaused && !intraday.isPlaceholderData &&
    !chartReadDenied(intraday.error)
      ? getComparableHealthIntraday(card, intraday.data, recent)
      : undefined;
  const samples = daily
    ? alignIntradaySeriesByTimeOfDay(daily).filter((p) => p.value != null)
    : [];
  const { currentPoints, currentAggregate, previousAggregate } =
    buildHealthCardPeriod(card, range, daily, referenceDate);
  const last = currentPoints.filter((p) => p.value != null).at(-1);
  const failed = intradayEnabled && (intraday.isError || intraday.isPaused);
  const pending =
    intradayEnabled &&
    !failed &&
    (intraday.isLoading || intraday.isPlaceholderData);
  const retry = failed && (
    <ChartRetry
      offline={intraday.isPaused}
      retrying={intraday.isFetching}
      onRetry={() => void intraday.refetch({ cancelRefetch: false })}
    />
  );
  if (!last && pending)
    return <IntervalSkeleton range={range} intraday />;
  if (!last)
    return (
      <HomeComparisonPlaceholder>
        {retry || (range === "7" ? copy.noPeriodData : copy.noRecentData)}
      </HomeComparisonPlaceholder>
    );
  const unit = steps ? t("healthStepsUnit") : card.latestUnit;
  const number = (v: number) => formatHealthCardValue(card, locale, v);
  const format = (v: number) => number(v) + unit;
  const primary = (v: number) => ({ value: number(v), unit });
  const reading = (p: HealthChartPoint) =>
    p.extreme
      ? t(p.extreme === "peak" ? "readingPeak" : "readingLow")
      : battery
        ? t("batteryLatest")
        : steps
          ? ""
          : t("healthAverage");
  const averages = currentPoints.filter((p) => !p.extreme && p.value != null);
  const useLast = battery || !averages.length;
  const value = useLast
    ? last.value
    : samples.length || steps
      ? currentAggregate
      : averages.reduce((sum, p) => sum + (p.value ?? 0), 0) / averages.length;
  const label = useLast
    ? reading(last)
    : latest && steps
      ? ""
      : t("healthAverage");
  const interval = !steps && !samples.length;
  const rangeLabel = t(
    battery ? "dailyRange" : oxygen ? "oxygenRange" : "stressRange",
  );
  const points = samples.length
    ? samples.map((p) => {
        const time = [Math.floor(p.minuteOfDay / 60), p.minuteOfDay % 60]
          .map((v) => String(v).padStart(2, "0"))
          .join(":");
        return {
          label: time,
          caption: [
            formatHealthDate(last.date, locale),
            time,
            battery && t("batteryRemaining"),
          ]
            .filter(Boolean)
            .join(" · "),
          value: p.value ?? null,
        };
      })
    : currentPoints.map((p) => ({
        label: new Date(p.date + "T12:00:00").toLocaleDateString(locale, {
          weekday: "short",
        }),
        caption: [
          formatHealthDate(p.date, locale),
          reading(p),
          p.range && rangeLabel + " " + p.range.map(format).join("–"),
        ]
          .filter(Boolean)
          .join(" · "),
        value: p.value ?? null,
        interval: p.range,
        extremeOnly: !!p.extreme,
      }));
  const summary = (
    <>
      <div
        className={
          steps && latest
            ? "pc:in-data-overview-column:grid pc:in-data-overview-column:justify-items-center"
            : undefined
        }
      >
        <HomeMetricValue
          value={value ?? null}
          primary={primary}
          format={format}
        />
        <div className="text-caption text-muted-foreground">
          {[
            useLast || latest
              ? formatHealthDate(last.date, locale, true)
              : [currentPoints[0], currentPoints.at(-1)]
                  .map((point) => point && formatHealthDate(point.date, locale))
                  .join(" – "),
            label,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>
      {interval && currentPoints.some((p) => p.range) && (
        <div className="ms-auto flex flex-col items-end gap-1 text-caption text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-3 w-2 rounded-[2px]"
              style={{ backgroundColor: color, opacity: 0.35 }}
            />
            {rangeLabel}
          </span>
          {averages.length > 0 && (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: color }}
              />
              {battery ? t("lastReading") : t("healthAverage")}
            </span>
          )}
        </div>
      )}
      {steps && previousAggregate != null && (
        <div className="text-caption text-muted-foreground">
          {t("previousPeriod")} {format(previousAggregate)}
        </div>
      )}
    </>
  );
  if (retry) return <HomeComparisonPlaceholder summary={summary}>{retry}</HomeComparisonPlaceholder>;
  if (steps && latest)
    return (
      <div className="flex grow flex-wrap items-center justify-between gap-2 py-2 pc:in-data-overview-column:flex-col pc:in-data-overview-column:justify-center pc:in-data-overview-column:text-center">
        {summary}
      </div>
    );
  return (
    <div className="flex grow flex-col" aria-busy={pending}>
      <HomeComparisonPlot
        key={range + samples.length}
        color={color}
        bars={steps || interval}
        intervals={interval ? { minStep: oxygen ? 0.1 : 1 } : undefined}
        points={points}
        format={format}
        primary={primary}
        axis={number}
        maxValue={steps ? undefined : 100}
        summary={summary}
      />
    </div>
  );
}
