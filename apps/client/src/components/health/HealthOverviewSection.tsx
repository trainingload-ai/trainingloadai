"use client";

import { comparisonClass } from "@/lib/overview-comparison";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import {
  Activity01Icon,
  BatteryCharging01Icon,
  FootprintsIcon,
  HealthIcon,
  Moon02Icon,
  ShieldPlusIcon,
  WavesIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  useHealthIntraday,
  useHealthOverview,
  type HealthIntradayMetricKey,
} from "@/api/health-data";
import ChartContainer from "@/components/ChartContainer";
import {
  getHealthMetricChartPolicy,
  HEALTH_RANGES,
  type HealthRange,
} from "@/components/metrics/metric-chart-policy";
import { chartReadDenied } from "@/api/chart-read";
import { ChartRetry } from "@/components/charts/ChartRetry";
import { SleepSkeleton } from "./SleepSkeleton";
import { BaselineSkeleton } from "./BaselineSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartCardSkeleton,
  ChartSkeleton,
} from "@/components/charts/ChartSkeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getMetricColor } from "@/lib/chart-data-utils";
import {
  buildHealthCardPeriod,
  buildHealthOverviewCards,
  calculateHealthBaseline,
  formatHealthCardValue,
  formatHealthDate,
  getComparableHealthIntraday,
  getHealthBaselineStatus,
  getHealthHrvReference,
  getRecentHealthDate,
  type HealthCardKey,
  type HealthOverviewCard,
} from "./health-overview-model";
import { getHealthValueColorClass } from "./health-value-colors";

const HealthMetricMiniChart = dynamic(
  () =>
    import("./HealthMetricMiniChart").then(
      (module) => module.HealthMetricMiniChart,
    ),
  {
    ssr: false,
    loading: () => <Skeleton aria-hidden="true" className="h-full w-full" />,
  },
);

export const HEALTH_CARD_ICONS = {
  sleep: Moon02Icon,
  hrv: WavesIcon,
  restingHeartRate: HealthIcon,
  stress: Activity01Icon,
  bodyBattery: BatteryCharging01Icon,
  spo2: ShieldPlusIcon,
  steps: FootprintsIcon,
} satisfies Record<HealthCardKey, HugeIconData>;

export function useHealthOverviewCopy() {
  const t = useTranslations("HealthOverview");
  return {
    title: t("overview.title"),
    description: t("overview.description"),
    sleep: t("chart.sleep"),
    hrv: t("overview.hrv"),
    restingHeartRate: t("overview.restingHeartRate"),
    stress: t("overview.stress"),
    bodyBattery: t("overview.bodyBattery"),
    spo2: t("overview.spo2"),
    steps: t("overview.steps"),
    score: t("overview.score"),
    timeAsleep: t("overview.timeAsleep"),
    timeInBed: t("timeInBed"),
    averageTimeAsleep: t("overview.averageTimeAsleep"),
    average: t("overview.average"),
    sleepScoreShort: t("overview.sleepScoreShort"),
    latest: t("overview.latest"),
    range: t("chart.range"),
    noRecentData: t("overview.noRecentData"),
    noPeriodData: t("overview.noPeriodData"),
    noComparison: t("overview.noComparison"),
    comparison: t("overview.comparison"),
    withinBaseline: t("overview.withinBaseline"),
    aboveBaseline: t("overview.aboveBaseline"),
    belowBaseline: t("overview.belowBaseline"),
    buildingBaseline: t("overview.buildingBaseline"),
    rangeDays: (count: number) => t("overview.rangeDays", { count }),
  };
}

export type HealthOverviewCopy = ReturnType<typeof useHealthOverviewCopy>;

