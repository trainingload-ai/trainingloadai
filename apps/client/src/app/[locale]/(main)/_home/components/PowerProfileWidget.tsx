"use client";

import { useEffect, useId, useMemo, useState } from "react";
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
import { cn } from "@/lib/utils";
import {
  analyzePowerProfile,
  POWER_PROFILE_DURATION_ORDER,
  POWER_PROFILE_TIER_KEYS,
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

const DIMENSION_SUBTITLE_KEY: Record<
  PowerProfileDurationKey,
  "neuromuscular" | "anaerobic" | "vo2Max" | "threshold"
> = {
  "5s": "neuromuscular",
  "1m": "anaerobic",
  "5m": "vo2Max",
  FTP: "threshold",
};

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
  const tProfile = useTranslations("PowerProfile");
  const tError = useTranslations("ErrorBoundary");

  const [range, setRange] = useState<PowerProfileRange>("90d");
  const [viewMode, setViewMode] = useState<PowerProfileViewMode>("chart");
  const [activeKey, setActiveKey] = useState<PowerProfileDurationKey | null>(
    null,
  );
  const uid = useId().replace(/:/g, "");
  const gradId = `powerProfileFill-${uid}`;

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

  const tierLabel = analysis.overallTierKey
    ? tProfile(`levels.${analysis.overallTierKey}`)
    : null;
  const riderTypeLabel = analysis.riderType
    ? t(`riderTypes.${analysis.riderType}`)
    : null;
  const badgeText =
    tierLabel && riderTypeLabel
      ? `${tierLabel} · ${riderTypeLabel}`
      : tierLabel ?? null;

  const chartHeight = 196;
  const [svgHostEl, setSvgHostEl] = useState<HTMLDivElement | null>(null);
  const [svgWidth, setSvgWidth] = useState(480);

  useEffect(() => {
    if (!svgHostEl) return;
    const measure = () => {
      const next = Math.round(svgHostEl.getBoundingClientRect().width);
      if (next > 0) setSvgWidth(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(svgHostEl);
    return () => ro.disconnect();
  }, [svgHostEl]);

  const padX = 12;
  const padY = 14;
  const plotW = Math.max(1, svgWidth - padX * 2);
  const plotH = Math.max(1, chartHeight - padY * 2);
  const bandCount = POWER_PROFILE_TIER_KEYS.length;
  const bandH = plotH / bandCount;
  const isNarrowSvg = svgWidth < 400;

  const anchorPoints = useMemo(() => {
    return analysis.dimensions.map((dim, idx) => {
      const x =
        padX + ((idx + 0.5) / POWER_PROFILE_DURATION_ORDER.length) * plotW;
      if (dim.score == null) {
        return { key: dim.key, x, y: null, dim };
      }
      const clampedScore = Math.max(0.25, Math.min(bandCount - 0.25, dim.score));
      const y = padY + (clampedScore / bandCount) * plotH;
      return { key: dim.key, x, y, dim };
    });
  }, [analysis.dimensions, bandCount, padX, padY, plotH, plotW]);

  const validPoints = anchorPoints.filter(
    (p): p is typeof p & { y: number } => p.y != null,
  );
  const polylinePath =
    validPoints.length >= 2
      ? validPoints
          .map(
            (p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`,
          )
          .join(" ")
      : "";
  const areaPath =
    validPoints.length >= 2
      ? `${polylinePath} L${validPoints[validPoints.length - 1]!.x.toFixed(1)},${(padY + plotH).toFixed(1)} L${validPoints[0]!.x.toFixed(1)},${(padY + plotH).toFixed(1)} Z`
      : "";

  return (
    <article className="@container flex min-h-[288px] flex-col rounded-card bg-card p-3 shadow-card">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
            {title}
          </h3>
          {badgeText ? (
            <span
              data-testid="power-profile-badge"
              className="inline-flex shrink-0 items-center rounded-badge bg-brand-soft px-2 py-1 text-caption font-medium text-brand-text"
            >
              {badgeText}
            </span>
          ) : null}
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
            /* Table Mode: Borderless 9-tier Coggan reference matrix with current athlete measurements */
            <div
              data-testid="power-profile-reference-table"
              className="flex flex-col gap-2"
            >
              {/* Athlete current 4-dimension readout strip */}
              <div className="grid grid-cols-[minmax(76px,1.25fr)_repeat(4,minmax(0,1fr))] items-center gap-1 rounded-control bg-surface px-2 py-2 text-caption tabular-nums">
                <span className="truncate font-medium text-muted-foreground">
                  {t("currentMeasured")}
                </span>
                {analysis.dimensions.map((dim) => (
                  <div key={dim.key} className="text-right">
                    <div className="font-semibold text-foreground">
                      {dim.wkg != null
                        ? `${dim.wkg.toFixed(2)}`
                        : dim.watts != null
                          ? `${dim.watts}W`
                          : "—"}
                    </div>
                    {dim.wkg != null && dim.watts != null ? (
                      <div className="text-caption text-muted-foreground">
                        {dim.watts}W
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="rounded-control bg-surface/60 p-2">
                <div className="grid grid-cols-[minmax(76px,1.25fr)_repeat(4,minmax(0,1fr))] items-center gap-1 px-2 py-1 text-caption font-medium text-muted-foreground">
                  <span className="truncate">
                    {analysis.standard === "female"
                      ? t("femaleStandard")
                      : t("maleStandard")}
                  </span>
                  {POWER_PROFILE_DURATION_ORDER.map((k) => (
                    <span key={k} className="text-right tabular-nums">
                      {k}
                    </span>
                  ))}
                </div>
                <div className="flex flex-col gap-1">
                  {analysis.grid.map((row, rowIndex) => {
                    const tierKey = POWER_PROFILE_TIER_KEYS[rowIndex]!;
                    const isOverallRow = analysis.overallTierIndex === rowIndex;
                    return (
                      <div
                        key={tierKey}
                        className={cn(
                          "grid grid-cols-[minmax(76px,1.25fr)_repeat(4,minmax(0,1fr))] items-center gap-1 rounded-control px-2 py-1 text-caption tabular-nums",
                          isOverallRow
                            ? "bg-card font-medium text-foreground shadow-card"
                            : rowIndex % 2 === 0
                              ? "bg-card/45 text-muted-foreground"
                              : "text-muted-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "truncate",
                            isOverallRow && "font-semibold text-foreground",
                          )}
                        >
                          {tProfile(`levels.${tierKey}`)}
                        </span>
                        {POWER_PROFILE_DURATION_ORDER.map((k) => {
                          const dim = analysis.dimensions.find(
                            (d) => d.key === k,
                          );
                          const isMatchedCell =
                            analysis.hasWeight && dim?.tierIndex === rowIndex;
                          return (
                            <span
                              key={k}
                              data-matched-cell={
                                isMatchedCell ? "true" : undefined
                              }
                              className="flex justify-end"
                            >
                              <span
                                className={cn(
                                  "rounded-badge px-2",
                                  isMatchedCell
                                    ? "bg-brand-soft font-semibold text-brand-text"
                                    : "",
                                )}
                              >
                                {row[k].toFixed(2)}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>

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
            /* Chart Mode (default): Compact stepped capability band with direct anchor annotations */
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-4 gap-2 px-3">
                {analysis.dimensions.map((dim) => {
                  const isActive = activeKey === dim.key;
                  return (
                    <div
                      key={dim.key}
                      className={cn(
                        "flex flex-col items-center text-center transition-opacity",
                        activeKey && !isActive && "opacity-60",
                      )}
                    >
                      <span className="text-caption font-semibold tabular-nums text-foreground">
                        {dim.key}
                      </span>
                      <span className="max-w-full truncate text-caption text-muted-foreground">
                        {t(DIMENSION_SUBTITLE_KEY[dim.key])}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div
                ref={setSvgHostEl}
                data-testid="power-profile-band-chart"
                className="relative w-full select-none overflow-hidden rounded-control bg-surface/60 tabular-nums"
                style={{ height: chartHeight }}
                onMouseLeave={() => setActiveKey(null)}
              >
                <svg
                  role="img"
                  aria-label={title}
                  width={svgWidth}
                  height={chartHeight}
                  viewBox={`0 0 ${svgWidth} ${chartHeight}`}
                  className="block h-full w-full"
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor={powerColor}
                        stopOpacity={0.22}
                      />
                      <stop
                        offset="100%"
                        stopColor={powerColor}
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                  </defs>

                  {/* 9 soft borderless stepped capability bands */}
                  {POWER_PROFILE_TIER_KEYS.map((tierKey, idx) => {
                    const y = padY + idx * bandH;
                    const opacity =
                      idx % 2 === 0 ? 0.055 - idx * 0.004 : 0.025;
                    return (
                      <rect
                        key={tierKey}
                        x={padX}
                        y={y}
                        width={plotW}
                        height={Math.max(1, bandH - 1)}
                        rx={3}
                        fill="currentColor"
                        fillOpacity={Math.max(0.015, opacity)}
                      />
                    );
                  })}

                  {/* Edge scale markers */}
                  <text
                    x={padX + 6}
                    y={padY + bandH * 0.72}
                    fontSize={9.5}
                    fill="currentColor"
                    fillOpacity={0.4}
                  >
                    {tProfile("levels.worldClass")}
                  </text>
                  <text
                    x={padX + 6}
                    y={padY + bandH * 4.72}
                    fontSize={9.5}
                    fill="currentColor"
                    fillOpacity={0.4}
                  >
                    {tProfile("levels.good")}
                  </text>
                  <text
                    x={padX + 6}
                    y={padY + bandH * 8.72}
                    fontSize={9.5}
                    fill="currentColor"
                    fillOpacity={0.4}
                  >
                    {tProfile("levels.untrained")}
                  </text>

                  {/* Vertical column guides */}
                  {anchorPoints.map((pt) => {
                    const isActive = activeKey === pt.key;
                    return (
                      <line
                        key={`guide-${pt.key}`}
                        x1={pt.x}
                        x2={pt.x}
                        y1={padY}
                        y2={padY + plotH}
                        stroke="currentColor"
                        strokeOpacity={isActive ? 0.18 : 0.07}
                        strokeWidth={isActive ? 1.5 : 1}
                        strokeDasharray={isActive ? undefined : "2 3"}
                      />
                    );
                  })}

                  {/* Gradient area + polyline */}
                  {areaPath ? (
                    <path d={areaPath} fill={`url(#${gradId})`} />
                  ) : null}
                  {polylinePath ? (
                    <path
                      d={polylinePath}
                      fill="none"
                      stroke={powerColor}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}

                  {/* 4 anchor dots + direct callout annotations (W/kg, tier, W) */}
                  {anchorPoints.map((pt) => {
                    const isActive = activeKey === pt.key;
                    const colW = plotW / POWER_PROFILE_DURATION_ORDER.length;
                    const dimTierText = pt.dim.tierKey
                      ? tProfile(`levels.${pt.dim.tierKey}`)
                      : "";
                    const placeBelow = pt.y != null && pt.y < 54;
                    const primaryY =
                      pt.y != null ? (placeBelow ? pt.y + 20 : pt.y - 25) : 0;
                    const secondaryY =
                      pt.y != null ? (placeBelow ? pt.y + 33 : pt.y - 11) : 0;
                    const primaryText =
                      pt.dim.wkg != null
                        ? isNarrowSvg
                          ? `${pt.dim.wkg.toFixed(2)}`
                          : `${pt.dim.wkg.toFixed(2)} W/kg · ${dimTierText}`
                        : "—";
                    const secondaryText =
                      pt.dim.watts != null
                        ? isNarrowSvg
                          ? `${pt.dim.watts}W · ${dimTierText}`
                          : `${pt.dim.watts} W`
                        : "";

                    return (
                      <g key={`anchor-${pt.key}`}>
                        {pt.y != null ? (
                          <>
                            {isActive ? (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={10}
                                fill={powerColor}
                                fillOpacity={0.16}
                              />
                            ) : null}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isActive ? 5.5 : 4.5}
                              fill={powerColor}
                              stroke="var(--card)"
                              strokeWidth={2.5}
                            />
                            <g
                              data-power-profile-callout={pt.key}
                              className="pointer-events-none"
                            >
                              <text
                                x={pt.x}
                                y={primaryY}
                                textAnchor="middle"
                                fontSize={isNarrowSvg ? 10.5 : 11}
                                fontWeight={600}
                                fill="currentColor"
                                fillOpacity={0.94}
                                stroke="var(--card)"
                                strokeWidth={3.5}
                                strokeLinejoin="round"
                                style={{ paintOrder: "stroke" }}
                              >
                                {primaryText}
                              </text>
                              {secondaryText ? (
                                <text
                                  x={pt.x}
                                  y={secondaryY}
                                  textAnchor="middle"
                                  fontSize={10}
                                  fontWeight={500}
                                  fill="currentColor"
                                  fillOpacity={0.58}
                                  stroke="var(--card)"
                                  strokeWidth={3}
                                  strokeLinejoin="round"
                                  style={{ paintOrder: "stroke" }}
                                >
                                  {secondaryText}
                                </text>
                              ) : null}
                            </g>
                          </>
                        ) : null}
                        <rect
                          x={pt.x - colW / 2}
                          y={0}
                          width={colW}
                          height={chartHeight}
                          fill="transparent"
                          onMouseEnter={() => setActiveKey(pt.key)}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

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
                          {t(DIMENSION_SUBTITLE_KEY[dim.key])}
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
