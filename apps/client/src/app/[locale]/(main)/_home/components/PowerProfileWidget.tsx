"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { useTranslations } from "next-intl";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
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
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import {
  PowerProfileBadgePopover,
  PurePowerProfileBandChart,
  PurePowerProfileTable,
  usePowerProfileCopy,
} from "@/components/metric-cards/PurePowerProfileChart";
import { cn } from "@/lib/utils";
import {
  analyzePowerProfile,
  resolvePowerProfileWatts,
  type PowerProfileDurationKey,
} from "./power-profile-model";

export type PowerProfileRange = "30d" | "90d" | "ytd" | "all";
export type PowerProfileViewMode = "chart" | "table";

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

function buildProfileTime(range: PowerProfileRange): Time {
  if (range === "all") {
    return { mode: "all-time" };
  }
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
    startDate: end.subtract(days - 1, "day").startOf("day").toISOString(),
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
  const tError = useTranslations("ErrorBoundary");
  const copy = usePowerProfileCopy();

  const [range, setRange] = useState<PowerProfileRange>("90d");
  const [viewMode, setViewMode] = useState<PowerProfileViewMode>("chart");

  const timeRanges = useMemo(() => [buildProfileTime(range)], [range]);
  const { data, isLoading, isError, refetch } = usePowerDurationCurve(
    timeRanges,
    sportType,
  );
  const { data: profile } = useUserProfile();
  const palette = useChartPalette();
  const powerColor = palette.getMetricColor("power");

  const rawRow = data?.[0] as Record<string, unknown> | undefined;
  const rawWatts = useMemo(
    () => resolvePowerProfileWatts(rawRow, profile?.ftp),
    [profile?.ftp, rawRow],
  );
  const hasRawData = Object.keys(rawWatts).length > 0;
  const retainedWatts = useRetainedData(rawWatts, isLoading && !hasRawData);
  const effectiveWatts = hasRawData ? rawWatts : retainedWatts;

  const analysis = useMemo(
    () =>
      analyzePowerProfile({
        watts: effectiveWatts,
        weightKg: profile?.weight ?? null,
        gender: profile?.gender ?? null,
      }),
    [effectiveWatts, profile?.gender, profile?.weight],
  );

  const isInitialLoading = isLoading && !analysis.hasAnyData;
  const isInitialError = isError && !analysis.hasAnyData;
  const isRefetching = isLoading && analysis.hasAnyData;

  return (
    <article className="@container flex h-full min-h-[288px] flex-col rounded-card bg-card p-3 shadow-card">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
            {title}
          </h3>
          <PowerProfileBadgePopover analysis={analysis} copy={copy} />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
            {PROFILE_RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={range === opt.id}
                onClick={() => setRange(opt.id)}
                className={cn(
                  "rounded-control px-2 py-1 transition-all",
                  range === opt.id
                    ? "bg-card font-medium text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          {analysis.hasAnyData ? (
            <div
              role="group"
              aria-label={title}
              data-testid="power-profile-mode-toggle"
              className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption"
            >
              {(["chart", "table"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={viewMode === mode}
                  onClick={() => setViewMode(mode)}
                  className={cn(
                    "rounded-control px-2 py-1 transition-all",
                    viewMode === mode
                      ? "bg-card font-medium text-foreground shadow-card"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode === "chart" ? t("viewChart") : t("viewTable")}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {/* Body */}
      <div className="mt-3 min-h-0 flex-1">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={
            isInitialError ||
            (!isLoading && !hasRawData && !analysis.hasAnyData)
          }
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
                {t("noDataInRange")}
              </div>
            )
          }
        >
          {viewMode === "table" ? (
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
            /* Chart Mode (default): Compact stepped capability band with bottom X-axis labels */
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
          )}
        </SmoothChartFrame>
      </div>
    </article>
  );
}
