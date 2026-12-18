"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { InformationCircleIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import {
  POWER_PROFILE_DURATION_ORDER,
  POWER_PROFILE_TIER_KEYS,
  type PowerProfileAnalysis,
  type PowerProfileDurationKey,
  type PowerProfileRiderType,
  type PowerProfileTierKey,
} from "./power-profile-model";

const DIMENSION_SUBTITLE_KEY: Record<
  PowerProfileDurationKey,
  "neuromuscular" | "anaerobic" | "vo2Max" | "threshold"
> = {
  "5s": "neuromuscular",
  "1m": "anaerobic",
  "5m": "vo2Max",
  FTP: "threshold",
};

export interface PowerProfileCopy {
  dimensionSubtitles: Record<PowerProfileDurationKey, string>;
  tierLabels: Record<PowerProfileTierKey, string>;
  riderTypes: Record<PowerProfileRiderType, string>;
  riderTypeDetails: Record<PowerProfileRiderType, string>;
  maleStandard: string;
  femaleStandard: string;
  currentMeasured: string;
  viewChart: string;
  viewTable: string;
  tableMeasuredLegend: string;
  badgeExplanationAria: string;
  badgeExplanationSubtitle: string;
  badgeBasisTitle: string;
  badgeStrongestLabel: string;
  badgeWeakestLabel: string;
  badgeAdviceTitle: string;
  formatBasisBalanced: (params: {
    overallTier: string;
    strongDim: string;
    strongWkg: string;
    weakDim: string;
    weakWkg: string;
  }) => string;
  formatBasisSpecialized: (params: {
    overallTier: string;
    strongDim: string;
    strongWkg: string;
    weakDim: string;
    weakWkg: string;
    riderType: string;
  }) => string;
  formatBasisPartial: (params: { overallTier: string }) => string;
}

export function usePowerProfileCopy(): PowerProfileCopy {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tProfile = useTranslations("PowerProfile");

  return useMemo<PowerProfileCopy>(
    () => ({
      dimensionSubtitles: {
        "5s": t(DIMENSION_SUBTITLE_KEY["5s"]),
        "1m": t(DIMENSION_SUBTITLE_KEY["1m"]),
        "5m": t(DIMENSION_SUBTITLE_KEY["5m"]),
        FTP: t(DIMENSION_SUBTITLE_KEY.FTP),
      },
      tierLabels: {
        worldClass: tProfile("levels.worldClass"),
        exceptional: tProfile("levels.exceptional"),
        excellent: tProfile("levels.excellent"),
        veryGood: tProfile("levels.veryGood"),
        good: tProfile("levels.good"),
        moderate: tProfile("levels.moderate"),
        fair: tProfile("levels.fair"),
        novice: tProfile("levels.novice"),
        untrained: tProfile("levels.untrained"),
      },
      riderTypes: {
        allRounder: t("riderTypes.allRounder"),
        sprinter: t("riderTypes.sprinter"),
        anaerobic: t("riderTypes.anaerobic"),
        climber: t("riderTypes.climber"),
        timeTrialist: t("riderTypes.timeTrialist"),
      },
      riderTypeDetails: {
        allRounder: t("riderTypeDetails.allRounder"),
        sprinter: t("riderTypeDetails.sprinter"),
        anaerobic: t("riderTypeDetails.anaerobic"),
        climber: t("riderTypeDetails.climber"),
        timeTrialist: t("riderTypeDetails.timeTrialist"),
      },
      maleStandard: t("maleStandard"),
      femaleStandard: t("femaleStandard"),
      currentMeasured: t("currentMeasured"),
      viewChart: t("viewChart"),
      viewTable: t("viewTable"),
      tableMeasuredLegend: t("tableMeasuredLegend"),
      badgeExplanationAria: t("badgeExplanationAria"),
      badgeExplanationSubtitle: t("badgeExplanationSubtitle"),
      badgeBasisTitle: t("badgeBasisTitle"),
      badgeStrongestLabel: t("badgeStrongestLabel"),
      badgeWeakestLabel: t("badgeWeakestLabel"),
      badgeAdviceTitle: t("badgeAdviceTitle"),
      formatBasisBalanced: (params) => t("badgeBasisBalanced", params),
      formatBasisSpecialized: (params) => t("badgeBasisSpecialized", params),
      formatBasisPartial: (params) => t("badgeBasisPartial", params),
    }),
    [t, tProfile],
  );
}

