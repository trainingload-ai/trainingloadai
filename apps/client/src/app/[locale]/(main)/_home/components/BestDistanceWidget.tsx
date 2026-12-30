"use client";

import { ChartRetry } from "@/components/charts/ChartRetry";
import { chartReadDenied } from "@/api/chart-read";
import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { useStore, type SportType } from "@/lib/store";
import type { HomeWidgetSpan } from "@shared/home-workbench";
import type { Time } from "@/components/DateSelector/types";
import {
  usePaceBestPerformance,
  type PaceBestPerformanceItem,
} from "@/api/use-pace";
import {
  ChartSkeleton,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { cn } from "@/lib/utils";
import { getMetricColor } from "@/lib/chart-data-utils";
import { ChartTitle, HomeChartDialog } from "./HomeChartControls";
import { PeriodTabs } from "./HomePeriodTrend";
import { HomeComparisonPlaceholder, HomeComparisonPlot, HomeMetricValue } from "./HomeComparisonPlot";
import {
  buildSportZonesTimeRange,
  type SportZonesRangeId,
} from "./SportZonesWidget";
import { convertPaceCurveSeconds } from "./DeepAnalyticsWidget";

const ALL_TIME_RANGE: Time[] = [{ mode: "all-time" }];
const HISTORY_LIMIT = 10;

export interface BestDistanceSpec {
  readonly key: string;
  readonly targetM: number;
  readonly label: string;
  readonly isCore: boolean;
}

export interface BestDistanceEffort {
  paceSec: number;
  timeSec: number;
  activityId?: string | number;
  activityTime?: string;
}

export interface BestDistanceTrend {
  direction: "improved" | "regressed";
  deltaSec: number;
  formattedDelta: string;
}

export function getBestDistanceSpecs(
  sportType: SportType,
  systemUnit: "metric" | "imperial",
  halfMarathonLabel: string,
  marathonLabel: string,
  span: HomeWidgetSpan = 1,
): BestDistanceSpec[] {
  if (sportType === "SWIM") {
    const allSwim: BestDistanceSpec[] = [
      { key: "50", targetM: 50, label: "50m", isCore: false },
      { key: "100", targetM: 100, label: "100m", isCore: true },
      { key: "200", targetM: 200, label: "200m", isCore: false },
      { key: "400", targetM: 400, label: "400m", isCore: true },
      { key: "800", targetM: 800, label: "800m", isCore: true },
      { key: "1500", targetM: 1500, label: "1500m", isCore: true },
    ];
    return span === 2 ? allSwim : allSwim.filter((s) => s.isCore);
  }

  const shortCore: BestDistanceSpec =
    systemUnit === "imperial"
      ? { key: "1609", targetM: 1609, label: "1mi", isCore: true }
      : { key: "1000", targetM: 1000, label: "1k", isCore: true };

  const allRun: BestDistanceSpec[] = [
    { key: "400", targetM: 400, label: "400m", isCore: false },
    { key: "800", targetM: 800, label: "800m", isCore: false },
    shortCore,
    { key: "3000", targetM: 3000, label: "3k", isCore: false },
    { key: "5000", targetM: 5000, label: "5k", isCore: true },
    { key: "10000", targetM: 10000, label: "10k", isCore: true },
    { key: "21097", targetM: 21097, label: halfMarathonLabel, isCore: true },
    { key: "42195", targetM: 42195, label: marathonLabel, isCore: false },
  ];
  return span === 2 ? allRun : allRun.filter((s) => s.isCore);
}

export function formatPrDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) {
    return "--:--";
  }
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatDeltaDuration(absSeconds: number): string {
  const rounded = Math.round(Math.abs(absSeconds));
  if (rounded < 60) return `${rounded}s`;
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatPaceCompact(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

/**
 * Compute improvement/regression delta against the previous effort for a distance.
 * - Requires at least 2 valid efforts; returns null when only 1 effort exists.
 * - When an earlier effort exists before the best record's timestamp, compares
 *   best vs the most recent earlier effort (negative delta = improved / faster).
 * - When the best record is older than a newer effort (no earlier record before best),
 *   compares the latest effort vs the immediately preceding effort (positive delta = regressed / slower).
 */
export function computeBestDistanceTrend(
  efforts: readonly BestDistanceEffort[],
): BestDistanceTrend | null {
  const seen = new Set<string>();
  const valid: BestDistanceEffort[] = [];
  for (const effort of efforts) {
    if (!effort || !Number.isFinite(effort.timeSec) || effort.timeSec <= 0) {
      continue;
    }
    const dedupeKey =
      effort.activityId != null
        ? `id:${String(effort.activityId)}`
        : `t:${Math.round(effort.timeSec)}:${effort.activityTime ?? ""}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    valid.push(effort);
  }

  if (valid.length < 2) return null;

  const sortedByFastest = [...valid].sort((a, b) => a.timeSec - b.timeSec);
  const best = sortedByFastest[0]!;

  const toTimestamp = (raw?: string): number | null => {
    if (!raw) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  };

  const dated = valid
    .map((item) => ({ item, ts: toTimestamp(item.activityTime) }))
    .filter(
      (entry): entry is { item: BestDistanceEffort; ts: number } =>
        entry.ts != null,
    );

  const bestTs = toTimestamp(best.activityTime);
  let deltaSec = 0;

  if (bestTs != null && dated.length >= 2) {
    const earlierBeforeBest = dated
      .filter((entry) => entry.item !== best && entry.ts < bestTs)
      .sort((a, b) => b.ts - a.ts);

    if (earlierBeforeBest.length > 0) {
      // Compare PR against the most recent earlier effort.
      deltaSec = Math.round(best.timeSec - earlierBeforeBest[0]!.item.timeSec);
    } else {
      // PR was set earlier than newer efforts; compare latest effort vs its predecessor.
      const chronologicalDesc = [...dated].sort((a, b) => b.ts - a.ts);
      deltaSec = Math.round(
        chronologicalDesc[0]!.item.timeSec - chronologicalDesc[1]!.item.timeSec,
      );
    }
  } else {
    deltaSec = Math.round(best.timeSec - sortedByFastest[1]!.timeSec);
  }

  if (deltaSec === 0) return null;

  return {
    direction: deltaSec < 0 ? "improved" : "regressed",
    deltaSec,
    formattedDelta: formatDeltaDuration(deltaSec),
  };
}

export interface BestDistanceTileRecord {
  key: string;
  label: string;
  isCore: boolean;
  timeSec: number | null;
  formattedTime: string;
  paceSec?: number;
  formattedPace: string | null;
  dateText: string | null;
  activityId: string | null;
  trend: BestDistanceTrend | null;
}

export function extractBestDistanceRecords(
  data: readonly PaceBestPerformanceItem[] | undefined,
  specs: readonly BestDistanceSpec[],
  sportType: SportType,
  systemUnit: "metric" | "imperial",
): BestDistanceTileRecord[] {
  const row = Array.isArray(data) ? data[0] : undefined;
  return specs.map((spec) => {
    const topList = row?.topValues?.[spec.key] ?? [];
    const singleVal = row?.values?.[spec.key];
    const efforts: BestDistanceEffort[] =
      topList.length > 0 ? topList : singleVal ? [singleVal] : [];
    const raw = singleVal ?? topList[0];

    if (!raw || !Number.isFinite(raw.timeSec) || raw.timeSec <= 0) {
      return {
        key: spec.key,
        label: spec.label,
        isCore: spec.isCore,
        timeSec: null,
        formattedTime: "--:--",
        formattedPace: null,
        dateText: null,
        activityId: null,
        trend: null,
      };
    }

    const paceInfo =
      Number.isFinite(raw.paceSec) && raw.paceSec > 0
        ? convertPaceCurveSeconds(raw.paceSec, sportType, systemUnit)
        : null;
    const parsedDate = raw.activityTime ? dayjs(raw.activityTime) : null;
    const dateText =
      parsedDate && parsedDate.isValid()
        ? parsedDate.format("YYYY-MM-DD")
        : null;

    return {
      key: spec.key,
      label: spec.label,
      isCore: spec.isCore,
      timeSec: raw.timeSec,
      formattedTime: formatPrDuration(raw.timeSec),
      paceSec: paceInfo?.paceSec,
      formattedPace: paceInfo
        ? `${formatPaceCompact(paceInfo.paceSec)}${paceInfo.unit}`
        : null,
      dateText,
      activityId:
        raw.activityId != null && String(raw.activityId).trim().length > 0
          ? String(raw.activityId)
          : null,
      trend: computeBestDistanceTrend(efforts),
    };
  });
}

export function selectVisibleBestDistanceRecords(
  records: readonly BestDistanceTileRecord[],
  span: HomeWidgetSpan,
): BestDistanceTileRecord[] {
  if (span !== 2) {
    return records.filter((r) => r.isCore);
  }
  const populated = records.filter((r) => r.timeSec != null);
  if (populated.length < 4) {
    return records.filter((r) => r.isCore);
  }
  if (populated.length === 4) {
    return populated;
  }
  return [...records];
}

export function BestDistanceWidget({
  title,
  sportType,
  span = 1,
}: {
  title: string;
  sportType: SportType;
  span?: HomeWidgetSpan;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const { systemUnit } = useStore();
  const resolvedSport: SportType = sportType === "SWIM" ? "SWIM" : "RUN";
  const halfMarathonLabel = t("halfMarathonShort");
  const marathonLabel = t("marathonShort");

  const copy = useTranslations("V2HomePage.overviewChart");
  const [days, setDays] = useState<SportZonesRangeId>("30d");
  const [detail, setDetail] = useState<SportZonesRangeId>();
  const period = detail ?? days;
  const today = dayjs().format("YYYY-MM-DD");
  const ranges = useMemo(
    () => [buildSportZonesTimeRange(period, today), ...ALL_TIME_RANGE],
    [period, today],
  );
  const specs = useMemo(
    () =>
      getBestDistanceSpecs(
        resolvedSport,
        systemUnit,
        halfMarathonLabel,
        marathonLabel,
        2,
      ),
    [halfMarathonLabel, marathonLabel, resolvedSport, systemUnit],
  );
  const targets = useMemo(() => specs.map((s) => s.targetM), [specs]);

  const {
    data,
    isLoading,
    isPlaceholderData,
    isError,
    error,
    isPaused,
    isFetching,
    refetch,
  } = usePaceBestPerformance(
    ranges,
    resolvedSport,
    undefined,
    "distance",
    targets,
    HISTORY_LIMIT,
  );

  const rawRecords = useMemo(
    () => extractBestDistanceRecords(data, specs, resolvedSport, systemUnit),
    [data, resolvedSport, specs, systemUnit],
  );
  const hasAnyRawRecord = rawRecords.some((r) => r.timeSec != null);
  const retainedRecords = useRetainedData(
    rawRecords,
    isLoading && !hasAnyRawRecord,
  );
  const effectiveRecords = hasAnyRawRecord ? rawRecords : retainedRecords;
  const visibleRecords = useMemo(
    () => selectVisibleBestDistanceRecords(effectiveRecords, span),
    [effectiveRecords, span],
  );
  const hasAnyDisplayRecord = effectiveRecords.some((r) => r.timeSec != null);

  const isInitialLoading = !isPaused && (isLoading || isPlaceholderData);
  const isInitialError =
    chartReadDenied(error) || ((isError || isPaused) && !hasAnyDisplayRecord);
  const isRefetching = isLoading && hasAnyDisplayRecord;

  const options = [
    { key: "7d" as const, label: t("range7d") },
    { key: "14d" as const, label: t("range14d") },
    { key: "30d" as const, label: t("range30d") },
  ];
  const allTime = extractBestDistanceRecords(
    data?.slice(1),
    specs,
    resolvedSport,
    systemUnit,
  );
  const points = effectiveRecords.flatMap((r, i) =>
    r.paceSec
      ? [
          {
            value: r.paceSec,
            previous: allTime[i].paceSec,
            label: r.label,
            caption: [r.label, r.formattedTime, r.dateText]
              .filter(Boolean)
              .join(" · "),
          },
        ]
      : [],
  );
  const fastest = points.reduce<(typeof points)[number] | undefined>(
    (best, p) => (!best || p.value < best.value ? p : best),
    undefined,
  );
  const unit = convertPaceCurveSeconds(1, resolvedSport, systemUnit).unit;
  const plot = (
    <HomeComparisonPlot
      key={period}
      bars
      reverse
      reference
      points={points}
      color={getMetricColor("speed")}
      axis={formatPaceCompact}
      primary={(v) => ({ value: formatPaceCompact(v), unit })}
      previousLabel={copy("allHistory")}
      format={(n) => formatPaceCompact(n) + " " + unit}
      summary={
        fastest && (
          <>
            <div>
              <HomeMetricValue
                value={fastest.value}
                format={formatPaceCompact}
                primary={(v) => ({ value: formatPaceCompact(v), unit })}
              />
              <div className="text-caption text-muted-foreground">
                {fastest.caption}
              </div>
            </div>
            {points.some((p) => p.previous != null) && (
              <span className="text-caption text-muted-foreground">
                ┄ {copy("allHistory")}
              </span>
            )}
          </>
        )
      }
    />
  );
  const gridColsClass =
    span === 2
      ? visibleRecords.length === 6
        ? "grid-cols-2 md:grid-cols-3"
        : "grid-cols-2 md:grid-cols-4"
      : "grid-cols-2";
  const viewAll = (
    <Link
      href={`/pace/best-distance?sport=${resolvedSport}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span>{t("viewAll")}</span>
      <HugeIcon
        icon={ArrowRight01Icon}
        className="size-3.5"
        aria-hidden="true"
      />
    </Link>
  );
  const pending = isInitialLoading || isInitialError || !hasAnyDisplayRecord;
  const frame = (expanded: boolean) => (
    <div className="flex grow flex-col" aria-busy={isInitialLoading || isRefetching || undefined}>
      {pending ? (
        <HomeComparisonPlaceholder>
          {isInitialLoading ? (
            <ChartSkeleton className="absolute inset-0 w-full" variant="bar" barCount={specs.length} />
          ) : isInitialError ? (
          <ChartRetry
            role="alert"
            offline={isPaused}
            retrying={isFetching}
            onRetry={() => void refetch({ cancelRefetch: false })}
          />
        ) : (
          <div className="text-caption">
            {t("noPrRecords")}
          </div>
        )}
        </HomeComparisonPlaceholder>
      ) : plot}
      {expanded && (
        <div
          data-testid={pending ? undefined : "best-distance-grid"}
          aria-hidden={pending || undefined}
          className={cn(
            "grid h-full flex-1 gap-2",
            resolvedSport === "SWIM" && "max-pc:auto-rows-[minmax(7.5rem,auto)] max-pc:[&>*]:min-h-30",
            gridColsClass,
            span === 1 && "grid-rows-2",
          )}
        >
          {pending ? visibleRecords.map((record) => (
            <div key={record.key} className="min-h-25 rounded-control bg-surface/50" />
          )) : visibleRecords.map((record) => {
            const hasValue = record.timeSec != null;
            const tileContent = (
              <>
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-caption font-medium text-muted-foreground">
                    {record.label}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {record.trend ? (
                      <span
                        data-testid={`best-distance-trend-${record.key}`}
                        data-trend-direction={record.trend.direction}
                        className={cn(
                          "inline-flex shrink-0 items-center rounded-badge px-2 py-0 text-caption font-medium tabular-nums",
                          record.trend.direction === "improved"
                            ? "bg-success-soft text-success"
                            : "bg-destructive-soft text-destructive",
                        )}
                      >
                        {record.trend.direction === "improved"
                          ? t("prFasterDelta", {
                              delta: record.trend.formattedDelta,
                            })
                          : t("prSlowerDelta", {
                              delta: record.trend.formattedDelta,
                            })}
                      </span>
                    ) : null}
                    {record.activityId ? (
                      <HugeIcon
                        icon={ArrowRight01Icon}
                        className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover/pr:text-foreground"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                </div>
                <div
                  className={cn(
                    "mt-2 text-title font-semibold tracking-tight tabular-nums",
                    hasValue ? "text-foreground" : "text-muted-foreground/45",
                  )}
                >
                  {record.formattedTime}
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-caption tabular-nums text-muted-foreground">
                  <span>{record.formattedPace ?? "—"}</span>
                  {record.dateText ? <span>{record.dateText}</span> : null}
                </div>
              </>
            );

            if (record.activityId) {
              return (
                <Link
                  key={record.key}
                  href={`/activities/${record.activityId}`}
                  data-testid={`best-distance-tile-${record.key}`}
                  className="group/pr flex h-full min-h-25 min-w-0 flex-col justify-between rounded-control bg-surface/75 p-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {tileContent}
                </Link>
              );
            }

            return (
              <div
                key={record.key}
                data-testid={`best-distance-tile-${record.key}`}
                className="flex h-full min-h-25 min-w-0 flex-col justify-between rounded-control bg-surface/55 p-3"
              >
                {tileContent}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
  return (
    <>
      <article
        data-best-distance-span={String(span)}
        className="flex h-full min-h-[288px] flex-col gap-3 rounded-card bg-card p-3 shadow-card"
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <ChartTitle title={title} onClick={() => setDetail(days)} />
          <PeriodTabs<SportZonesRangeId>
            value={days}
            items={options}
            onChange={setDays}
          />
        </header>
        {frame(false)}
      </article>
      <HomeChartDialog
        title={title}
        open={!!detail}
        onOpenChange={(open) => !open && setDetail(undefined)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PeriodTabs<SportZonesRangeId>
            expanded
            value={period}
            onChange={setDetail}
            items={[
              ...options,
              { key: "6m", label: copy("rangeSixMonths") },
              { key: "1y", label: copy("rangeOneYear") },
            ]}
          />
          {viewAll}
        </div>
        {frame(true)}
      </HomeChartDialog>
    </>
  );
}
