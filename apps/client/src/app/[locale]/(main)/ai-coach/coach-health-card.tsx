"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";


import { useContext, useId, useState } from "react";
import { Activity } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  isCoachHealthVisualization,
  type CoachHealthVisualization,
} from "@shared/ai-coach-schema";
import {
  formatHealthHrvLabel,
  formatHealthProviderLabel,
  getComparableHealthIntraday,
} from "@shared/health-overview";
import { useHealthIntraday } from "@/api/health-data";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Button } from "@/components/ui/button";
import { HealthMetricMiniChart } from "@/components/health/HealthMetricMiniChart";
import { CoachCard } from "./cards/CoachCard";
import { cn } from "@/lib/utils";
import {
  CoachChartPreviewContext,
  CoachLocalPreviewContext,
  type CoachChartView,
} from "./coach-preview-panel";
import { CoachPreviewCard } from "./cards/coach-preview-card";

function HealthChart({
  result,
}: {
  result: CoachHealthVisualization & {
    chart: NonNullable<CoachHealthVisualization["chart"]>;
  };
}) {
  const locale = useLocale();
  const format = useFormatter();
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const chart = result.chart;
  const pointsByDate = new Map(
    chart.points.map((point) => [point.date, point]),
  );
  const previousDate = (date: string) =>
    new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
  const [day, setDay] = useState<string | null>(
    result.scope.from === result.scope.to
      ? result.scope.to
      : result.knownDays === 1
        ? result.date
        : null,
  );
  const intradayKey =
    chart.key === "sleep" ||
    chart.key === "hrv" ||
    chart.key === "restingHeartRate"
      ? chart.key
      : null;
  const detailAvailable = Boolean(
    intradayKey &&
    result.scope.metric !== "sleepHeartRate" &&
    (chart.key !== "sleep" || chart.sleepValueKind !== "timeInBed"),
  );
  const intraday = useHealthIntraday(
    intradayKey ?? "sleep",
    Boolean(day && detailAvailable),
    day ?? chart.latestDate,
    chart.hrvType,
  );
  const detailFailed = Boolean(day && detailAvailable && intraday.isError);
  const comparison = day
    ? getComparableHealthIntraday(chart, intraday.data, day)
    : undefined;
  const samples =
    comparison?.current.filter(
      (point) => point.provider === chart.provider && !point.summaryOnly,
    ) ?? [];
  const timeline =
    comparison && samples.length > 0
      ? { ...comparison, current: samples, previous: [] }
      : undefined;
  return (
    <div className="space-y-2">
      {day && result.scope.from !== result.scope.to ? (
        <Button size="sm" variant="ghost" onClick={() => setDay(null)}>
          {t("allDays")} · {result.scope.from} – {result.scope.to}
        </Button>
      ) : null}
      {detailFailed ? (
        <LoadErrorState
          compact
          retrying={intraday.isFetching}
          onRetry={() => void intraday.refetch({ cancelRefetch: false })}
        />
      ) : (
        <div className="@container/sleep h-52 min-w-0">
          <HealthMetricMiniChart
            card={chart}
            locale={locale}
            rangeDays={day ? "latest" : "7"}
            currentPoints={
              day
                ? chart.points.filter((point) => point.date === day)
                : chart.points
            }
            previousPoints={
              day
                ? chart.points.filter(
                    (point) => point.date === previousDate(day),
                  )
                : (result.comparison?.points ?? [])
            }
            baseline={result.baseline}
            intraday={timeline}
            sleepByDay
          />
        </div>
      )}
      {day && detailAvailable && intraday.isFetching && !detailFailed ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("loadingDetails")}
        </p>
      ) : day && detailAvailable && !detailFailed && !timeline ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("dailySummaryOnly")}
        </p>
      ) : null}
      <section
        className="@container/health-records  border-t border-border/60 pt-4 pc:pt-3"
        aria-label={t("dailyRecords")}
      >
        <div className={`${sectionHeaderInsetClassName} flex-wrap flex-wrap`}>
          <h3 className="text-sm font-semibold">{t("dailyRecords")}</h3>
          <span className="text-xs text-muted-foreground">
            {t("changePreviousDay")}
          </span>
        </div>
        <ul className="divide-y divide-border/60">
          {[...chart.points]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((point) => {
              const previous = pointsByDate.get(
                previousDate(point.date),
              )?.value;
              const delta =
                point.value != null && previous != null
                  ? point.value - previous
                  : null;
              const unit = chart.key === "sleep" ? "min" : chart.latestUnit;
              const number = (value: number, signed = false) =>
                format.number(chart.key === "sleep" ? value / 60 : value, {
                  maximumFractionDigits: 1,
                  ...(signed ? { signDisplay: "exceptZero" as const } : {}),
                });
              const content = (
                <>
                  <time dateTime={point.date} className="min-w-0 text-sm">
                    {format.dateTime(new Date(`${point.date}T00:00:00Z`), {
                      month: "short",
                      day: "numeric",
                      timeZone: "UTC",
                    })}
                    <span className="ms-2 hidden text-xs text-muted-foreground @[24rem]/health-records:inline">
                      {format.dateTime(new Date(`${point.date}T00:00:00Z`), {
                        weekday: "short",
                        timeZone: "UTC",
                      })}
                    </span>
                  </time>
                  <span className="text-end text-sm font-medium tabular-nums">
                    {point.value == null ? (
                      "—"
                    ) : (
                      <>
                        {number(point.value)}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          {unit}
                        </span>
                      </>
                    )}
                  </span>
                  <span
                    className="text-end text-xs tabular-nums text-muted-foreground"
                    aria-label={`${t("changePreviousDay")}: ${delta == null ? "—" : `${number(delta, true)} ${unit}`}`}
                  >
                    {delta == null ? "—" : `${number(delta, true)} ${unit}`}
                  </span>
                </>
              );
              const rowClass =
                "grid w-full grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-3 rounded-control px-2 py-3 text-start";
              return (
                <li key={point.date}>
                  {point.value != null && detailAvailable ? (
                    <button
                      type="button"
                      aria-pressed={day === point.date}
                      onClick={() => setDay(point.date)}
                      className={cn(
                        rowClass,
                        "transition-colors hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        day === point.date && "bg-background/80",
                      )}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className={rowClass}>{content}</div>
                  )}
                </li>
              );
            })}
        </ul>
      </section>
    </div>
  );
}