export function PowerProfileBadgePopover({
  analysis,
  copy,
  align = "start",
}: {
  analysis: PowerProfileAnalysis;
  copy: PowerProfileCopy;
  align?: "start" | "center" | "end";
}) {
  const tierLabel = analysis.overallTierKey
    ? copy.tierLabels[analysis.overallTierKey]
    : null;
  const riderTypeLabel = analysis.riderType
    ? copy.riderTypes[analysis.riderType]
    : null;
  const badgeText =
    tierLabel && riderTypeLabel
      ? `${tierLabel} · ${riderTypeLabel}`
      : tierLabel ?? null;

  if (!badgeText || !tierLabel) return null;

  const strong = analysis.strongestDimension;
  const weak = analysis.weakestDimension;
  const hasPair =
    strong != null &&
    weak != null &&
    strong.key !== weak.key &&
    strong.wkg != null &&
    weak.wkg != null;

  const strongDimLabel = strong
    ? `${strong.key} ${copy.dimensionSubtitles[strong.key]}`
    : "";
  const weakDimLabel = weak
    ? `${weak.key} ${copy.dimensionSubtitles[weak.key]}`
    : "";

  const basisText = hasPair
    ? analysis.riderType === "allRounder" || !riderTypeLabel
      ? copy.formatBasisBalanced({
          overallTier: tierLabel,
          strongDim: strongDimLabel,
          strongWkg: strong.wkg!.toFixed(2),
          weakDim: weakDimLabel,
          weakWkg: weak.wkg!.toFixed(2),
        })
      : copy.formatBasisSpecialized({
          overallTier: tierLabel,
          strongDim: strongDimLabel,
          strongWkg: strong.wkg!.toFixed(2),
          weakDim: weakDimLabel,
          weakWkg: weak.wkg!.toFixed(2),
          riderType: riderTypeLabel,
        })
    : copy.formatBasisPartial({ overallTier: tierLabel });

  const adviceText = analysis.riderType
    ? copy.riderTypeDetails[analysis.riderType]
    : null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="power-profile-badge"
          aria-label={`${badgeText} — ${copy.badgeExplanationAria}`}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-badge bg-brand-soft px-2 py-1 text-caption font-medium text-brand-text transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{badgeText}</span>
          <HugeIcon
            icon={InformationCircleIcon}
            className="size-3.5 shrink-0 opacity-75"
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        sideOffset={6}
        collisionPadding={12}
        data-testid="power-profile-badge-popover"
        className="w-[min(22rem,calc(100vw-24px))] rounded-popover bg-popover p-4 text-popover-foreground shadow-popover"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">
                {badgeText}
              </span>
            </div>
            <p className="text-caption text-muted-foreground">
              {copy.badgeExplanationSubtitle}
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-control bg-surface p-3">
            <div className="text-caption font-semibold text-foreground">
              {copy.badgeBasisTitle}
            </div>
            <p className="text-caption leading-relaxed text-muted-foreground">
              {basisText}
            </p>
            {hasPair ? (
              <div className="flex flex-wrap items-center gap-2 pt-1 tabular-nums">
                <span className="inline-flex items-center gap-1 rounded-badge bg-success-soft px-2 py-1 text-caption font-medium text-success">
                  <span>{copy.badgeStrongestLabel}</span>
                  <span>
                    {strong.key} {strong.wkg!.toFixed(2)} W/kg
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption font-medium text-muted-foreground">
                  <span>{copy.badgeWeakestLabel}</span>
                  <span>
                    {weak.key} {weak.wkg!.toFixed(2)} W/kg
                  </span>
                </span>
              </div>
            ) : null}
          </div>

          {adviceText ? (
            <div className="flex flex-col gap-1">
              <div className="text-caption font-semibold text-foreground">
                {copy.badgeAdviceTitle}
              </div>
              <p className="text-caption leading-relaxed text-muted-foreground">
                {adviceText}
              </p>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function PurePowerProfileBandChart({
  analysis,
  copy,
  title,
  density = "page",
}: {
  analysis: PowerProfileAnalysis;
  copy: PowerProfileCopy;
  title: string;
  density?: "page" | "embedded";
}) {
  const palette = useChartPalette();
  const powerColor = palette.getMetricColor("power");
  const uid = useId().replace(/:/g, "");
  const gradId = `powerProfileFill-${uid}`;
  const isCompact = density === "embedded";
  const chartHeight = isCompact ? 164 : 192;

  const [activeKey, setActiveKey] = useState<PowerProfileDurationKey | null>(
    null,
  );
  const [svgHostEl, setSvgHostEl] = useState<HTMLDivElement | null>(null);
  const [svgWidth, setSvgWidth] = useState(isCompact ? 320 : 480);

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
  const padY = 12;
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
    <div className="flex flex-col gap-2">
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
              <stop offset="0%" stopColor={powerColor} stopOpacity={0.22} />
              <stop offset="100%" stopColor={powerColor} stopOpacity={0.02} />
            </linearGradient>
          </defs>

          {/* 9 soft borderless stepped capability bands */}
          {POWER_PROFILE_TIER_KEYS.map((tierKey, idx) => {
            const y = padY + idx * bandH;
            const opacity = idx % 2 === 0 ? 0.055 - idx * 0.004 : 0.025;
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

          {/* Subtle edge scale markers */}
          {!isCompact ? (
            <>
              <text
                x={padX + 6}
                y={padY + bandH * 0.72}
                fontSize={10}
                fill="currentColor"
                fillOpacity={0.42}
              >
                {copy.tierLabels.worldClass}
              </text>
              <text
                x={padX + 6}
                y={padY + bandH * 4.72}
                fontSize={10}
                fill="currentColor"
                fillOpacity={0.34}
              >
                {copy.tierLabels.good}
              </text>
              <text
                x={padX + 6}
                y={padY + bandH * 8.72}
                fontSize={10}
                fill="currentColor"
                fillOpacity={0.34}
              >
                {copy.tierLabels.untrained}
              </text>
            </>
          ) : null}

          {/* Subtle vertical column guide lines */}
          {anchorPoints.map((pt) => (
            <line
              key={`guide-${pt.key}`}
              x1={pt.x}
              x2={pt.x}
              y1={padY}
              y2={padY + plotH}
              stroke="currentColor"
              strokeOpacity={activeKey === pt.key ? 0.16 : 0.06}
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          ))}

          {/* Soft gradient fill under profile polyline */}
          {areaPath ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}

          {/* Highlighted profile polyline */}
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

          {/* Solid anchor dots + direct callout annotations */}
          {anchorPoints.map((pt) => {
            const isActive = activeKey === pt.key;
            const colW = plotW / POWER_PROFILE_DURATION_ORDER.length;
            const dimTierLabel = pt.dim.tierKey
              ? copy.tierLabels[pt.dim.tierKey]
              : null;
            const placeBelow = pt.y != null && pt.y < 52;
            const primaryY = pt.y != null ? (placeBelow ? pt.y + 18 : pt.y - 22) : 0;
            const secondaryY =
              pt.y != null ? (placeBelow ? pt.y + 30 : pt.y - 10) : 0;

            const primaryText =
              pt.dim.wkg != null
                ? isNarrowSvg
                  ? `${pt.dim.wkg.toFixed(2)}`
                  : dimTierLabel
                    ? `${pt.dim.wkg.toFixed(2)} W/kg · ${dimTierLabel}`
                    : `${pt.dim.wkg.toFixed(2)} W/kg`
                : null;
            const secondaryText =
              pt.dim.wkg != null
                ? isNarrowSvg
                  ? [
                      pt.dim.watts != null ? `${pt.dim.watts}W` : null,
                      dimTierLabel,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : pt.dim.watts != null
                    ? `${pt.dim.watts} W`
                    : null
                : null;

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
                        fillOpacity={0.18}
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
                    {primaryText ? (
                      <g
                        data-power-profile-callout={pt.key}
                        className="pointer-events-none"
                      >
                        <text
                          x={pt.x}
                          y={primaryY}
                          textAnchor="middle"
                          fontSize={isNarrowSvg ? 10 : 11}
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
                            fontSize={isNarrowSvg ? 9.5 : 10}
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
                    ) : null}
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

      {/* Bottom X-axis dimension labels aligned cleanly with the 4 anchor columns */}
      <div
        data-testid="power-profile-x-axis"
        className="grid grid-cols-4 gap-2 px-3"
      >
        {analysis.dimensions.map((dim) => {
          const isActive = activeKey === dim.key;
          return (
            <div
              key={dim.key}
              className={cn(
                "flex min-w-0 flex-col items-center text-center transition-opacity",
                activeKey && !isActive && "opacity-60",
              )}
            >
              <span className="text-caption font-semibold tabular-nums text-foreground">
                {dim.key}
              </span>
              <span className="max-w-full truncate text-caption text-muted-foreground">
                {copy.dimensionSubtitles[dim.key]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PurePowerProfileTable({
  analysis,
  copy,
}: {
  analysis: PowerProfileAnalysis;
  copy: PowerProfileCopy;
}) {
  return (
    <div className="@container rounded-control bg-surface/60 p-2">
      {/* Header row */}
      <div className="grid grid-cols-[minmax(60px,1.15fr)_repeat(4,minmax(0,1fr))] items-center gap-1 px-2 py-1 text-caption font-medium text-muted-foreground">
        <span className="truncate">
          {analysis.standard === "female"
            ? copy.femaleStandard
            : copy.maleStandard}
        </span>
        {POWER_PROFILE_DURATION_ORDER.map((k) => (
          <span key={k} className="px-2 text-right tabular-nums">
            {k}
          </span>
        ))}
      </div>

      {/* 9-tier Coggan standard matrix with per-cell inline measured highlights (Plan A) */}
      <div className="flex flex-col gap-1">
        {analysis.grid.map((row, rowIndex) => {
          const tierKey = POWER_PROFILE_TIER_KEYS[rowIndex]!;
          const isOverallRow = analysis.overallTierIndex === rowIndex;
          return (
            <div
              key={tierKey}
              data-tier-row={tierKey}
              className={cn(
                "grid grid-cols-[minmax(60px,1.15fr)_repeat(4,minmax(0,1fr))] items-center gap-1 rounded-control px-2 py-1 text-caption tabular-nums",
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
                {copy.tierLabels[tierKey]}
              </span>
              {POWER_PROFILE_DURATION_ORDER.map((k) => {
                const dim = analysis.dimensions.find((d) => d.key === k);
                const isMatchedCell =
                  analysis.hasWeight &&
                  dim?.tierIndex === rowIndex &&
                  dim.wkg != null;
                if (isMatchedCell && dim?.wkg != null) {
                  return (
                    <span
                      key={k}
                      data-matched-cell="true"
                      data-matched-key={k}
                      data-matched-tier={tierKey}
                      className="flex justify-end"
                    >
                      <span
                        title={`${dim.wkg.toFixed(2)} W/kg${dim.watts != null ? ` · ${dim.watts}W` : ""} / ${row[k].toFixed(2)}`}
                        className="inline-flex flex-col items-end rounded-control bg-brand-soft px-2 py-1 text-right leading-tight"
                      >
                        <span className="font-semibold text-brand-text">
                          {dim.wkg.toFixed(2)}
                        </span>
                        <span className="whitespace-nowrap text-caption text-brand-text/75">
                          {dim.watts != null ? (
                            <>
                              <span>{dim.watts}W</span>
                              <span className="hidden @min-[460px]:inline">
                                {" / "}
                                {row[k].toFixed(2)}
                              </span>
                            </>
                          ) : (
                            <span>/ {row[k].toFixed(2)}</span>
                          )}
                        </span>
                      </span>
                    </span>
                  );
                }

                return (
                  <span key={k} className="flex justify-end">
                    <span className="px-2">{row[k].toFixed(2)}</span>
                  </span>
                );
              })}
            </div>
          );
        })}
      </div>

      {analysis.hasWeight && analysis.hasAnyData ? (
        <div
          data-testid="power-profile-table-legend"
          className="mt-2 flex items-center gap-2 px-2 text-caption text-muted-foreground"
        >
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 shrink-0 rounded-full bg-brand"
          />
          <span>{copy.tableMeasuredLegend}</span>
        </div>
      ) : null}
    </div>
  );
}
