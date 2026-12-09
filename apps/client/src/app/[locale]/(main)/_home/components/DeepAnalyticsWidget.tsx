"use client";

import { useId, useMemo, useState } from "react";
import dayjs from "dayjs";
import { useLocale } from "next-intl";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SportType } from "@/lib/store";
import type { Time } from "@/components/DateSelector/types";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import { usePMCData } from "@/api/usePMC";
import {
  usePowerDurationCurve,
  usePowerMmpHistory,
} from "@/api/use-power";
import { usePaceDistanceCurve } from "@/api/use-pace";
import { useHeartRateDurationCurve } from "@/api/use-heart-rate";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useChartPalette } from "@/hooks/useChartPalette";
import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import {
  formatMetricValue,
  getMetricDisplayName,
} from "@/lib/metric-display";
import {
  computePmcLoadBarAxisMax,
  computeTsbPanelDomain,
  resolveTsbBarColor,
  type PmcDualPanelPoint,
} from "./pmc-dual-panel-model";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
  type ChartSkeletonVariant,
} from "@/components/charts/ChartSkeleton";
import { cn } from "@/lib/utils";

type AnalyticsRange = "30d" | "90d" | "ytd";

const RANGE_OPTIONS: ReadonlyArray<{
  id: AnalyticsRange;
  zh: string;
  en: string;
}> = [
  { id: "30d", zh: "30天", en: "30d" },
  { id: "90d", zh: "90天", en: "90d" },
  { id: "ytd", zh: "今年", en: "YTD" },
];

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

const CHART_MARGIN = { top: 14, right: 6, left: 2, bottom: 0 };

const CURSOR_STYLE = {
  stroke: "currentColor",
  strokeOpacity: 0.14,
  strokeWidth: 1,
};

function buildTimeForRange(range: AnalyticsRange): Time {
  const end = dayjs().endOf("day");
  if (range === "ytd") {
    return { mode: "year", year: end.format("YYYY") };
  }
  const days = range === "90d" ? 90 : 30;
  return {
    mode: "range",
    startDate: end.subtract(days - 1, "day").startOf("day").toISOString(),
    endDate: end.toISOString(),
  };
}

function formatPaceSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

function RangePills({
  value,
  onChange,
  zh,
}: {
  value: AnalyticsRange;
  onChange: (next: AnalyticsRange) => void;
  zh: boolean;
}) {
  return (
    <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
      {RANGE_OPTIONS.map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          className={cn(
            "rounded-control px-2 py-1 transition-all",
            value === opt.id
              ? "bg-card font-medium text-foreground shadow-card"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {zh ? opt.zh : opt.en}
        </button>
      ))}
    </div>
  );
}

interface SummaryItem {
  label: string;
  value: string;
  dotColor?: string;
}

interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

