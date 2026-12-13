"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { useStrengthSummary } from "@/api/charts";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { PureTimeSeriesChart } from "@/components/metric-cards/PureTimeSeriesChart";
import { useChartPalette } from "@/hooks/useChartPalette";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const DAY_OPTIONS: readonly (7 | 14 | 30)[] = [7, 14, 30];
const KG_TO_LB = 2.20462;

interface StrengthChartColors {
  warmup: string;
  working: string;
  failure: string;
  totalVolumeKg: string;
  sessions: string;
}

function formatCompactDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0m";
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function computeDeltaBadge(
  current: number,
  previous: number,
): { text: string; tone: "positive" | "negative" | "neutral" } | null {
  const diff = Math.round(current - previous);
  if (diff === 0 && previous === 0) return null;
  if (diff === 0) return { text: "0%", tone: "neutral" };
  if (previous > 0) {
    const pct = Math.round((diff / previous) * 100);
    if (pct === 0) return { text: "0%", tone: "neutral" };
    return {
      text: `${pct > 0 ? "+" : ""}${pct}%`,
      tone: pct > 0 ? "positive" : "negative",
    };
  }
  return {
    text: `+${diff.toLocaleString()}`,
    tone: "positive",
  };
}

interface StrengthChartPoint {
  date: string;
  label: string;
  sessions: number;
  totalSets: number;
  warmupSets: number;
  workingSets: number;
  failureSets: number;
  totalReps: number;
  totalVolumeKg: number;
  durationSeconds: number;
}

