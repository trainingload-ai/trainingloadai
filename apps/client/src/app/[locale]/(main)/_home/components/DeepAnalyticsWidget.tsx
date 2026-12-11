"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import { useLocale } from "next-intl";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { isCalendarDate } from "@shared/plan-calendar";
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { MinimalTooltipCard } from "@/components/metric-cards/MetricCardShell";
import { PurePmcDualPanelChart } from "@/components/metric-cards/PurePmcDualPanelChart";
import { PureCurveProfileChart } from "@/components/metric-cards/PureCurveProfileChart";
import {
  formatMetricValue,
  getMetricDisplayName,
} from "@/lib/metric-display";
import type { PmcDualPanelPoint } from "./pmc-dual-panel-model";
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

function buildTimeForRange(
  range: AnalyticsRange,
  customRange?: { from: string; to: string } | null,
): Time {
  if (customRange) {
    return {
      mode: "range",
      startDate: dayjs(customRange.from).startOf("day").toISOString(),
      endDate: dayjs(customRange.to).endOf("day").toISOString(),
    };
  }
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

function inferAnalyticsRangeFromDates(
  from: string | undefined,
  to: string | undefined,
  fallback: AnalyticsRange,
): AnalyticsRange {
  if (!from || !to || !isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    return fallback;
  }
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (!Number.isFinite(span)) return fallback;
  if (span <= 45) return "30d";
  if (span <= 120) return "90d";
  return "ytd";
}

function useAnalyticsDateRange(
  defaultRange: AnalyticsRange,
  initialFrom?: string,
  initialTo?: string,
) {
  const validCustom = useMemo(
    () =>
      initialFrom &&
      initialTo &&
      isCalendarDate(initialFrom) &&
      isCalendarDate(initialTo) &&
      initialFrom <= initialTo
        ? { from: initialFrom, to: initialTo }
        : null,
    [initialFrom, initialTo],
  );
  const [range, setRangeState] = useState<AnalyticsRange>(() =>
    inferAnalyticsRangeFromDates(initialFrom, initialTo, defaultRange),
  );
  const [customRange, setCustomRange] = useState<{
    from: string;
    to: string;
  } | null>(validCustom);
  const prevKeyRef = useRef(`${initialFrom ?? ""}|${initialTo ?? ""}`);

  useEffect(() => {
    const nextKey = `${initialFrom ?? ""}|${initialTo ?? ""}`;
    if (prevKeyRef.current !== nextKey) {
      prevKeyRef.current = nextKey;
      setCustomRange(validCustom);
      setRangeState(
        inferAnalyticsRangeFromDates(initialFrom, initialTo, defaultRange),
      );
    }
  }, [defaultRange, initialFrom, initialTo, validCustom]);

  const setRange = (next: AnalyticsRange) => {
    setCustomRange(null);
    setRangeState(next);
  };

  return {
    range,
    setRange,
    customRange,
    customRangeLabel: customRange
      ? `${customRange.from} – ${customRange.to}`
      : undefined,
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

function AnalyticsCardShell({
  title,
  range,
  onRangeChange,
  customRangeLabel,
  highlighted,
  onDismissFocus,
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
  customRangeLabel?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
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
      data-deep-link-focused={highlighted ? "true" : undefined}
      data-deep-link-range={customRangeLabel ?? undefined}
      className={cn(
        "flex flex-col rounded-card bg-card p-3 shadow-card",
        highlighted && "ring-2 ring-ring",
        containerHeightClassName,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
            {title}
          </span>
          {customRangeLabel ? (
            <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
              {customRangeLabel}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <RangePills value={range} onChange={onRangeChange} zh={zh} />
          {onDismissFocus ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              aria-label={zh ? "关闭筛选视图" : "Close focused view"}
              onClick={onDismissFocus}
            >
              <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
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

function PmcCombinedWidget({
  title,
  zh,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("30d", initialFrom, initialTo);
  const { colors } = useChartPalette();

  const { startDate, endDate } = useMemo(() => {
    if (customRange) {
      return {
        startDate: dayjs(customRange.from).startOf("day").toISOString(),
        endDate: dayjs(customRange.to).endOf("day").toISOString(),
      };
    }
    const end = dayjs().endOf("day");
    const start =
      range === "ytd"
        ? end.startOf("year")
        : end.subtract(range === "90d" ? 89 : 29, "day").startOf("day");
    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    };
  }, [customRange, range]);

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

  const purePoints = useMemo(
    () =>
      chartData.map((row) => ({
        key: row.fullDate,
        label: row.date,
        ctl: row.ctl,
        atl: row.atl,
        tsb: row.tsb,
        load: row.tss,
      })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={title}
      range={range}
      onRangeChange={setRange}
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-[360px]"
    >
      <PurePmcDualPanelChart
        points={purePoints}
        density="page"
        heightPx={276}
        labels={{
          ctl: getMetricDisplayName("ctl", localeKey),
          atl: getMetricDisplayName("atl", localeKey),
          tsb: getMetricDisplayName("tsb", localeKey),
          load: zh ? "当日负荷" : "Daily load",
          tsbPanelTitle: zh ? "状态 TSB" : "Form TSB",
          optimalBandLabel: zh ? "-30 ~ -10 最佳训练" : "-30 to -10 optimal",
        }}
      />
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
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const { data, isLoading } = usePowerDurationCurve(timeRanges, sportType);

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
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          valueUnit: "W",
          valueFormat: "number",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.watts,
            displayValue: `${d.watts} W`,
            colorToken: "power",
          })),
        }}
        labels={{
          profile: zh ? "维度" : "Profile",
          level: zh ? "能力" : "Level",
          value: zh ? "功率" : "Power",
          primary: zh ? "峰值功率" : "Peak Power",
        }}
      />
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
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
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
        <PureCurveProfileChart
          density="page"
          body={{
            curveVariant: "profile_bars",
            valueUnit: "W",
            valueFormat: "number",
            segments: profileBars.map((item) => ({
              key: item.key,
              label: item.duration,
              subtitle: item.subtitle,
              value: item.watts,
              displayValue: `${item.watts}W`,
              percentOfMax: item.pct,
              accessoryText:
                item.wkg != null
                  ? `${item.wkg.toFixed(2)} W/kg`
                  : `${Math.round(item.pct)}%`,
              colorToken:
                item.key === "5s"
                  ? "danger"
                  : item.key === "1m"
                    ? "warning"
                    : item.key === "5m"
                      ? "optimal"
                      : "fitness",
            })),
          }}
          labels={{
            profile: zh ? "维度" : "Profile",
            level: hasWeight
              ? zh
                ? "推重比"
                : "W/kg"
              : zh
                ? "能力分布"
                : "Level",
            value: zh ? "功率" : "Power",
            primary: zh ? "功率" : "Power",
          }}
        />
      </SmoothChartFrame>
    </div>
  );
}

function PaceCurveWidget({
  title,
  sportType,
  zh,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const resolvedSport: SportType = sportType === "all" ? "RUN" : sportType;
  const { data, isLoading } = usePaceDistanceCurve(timeRanges, resolvedSport);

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
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          yAxisReversed: true,
          valueUnit: unit,
          valueFormat: "pace_sec",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.paceSec,
            displayValue: `${formatPaceSec(d.paceSec)} ${unit}`,
            colorToken: "speed",
          })),
        }}
        labels={{
          profile: zh ? "距离" : "Distance",
          level: zh ? "配速" : "Pace",
          value: unit,
          primary: zh ? "最佳配速" : "Best Pace",
        }}
      />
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
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const { data, isLoading } = useHeartRateDurationCurve(timeRanges, sportType);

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
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          valueUnit: "bpm",
          valueFormat: "number",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.bpm,
            displayValue: `${d.bpm} bpm`,
            colorToken: "heartRate",
          })),
        }}
        labels={{
          profile: zh ? "时长" : "Duration",
          level: zh ? "心率" : "HR",
          value: "bpm",
          primary: zh ? "峰值心率" : "Peak HR",
        }}
      />
    </AnalyticsCardShell>
  );
}

export function DeepAnalyticsWidget({
  metricKey,
  sportType,
  title,
  initialFrom,
  initialTo,
  sportOverride,
  highlighted,
  onDismissFocus,
}: {
  metricKey: string;
  sportType?: HomeWidgetSportFilter;
  title: string;
  initialFrom?: string;
  initialTo?: string;
  sportOverride?: SportType;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const resolvedSport = (sportOverride ?? sportType ?? "all") as SportType;

  switch (metricKey) {
    case "pmcCombined":
      return (
        <PmcCombinedWidget
          title={title}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    case "powerCurve":
      return (
        <PowerCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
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
        <PaceCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    case "heartRateCurve":
      return (
        <HeartRateCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    default:
      return null;
  }
}