function MinimalTooltipCard({
  header,
  rows,
}: {
  header: string;
  rows: TooltipRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <div className="min-w-[132px] rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
      <div className="mb-2 text-caption font-medium text-muted-foreground">
        {header}
      </div>
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-2 text-muted-foreground">
              {row.color ? (
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
              ) : null}
              <span>{row.label}</span>
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AnalyticsCardShell({
  title,
  range,
  onRangeChange,
  zh,
  summaryItems,
  isLoading,
  isEmpty,
  hasLoadedOnce = false,
  skeletonVariant = "area",
  skeletonSummaryCount = 3,
  containerHeightClassName = "h-[288px]",
  children,
}: {
  title: string;
  range: AnalyticsRange;
  onRangeChange: (next: AnalyticsRange) => void;
  zh: boolean;
  summaryItems?: SummaryItem[];
  isLoading?: boolean;
  isEmpty?: boolean;
  hasLoadedOnce?: boolean;
  skeletonVariant?: Extract<ChartSkeletonVariant, "area" | "bar">;
  skeletonSummaryCount?: number;
  containerHeightClassName?: string;
  children: React.ReactNode;
}) {
  const isInitialLoading = Boolean(isLoading) && !hasLoadedOnce;
  const isRefetching = Boolean(isLoading) && hasLoadedOnce;

  return (
    <div
      className={cn(
        "flex flex-col rounded-card bg-card p-3 shadow-card",
        containerHeightClassName,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {title}
        </span>
        <RangePills value={range} onChange={onRangeChange} zh={zh} />
      </div>

      {!isInitialLoading && summaryItems && summaryItems.length > 0 ? (
        <div
          className={cn(
            "mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 transition-opacity duration-200",
            isRefetching ? "opacity-60" : "opacity-100",
          )}
        >
          {summaryItems.map((item) => (
            <div key={item.label} className="flex items-center gap-2">
              {item.dotColor ? (
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.dotColor }}
                />
              ) : null}
              <span className="text-caption text-muted-foreground">
                {item.label}
              </span>
              <span className="text-caption font-semibold tabular-nums text-foreground">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-2 min-h-0 flex-1">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={Boolean(isEmpty)}
          skeleton={
            <ChartSkeleton
              variant={skeletonVariant}
              summaryCount={skeletonSummaryCount}
            />
          }
          empty={
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {zh ? "所选时间范围内暂无数据" : "No data in selected range"}
            </div>
          }
        >
          {children}
        </SmoothChartFrame>
      </div>
    </div>
  );
}

function PmcCombinedWidget({ title, zh }: { title: string; zh: boolean }) {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [hoveredPanel, setHoveredPanel] = useState<"top" | "bottom" | null>(
    null,
  );
  const { colors } = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const syncId = `home-pmc-dual-${uid}`;
  const ctlGradientId = `tlPmcCtlArea-${uid}`;

  const { startDate, endDate } = useMemo(() => {
    const end = dayjs().endOf("day");
    const start =
      range === "ytd"
        ? end.startOf("year")
        : end.subtract(range === "90d" ? 89 : 29, "day").startOf("day");
    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    };
  }, [range]);

  const { data, isLoading } = usePMCData({ startDate, endDate });

  const rawChartData = useMemo<PmcDualPanelPoint[]>(() => {
    return (data ?? []).map((row) => ({
      date: dayjs(row.date).format("MM/DD"),
      fullDate: dayjs(row.date).format("YYYY-MM-DD"),
      ctl: Number(row.fitness?.toFixed(1) ?? 0),
      atl: Number(row.fatigue?.toFixed(1) ?? 0),
      tsb: Number(row.form?.toFixed(1) ?? 0),
      tss: Math.round(row.value ?? 0),
    }));
  }, [data]);
  const chartData = useRetainedData(rawChartData, rawChartData.length === 0);

  const tsbDomain = useMemo(
    () => computeTsbPanelDomain(chartData.map((row) => row.tsb)),
    [chartData],
  );
  const loadAxisMax = useMemo(
    () => computePmcLoadBarAxisMax(chartData.map((row) => row.tss)),
    [chartData],
  );

  const latest = chartData[chartData.length - 1];
  const localeKey = zh ? "zh" : "en";
  const summaryItems: SummaryItem[] | undefined = latest
    ? [
        {
          label: getMetricDisplayName("ctl", localeKey),
          value: formatMetricValue("ctl", latest.ctl),
          dotColor: colors.fitness,
        },
        {
          label: getMetricDisplayName("atl", localeKey),
          value: formatMetricValue("atl", latest.atl),
          dotColor: colors.fatigue,
        },
        {
          label: getMetricDisplayName("tsb", localeKey),
          value: formatMetricValue("tsb", latest.tsb),
          dotColor: colors.form,
        },
        {
          label: zh ? "日负荷" : "Daily TSS",
          value: `${formatMetricValue("tss", latest.tss)} TSS`,
          dotColor: colors.actual,
        },
      ]
    : undefined;

  const renderUnifiedTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: PmcDualPanelPoint }>;
  }) => {
    if (!active || !payload?.length) return null;
    const point = payload[0]?.payload;
    if (!point) return null;
    return (
      <MinimalTooltipCard
        header={point.fullDate}
        rows={[
          {
            label: getMetricDisplayName("ctl", localeKey),
            value: formatMetricValue("ctl", point.ctl),
            color: colors.fitness,
          },
          {
            label: getMetricDisplayName("atl", localeKey),
            value: formatMetricValue("atl", point.atl),
            color: colors.fatigue,
          },
          {
            label: getMetricDisplayName("tsb", localeKey),
            value: formatMetricValue("tsb", point.tsb),
            color: colors.form,
          },
          {
            label: zh ? "当日负荷" : "Daily load",
            value: `${formatMetricValue("tss", point.tss)} TSS`,
            color: colors.actual,
          },
        ]}
      />
    );
  };

  return (
    <AnalyticsCardShell
      title={title}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-[360px]"
    >
      <div
        className="flex h-full flex-col gap-1"
        onMouseLeave={() => setHoveredPanel(null)}
      >
        {/* Top panel: daily TSS bars + CTL/ATL curves */}
        <div
          className="min-h-0 flex-[3]"
          onMouseEnter={() => setHoveredPanel("top")}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              syncId={syncId}
              margin={{ top: 6, right: 4, bottom: 0, left: 4 }}
            >
              <defs>
                <linearGradient id={ctlGradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={colors.fitness}
                    stopOpacity={0.18}
                  />
                  <stop
                    offset="100%"
                    stopColor={colors.fitness}
                    stopOpacity={0.0}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              <XAxis dataKey="date" hide />
              <YAxis
                yAxisId="fitness"
                mirror
                width={1}
                tick={INNER_Y_TICK_STYLE}
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                tickCount={4}
              />
              <YAxis
                yAxisId="load"
                orientation="right"
                hide
                domain={[0, loadAxisMax]}
              />
              <Tooltip
                cursor={CURSOR_STYLE}
                wrapperStyle={
                  hoveredPanel === "bottom"
                    ? { visibility: "hidden", pointerEvents: "none" }
                    : undefined
                }
                content={(props) =>
                  hoveredPanel === "bottom"
                    ? null
                    : renderUnifiedTooltip(props)
                }
              />
              <Bar
                yAxisId="load"
                dataKey="tss"
                fill={colors.actual}
                fillOpacity={0.18}
                radius={[2, 2, 0, 0]}
                maxBarSize={10}
              />
              <Area
                yAxisId="fitness"
                type="monotone"
                dataKey="ctl"
                stroke={colors.fitness}
                strokeWidth={2}
                fill={`url(#${ctlGradientId})`}
                dot={false}
                activeDot={{
                  r: 3.5,
                  fill: colors.fitness,
                  strokeWidth: 2,
                  stroke: "var(--card)",
                }}
              />
              <Line
                yAxisId="fitness"
                type="monotone"
                dataKey="atl"
                stroke={colors.fatigue}
                strokeWidth={1.75}
                dot={false}
                activeDot={{
                  r: 3.5,
                  fill: colors.fatigue,
                  strokeWidth: 2,
                  stroke: "var(--card)",
                }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Bottom panel: independent TSB axis with zero line and optimal zone band */}
        <div
          className="flex min-h-0 flex-[2] flex-col"
          onMouseEnter={() => setHoveredPanel("bottom")}
        >
          <div className="flex items-center justify-between px-1 text-caption leading-none text-muted-foreground">
            <span>{zh ? "状态 TSB" : "Form TSB"}</span>
            <span>{zh ? "-30 ~ -10 最佳训练" : "-30 to -10 optimal"}</span>
          </div>
          <div className="min-h-0 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                syncId={syncId}
                margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="currentColor"
                  strokeOpacity={0.05}
                />
                <XAxis
                  dataKey="date"
                  tick={AXIS_TICK_STYLE}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={6}
                  minTickGap={28}
                />
                <YAxis
                  mirror
                  width={1}
                  domain={tsbDomain}
                  ticks={[-30, -10, 0, 10]}
                  tick={INNER_Y_TICK_STYLE}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={4}
                />
                <ReferenceArea
                  y1={-30}
                  y2={-10}
                  fill={colors.recovery}
                  fillOpacity={0.12}
                  ifOverflow="extendDomain"
                />
                {tsbDomain[0] < -30 ? (
                  <ReferenceArea
                    y1={tsbDomain[0]}
                    y2={-30}
                    fill={colors.danger}
                    fillOpacity={0.08}
                    ifOverflow="extendDomain"
                  />
                ) : null}
                <ReferenceLine
                  y={0}
                  stroke="currentColor"
                  strokeOpacity={0.3}
                  strokeDasharray="3 3"
                />
                <Tooltip
                  cursor={CURSOR_STYLE}
                  wrapperStyle={
                    hoveredPanel !== "bottom"
                      ? { visibility: "hidden", pointerEvents: "none" }
                      : undefined
                  }
                  content={(props) =>
                    hoveredPanel === "bottom"
                      ? renderUnifiedTooltip(props)
                      : null
                  }
                />
                <Bar dataKey="tsb" maxBarSize={8} radius={[2, 2, 2, 2]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.fullDate}
                      fill={resolveTsbBarColor(entry.tsb, colors)}
                      fillOpacity={0.45}
                    />
                  ))}
                </Bar>
                <Line
                  type="monotone"
                  dataKey="tsb"
                  stroke={colors.form}
                  strokeWidth={1.5}
                  dot={false}
                  activeDot={{
                    r: 3,
                    fill: colors.form,
                    strokeWidth: 2,
                    stroke: "var(--card)",
                  }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </AnalyticsCardShell>
  );
}

const POWER_POINTS = [
  { key: "5s", label: "5s" },
  { key: "30s", label: "30s" },
  { key: "1m", label: "1m" },
  { key: "3m", label: "3m" },
  { key: "5m", label: "5m" },
  { key: "20m", label: "20m" },
  { key: "60m", label: "60m" },
] as const;

function PowerCurveWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const uid = useId().replace(/:/g, "");
  const fillGradId = `tlPowerCurveFill-${uid}`;
  const timeRanges = useMemo(() => [buildTimeForRange(range)], [range]);
  const { data, isLoading } = usePowerDurationCurve(timeRanges, sportType);
  const { getMetricColor } = useChartPalette();
  const strokeColor = getMetricColor("power");

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawChartData = useMemo(() => {
    if (!row) return [];
    return POWER_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      return {
        label: p.label,
        watts: Number.isFinite(val) ? Math.round(val) : 0,
      };
    }).filter((d) => d.watts > 0);
  }, [row]);
  const chartData = useRetainedData(rawChartData, rawChartData.length === 0);

  const summaryItems = useMemo(
    () =>
      chartData
        .filter((d) => ["5s", "1m", "5m", "20m", "60m"].includes(d.label))
        .map((d) => ({ label: d.label, value: `${d.watts}` })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (W)`}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={CHART_MARGIN}>
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.05}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
          />
          <YAxis
            mirror
            width={1}
            tick={INNER_Y_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tickCount={4}
          />
          <Tooltip
            cursor={CURSOR_STYLE}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as
                | { label: string; watts: number }
                | undefined;
              if (!pt) return null;
              return (
                <MinimalTooltipCard
                  header={pt.label}
                  rows={[
                    {
                      label: zh ? "峰值功率" : "Peak Power",
                      value: `${pt.watts} W`,
                      color: strokeColor,
                    },
                  ]}
                />
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="watts"
            stroke={strokeColor}
            strokeWidth={2}
            fill={`url(#${fillGradId})`}
            dot={false}
            activeDot={{
              r: 3.5,
              fill: strokeColor,
              strokeWidth: 2,
              stroke: "var(--card)",
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </AnalyticsCardShell>
  );
}

function MaxPowerHistoryWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const uid = useId().replace(/:/g, "");
  const barGradId = `tlMaxPowerBar-${uid}`;
  const time = useMemo(() => buildTimeForRange(range), [range]);
  const { data, isLoading } = usePowerMmpHistory(time, sportType, "week", "5m");
  const { getMetricColor } = useChartPalette();
  const barColor = getMetricColor("power");

  const rawChartData = useMemo(() => {
    const list =
      (data as unknown as
        | Array<{
            bucketStart?: string;
            date?: string;
            value?: number;
            maxPower?: number;
          }>
        | undefined) ?? [];
    return list
      .map((item) => ({
        label: dayjs(item.bucketStart ?? item.date).format("MM/DD"),
        watts: Math.round(Number(item.value ?? item.maxPower ?? 0)),
      }))
      .filter((d) => d.watts > 0);
  }, [data]);
  const chartData = useRetainedData(rawChartData, rawChartData.length === 0);

  const peak = chartData.reduce((m, d) => Math.max(m, d.watts), 0);

  return (
    <AnalyticsCardShell
      title={`${title} (W)`}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={
        peak > 0
          ? [
              {
                label: zh ? "5分钟最高" : "Best 5m",
                value: `${peak}`,
                dotColor: barColor,
              },
            ]
          : undefined
      }
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      skeletonVariant="bar"
      skeletonSummaryCount={1}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={CHART_MARGIN}>
          <defs>
            <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={barColor} stopOpacity={0.9} />
              <stop offset="100%" stopColor={barColor} stopOpacity={0.35} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.05}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
          />
          <YAxis
            mirror
            width={1}
            tick={INNER_Y_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tickCount={4}
          />
          <Tooltip
            cursor={{ fill: "currentColor", opacity: 0.04 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as
                | { label: string; watts: number }
                | undefined;
              if (!pt) return null;
              return (
                <MinimalTooltipCard
                  header={pt.label}
                  rows={[
                    {
                      label: zh ? "周峰值 5m" : "Weekly 5m",
                      value: `${pt.watts} W`,
                      color: barColor,
                    },
                  ]}
                />
              );
            }}
          />
          <Bar
            dataKey="watts"
            fill={`url(#${barGradId})`}
            maxBarSize={16}
            radius={[4, 4, 2, 2]}
          />
        </BarChart>
      </ResponsiveContainer>
    </AnalyticsCardShell>
  );
}

function PowerProfileWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const timeRanges = useMemo(() => [buildTimeForRange(range)], [range]);
  const { data, isLoading } = usePowerDurationCurve(timeRanges, sportType);
  const { data: profile } = useUserProfile();
  const { progressColors } = useChartPalette();
  const hasWeight =
    typeof profile?.weight === "number" &&
    Number.isFinite(profile.weight) &&
    profile.weight > 0;
  const weight = hasWeight ? profile.weight! : null;

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawProfileBars = useMemo(() => {
    if (!row) return [];
    const specs = [
      {
        key: "5s",
        duration: "5s",
        subtitle: zh ? "神经肌肉" : "Neuromuscular",
        maxWkg: 22,
        maxWatts: 1500,
        color: progressColors.danger.fill,
      },
      {
        key: "1m",
        duration: "1m",
        subtitle: zh ? "无氧能力" : "Anaerobic",
        maxWkg: 11,
        maxWatts: 750,
        color: progressColors.warning.fill,
      },
      {
        key: "5m",
        duration: "5m",
        subtitle: zh ? "最大摄氧" : "VO2Max",
        maxWkg: 7.5,
        maxWatts: 500,
        color: progressColors.optimal.fill,
      },
      {
        key: "20m",
        duration: "20m",
        subtitle: zh ? "阈值能力" : "Threshold",
        maxWkg: 6.2,
        maxWatts: 420,
        color: progressColors.fitness.fill,
      },
    ];
    return specs
      .map((s) => {
        const watts = Number(row[s.key] ?? 0);
        const wkg = weight && watts > 0 ? watts / weight : null;
        const pct = Math.min(
          100,
          Math.max(
            0,
            wkg != null
              ? (wkg / s.maxWkg) * 100
              : (watts / s.maxWatts) * 100,
          ),
        );
        return {
          ...s,
          watts: Math.round(watts),
          wkg: wkg != null ? Number(wkg.toFixed(2)) : null,
          pct,
        };
      })
      .filter((s) => s.watts > 0);
  }, [
    progressColors.danger.fill,
    progressColors.fitness.fill,
    progressColors.optimal.fill,
    progressColors.warning.fill,
    row,
    weight,
    zh,
  ]);
  const profileBars = useRetainedData(
    rawProfileBars,
    rawProfileBars.length === 0,
  );
  const isInitialLoading = isLoading && profileBars.length === 0;
  const isRefetching = isLoading && profileBars.length > 0;

  return (
    <div className="flex h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card">
      <div className="flex shrink-0 items-center justify-between gap-2 p-2">
        <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {title}
        </span>
        <RangePills value={range} onChange={setRange} zh={zh} />
      </div>

      <SmoothChartFrame
        isInitialLoading={isInitialLoading}
        isRefetching={isRefetching}
        isEmpty={!isLoading && rawProfileBars.length === 0}
        className="flex-1"
        skeleton={<ChartSkeleton variant="zones" rowCount={4} />}
        empty={
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            {zh ? "所选时间范围内暂无数据" : "No data in selected range"}
          </div>
        }
      >
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
          <div className="grid shrink-0 grid-cols-[minmax(88px,112px)_minmax(0,1fr)_60px] items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground">
            <div>{zh ? "维度" : "Profile"}</div>
            <div>{hasWeight ? (zh ? "推重比" : "W/kg") : (zh ? "能力分布" : "Level")}</div>
            <div className="text-right">{zh ? "功率" : "Power"}</div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            {profileBars.map((item) => {
              const safePercent = Math.min(100, Math.max(0, item.pct));
              const barText =
                item.wkg != null
                  ? `${item.wkg.toFixed(2)} W/kg`
                  : `${Math.round(safePercent)}%`;
              return (
                <div
                  key={item.key}
                  className="relative grid min-h-0 flex-1 grid-cols-[minmax(88px,112px)_minmax(0,1fr)_60px] items-center bg-card px-2 py-1 text-caption"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 opacity-[0.04] dark:opacity-[0.08]"
                    style={{ backgroundColor: item.color }}
                  />
                  <div className="relative z-[1] flex min-w-0 items-center gap-2 pr-2">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium leading-tight text-foreground">
                        {item.duration}
                      </div>
                      <div className="truncate text-caption leading-tight text-muted-foreground">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="relative z-[1] pr-2">
                    <ZoneProgressBar
                      percent={safePercent}
                      color={item.color}
                      ariaLabel={`${item.duration} ${barText}`}
                      valueLabel={barText}
                    />
                  </div>
                  <div className="relative z-[1] text-right text-caption font-medium tabular-nums text-foreground">
                    {`${item.watts}W`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </SmoothChartFrame>
    </div>
  );
}

function PaceCurveWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const uid = useId().replace(/:/g, "");
  const fillGradId = `tlPaceCurveFill-${uid}`;
  const timeRanges = useMemo(() => [buildTimeForRange(range)], [range]);
  const resolvedSport: SportType = sportType === "all" ? "RUN" : sportType;
  const { data, isLoading } = usePaceDistanceCurve(timeRanges, resolvedSport);
  const { getMetricColor } = useChartPalette();
  const strokeColor = getMetricColor("speed");

  const row = data?.[0] as Record<string, unknown> | undefined;
  const keys =
    resolvedSport === "SWIM"
      ? [
          { key: "50m", label: "50m" },
          { key: "100m", label: "100m" },
          { key: "200m", label: "200m" },
          { key: "400m_swim", label: "400m" },
          { key: "800m_swim", label: "800m" },
          { key: "1500m_swim", label: "1500m" },
        ]
      : [
          { key: "400m", label: "400m" },
          { key: "800m", label: "800m" },
          { key: "1500m", label: "1.5k" },
          { key: "3k", label: "3k" },
          { key: "5k", label: "5k" },
          { key: "10k", label: "10k" },
          { key: "20k", label: "20k" },
        ];

  const rawChartData = useMemo(() => {
    if (!row) return [];
    return keys
      .map((k) => {
        const val = Number(row[k.key] ?? 0);
        return {
          label: k.label,
          paceSec: Number.isFinite(val) ? Math.round(val) : 0,
        };
      })
      .filter((d) => d.paceSec > 0);
  }, [keys, row]);
  const chartData = useRetainedData(rawChartData, rawChartData.length === 0);

  const unit = resolvedSport === "SWIM" ? "/100m" : "/km";
  const summaryItems = useMemo(
    () =>
      chartData.slice(0, 5).map((d) => ({
        label: d.label,
        value: formatPaceSec(d.paceSec),
      })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (${unit})`}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={CHART_MARGIN}>
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.05}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
          />
          <YAxis
            mirror
            width={1}
            reversed
            domain={["dataMin - 15", "dataMax + 15"]}
            tickFormatter={(v) => formatPaceSec(Number(v))}
            tick={INNER_Y_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tickCount={4}
          />
          <Tooltip
            cursor={CURSOR_STYLE}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as
                | { label: string; paceSec: number }
                | undefined;
              if (!pt) return null;
              return (
                <MinimalTooltipCard
                  header={pt.label}
                  rows={[
                    {
                      label: zh ? "最佳配速" : "Best Pace",
                      value: `${formatPaceSec(pt.paceSec)} ${unit}`,
                      color: strokeColor,
                    },
                  ]}
                />
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="paceSec"
            stroke={strokeColor}
            strokeWidth={2}
            fill={`url(#${fillGradId})`}
            dot={false}
            activeDot={{
              r: 3.5,
              fill: strokeColor,
              strokeWidth: 2,
              stroke: "var(--card)",
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </AnalyticsCardShell>
  );
}

const HR_POINTS = [
  { key: "5s", label: "5s" },
  { key: "30s", label: "30s" },
  { key: "1m", label: "1m" },
  { key: "5m", label: "5m" },
  { key: "20m", label: "20m" },
  { key: "60m", label: "60m" },
] as const;

function HeartRateCurveWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const uid = useId().replace(/:/g, "");
  const fillGradId = `tlHrCurveFill-${uid}`;
  const timeRanges = useMemo(() => [buildTimeForRange(range)], [range]);
  const { data, isLoading } = useHeartRateDurationCurve(timeRanges, sportType);
  const { getMetricColor } = useChartPalette();
  const strokeColor = getMetricColor("heartRate");

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawChartData = useMemo(() => {
    if (!row) return [];
    return HR_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      return {
        label: p.label,
        bpm: Number.isFinite(val) ? Math.round(val) : 0,
      };
    }).filter((d) => d.bpm > 0);
  }, [row]);
  const chartData = useRetainedData(rawChartData, rawChartData.length === 0);

  const summaryItems = useMemo(
    () =>
      chartData
        .filter((d) => ["1m", "5m", "20m", "60m"].includes(d.label))
        .map((d) => ({ label: d.label, value: `${d.bpm}` })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (bpm)`}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={CHART_MARGIN}>
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.05}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
          />
          <YAxis
            mirror
            width={1}
            domain={["dataMin - 10", "dataMax + 5"]}
            tick={INNER_Y_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tickCount={4}
          />
          <Tooltip
            cursor={CURSOR_STYLE}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as
                | { label: string; bpm: number }
                | undefined;
              if (!pt) return null;
              return (
                <MinimalTooltipCard
                  header={pt.label}
                  rows={[
                    {
                      label: zh ? "峰值心率" : "Peak HR",
                      value: `${pt.bpm} bpm`,
                      color: strokeColor,
                    },
                  ]}
                />
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="bpm"
            stroke={strokeColor}
            strokeWidth={2}
            fill={`url(#${fillGradId})`}
            dot={false}
            activeDot={{
              r: 3.5,
              fill: strokeColor,
              strokeWidth: 2,
              stroke: "var(--card)",
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </AnalyticsCardShell>
  );
}

export function DeepAnalyticsWidget({
  metricKey,
  sportType,
  title,
}: {
  metricKey: string;
  sportType?: HomeWidgetSportFilter;
  title: string;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const resolvedSport = (sportType ?? "all") as SportType;

  switch (metricKey) {
    case "pmcCombined":
      return <PmcCombinedWidget title={title} zh={zh} />;
    case "powerCurve":
      return (
        <PowerCurveWidget title={title} sportType={resolvedSport} zh={zh} />
      );
    case "maxPower":
      return (
        <MaxPowerHistoryWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
        />
      );
    case "powerProfile":
      return (
        <PowerProfileWidget title={title} sportType={resolvedSport} zh={zh} />
      );
    case "paceCurve":
      return (
        <PaceCurveWidget title={title} sportType={resolvedSport} zh={zh} />
      );
    case "heartRateCurve":
      return (
        <HeartRateCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
        />
      );
    default:
      return null;
  }
}