export function CoachHealthCard({
  payload,
  chartRef,
  summary = false,
}: {
  payload: unknown;
  chartRef?: Pick<CoachChartView, "messageId" | "deliveryId">;
  summary?: boolean;
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const format = useFormatter();
  const openChart = useContext(CoachChartPreviewContext);
  const openLocal = useContext(CoachLocalPreviewContext);
  const id = useId();
  if (!isCoachHealthVisualization(payload)) return null;
  const { scope, date, value, recent, chart } = payload;
  const title =
    scope.metric === "hrv"
      ? "HRV"
      : t(
          `health.${scope.metric === "sleep" && scope.sleepValueKind === "timeInBed" ? "timeInBed" : scope.metric}`,
        );
  const source = scope.hrvType
    ? formatHealthHrvLabel({
        hrvType: scope.hrvType,
        provider: scope.provider ?? null,
      })
    : formatHealthProviderLabel(scope.provider);
  const unit =
    scope.metric === "hrv" ? "ms" : scope.metric === "sleep" ? "min" : "bpm";
  const formatValue = (input: number) =>
    `${format.number(scope.metric === "sleep" ? input / 60 : input, { maximumFractionDigits: 1 })} ${unit}`;
  const open = (selectedDate?: string) => {
    if (chartRef && openChart)
      openChart(
        {
          ...chartRef,
          date: selectedDate ?? date ?? undefined,
          fingerprint: payload.fingerprint,
          source: "HEALTH",
        },
        title,
      );
  };
  const days = (Date.parse(scope.to) - Date.parse(scope.from)) / 86_400_000 + 1;
  const range = days === 1 ? scope.from : `${scope.from} – ${scope.to}`;
  const subtitle = [range, source].filter(Boolean).join(" · ");
  const compact = summary && Boolean(openLocal);
  const hasAction =
    value !== null && Boolean(chart ? openLocal : chartRef && openChart);
  const recentAction =
    recent && !chart && chartRef && openChart ? (
      <Button
        variant="ghost"
        size="sm"
        className="h-auto min-h-8 whitespace-normal text-start"
        onClick={() => open(recent.date)}
      >
        {t("recentHealth", { date: recent.date })} · {formatValue(recent.value)}
      </Button>
    ) : null;
  const content = (
    <div className="space-y-2">
      {value !== null ? (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-semibold tabular-nums">
            {formatValue(value)}
          </span>
          <span className="text-xs text-muted-foreground">
            {scope.mode === "AVERAGE" || scope.mode === "TREND"
              ? t("observedDays", { known: payload.knownDays, total: days })
              : date}
          </span>
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t("exploration.notes.NO_DATA")}
        </p>
      )}
      {payload.baseline ? (
        <p className="text-xs text-muted-foreground">
          {t("baselineRange", {
            low: formatValue(payload.baseline.lower),
            high: formatValue(payload.baseline.upper),
          })}
        </p>
      ) : payload.baseline === null ? (
        <p className="text-xs text-muted-foreground">
          {t("baselineUnavailable")}
        </p>
      ) : null}
      {payload.comparison && scope.compareFrom && scope.compareTo ? (
        <div className="text-xs text-muted-foreground">
          <span>
            {scope.compareFrom} – {scope.compareTo} ·{" "}
          </span>
          {payload.comparison.value == null ? (
            t("exploration.notes.NO_DATA")
          ) : (
            <span>
              {formatValue(payload.comparison.value)} ·{" "}
              {t("observedDays", {
                known: payload.comparison.knownDays,
                total:
                  (Date.parse(scope.compareTo) -
                    Date.parse(scope.compareFrom)) /
                    86_400_000 +
                  1,
              })}
            </span>
          )}
        </div>
      ) : null}
      {chart && !compact ? (
        <HealthChart result={{ ...payload, chart }} />
      ) : null}
      {!compact && value !== null && !chart && chartRef && openChart ? (
        <Button variant="secondary" size="sm" onClick={() => open()}>
          {t("openChart")}
        </Button>
      ) : null}
      {!compact ? recentAction : null}
    </div>
  );
  const compactTrailing =
    value !== null ? (
      <>
        <span className="text-xs font-semibold tabular-nums text-foreground">
          {formatValue(value)}
        </span>
        <span className="text-[10px] tabular-nums text-muted-foreground">
          {scope.mode === "AVERAGE" || scope.mode === "TREND"
            ? `${payload.knownDays}/${days}`
            : date}
        </span>
      </>
    ) : (
      <span className="text-[11px] text-muted-foreground">
        {t("exploration.notes.NO_DATA")}
      </span>
    );

  return compact ? (
    <CoachPreviewCard
      icon={Activity}
      title={title}
      subtitle={range}
      trailingValue={compactTrailing}
      actionLabel={t("openChart")}
      onOpen={
        hasAction
          ? () => {
              if (chart)
                openLocal?.(id, title, <CoachHealthCard payload={payload} />, {
                  kind: "health",
                  date: date ?? undefined,
                });
              else open();
            }
          : undefined
      }
      actions={recentAction}
    />
  ) : (
    <CoachCard
      tone="neutral"
      dense
      icon={<Activity className="size-4" />}
      title={title}
      subtitle={subtitle}
    >
      {content}
    </CoachCard>
  );
}
