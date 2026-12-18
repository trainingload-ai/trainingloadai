"use client";

import { useMemo } from "react";
import dayjs from "dayjs";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { useStore, type SportType } from "@/lib/store";
import type { Time } from "@/components/DateSelector/types";
import {
  usePaceBestPerformance,
  type PaceBestPerformanceItem,
} from "@/api/use-pace";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import { cn } from "@/lib/utils";
import { convertPaceCurveSeconds } from "./DeepAnalyticsWidget";

const ALL_TIME_RANGE: Time[] = [{ mode: "all-time" }];

export interface BestDistanceSpec {
  readonly key: string;
  readonly targetM: number;
  readonly label: string;
  readonly isHalfMarathon?: boolean;
}

export function getBestDistanceSpecs(
  sportType: SportType,
  systemUnit: "metric" | "imperial",
  halfMarathonLabel: string,
): BestDistanceSpec[] {
  if (sportType === "SWIM") {
    return [
      { key: "100", targetM: 100, label: "100m" },
      { key: "400", targetM: 400, label: "400m" },
      { key: "800", targetM: 800, label: "800m" },
      { key: "1500", targetM: 1500, label: "1500m" },
    ];
  }
  return [
    systemUnit === "imperial"
      ? { key: "1609", targetM: 1609, label: "1mi" }
      : { key: "1000", targetM: 1000, label: "1k" },
    { key: "5000", targetM: 5000, label: "5k" },
    { key: "10000", targetM: 10000, label: "10k" },
    {
      key: "21097",
      targetM: 21097,
      label: halfMarathonLabel,
      isHalfMarathon: true,
    },
  ];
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

function formatPaceCompact(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

export interface BestDistanceTileRecord {
  key: string;
  label: string;
  timeSec: number | null;
  formattedTime: string;
  formattedPace: string | null;
  dateText: string | null;
  activityId: string | null;
}

export function extractBestDistanceRecords(
  data: readonly PaceBestPerformanceItem[] | undefined,
  specs: readonly BestDistanceSpec[],
  sportType: SportType,
  systemUnit: "metric" | "imperial",
): BestDistanceTileRecord[] {
  const row = Array.isArray(data) ? data[0] : undefined;
  return specs.map((spec) => {
    const raw =
      row?.values?.[spec.key] ??
      row?.topValues?.[spec.key]?.[0] ??
      undefined;
    if (!raw || !Number.isFinite(raw.timeSec) || raw.timeSec <= 0) {
      return {
        key: spec.key,
        label: spec.label,
        timeSec: null,
        formattedTime: "--:--",
        formattedPace: null,
        dateText: null,
        activityId: null,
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
      timeSec: raw.timeSec,
      formattedTime: formatPrDuration(raw.timeSec),
      formattedPace: paceInfo
        ? `${formatPaceCompact(paceInfo.paceSec)}${paceInfo.unit}`
        : null,
      dateText,
      activityId:
        raw.activityId != null && String(raw.activityId).trim().length > 0
          ? String(raw.activityId)
          : null,
    };
  });
}

export function BestDistanceWidget({
  title,
  sportType,
}: {
  title: string;
  sportType: SportType;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tError = useTranslations("ErrorBoundary");
  const { systemUnit } = useStore();
  const resolvedSport: SportType = sportType === "SWIM" ? "SWIM" : "RUN";
  const halfMarathonLabel = t("halfMarathonShort");

  const specs = useMemo(
    () => getBestDistanceSpecs(resolvedSport, systemUnit, halfMarathonLabel),
    [halfMarathonLabel, resolvedSport, systemUnit],
  );
  const targets = useMemo(() => specs.map((s) => s.targetM), [specs]);

  const { data, isLoading, isError, refetch } = usePaceBestPerformance(
    ALL_TIME_RANGE,
    resolvedSport,
    undefined,
    "distance",
    targets,
    1,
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
  const displayRecords = hasAnyRawRecord ? rawRecords : retainedRecords;
  const hasAnyDisplayRecord = displayRecords.some((r) => r.timeSec != null);

  const isInitialLoading = isLoading && !hasAnyDisplayRecord;
  const isInitialError = isError && !hasAnyDisplayRecord;
  const isRefetching = isLoading && hasAnyDisplayRecord;

  return (
    <article className="@container flex min-h-[288px] flex-col rounded-card bg-card p-3 shadow-card">
      <header className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {title}
        </h3>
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
      </header>

      <div className="mt-3 flex min-h-0 flex-1 flex-col">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={isInitialError || (!isLoading && !hasAnyRawRecord && !hasAnyDisplayRecord)}
          className="flex flex-1 flex-col"
          skeleton={<ChartSkeleton variant="zones" rowCount={4} />}
          empty={
            isInitialError ? (
              <div
                role="alert"
                className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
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
              <div className="flex h-full min-h-[200px] items-center justify-center text-xs text-muted-foreground">
                {t("noPrRecords")}
              </div>
            )
          }
        >
          <div
            data-testid="best-distance-grid"
            className="grid flex-1 grid-cols-2 gap-2"
          >
            {displayRecords.map((record) => {
              const hasValue = record.timeSec != null;
              const tileContent = (
                <>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-caption font-medium text-muted-foreground">
                      {record.label}
                    </span>
                    {record.activityId ? (
                      <HugeIcon
                        icon={ArrowRight01Icon}
                        className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover/pr:translate-x-0.5 group-hover/pr:text-foreground"
                        aria-hidden="true"
                      />
                    ) : null}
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
                    className="group/pr flex min-w-0 flex-col justify-between rounded-control bg-surface/75 p-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {tileContent}
                  </Link>
                );
              }

              return (
                <div
                  key={record.key}
                  data-testid={`best-distance-tile-${record.key}`}
                  className="flex min-w-0 flex-col justify-between rounded-control bg-surface/55 p-3"
                >
                  {tileContent}
                </div>
              );
            })}
          </div>
        </SmoothChartFrame>
      </div>
    </article>
  );
}
