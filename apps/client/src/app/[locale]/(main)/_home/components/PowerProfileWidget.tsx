"use client";

import { ChartRetry, ChartRetryButton } from "@/components/charts/ChartRetry";
import { chartReadDenied } from "@/api/chart-read";
import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useTranslations } from "next-intl";
import { HomeComparisonPlot, HomeComparisonPlaceholder } from "./HomeComparisonPlot";
import { PeriodTabs } from "./HomePeriodTrend";
import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import { resolvePrimaryZoneKey } from "@/components/metric-cards/PureZoneDistributionList";
import { ChartTitle, CurveGrid, HomeChartDialog } from "./HomeChartControls";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import type { SportType } from "@/lib/store";
import type { Time } from "@/components/DateSelector/types";
import { usePowerDurationCurve } from "@/api/use-power";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useChartPalette } from "@/hooks/useChartPalette";
import {
  ChartSkeleton,
  SmoothChartFrame,
} from "@/components/charts/ChartSkeleton";
import {
  PowerProfileBadgePopover,
  PurePowerProfileBandChart,
  PurePowerProfileTable,
  usePowerProfileCopy,
} from "@/components/metric-cards/PurePowerProfileChart";
import { cn } from "@/lib/utils";
import {
  POWER_PROFILE_TIER_KEYS,
  analyzePowerProfile,
  resolvePowerProfileWatts,
  type PowerProfileDurationKey,
} from "./power-profile-model";

export type PowerProfileRange = "30d" | "90d" | "ytd" | "all";
export type PowerProfileViewMode = "summary" | "chart" | "table";