export function StrengthSummaryWidget({
  metricKey = "totalVolumeKg",
  appearance = "card",
}: {
  metricKey?: string;
  appearance?: "card" | "canvas";
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tError = useTranslations("ErrorBoundary");
  const { systemUnit } = useStore();
  const volumeFactor = systemUnit === "imperial" ? KG_TO_LB : 1;
  const volumeUnit = systemUnit === "imperial" ? "lb" : "kg";
  const { colors } = useChartPalette();
  const chartColors: StrengthChartColors = useMemo(
    () => ({
      warmup: colors.fitness,
      working: colors.fatigue,
      failure: colors.warning,
      totalVolumeKg: colors.warning,
      sessions: colors.recovery,
    }),
    [colors],
  );
  const [days, setDays] = useState<7 | 14 | 30>(7);
  const {
    data: rawData,
    isLoading,
    isError,
    refetch,
  } = useStrengthSummary(days, true);
  const data = useRetainedData(rawData, isLoading && !rawData);
  const isInitialLoading = isLoading && !data;
  const isInitialError = isError && !data;
  const isRefetching = isLoading && Boolean(data);

  const resolvedKey: "sessions" | "totalSets" | "totalVolumeKg" =
    metricKey === "sessions"
      ? "sessions"
      : metricKey === "totalSets"
        ? "totalSets"
        : "totalVolumeKg";

  const current = data?.current ?? {
    sessions: 0,
    totalSets: 0,
    warmupSets: 0,
    workingSets: 0,
    failureSets: 0,
    totalReps: 0,
    totalVolumeKg: 0,
    durationSeconds: 0,
  };
  const previous = data?.previous ?? {
    sessions: 0,
    totalSets: 0,
    warmupSets: 0,
    workingSets: 0,
    failureSets: 0,
    totalReps: 0,
    totalVolumeKg: 0,
    durationSeconds: 0,
  };

  const chartData = useMemo<StrengthChartPoint[]>(() => {
    return (data?.daily ?? []).map((d) => {
      const hasBreakdown =
        d.warmupSets !== undefined ||
        d.workingSets !== undefined ||
        d.failureSets !== undefined;
      return {
        date: d.date,
        label: dayjs(d.date).format("MM/DD"),
        sessions: d.sessions,
        totalSets: d.totalSets,
        warmupSets: hasBreakdown ? (d.warmupSets ?? 0) : 0,
        workingSets: hasBreakdown ? (d.workingSets ?? 0) : d.totalSets,
        failureSets: hasBreakdown ? (d.failureSets ?? 0) : 0,
        totalReps: d.totalReps,
        totalVolumeKg: Math.round(d.totalVolumeKg * volumeFactor),
        durationSeconds: d.durationSeconds,
      };
    });
  }, [data?.daily, volumeFactor]);

  const hasAnyValue = chartData.some((d) =>
    resolvedKey === "sessions"
      ? d.sessions > 0
      : resolvedKey === "totalSets"
        ? d.totalSets > 0
        : d.totalVolumeKg > 0,
  );

  const meta =
    resolvedKey === "sessions"
      ? {
          title: zh ? "力量训练次数" : "Strength Sessions",
          value: current.sessions.toLocaleString(),
          unit: zh ? "次" : "sessions",
          delta: computeDeltaBadge(current.sessions, previous.sessions),
          rightNote:
            current.durationSeconds > 0
              ? `${zh ? "累计" : "Total"} ${formatCompactDuration(current.durationSeconds)}`
              : previous.sessions > 0
                ? `${zh ? "上期" : "Prev"} ${previous.sessions}`
                : null,
        }
      : resolvedKey === "totalSets"
        ? {
            title: zh ? "力量总组数" : "Strength Sets",
            value: current.totalSets.toLocaleString(),
            unit: zh ? "组" : "sets",
            delta: computeDeltaBadge(current.totalSets, previous.totalSets),
            rightNote: null,
          }
        : {
            title: zh ? "力量总容量" : "Strength Volume",
            value: Math.round(current.totalVolumeKg * volumeFactor).toLocaleString(),
            unit: volumeUnit,
            delta: computeDeltaBadge(
              current.totalVolumeKg,
              previous.totalVolumeKg,
            ),
            rightNote:
              previous.totalVolumeKg > 0
                ? `${zh ? "上期" : "Prev"} ${Math.round(previous.totalVolumeKg * volumeFactor).toLocaleString()} ${volumeUnit}`
                : null,
          };

  const warmupTotal =
    current.warmupSets ??
    chartData.reduce((acc, d) => acc + d.warmupSets, 0);
  const workingTotal =
    current.workingSets ??
    chartData.reduce((acc, d) => acc + d.workingSets, 0);
  const failureTotal =
    current.failureSets ??
    chartData.reduce((acc, d) => acc + d.failureSets, 0);

  const rangeTabs = (
    <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
      {DAY_OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setDays(option)}
          className={cn(
            "rounded-control px-2 py-1 transition-all",
            days === option
              ? "bg-background font-medium text-foreground shadow-xs dark:bg-foreground/15"
              : "text-muted-foreground/80 hover:text-foreground",
          )}
        >
          {zh ? `${option}天` : `${option}d`}
        </button>
      ))}
    </div>
  );

  const legendNode =
    resolvedKey === "totalSets" ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
        <span className="flex items-center gap-1 text-muted-foreground">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: chartColors.warmup }}
          />
          <span>{zh ? "热身" : "Warmup"}</span>
          <strong className="font-semibold tabular-nums text-foreground">
            {warmupTotal}
          </strong>
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: chartColors.working }}
          />
          <span>{zh ? "正式" : "Work"}</span>
          <strong className="font-semibold tabular-nums text-foreground">
            {workingTotal}
          </strong>
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: chartColors.failure }}
          />
          <span>{zh ? "力竭" : "Fail"}</span>
          <strong className="font-semibold tabular-nums text-foreground">
            {failureTotal}
          </strong>
        </span>
      </div>
    ) : meta.rightNote ? (
      <span className="flex items-center gap-2 text-caption tabular-nums text-muted-foreground">
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/25"
        />
        <span>{meta.rightNote}</span>
      </span>
    ) : null;

  const chartBody = {
    chartVariant: (resolvedKey === "totalSets" ? "stacked_bar" : "bar") as
      | "stacked_bar"
      | "bar",
    valueUnit:
      resolvedKey === "totalSets"
        ? zh
          ? "组"
          : "sets"
        : resolvedKey === "sessions"
          ? ""
          : volumeUnit,
    valueFormat: "number" as const,
    zeroBaseline: true,
    series:
      resolvedKey === "totalSets"
        ? [
            {
              key: "warmupSets",
              label: zh ? "热身组" : "Warmup",
              colorToken: "fitness" as const,
              role: "stack" as const,
            },
            {
              key: "workingSets",
              label: zh ? "正式组" : "Working",
              colorToken: "fatigue" as const,
              role: "stack" as const,
            },
            {
              key: "failureSets",
              label: zh ? "力竭组" : "Failure",
              colorToken: "warning" as const,
              role: "stack" as const,
            },
          ]
        : [
            {
              key: resolvedKey,
              label: meta.title,
              colorToken: (resolvedKey === "sessions"
                ? "recovery"
                : "warning") as "recovery" | "warning",
              role: "primary" as const,
            },
          ],
    buckets: chartData.map((d) => ({
      key: d.date,
      label: d.label,
      values:
        resolvedKey === "totalSets"
          ? {
              warmupSets: d.warmupSets,
              workingSets: d.workingSets,
              failureSets: d.failureSets,
            }
          : {
              [resolvedKey]:
                resolvedKey === "sessions" ? d.sessions : d.totalVolumeKg,
            },
    })),
  };

  if (appearance === "canvas") {
    return (
      <div
        className="flex min-h-0 flex-col gap-5"
        data-testid={`strength-summary-panel-${resolvedKey}`}
        data-appearance="canvas"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div
            className={cn(
              "flex flex-wrap items-baseline gap-2 transition-opacity duration-200",
              isRefetching ? "opacity-60" : "opacity-100",
            )}
          >
            {isInitialLoading ? (
              <div className="flex motion-safe:animate-pulse items-baseline gap-2">
                <div className="h-8 w-24 rounded-md bg-foreground/[0.08]" />
                <div className="h-4 w-8 rounded-full bg-foreground/[0.06]" />
              </div>
            ) : (
              <>
                <p
                  className="text-3xl font-semibold leading-none tabular-nums text-foreground"
                  data-testid="strength-dialog-current"
                >
                  {meta.value}
                </p>
                {meta.unit ? (
                  <span className="text-sm font-normal text-muted-foreground">
                    {meta.unit}
                  </span>
                ) : null}
                {meta.delta ? (
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {meta.delta.text}
                  </span>
                ) : null}
              </>
            )}
          </div>
          {rangeTabs}
        </header>

        <div className="relative overflow-hidden rounded-surface bg-surface px-3 pt-3 pb-2">
          {!isInitialLoading && legendNode ? (
            <div
              className={cn(
                "mb-1 flex justify-end transition-opacity duration-200",
                isRefetching ? "opacity-60" : "opacity-100",
              )}
            >
              {legendNode}
            </div>
          ) : null}
          <div className="h-[220px] md:h-[260px]">
            <SmoothChartFrame
              isInitialLoading={isInitialLoading}
              isRefetching={isRefetching}
              isEmpty={isInitialError || (!isLoading && !hasAnyValue)}
              skeleton={<ChartSkeleton variant="bar" />}
              empty={
                isInitialError ? (
                  <div
                    role="alert"
                    className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground"
                  >
                    <span>{tError("loadFailed")}</span>
                    <button
                      type="button"
                      onClick={() => void refetch()}
                      className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                      {tError("retry")}
                    </button>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    {zh
                      ? "所选时间范围内暂无力量记录"
                      : "No strength sessions in range"}
                  </div>
                )
              }
            >
              <PureTimeSeriesChart
                density="page"
                heightPx={220}
                body={chartBody}
              />
            </SmoothChartFrame>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[288px] flex-col rounded-card bg-card p-3 shadow-card">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {meta.title}
        </span>
        {rangeTabs}
      </div>

      {/* KPI + Set Type Legend */}
      <div
        className={cn(
          "mt-2 flex flex-wrap items-end justify-between gap-2 px-1 transition-opacity duration-200",
          isRefetching ? "opacity-60" : "opacity-100",
        )}
      >
        {isInitialLoading ? (
          <div className="flex motion-safe:animate-pulse items-baseline gap-2">
            <div className="h-6 w-20 rounded-md bg-foreground/[0.08]" />
            <div className="h-3 w-8 rounded-full bg-foreground/[0.06]" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="shrink-0 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-foreground md:text-2xl">
                {meta.value}
              </span>
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">
                {meta.unit}
              </span>
              {meta.delta ? (
                <span
                  className={cn(
                    "ml-1 inline-flex shrink-0 items-center whitespace-nowrap rounded-badge px-2 py-1 text-caption font-medium tabular-nums",
                    meta.delta.tone === "positive"
                      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                      : meta.delta.tone === "negative"
                        ? "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                        : "bg-foreground/[0.06] text-muted-foreground",
                  )}
                >
                  {meta.delta.text}
                </span>
              ) : null}
            </div>

            {legendNode ? <div className="pb-1">{legendNode}</div> : null}
          </>
        )}
      </div>

      {/* Chart Area */}
      <div className="mt-2 min-h-0 flex-1">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={isInitialError || (!isLoading && !hasAnyValue)}
          skeleton={<ChartSkeleton variant="bar" />}
          empty={
            isInitialError ? (
              <div
                role="alert"
                className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
              >
                <span>{tError("loadFailed")}</span>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  {tError("retry")}
                </button>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                {zh ? "所选时间范围内暂无力量记录" : "No strength sessions in range"}
              </div>
            )
          }
        >
          <PureTimeSeriesChart
            density="page"
            heightPx={192}
            body={chartBody}
          />
        </SmoothChartFrame>
      </div>
    </div>
  );
}