function HealthRangeTabs({
  copy,
  metricKey,
  disabled = false,
  rangeDays,
  setRangeDays,
  size = "compact",
}: {
  copy: HealthOverviewCopy;
  metricKey: HealthCardKey;
  disabled?: boolean;
  rangeDays: HealthRange;
  setRangeDays: (rangeDays: HealthRange) => void;
  size?: "compact" | "dialog";
}) {
  return (
    <Tabs
      value={rangeDays}
      onValueChange={(next) => setRangeDays(next as HealthRange)}
    >
      <TabsList
        className={size === "dialog" ? "h-8" : "h-7"}
        aria-label={`${copy[metricKey]} · ${copy.range}`}
      >
        {HEALTH_RANGES.map((days) => (
          <TabsTrigger
            key={days}
            value={days}
            disabled={disabled}
            className={
              size === "dialog"
                ? "px-2 py-1 text-caption"
                : "h-6 px-2 text-caption"
            }
          >
            {days === "latest" ? copy.latest : copy.rangeDays(Number(days))}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function HealthMetricCard({
  overviewRange,
  card,
  referenceDate = card.latestDate,
  locale,
  copy,
  className,
  height = "h-[112px]",
  appearance = "default",
  span,
}: {
  overviewRange?: HealthRange;
  card: HealthOverviewCard;
  span?: 1 | 2;
  referenceDate?: string;
  locale: string;
  copy: HealthOverviewCopy;
  className?: string;
  height?: string;
  appearance?: "default" | "soft" | "canvas";
}) {
  const t = useTranslations("HealthOverview");
  const isCanvasAppearance = appearance === "canvas";
  const [localRange, setRangeDays] = useState<HealthRange>(
    isCanvasAppearance
      ? card.key === "sleep"
        ? "latest"
        : "7"
      : getHealthMetricChartPolicy(card.key).defaultRangeDays,
  );
  const rangeDays = overviewRange ?? localRange;
  const isLatest = rangeDays === "latest";
  const isLatestSleep = isLatest && card.key === "sleep";
  const compactOnly = span === 1 ? "" : "@[34rem]/sleep:hidden";
  const recentDate = getRecentHealthDate(card.latestDate, referenceDate);
  const icon = HEALTH_CARD_ICONS[card.key];
  const accentColor = getMetricColor(card.key);
  const intradayKey: HealthIntradayMetricKey = isHealthIntradayMetricKey(
    card.key,
  )
    ? card.key
    : "sleep";
  const showIntraday =
    isLatest && recentDate != null && isHealthIntradayMetricKey(card.key);
  const intradayQuery = useHealthIntraday(
    intradayKey,
    showIntraday,
    recentDate,
    card.hrvType,
  );
  const intradayData = chartReadDenied(intradayQuery.error) || intradayQuery.isPlaceholderData
    ? undefined
    : intradayQuery.data;
  const intraday =
    showIntraday && recentDate
      ? getComparableHealthIntraday(card, intradayData, recentDate)
      : undefined;
  const period = useMemo(
    () => buildHealthCardPeriod(card, rangeDays, intraday, referenceDate),
    [card, intraday, rangeDays, referenceDate],
  );
  const comparison = formatComparison(
    card,
    locale,
    period.currentAggregate,
    period.previousAggregate,
  );
  const tError = useTranslations("ErrorBoundary");
  const shared = useTranslations("SharedUI");
  const usesPersonalBaseline =
    !isLatest && (card.key === "hrv" || card.key === "restingHeartRate");
  const hrvReference =
    !isLatest && card.key === "hrv"
      ? getHealthHrvReference(
          card,
          period.currentAggregate,
          period.currentPoints[0]?.date,
        )
      : null;
  const baseline = usesPersonalBaseline
    ? hrvReference
      ? hrvReference.baseline
      : calculateHealthBaseline(period.baselinePoints)
    : null;
  const displayedAggregate = hrvReference?.value ?? period.currentAggregate;
  const value =
    displayedAggregate == null
      ? "—"
      : formatHealthCardValue(card, locale, displayedAggregate);
  const baselineStatus =
    baseline != null && displayedAggregate != null
      ? getHealthBaselineStatus(displayedAggregate, baseline)
      : null;
  const valueColorClass = getHealthValueColorClass(
    card.key,
    hrvReference?.status ?? baselineStatus ?? undefined,
    locale,
  );
  const comparisonColor = comparisonClass(locale,
    period.currentAggregate == null || period.previousAggregate == null ? null :
    card.key === "sleep" ? Math.round(Math.abs(period.currentAggregate - period.previousAggregate) / 60) *
      Math.sign(period.currentAggregate - period.previousAggregate) : period.currentAggregate - period.previousAggregate);
  const noteColor = usesPersonalBaseline ? valueColorClass : isLatestSleep ? "text-muted-foreground" : comparisonColor;
  const showsLatestValueSummary =
    isLatest && (card.key === "hrv" || card.key === "restingHeartRate");
  const periodContext = usesPersonalBaseline
    ? baselineStatus
      ? copy[`${baselineStatus}Baseline`]
      : copy.buildingBaseline
    : comparison
      ? `${copy.comparison} ${comparison}`
      : period.currentAggregate != null
        ? copy.noComparison
        : null;
  const sleepSummary =
    card.key === "sleep" && isLatest
      ? intradayData?.sleepClassification?.days.find(
          (day) => day.date === recentDate,
        )
      : undefined;

  const sleepBreakdown = sleepSummary ? (
    <p className="min-w-0 truncate">
      {t("sleepRole.MAIN")}{" "}
      {formatHealthCardValue(card, locale, sleepSummary.mainAsleepSeconds)}
      {" · "}
      {t("sleepRole.NAP")}{" "}
      {formatHealthCardValue(card, locale, sleepSummary.napAsleepSeconds)}
      {sleepSummary.unknownAsleepSeconds > 0
        ? ` · ${t("sleepRole.UNKNOWN")} ${formatHealthCardValue(card, locale, sleepSummary.unknownAsleepSeconds)}`
        : ""}
      {sleepSummary.conflictCount > 0 ? ` · ${t("sleepRole.conflict")}` : ""}
    </p>
  ) : null;
  const plot = (
    <HealthMetricMiniChart
      card={card}
      locale={locale}
      rangeDays={rangeDays}
      currentPoints={period.currentPoints}
      previousPoints={period.previousPoints}
      baseline={baseline}
      intraday={intraday}
      span={span}
      hideLatestPrimaryValue={!overviewRange}
    />
  );
  const sleepLabel =
    period.sleepValueKind === "timeInBed"
      ? copy.timeInBed
      : isLatest
        ? copy.timeAsleep
        : copy.averageTimeAsleep;
  const latestContext =
    isLatestSleep && recentDate && card.secondaryValue != null
      ? `${copy.sleepScoreShort} ${Math.round(card.secondaryValue)}`
      : periodContext;
  if (overviewRange) {
    const isSleep = card.key === "sleep";
    const intradayFailed = showIntraday && (intradayQuery.isPaused || intradayQuery.isError);
    const periodDate = isLatest
      ? recentDate && formatHealthDate(recentDate, locale, true)
      : [period.currentPoints[0], period.currentPoints.at(-1)]
          .map((point) => point && formatHealthDate(point.date, locale))
          .join(" – ");
    return (
      <div
        className="@container/sleep flex grow flex-col gap-3"
        aria-busy={showIntraday && intradayQuery.isFetching}
      >
        {!showsLatestValueSummary && displayedAggregate != null && (
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 tabular-nums">
            <div>
              <div
                className="flex items-baseline gap-1 text-3xl font-semibold leading-[1.15] tracking-tight pc:in-data-overview-column:text-display"
                data-health-period-value={card.key}
              >
                {isSleep ? (
                  <span>
                    {value.split(/(\p{Number}+)/u).map((part, i) =>
                      i % 2 ? (
                        part
                      ) : (
                        <span
                          key={i}
                          className="mx-1 text-sm font-medium tracking-normal text-muted-foreground pc:in-data-overview-column:text-caption"
                        >
                          {part}
                        </span>
                      ),
                    )}
                  </span>
                ) : (
                  value
                )}
                {!isSleep && (
                  <span className="text-sm font-medium tracking-normal text-muted-foreground pc:in-data-overview-column:text-caption">
                    {card.latestUnit}
                  </span>
                )}
              </div>
              <div className="mt-1 text-caption text-muted-foreground">
                {[periodDate, isSleep ? sleepLabel : !isLatest && copy.average]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            {latestContext && (
              <span
                className={`text-end text-sm pc:in-data-overview-column:text-caption ${noteColor}`}
              >
                {latestContext}
                {baseline && (
                  <span className="block text-caption font-medium text-foreground">
                    {formatHealthCardValue(card, locale, baseline.lower)}–
                    {formatHealthCardValue(card, locale, baseline.upper)}{" "}
                    {card.latestUnit}
                  </span>
                )}
              </span>
            )}
          </div>
        )}
        {sleepBreakdown && displayedAggregate != null && (
          <div className="text-caption text-muted-foreground">
            {sleepBreakdown}
          </div>
        )}
        {intradayFailed ? (
          <ChartRetry
            offline={intradayQuery.isPaused}
            retrying={intradayQuery.isFetching}
            onRetry={() => void intradayQuery.refetch({ cancelRefetch: false })}
            className="grow"
          />
        ) : showsLatestValueSummary && displayedAggregate != null ? (
          <div className="my-auto py-2">
            {showIntraday && intradayQuery.isLoading && (
              <span role="status" className="text-caption">
                {shared("loadingEllipsis")}
              </span>
            )}
            {plot}
          </div>
        ) : isLatestSleep && showIntraday && !intradayFailed &&
            (intradayQuery.isLoading || intradayQuery.isPlaceholderData) ? (
          <div className={`relative flex w-full grow flex-col ${height}`}>
            <SleepSkeleton range={rangeDays} showReadout={displayedAggregate == null} />
          </div>
        ) : showIntraday && intradayQuery.isLoading ? (
          showsLatestValueSummary ? (
            <div className="my-auto"><BaselineSkeleton range="latest" /></div>
          ) : (
            <ChartSkeleton className={height} variant="area" />
          )
        ) : period.currentAggregate == null ? (
          <div className="grid grow place-items-center py-8 text-sm text-muted-foreground">
            {isLatest ? copy.noRecentData : copy.noPeriodData}
          </div>
        ) : (
          <div className={`relative w-full grow ${height}`}>{plot}</div>
        )}
      </div>
    );
  }

  if (isCanvasAppearance) {
    const isIntradayFetching = showIntraday && intradayQuery.isFetching;
    const canvasHeaderNote =
      isLatest && recentDate
        ? card.key === "sleep" && card.secondaryValue != null
          ? `${copy.sleepScoreShort} ${Math.round(card.secondaryValue)} · ${formatHealthDate(recentDate, locale)}`
          : [periodContext, formatHealthDate(recentDate, locale)]
              .filter(Boolean)
              .join(" · ")
        : periodContext;

    return (
      <div
        className={`flex min-h-0 flex-col gap-5 ${className ?? ""}`}
        data-testid={`health-metric-panel-${card.key}`}
        data-appearance="canvas"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <p
              className={`text-3xl font-semibold leading-none tabular-nums ${card.key === "hrv" ? valueColorClass : "text-foreground"}`}
              data-health-period-value={card.key}
            >
              {value}
            </p>
            {card.key !== "sleep" && card.latestUnit && value !== "—" ? (
              <span className="text-sm font-normal text-muted-foreground">
                {card.latestUnit}
              </span>
            ) : null}
            {!showsLatestValueSummary && comparison ? (
              <span className={`text-xs font-medium tabular-nums ${comparisonColor}`}>
                {comparison}
              </span>
            ) : null}
          </div>
          <HealthRangeTabs
            copy={copy}
            metricKey={card.key}
            rangeDays={rangeDays}
            setRangeDays={setRangeDays}
            size="dialog"
          />
        </header>

        <div className="relative overflow-hidden rounded-surface bg-surface px-3 pt-3 pb-2">
          {period.currentAggregate == null ? (
            <div
              className={`flex ${height} items-center justify-center px-4 text-center text-sm text-muted-foreground`}
            >
              {rangeDays === "7" ? copy.noPeriodData : copy.noRecentData}
            </div>
          ) : (
            <div className="flex min-h-0 flex-col gap-2">
              {sleepSummary ||
              (!showsLatestValueSummary && canvasHeaderNote) ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-caption text-muted-foreground">
                  {sleepSummary ? sleepBreakdown : <span />}
                  {canvasHeaderNote ? (
                    <span
                      className={`shrink-0 ${noteColor}`}
                      data-health-period-status={
                        hrvReference?.status ?? baselineStatus ?? undefined
                      }
                    >
                      {canvasHeaderNote}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div
                className={`relative w-full transition-opacity duration-200 ${height} ${isIntradayFetching ? "opacity-60" : "opacity-100"}`}
              >
                {plot}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <ChartContainer
      title={
        isLatestSleep ? (
          <>
            <span>{copy.sleep}</span>
            <span
              className={`ml-2 font-mono font-semibold tabular-nums text-foreground ${compactOnly}`}
            >
              {value}
            </span>
          </>
        ) : (
          copy[card.key]
        )
      }
      titleIcon={<HugeIcon icon={icon} className="h-4 w-4" />}
      accentColor={accentColor}
      className={
        isLatestSleep ? `@container/sleep ${className ?? ""}` : className
      }
      height={height}
      appearance={appearance}
      isLoading={showIntraday && intradayQuery.isLoading}
      tools={
        <div className="flex items-center gap-2">
          {showIntraday && intradayQuery.isError ? (
            <button
              type="button"
              onClick={() => void intradayQuery.refetch()}
              className="rounded-control bg-muted px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {`${tError("loadFailed")} · ${tError("retry")}`}
            </button>
          ) : null}
          <HealthRangeTabs
            copy={copy}
            metricKey={card.key}
            rangeDays={rangeDays}
            setRangeDays={setRangeDays}
          />
        </div>
      }
    >
      {period.currentAggregate == null ? (
        <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
          {rangeDays === "7" ? copy.noPeriodData : copy.noRecentData}
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          {!showsLatestValueSummary ? (
            <div
              className={`${isLatestSleep ? (span === 1 ? "hidden" : "hidden @[34rem]/sleep:flex") : "flex"} min-h-9 shrink-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2`}
            >
              <div className="flex items-baseline gap-2">
                {card.key === "sleep" || !isLatest ? (
                  <span className="shrink-0 text-caption text-muted-foreground">
                    {card.key !== "sleep" ? copy.average : sleepLabel}
                  </span>
                ) : null}
                <span
                  className={`shrink-0 whitespace-nowrap font-mono text-sm font-semibold tabular-nums ${valueColorClass}`}
                  data-health-period-value={card.key}
                >
                  {value}
                </span>
                {card.key !== "sleep" && card.latestUnit ? (
                  <span className="shrink-0 whitespace-nowrap text-caption text-muted-foreground">
                    {card.latestUnit}
                  </span>
                ) : null}
              </div>
              <div className="flex min-w-0 max-w-full items-center gap-1 text-right text-caption text-muted-foreground">
                {isLatest && recentDate ? (
                  <>
                    <span className="truncate">{latestContext}</span>
                    <time className="shrink-0" dateTime={recentDate}>
                      {formatHealthDate(recentDate, locale)}
                    </time>
                  </>
                ) : (
                  <span
                    className={`truncate ${noteColor}`}
                    data-health-period-status={
                      hrvReference?.status ?? baselineStatus ?? undefined
                    }
                  >
                    {periodContext}
                  </span>
                )}
              </div>
            </div>
          ) : null}
          {sleepSummary ? (
            <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-1 text-caption text-muted-foreground">
              {sleepBreakdown}
              <span
                className={`flex shrink-0 items-center gap-1 ${compactOnly}`}
              >
                {comparison ? (
                  <span>
                    {copy.comparison} <span className={comparisonColor}>{comparison}</span>
                  </span>
                ) : null}
                {recentDate ? (
                  <time dateTime={recentDate}>
                    {formatHealthDate(recentDate, locale)}
                  </time>
                ) : null}
              </span>
            </div>
          ) : null}
          <div className="min-h-0 flex-1">
            <HealthMetricMiniChart
              card={card}
              locale={locale}
              rangeDays={rangeDays}
              currentPoints={period.currentPoints}
              previousPoints={period.previousPoints}
              baseline={baseline}
              intraday={intraday}
              span={span}
            />
          </div>
        </div>
      )}
    </ChartContainer>
  );
}

function isHealthIntradayMetricKey(
  key: HealthCardKey,
): key is HealthIntradayMetricKey {
  return ["sleep", "hrv", "restingHeartRate", "stress", "bodyBattery"].includes(
    key,
  );
}

function formatComparison(
  card: HealthOverviewCard,
  locale: string,
  current?: number,
  previous?: number,
) {
  if (current == null || previous == null) return null;
  const delta = current - previous;
  const arrow = Math.abs(delta) < 0.05 ? "→" : delta > 0 ? "↑" : "↓";
  if (card.key === "sleep") {
    const minutes = Math.round(Math.abs(delta) / 60);
    return `${arrow} ${minutes}${locale.startsWith("zh") ? "分" : "m"}`;
  }
  const value = new Intl.NumberFormat(locale, {
    maximumFractionDigits: Math.abs(delta) >= 10 ? 0 : 1,
  }).format(Math.abs(delta));
  return `${arrow} ${value}${card.latestUnit ? ` ${card.latestUnit}` : ""}`;
}

export function HealthMetricCardLoading({
  metricKey,
  copy,
  height = "h-[112px]",
  appearance = "default",
}: {
  metricKey: HealthCardKey;
  copy: HealthOverviewCopy;
  height?: string;
  appearance?: "default" | "soft";
}) {
  const icon = HEALTH_CARD_ICONS[metricKey];
  return (
    <ChartContainer
      title={copy[metricKey]}
      titleIcon={<HugeIcon icon={icon} className="h-4 w-4" />}
      accentColor={getMetricColor(metricKey)}
      height={height}
      appearance={appearance}
      isLoading
      tools={
        <HealthRangeTabs
          copy={copy}
          metricKey={metricKey}
          disabled
          rangeDays={getHealthMetricChartPolicy(metricKey).defaultRangeDays}
          setRangeDays={() => undefined}
        />
      }
    />
  );
}

export function HealthMetricCardEmpty({
  metricKey,
  copy,
  height = "h-[112px]",
  appearance = "default",
}: {
  metricKey: HealthCardKey;
  copy: HealthOverviewCopy;
  height?: string;
  appearance?: "default" | "soft" | "canvas";
}) {
  const [rangeDays, setRangeDays] = useState<HealthRange>(
    appearance === "canvas"
      ? metricKey === "sleep"
        ? "latest"
        : "7"
      : getHealthMetricChartPolicy(metricKey).defaultRangeDays,
  );
  const icon = HEALTH_CARD_ICONS[metricKey];
  if (appearance === "canvas") {
    return (
      <div
        className="flex min-h-0 flex-col gap-5"
        data-testid={`health-metric-panel-${metricKey}`}
        data-appearance="canvas"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-3xl font-semibold leading-none tabular-nums text-foreground">
            —
          </p>
          <HealthRangeTabs
            copy={copy}
            metricKey={metricKey}
            rangeDays={rangeDays}
            setRangeDays={setRangeDays}
            size="dialog"
          />
        </header>
        <div
          className={`flex ${height} items-center justify-center rounded-surface bg-surface px-4 text-center text-sm text-muted-foreground`}
        >
          {rangeDays === "7" ? copy.noPeriodData : copy.noRecentData}
        </div>
      </div>
    );
  }
  return (
    <ChartContainer
      title={copy[metricKey]}
      titleIcon={<HugeIcon icon={icon} className="h-4 w-4" />}
      accentColor={getMetricColor(metricKey)}
      height={height}
      appearance={appearance}
      tools={
        <HealthRangeTabs
          copy={copy}
          metricKey={metricKey}
          rangeDays={rangeDays}
          setRangeDays={setRangeDays}
        />
      }
    >
      <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
        {rangeDays === "7" ? copy.noPeriodData : copy.noRecentData}
      </div>
    </ChartContainer>
  );
}

export function HealthOverviewSection({
  appearance = "default",
}: {
  appearance?: "default" | "soft";
} = {}) {
  const locale = useLocale();
  const copy = useHealthOverviewCopy();
  const query = useHealthOverview(35);
  const cards = useMemo(
    () =>
      buildHealthOverviewCards(query.data?.days ?? []).filter((card) =>
        ["sleep", "hrv", "restingHeartRate"].includes(card.key),
      ),
    [query.data?.days],
  );

  if (query.isPending) {
    return (
      <section className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <ChartCardSkeleton
              key={index}
              variant="area"
              heightClassName="h-[224px]"
            />
          ))}
        </div>
      </section>
    );
  }

  if (cards.length === 0) return null;

  return (
    <section aria-labelledby="health-overview-full">
      <div className={`${sectionHeaderClassName} justify-start`}>
        <h2
          id="health-overview-full"
          className="text-sm font-semibold text-foreground"
        >
          {copy.title}
        </h2>
        <span
          className={
            appearance === "soft"
              ? "hidden text-mobile-caption pc:text-xs text-muted-foreground pc:inline"
              : "text-mobile-caption pc:text-xs text-muted-foreground"
          }
        >
          {copy.description}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {cards.map((card) => (
          <HealthMetricCard
            key={card.key}
            card={card}
            referenceDate={query.data?.endDate}
            locale={locale}
            copy={copy}
            appearance={appearance}
            height="h-[188px] md:h-[204px]"
          />
        ))}
      </div>
    </section>
  );
}