function ProfileDetailSkeleton({ view }: { view: PowerProfileViewMode }) {
  if (view === "summary") {
    return <ChartSkeleton className="min-h-56" variant="bar" barCount={4} />;
  }
  if (view === "table") {
    return (
      <div aria-busy="true" aria-hidden="true" className="divide-y divide-border motion-safe:animate-pulse">
        {["header", ...POWER_PROFILE_TIER_KEYS].map(key => (
          <div key={key} className="grid grid-cols-5 justify-items-center gap-3 py-2.5">
            {[0, 1, 2, 3, 4].map(i => <span key={i} className="h-2.5 w-2/3 max-w-16 rounded bg-muted" />)}
          </div>
        ))}
      </div>
    );
  }
  const levels = ["61%", "39%", "49%", "28%"];
  return (
    <div aria-busy="true" aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="relative overflow-hidden rounded-control">
        {POWER_PROFILE_TIER_KEYS.map(key => <div key={key} className="h-5 odd:bg-muted even:bg-muted/40" />)}
        <svg className="absolute inset-0 size-full text-foreground/25">
          {levels.map((y, i) => (
            <g key={i}>
              {i > 0 && <line x1={(25 * i - 12.5) + "%"} y1={levels[i - 1]} x2={(25 * i + 12.5) + "%"} y2={y} stroke="currentColor" strokeWidth="2" />}
              <circle cx={(25 * i + 12.5) + "%"} cy={y} r="4" fill="currentColor" />
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-3 flex justify-around">
        {levels.map(y => <span key={y} className="h-2.5 w-8 rounded bg-muted" />)}
      </div>
    </div>
  );
}

const PROFILE_RANGE_OPTIONS: ReadonlyArray<{
  readonly id: PowerProfileRange;
  readonly labelKey: "range30d" | "range90d" | "rangeYtd" | "rangeAll";
}> = [
  { id: "30d", labelKey: "range30d" },
  { id: "90d", labelKey: "range90d" },
  { id: "ytd", labelKey: "rangeYtd" },
  { id: "all", labelKey: "rangeAll" },
];

const FALLBACK_MAX_WATTS: Record<PowerProfileDurationKey, number> = {
  "5s": 1500,
  "1m": 750,
  "5m": 500,
  FTP: 420,
};

function buildProfileTime(range: Exclude<PowerProfileRange, "all">): Time {
  const end = dayjs().endOf("day");
  if (range === "ytd") {
    return {
      mode: "range",
      startDate: end.startOf("year").toISOString(),
      endDate: end.toISOString(),
    };
  }
  const days = range === "90d" ? 90 : 30;
  return {
    mode: "range",
    startDate: end
      .subtract(days - 1, "day")
      .startOf("day")
      .toISOString(),
    endDate: end.toISOString(),
  };
}

export function PowerProfileWidget({
  title,
  sportType,
}: {
  title: string;
  sportType: SportType;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tView = useTranslations("MobileAnalytics.tabs");
  const tError = useTranslations("ErrorBoundary");
  const copy = usePowerProfileCopy();

  const [range, setRange] = useState<Exclude<PowerProfileRange, "all">>("90d");
  const [allTime, setAllTime] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selected, select] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<PowerProfileViewMode>("summary");

  const history = usePowerDurationCurve([{ mode: "all-time" }], sportType);
  const historyFailed = history.isError || history.isPaused;
  const historyPending = !historyFailed && (history.isLoading || history.isPlaceholderData);
  const best =
    history.isPlaceholderData || historyFailed
      ? undefined
      : (history.data?.[0] as Record<string, unknown> | undefined);
  const timeRanges = useMemo(() => [buildProfileTime(range)], [range]);
  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } =
    usePowerDurationCurve(timeRanges, sportType);
  const { data: profile } = useUserProfile();
  const palette = useChartPalette();
  const powerColor = palette.getMetricColor("power");

  const rawRow = isPlaceholderData || chartReadDenied(error)
    ? undefined
    : (data?.[0] as Record<string, unknown> | undefined);
  const tChart = useTranslations("V2HomePage.overviewChart");
  const watts = (value: unknown) =>
    Number(value) > 0 && Number.isFinite(Number(value))
      ? Math.round(Number(value))
      : null;
  const fills = [
    palette.progressColors.danger,
    palette.progressColors.warning,
    palette.progressColors.optimal,
    palette.progressColors.fitness,
  ];
  const durations = ["5s", "1m", "5m", "20m"];
  const points = durations.flatMap((label, i) => {
    const value = watts(rawRow?.[label]);
    if (value === null) return [];
    const previous = watts(best?.[label]);
    const percent = previous
      ? Math.min(100, (value * 100) / previous)
      : undefined;
    const perKg =
      profile?.weight && profile.weight > 0
        ? (value / profile.weight).toFixed(2) + " W/kg"
        : null;
    const valueLabel = [
      value + " W",
      perKg,
      percent == null ? null : Math.round(percent) + "%",
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      {
        label,
        value,
        previous,
        color: fills[i]?.fill ?? powerColor,
        percent,
        valueLabel,
      },
    ];
  });
  const primary = resolvePrimaryZoneKey(
    points.map(({ label, percent }) => ({ key: label, percent })),
  );
  const reference = allTime ? best : rawRow;
  const analysis = useMemo(
    () =>
      analyzePowerProfile({
        watts: resolvePowerProfileWatts(reference, profile?.ftp),
        weightKg: profile?.weight ?? null,
        gender: profile?.gender ?? null,
      }),
    [reference, profile?.ftp, profile?.weight, profile?.gender],
  );
  const isInitialLoading = !isPaused && (isLoading || isPlaceholderData);
  const isInitialError = (isError || isPaused) && !rawRow;
  const profileError = (
    <ChartRetry
      role="alert"
      className="h-full min-h-[200px]"
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => {
        void refetch({ cancelRefetch: false });
        if (historyFailed && !history.isPaused && !history.isFetching) {
          void history.refetch({ cancelRefetch: false });
        }
      }}
    />
  );
  const retryHistory = history.isPaused ? (
    <span role="status" className="text-caption text-muted-foreground">{tError("offline")}</span>
  ) : (
    <ChartRetryButton
      label={tChart("allHistory") + " · " + tError("retry")}
      retrying={history.isFetching}
      onRetry={() => void history.refetch({ cancelRefetch: false })}
    />
  );
  const periods = (detail: boolean) => (
    <PeriodTabs<PowerProfileRange>
      expanded={detail}
      value={detail && allTime ? "all" : range}
      items={PROFILE_RANGE_OPTIONS.filter(
        (opt) => opt.id !== "all" || (detail && viewMode !== "summary"),
      ).map((opt) => ({ key: opt.id, label: t(opt.labelKey) }))}
      onChange={(next) => {
        select(null);
        setAllTime(next === "all");
        if (next !== "all") setRange(next);
      }}
    />
  );
  return (
    <article className="@container flex h-full min-h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-4 pc:pt-3">
        <ChartTitle title={title} onClick={() => setExpanded(true)} />
        {periods(false)}
      </header>
      <div className="flex min-h-56 flex-1 flex-col pb-4 pc:min-h-55 pc:pb-3">
        <SmoothChartFrame
          className="flex-1"
          isInitialLoading={isInitialLoading}
          isEmpty={isInitialError || !points.length}
          skeleton={<ChartSkeleton variant="zones" rowCount={4} />}
          empty={
            isInitialError ? (
              profileError
            ) : (
              <div className="flex h-full min-h-[200px] items-center justify-center text-xs text-muted-foreground">
                {t("noDataInRange")}
              </div>
            )
          }
        >
          <div className="flex h-full flex-col tabular-nums">
            {points.map(({ label, color, percent, valueLabel }) => {
              const isPrimary = primary === label;
              return (
                <button
                  key={label}
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={label + " " + valueLabel}
                  onClick={() => {
                    select(label);
                    setExpanded(true);
                  }}
                  className={cn(
                    "relative flex min-h-[52px] w-full grow items-center px-3 py-2 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isPrimary && "bg-surface/60",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute inset-0",
                      isPrimary
                        ? "opacity-10 dark:opacity-[0.16]"
                        : "opacity-[0.04] dark:opacity-[0.08]",
                    )}
                    style={{ backgroundColor: color }}
                  />
                  {isPrimary && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[3px]"
                      style={{ backgroundColor: color }}
                    />
                  )}
                  <span className="relative flex w-14 shrink-0 items-center gap-2 text-sm font-semibold @min-[320px]:w-[72px]">
                    <i
                      aria-hidden="true"
                      className="size-2 rounded-xs"
                      style={{ backgroundColor: color }}
                    />
                    {label}
                  </span>
                  <ZoneProgressBar
                    className="h-auto min-h-[22px] min-w-0 flex-1"
                    percent={percent ?? null}
                    color={color}
                    ariaLabel={label + " " + valueLabel}
                    valueLabel={valueLabel}
                  />
                </button>
              );
            })}
            {historyFailed && retryHistory}
          </div>
        </SmoothChartFrame>
      </div>
      <HomeChartDialog
        title={title}
        open={expanded}
        onOpenChange={(open) => {
          setExpanded(open);
          select(null);
          setViewMode("summary");
          setAllTime(false);
        }}
      >
        <div className="flex min-w-0 flex-wrap justify-end gap-2">
          <div className="min-w-0 flex-[1_0_12rem]">
            {periods(true)}
          </div>
          <Select
            value={viewMode}
            onValueChange={(mode: PowerProfileViewMode) => {
              setViewMode(mode);
              if (mode === "summary") setAllTime(false);
            }}
          >
            <SelectTrigger
              aria-label={tView("navigationLabel")}
              className="min-h-11 w-auto min-w-20 gap-1.5 bg-muted font-medium hover:bg-muted/80 data-[size=default]:h-auto data-[size=default]:rounded-full pc:min-w-24 pc:data-[size=default]:rounded-control-lg"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="summary">{tChart("chartPeriod")}</SelectItem>
              <SelectItem value="chart">{t("viewChart")}</SelectItem>
              <SelectItem value="table">{t("viewTable")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {viewMode === "summary" ? (
          <>
            <CurveGrid
              unit="W"
              dimension="duration"
              caption={title}
              slots={durations.map(label => ({ key: label, label }))}
              selected={selected}
              select={select}
              items={isInitialError || isInitialLoading ? [] : points.map(({ label, value, previous }) => ({
                key: label,
                label,
                current: String(value ?? "—"),
                best: previous?.toString(),
              }))}
            />
            {isInitialLoading || isInitialError || !points.length ? (
              <HomeComparisonPlaceholder>
                {isInitialLoading ? <ProfileDetailSkeleton view="summary" /> : isInitialError ? profileError : t("noDataInRange")}
              </HomeComparisonPlaceholder>
            ) : (
            <HomeComparisonPlot
              points={points}
              color={powerColor}
              bars
              reference
              format={(v) => v + " W"}
              selectedIndex={
                selected == null
                  ? null
                  : points.findIndex((p) => p.label === selected)
              }
              onSelect={(i) => select(i === null ? null : points[i].label)}
              previousLabel={tChart("allHistory")}
              summary={
                !best ? null : (
                  <div className="flex items-center gap-2 text-caption text-muted-foreground">
                    <svg width="20" height="4" aria-hidden="true">
                      <path
                        d="M0 2H20"
                        stroke="currentColor"
                        strokeDasharray="4 3"
                        strokeWidth={2}
                      />
                    </svg>
                    {tChart("allHistory")}
                  </div>
                )
              }
            />
            )}
          </>
        ) : (allTime ? historyPending : isInitialLoading) ? (
          <ProfileDetailSkeleton view={viewMode} />
        ) : !allTime && isInitialError ? (
          profileError
        ) : allTime && historyFailed ? (
          retryHistory
        ) : (
          viewMode === "table" ? (
            /* Table Mode: Unified borderless 9-tier Coggan matrix with inline green current row */
            <div
              data-testid="power-profile-reference-table"
              className="flex flex-col gap-2"
            >
              <PurePowerProfileTable analysis={analysis} copy={copy} />

              {!analysis.hasWeight ? (
                <div
                  data-testid="power-profile-missing-weight-hint"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface px-3 py-2 text-caption text-muted-foreground"
                >
                  <span>{t("missingWeightHint")}</span>
                  <Link
                    href="/account"
                    className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-text hover:underline"
                  >
                    <span>{t("goToAccount")}</span>
                    <HugeIcon
                      icon={ArrowRight01Icon}
                      className="size-3.5"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              ) : analysis.isDefaultMaleFallback ? (
                <p className="text-caption text-muted-foreground">
                  {t("defaultMaleStandardNote")}
                </p>
              ) : null}
            </div>
          ) : analysis.hasWeight ? (
            /* Chart Mode: Compact stepped capability band with bottom X-axis labels */
            <div className="flex flex-col gap-2">
              <PurePowerProfileBandChart
                analysis={analysis}
                copy={copy}
                title={title}
                density="page"
              />

              {analysis.isDefaultMaleFallback ? (
                <p className="text-caption text-muted-foreground">
                  {t("defaultMaleStandardNote")}
                </p>
              ) : null}
            </div>
          ) : (
            /* Missing weight graceful fallback: show W values + weight setup prompt */
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 @min-[420px]:grid-cols-4">
                {analysis.dimensions.map((dim) => {
                  const fillPct =
                    dim.watts != null
                      ? Math.min(
                          100,
                          Math.max(
                            6,
                            (dim.watts / FALLBACK_MAX_WATTS[dim.key]) * 100,
                          ),
                        )
                      : 0;
                  return (
                    <div
                      key={dim.key}
                      className="flex flex-col gap-2 rounded-control bg-surface/75 p-3"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-caption font-semibold text-foreground">
                          {dim.key}
                        </span>
                        <span className="truncate text-caption text-muted-foreground">
                          {copy.dimensionSubtitles[dim.key]}
                        </span>
                      </div>
                      <div className="text-title font-semibold tabular-nums text-foreground">
                        {dim.watts != null ? `${dim.watts} W` : "—"}
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-track">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${fillPct}%`,
                            backgroundColor: powerColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                data-testid="power-profile-missing-weight-hint"
                className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface px-3 py-2 text-caption text-muted-foreground"
              >
                <span>{t("missingWeightHint")}</span>
                <Link
                  href="/account"
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-text hover:underline"
                >
                  <span>{t("goToAccount")}</span>
                  <HugeIcon
                    icon={ArrowRight01Icon}
                    className="size-3.5"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </div>
          )
        )}
        <div className="flex min-h-8 items-center justify-end gap-2">
          {viewMode === "summary" && historyFailed && !isInitialError && points.length > 0 && retryHistory}
          <PowerProfileBadgePopover analysis={analysis} copy={copy} />
        </div>
      </HomeChartDialog>
    </article>
  );
}
