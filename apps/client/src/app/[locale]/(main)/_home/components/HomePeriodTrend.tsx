"use client";

import { comparisonClass } from "@/lib/overview-comparison";

import { ChartRetry, ChartRetryButton } from "@/components/charts/ChartRetry";
import { chartReadDenied } from "@/api/chart-read";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import {
  rollingWindows,
  volumeWindows,
  type VolumeRange,
} from "@shared/home-trend";
import {
  ChartSkeleton,
  SmoothChartFrame,
} from "@/components/charts/ChartSkeleton";
import {
  ChartSettings,
  ChartTitle,
  HomeChartDialog,
  useChartSettings,
  useChartPreference,
} from "./HomeChartControls";
import {
  HomeComparisonPlaceholder,
  HomeComparisonPlot,
  HomeMetricValue,
  type PlotPoint,
} from "./HomeComparisonPlot";

export type Period = ReturnType<typeof rollingWindows> & {
  compare: boolean;
  range: VolumeRange | number;
  onPickDate?: (date?: string) => void;
  picked?: string;
};

export function PeriodTabs<T extends number | string>({
  items,
  label,
  expanded = false,
  value,
  onChange,
}: {
  label?: string;
  expanded?: boolean;
  items: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "items-stretch rounded-full bg-muted p-1 tabular-nums pc:rounded-control-lg",
        expanded
          ? "grid w-full min-w-0 auto-cols-fr grid-flow-col text-sm"
          : "inline-flex w-max flex-none text-mobile-caption leading-5 pc:pointer-fine:p-0.5 pc:pointer-fine:text-caption pc:pointer-fine:leading-4",
      )}
    >
      {items.map((item, index) => (
        <button
          type="button"
          key={item.key}
          aria-pressed={value === item.key}
          tabIndex={value === item.key ? 0 : -1}
          onKeyDown={(event) => {
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : event.key === "ArrowLeft"
                    ? (index + items.length - 1) % items.length
                    : event.key === "ArrowRight"
                      ? (index + 1) % items.length
                      : null;
            if (next == null) return;
            event.preventDefault();
            const buttons =
              event.currentTarget.parentElement?.querySelectorAll("button");
            buttons?.[next]?.focus();
            onChange(items[next].key);
          }}
          className={cn(
            "relative min-h-7 min-w-0 rounded-full py-1 font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-sm after:absolute after:inset-x-0 after:-inset-y-2 motion-reduce:transition-none pc:rounded-control [@media(pointer:fine)]:after:hidden",
            expanded
              ? "min-h-9 px-1 [overflow-wrap:anywhere]"
              : "min-w-[2.875rem] flex-auto whitespace-nowrap px-1 pc:pointer-fine:min-h-6 pc:pointer-fine:min-w-10",
          )}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function HomePeriodTrend({
  title,
  preference,
  options,
  canvas,
  weekly,
  children,
  extra,
}: {
  title: string;
  preference: ReturnType<typeof useChartPreference>;
  options?: { key: string; label: string }[];
  canvas?: boolean;
  weekly?: boolean;
  children: (period: Period) => ReactNode;
  extra?: ReactNode;
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const ranges = useTranslations("V2HomePage.deepAnalytics");
  const settings = useChartSettings();
  const [days, setDays] = useState<7 | 14 | 30>(7);
  const [picked, setPicked] = useState<string>();
  const [focus, setFocus] = useState<{ range: VolumeRange; anchor: string }>();
  const today = dayjs().format("YYYY-MM-DD");
  const { compare } = preference;
  const range = focus?.range ?? "week";
  const anchor = focus?.anchor ?? today;
  const page = volumeWindows(range, anchor, today, weekly);
  const periods = (
    <PeriodTabs<VolumeRange>
      label={title}
      expanded
      value={range}
      onChange={(next) => setFocus({ range: next, anchor })}
      items={[
        { key: "week", label: t("bucketWeek") },
        { key: "month", label: t("bucketMonth") },
        { key: "year", label: t("chartYear") },
      ]}
    />
  );
  const chartSettings = (
    <ChartSettings
      title={title}
      settings={settings}
      preference={preference}
      options={options}
    />
  );
  const detail = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {periods}
        {extra}
      </div>
      <PeriodNavigation
        page={{ ...page.current, back: page.back, next: page.next }}
        onChange={(date) => setFocus({ range, anchor: date })}
      />
      {children({
        ...page,
        compare,
        range,
        picked: range === "week" && anchor === picked ? picked : undefined,
      })}
    </>
  );
  if (canvas)
    return (
      <div
        data-appearance="canvas"
        className="relative flex flex-col gap-3 rounded-surface bg-surface p-3"
        {...settings.events}
      >
        {detail}
        {chartSettings}
      </div>
    );
  const open = () =>
    setFocus({
      range: picked || days === 7 ? "week" : "month",
      anchor: picked ?? today,
    });
  return (
    <>
      <article
        className="relative flex h-full min-h-[288px] flex-col gap-3 rounded-card bg-card p-3 shadow-card"
        {...settings.events}
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <ChartTitle title={title} onClick={open} />
          <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1">
            {extra}
            <PeriodTabs
              label={title}
              value={days}
              onChange={(value) => {
                setDays(value);
                setPicked(undefined);
              }}
              items={([7, 14, 30] as const).map((key) => ({
                key,
                label: ranges(
                  ("range" + key + "d") as "range7d" | "range14d" | "range30d",
                ),
              }))}
            />
          </div>
        </header>
        {chartSettings}
        {children({
          ...rollingWindows(days, today),
          compare,
          range: days,
          onPickDate: setPicked,
        })}
      </article>
      <HomeChartDialog
        title={title}
        open={!!focus}
        onOpenChange={(show) => !show && setFocus(undefined)}
      >
        {detail}
      </HomeChartDialog>
    </>
  );
}

export function periodPoints(
  { current, previous, compare, range }: Period,
  locale: string,
): PlotPoint[] {
  const date = (d: string, opts: Intl.DateTimeFormatOptions) =>
    dayjs(d).toDate().toLocaleDateString(locale, opts);
  return current.dates.map((d, i) => {
    const end = current.ends[i];
    const label =
      range === "year"
        ? date(d, { month: "short" })
        : range === "month"
          ? d.slice(8) + "–" + end.slice(8)
          : range === 7 || range === "week"
            ? date(d, { weekday: "short" })
            : dayjs(d).format("M/D");
    const span = (start: string, through: string) =>
      start === through ? start : start + " – " + through;
    return {
      label,
      caption: span(
        d,
        d <= current.through && end > current.through ? current.through : end,
      ),
      previousCaption:
        compare && previous.dates[i]
          ? span(
              previous.dates[i],
              previous.ends[i] > previous.through
                ? previous.through
                : previous.ends[i],
            )
          : undefined,
      value: null,
    };
  });
}

type TrendRead = {
  error?: unknown;
  isError: boolean;
  isPaused: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  data: unknown;
  refetch: () => unknown;
};

export function trendReadState(
  current: TrendRead[],
  previous: TrendRead[] = [],
) {
  const failed = (q: TrendRead) => q.isError || q.isPaused;
  const pending = (q: TrendRead) =>
    !failed(q) && (q.isLoading || q.isPlaceholderData);
  const missing = (q: TrendRead) =>
    failed(q) &&
    (chartReadDenied(q.error) || q.data == null || q.isPlaceholderData);
  const reads = [...current, ...previous];
  return {
    loading: current.some(pending),
    error: current.some(missing),
    comparisonPending: previous.some(pending),
    comparisonError: previous.some(missing),
    refreshFailed: reads.some(failed),
    offline:
      reads.some((q) => q.isPaused) &&
      !reads.some((q) => q.isError && !q.isPaused),
    refreshing: reads.some((q) => q.isFetching),
    retry: () => {
      for (const query of reads) {
        if (failed(query) && !query.isPaused && !query.isFetching) void query.refetch();
      }
    },
  };
}

type Series = React.ComponentProps<typeof HomeComparisonPlot>;
export function TrendPlot({
  period,
  loading,
  error,
  retry,
  comparisonPending = false,
  comparisonError = false,
  refreshFailed = false,
  offline = false,
  refreshing = false,
  total,
  previousTotal,
  delta,
  ...plot
}: Omit<Series, "summary"> & {
  period: Period;
  loading: boolean;
  error: boolean;
  retry: () => void;
  comparisonPending?: boolean;
  comparisonError?: boolean;
  refreshFailed?: boolean;
  offline?: boolean;
  refreshing?: boolean;
  total: number | null;
  previousTotal: number | null;
  delta?: { text: string; tone: "positive" | "negative" | "neutral" };
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  const tError = useTranslations("ErrorBoundary");
  const analytics = useTranslations("V2HomePage.deepAnalytics");
  const locale = useLocale();
  const shared = useTranslations("SharedUI");
  const stamp = (d: string) =>
    dayjs(d)
      .toDate()
      .toLocaleDateString(locale, { month: "short", day: "numeric" });
  const empty = total == null && previousTotal == null;
  const busy = !error && (loading || (empty && comparisonPending));
  const message = tError(offline ? "offline" : "loadFailed");
  const retryButton = !offline && (
    <ChartRetryButton retrying={refreshing && !comparisonError} onRetry={retry} />
  );
  if (busy || empty || error) {
    return (
      <HomeComparisonPlaceholder hasLegend={!!plot.stacks}>
        {busy ? (
          <ChartSkeleton
            className="absolute inset-0 w-full"
            variant={plot.bars ? "bar" : "area"}
            barCount={plot.bars ? period.current.dates.length : undefined}
          />
        ) : error || refreshFailed ? (
          <ChartRetry role="alert" onRetry={retry} offline={offline} retrying={refreshing && !comparisonError} />
        ) : (
          analytics("noDataInRange")
        )}
      </HomeComparisonPlaceholder>
    );
  }
  return (
    <SmoothChartFrame
      className="flex min-h-56 grow flex-col"
      isInitialLoading={false}
      isRefetching={refreshing && !comparisonPending}
      skeleton={null}
    >
      <HomeComparisonPlot
        key={[period.current.start, period.range, period.compare].join(":")}
        {...plot}
        initialIndex={
          period.picked
            ? period.current.dates.indexOf(period.picked)
            : undefined
        }
        onSelect={(i) =>
          period.onPickDate?.(i === null ? undefined : period.current.dates[i])
        }
        summary={
          <>
            <div>
              <HomeMetricValue
                value={total}
                format={plot.format}
                primary={plot.primary}
              />
              <div className="text-caption text-muted-foreground">
                {stamp(period.current.start)} – {stamp(period.current.through)}
                {plot.bars ? "" : " · " + t("healthAverage")}
              </div>
            </div>
            {comparisonPending || refreshFailed ? (
              <div className="flex items-center gap-2 text-caption text-muted-foreground">
                <span role="status">
                  {comparisonPending || comparisonError
                    ? t("previousPeriod") + " · "
                    : ""}
                  {comparisonPending ? shared("loadingEllipsis") : message}
                </span>
                {refreshFailed && retryButton}
              </div>
            ) : (
              period.compare &&
              previousTotal != null && (
                <div className="ms-auto text-right text-sm tabular-nums">
                  <div className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                    <i className="size-2 rounded-sm bg-muted-foreground/35" />
                    {t("previousPeriod")}
                  </div>
                  <div className="flex flex-wrap items-baseline justify-end gap-x-2 font-medium">
                    <span>{plot.format(previousTotal)}</span>
                    {delta && (
                      <span className={`text-caption ${comparisonClass(locale, delta.tone === "neutral" ? 0 : delta.tone === "positive" ? 1 : -1)}`}>
                        {delta.text}
                      </span>
                    )}
                  </div>
                </div>
              )
            )}
          </>
        }
      />
    </SmoothChartFrame>
  );
}

export function PeriodNavigation({
  page,
  onChange,
}: {
  page: { start: string; end: string; back: string; next: string | null };
  onChange: (date: string) => void;
}) {
  const t = useTranslations("V2HomePage.overviewChart");
  return (
    <div className="flex items-center justify-between gap-2 text-sm tabular-nums">
      <button
        type="button"
        className="size-9 rounded-control text-xl hover:bg-muted"
        aria-label={t("backPeriod")}
        onClick={() => onChange(page.back)}
      >
        ‹
      </button>
      <span className="text-center">
        {page.start} – {page.end}
      </span>
      <button
        type="button"
        className="size-9 rounded-control text-xl hover:bg-muted disabled:opacity-30"
        aria-label={t("nextPeriod")}
        disabled={!page.next}
        onClick={() => page.next && onChange(page.next)}
      >
        ›
      </button>
    </div>
  );
}
