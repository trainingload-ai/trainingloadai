"use client";

import { useId, useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useStrengthSummary } from "@/api/charts";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";

const DAY_OPTIONS: readonly (7 | 14 | 30)[] = [7, 14, 30];

interface StrengthChartColors {
  warmup: string;
  working: string;
  failure: string;
  totalVolumeKg: string;
  sessions: string;
}

const AXIS_TICK_STYLE = {
  fontSize: 10,
  fill: "currentColor",
  opacity: 0.45,
};

const INNER_Y_TICK_STYLE = {
  ...AXIS_TICK_STYLE,
  dy: -6,
  textAnchor: "start" as const,
};

function formatCompactDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0m";
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatCompactKg(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (val >= 1000) {
    const k = val / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(Math.round(val));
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

function StrengthTooltip({
  active,
  payload,
  resolvedKey,
  zh,
  chartColors,
}: {
  active?: boolean;
  payload?: Array<{ payload?: StrengthChartPoint }>;
  resolvedKey: "sessions" | "totalSets" | "totalVolumeKg";
  zh: boolean;
  chartColors: StrengthChartColors;
}) {
  const pt = payload?.[0]?.payload;
  if (!active || !pt) return null;

  const rows: Array<{ label: string; value: string; color?: string }> = [];
  if (resolvedKey === "totalSets") {
    if (pt.warmupSets > 0) {
      rows.push({
        label: zh ? "热身组" : "Warmup",
        value: `${pt.warmupSets} ${zh ? "组" : "sets"}`,
        color: chartColors.warmup,
      });
    }
    if (pt.workingSets > 0) {
      rows.push({
        label: zh ? "正式组" : "Working",
        value: `${pt.workingSets} ${zh ? "组" : "sets"}`,
        color: chartColors.working,
      });
    }
    if (pt.failureSets > 0) {
      rows.push({
        label: zh ? "力竭组" : "Failure",
        value: `${pt.failureSets} ${zh ? "组" : "sets"}`,
        color: chartColors.failure,
      });
    }
    rows.push({
      label: zh ? "合计" : "Total",
      value: `${pt.totalSets} ${zh ? "组" : "sets"}`,
    });
  } else if (resolvedKey === "sessions") {
    rows.push({
      label: zh ? "训练次数" : "Sessions",
      value: `${pt.sessions} ${zh ? "次" : ""}`.trim(),
      color: chartColors.sessions,
    });
    if (pt.durationSeconds > 0) {
      rows.push({
        label: zh ? "训练时长" : "Duration",
        value: formatCompactDuration(pt.durationSeconds),
      });
    }
    if (pt.totalVolumeKg > 0) {
      rows.push({
        label: zh ? "当日容量" : "Volume",
        value: `${Math.round(pt.totalVolumeKg).toLocaleString()} kg`,
      });
    }
  } else {
    rows.push({
      label: zh ? "当日容量" : "Volume",
      value: `${Math.round(pt.totalVolumeKg).toLocaleString()} kg`,
      color: chartColors.totalVolumeKg,
    });
    if (pt.totalSets > 0) {
      rows.push({
        label: zh ? "组数 / 次数" : "Sets / Reps",
        value: `${pt.totalSets} ${zh ? "组" : "sets"} · ${pt.totalReps}`,
      });
    }
  }

  return (
    <div className="min-w-[138px] rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
      <div className="mb-2 text-caption font-medium text-muted-foreground">
        {pt.date}
      </div>
      <div className="space-y-1">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-2 text-muted-foreground">
              {r.color ? (
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: r.color }}
                />
              ) : null}
              <span>{r.label}</span>
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {r.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function StrengthSummaryWidget({
  metricKey = "totalVolumeKg",
}: {
  metricKey?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const locale = useLocale();
  const zh = locale.startsWith("zh");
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
  const { data: rawData, isLoading } = useStrengthSummary(days, true);
  const data = useRetainedData(rawData, !rawData);
  const isInitialLoading = isLoading && !data;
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
        totalVolumeKg: Math.round(d.totalVolumeKg),
        durationSeconds: d.durationSeconds,
      };
    });
  }, [data?.daily]);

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
            value: Math.round(current.totalVolumeKg).toLocaleString(),
            unit: "kg",
            delta: computeDeltaBadge(
              current.totalVolumeKg,
              previous.totalVolumeKg,
            ),
            rightNote:
              previous.totalVolumeKg > 0
                ? `${zh ? "上期" : "Prev"} ${Math.round(previous.totalVolumeKg).toLocaleString()} kg`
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

  const volGradId = `tlStrVol-${uid}`;
  const sesGradId = `tlStrSes-${uid}`;

  return (
    <div className="flex h-[288px] flex-col rounded-card bg-card p-3 shadow-card">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {meta.title}
        </span>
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
      </div>

      {/* KPI + Set Type Legend */}
      <div
        className={cn(
          "mt-2 flex flex-wrap items-end justify-between gap-2 px-1 transition-opacity duration-200",
          isRefetching ? "opacity-60" : "opacity-100",
        )}
      >
        {isInitialLoading ? (
          <div className="flex animate-pulse items-baseline gap-2">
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

            {resolvedKey === "totalSets" ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-caption">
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
              <span className="pb-1 text-caption tabular-nums text-muted-foreground">
                {meta.rightNote}
              </span>
            ) : null}
          </>
        )}
      </div>

      {/* Chart Area */}
      <div className="mt-2 min-h-0 flex-1">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={!isLoading && !hasAnyValue}
          skeleton={<ChartSkeleton variant="bar" />}
          empty={
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {zh ? "所选时间范围内暂无力量记录" : "No strength sessions in range"}
            </div>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 14, right: 6, left: 2, bottom: 0 }}
              barCategoryGap="32%"
            >
              <defs>
                <linearGradient id={volGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={chartColors.totalVolumeKg}
                    stopOpacity={0.92}
                  />
                  <stop
                    offset="100%"
                    stopColor={chartColors.totalVolumeKg}
                    stopOpacity={0.42}
                  />
                </linearGradient>
                <linearGradient id={sesGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={chartColors.sessions}
                    stopOpacity={0.92}
                  />
                  <stop
                    offset="100%"
                    stopColor={chartColors.sessions}
                    stopOpacity={0.42}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                height={22}
                interval="preserveStartEnd"
                minTickGap={18}
                tick={AXIS_TICK_STYLE}
              />
              <YAxis
                mirror
                width={1}
                axisLine={false}
                tickLine={false}
                tickMargin={4}
                allowDecimals={false}
                tickCount={4}
                tickFormatter={(v: number) =>
                  resolvedKey === "totalVolumeKg"
                    ? formatCompactKg(v)
                    : String(Math.round(v))
                }
                tick={INNER_Y_TICK_STYLE}
              />
              <Tooltip
                cursor={{ fill: "currentColor", fillOpacity: 0.04 }}
                content={({ active, payload }) => (
                  <StrengthTooltip
                    active={active}
                    payload={
                      payload as Array<{ payload?: StrengthChartPoint }>
                    }
                    resolvedKey={resolvedKey}
                    zh={zh}
                    chartColors={chartColors}
                  />
                )}
              />
              {/* Keep stacked Bars as direct BarChart children (Recharts 2.x ignores React 19 Fragments). */}
              {resolvedKey === "totalSets" ? (
                <Bar
                  dataKey="warmupSets"
                  stackId="sets"
                  fill={chartColors.warmup}
                  fillOpacity={0.85}
                  maxBarSize={18}
                  radius={[0, 0, 2, 2]}
                  animationDuration={300}
                  animationEasing="ease-out"
                />
              ) : null}
              {resolvedKey === "totalSets" ? (
                <Bar
                  dataKey="workingSets"
                  stackId="sets"
                  fill={chartColors.working}
                  fillOpacity={0.88}
                  maxBarSize={18}
                  radius={[2, 2, 0, 0]}
                  animationDuration={300}
                  animationEasing="ease-out"
                />
              ) : null}
              {resolvedKey === "totalSets" ? (
                <Bar
                  dataKey="failureSets"
                  stackId="sets"
                  fill={chartColors.failure}
                  fillOpacity={0.92}
                  maxBarSize={18}
                  radius={[3, 3, 0, 0]}
                  animationDuration={300}
                  animationEasing="ease-out"
                />
              ) : null}
              {resolvedKey === "sessions" ? (
                <Bar
                  dataKey="sessions"
                  fill={`url(#${sesGradId})`}
                  maxBarSize={18}
                  radius={[4, 4, 2, 2]}
                  animationDuration={300}
                  animationEasing="ease-out"
                />
              ) : null}
              {resolvedKey === "totalVolumeKg" ? (
                <Bar
                  dataKey="totalVolumeKg"
                  fill={`url(#${volGradId})`}
                  maxBarSize={18}
                  radius={[4, 4, 2, 2]}
                  animationDuration={300}
                  animationEasing="ease-out"
                />
              ) : null}
            </BarChart>
          </ResponsiveContainer>
        </SmoothChartFrame>
      </div>
    </div>
  );
}
