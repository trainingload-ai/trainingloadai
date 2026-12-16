"use client";

import { useCallback, useId, useMemo, useRef } from "react";
import { Mountain } from "lucide-react";
import {
  deriveSmoothedGrades,
  formatDistanceM,
  formatElevationM,
  formatGradePct,
  formatHeartRateBpm,
  formatPaceSecPerKm,
  formatPowerW,
  ROUTE_STUDIO_THEMES,
  type DetectedClimb,
  type ProjectedTrack,
  type RouteProfileOverlayMode,
  type RouteStudioThemeId,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";

export type RouteElevationProfileLabels = {
  title: string;
  scrubHint: string;
  sliderAriaLabel: string;
  overlayLabel: string;
  overlayNone: string;
  overlayHeartRate: string;
  overlayPace: string;
  climbBadge: string;
  climbTooltip: string;
  readoutDistance: string;
  readoutElevation: string;
  readoutGrade: string;
  readoutPace: string;
  readoutHeartRate: string;
  readoutPower: string;
};

type RouteElevationProfileProps = {
  projected: ProjectedTrack;
  climbs: DetectedClimb[];
  themeId: RouteStudioThemeId;
  overlayMode: RouteProfileOverlayMode;
  onOverlayChange: (mode: RouteProfileOverlayMode) => void;
  scrubIndex: number | null;
  onScrubChange: (index: number | null) => void;
  lang: string;
  labels: RouteElevationProfileLabels;
};

const VIEWBOX_W = 920;
const VIEWBOX_H = 152;
const PAD_LEFT = 46;
const PAD_RIGHT = 14;
const PAD_TOP = 18;
const PAD_BOTTOM = 24;
const PLOT_W = VIEWBOX_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = VIEWBOX_H - PAD_TOP - PAD_BOTTOM;

export function RouteElevationProfile({
  projected,
  climbs,
  themeId,
  overlayMode,
  onOverlayChange,
  scrubIndex,
  onScrubChange,
  lang,
  labels,
}: RouteElevationProfileProps) {
  const gradientId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);
  const theme = ROUTE_STUDIO_THEMES[themeId];

  const points = projected.points;
  const grades = useMemo(() => deriveSmoothedGrades(points), [points]);

  const hasHeartRate = useMemo(
    () =>
      points.filter(
        (p) =>
          typeof p.heartRateBpm === "number" &&
          Number.isFinite(p.heartRateBpm) &&
          p.heartRateBpm >= 35,
      ).length >= 2,
    [points],
  );

  const hasPace = useMemo(
    () =>
      points.filter((p) => {
        const pace =
          typeof p.paceSecPerKm === "number" && Number.isFinite(p.paceSecPerKm)
            ? p.paceSecPerKm
            : typeof p.speedMps === "number" && p.speedMps >= 0.45
              ? 1000 / p.speedMps
              : null;
        return pace !== null && pace >= 90 && pace <= 1500;
      }).length >= 2,
    [points],
  );

  const hasPower = useMemo(
    () =>
      points.filter(
        (p) =>
          typeof p.powerW === "number" &&
          Number.isFinite(p.powerW) &&
          p.powerW >= 10,
      ).length >= 2,
    [points],
  );

  const startDist = points[0]?.distanceM ?? 0;
  const endDist = points[points.length - 1]?.distanceM ?? 1;
  const distSpan = Math.max(1, endDist - startDist);

  // Pad elevation scale nicely so flat runs stay readable instead of amplifying 1m noise
  const elevPadding = Math.max(4, projected.elevationRangeM * 0.12);
  const minElevPlot = projected.minElevationM - elevPadding * 0.4;
  const maxElevPlot = projected.maxElevationM + elevPadding;
  const elevPlotSpan = Math.max(8, maxElevPlot - minElevPlot);

  const xForDistance = useCallback(
    (distanceM: number) =>
      PAD_LEFT + ((distanceM - startDist) / distSpan) * PLOT_W,
    [distSpan, startDist],
  );

  const yForElevation = useCallback(
    (elevationM: number) =>
      PAD_TOP + (1 - (elevationM - minElevPlot) / elevPlotSpan) * PLOT_H,
    [elevPlotSpan, minElevPlot],
  );

  const { areaPath, linePath, overlayPath } = useMemo(() => {
    if (points.length < 2) {
      return { areaPath: "", linePath: "", overlayPath: "" };
    }

    const step = Math.max(1, Math.floor(points.length / 360));
    const sampled: number[] = [];
    for (let i = 0; i < points.length; i += step) sampled.push(i);
    if (sampled[sampled.length - 1] !== points.length - 1) {
      sampled.push(points.length - 1);
    }

    const lineParts: string[] = [];
    for (let s = 0; s < sampled.length; s += 1) {
      const pt = points[sampled[s]];
      const x = xForDistance(pt.distanceM);
      const y = yForElevation(pt.elevationM);
      lineParts.push(`${s === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const line = lineParts.join(" ");
    const baseY = PAD_TOP + PLOT_H;
    const area = `${line} L${xForDistance(points[points.length - 1].distanceM).toFixed(1)},${baseY} L${xForDistance(points[0].distanceM).toFixed(1)},${baseY} Z`;

    let overlay = "";
    if (overlayMode !== "none") {
      const rawValues = sampled.map((idx) => {
        const pt = points[idx];
        if (overlayMode === "heartRate") {
          return typeof pt.heartRateBpm === "number" &&
            Number.isFinite(pt.heartRateBpm) &&
            pt.heartRateBpm >= 35
            ? pt.heartRateBpm
            : null;
        }
        const pace =
          typeof pt.paceSecPerKm === "number" && Number.isFinite(pt.paceSecPerKm)
            ? pt.paceSecPerKm
            : typeof pt.speedMps === "number" && pt.speedMps >= 0.45
              ? 1000 / pt.speedMps
              : null;
        return pace !== null && pace >= 90 && pace <= 1500 ? pace : null;
      });
      const finite = rawValues.filter((v): v is number => v !== null);
      if (finite.length >= 2) {
        const sorted = finite.toSorted((a, b) => a - b);
        const lo = sorted[Math.floor((sorted.length - 1) * 0.05)];
        const hi = sorted[Math.floor((sorted.length - 1) * 0.95)];
        const span = Math.max(1, hi - lo);
        const parts: string[] = [];
        let open = false;
        for (let s = 0; s < sampled.length; s += 1) {
          const val = rawValues[s];
          if (val === null) {
            open = false;
            continue;
          }
          // For pace, faster (smaller sec/km) plots higher on chart
          const norm =
            overlayMode === "pace"
              ? Math.min(1, Math.max(0, (hi - val) / span))
              : Math.min(1, Math.max(0, (val - lo) / span));
          const x = xForDistance(points[sampled[s]].distanceM);
          const y = PAD_TOP + (1 - norm) * PLOT_H;
          parts.push(`${open ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`);
          open = true;
        }
        overlay = parts.join(" ");
      }
    }

    return { areaPath: area, linePath: line, overlayPath: overlay };
  }, [overlayMode, points, xForDistance, yForElevation]);

  const indexFromClientX = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || points.length < 2) return 0;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const relX = ((clientX - rect.left) / rect.width) * VIEWBOX_W;
      const clampedPlot = Math.min(PLOT_W, Math.max(0, relX - PAD_LEFT));
      const targetDist = startDist + (clampedPlot / PLOT_W) * distSpan;

      // Binary search nearest point by cumulative distance
      let lo = 0;
      let hi = points.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].distanceM < targetDist) lo = mid + 1;
        else hi = mid;
      }
      if (
        lo > 0 &&
        Math.abs(points[lo - 1].distanceM - targetDist) <
          Math.abs(points[lo].distanceM - targetDist)
      ) {
        return lo - 1;
      }
      return lo;
    },
    [distSpan, points, startDist],
  );

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    onScrubChange(indexFromClientX(event.clientX));
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (draggingRef.current || event.pointerType === "mouse") {
      onScrubChange(indexFromClientX(event.clientX));
    }
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (points.length < 2) return;
    const step = event.shiftKey
      ? Math.max(1, Math.round(points.length / 20))
      : Math.max(1, Math.round(points.length / 120));
    const current = scrubIndex ?? 0;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      onScrubChange(Math.min(points.length - 1, current + step));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      onScrubChange(Math.max(0, current - step));
    } else if (event.key === "Home") {
      event.preventDefault();
      onScrubChange(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onScrubChange(points.length - 1);
    } else if (event.key === "Escape") {
      onScrubChange(null);
    }
  };

  const activeIndex = scrubIndex ?? projected.summitIndex;
  const activePoint = points[activeIndex] ?? points[0];
  const activeGrade = grades[activeIndex] ?? null;
  const activePace =
    typeof activePoint?.paceSecPerKm === "number" &&
    Number.isFinite(activePoint.paceSecPerKm) &&
    activePoint.paceSecPerKm >= 90 &&
    activePoint.paceSecPerKm <= 1500
      ? activePoint.paceSecPerKm
      : typeof activePoint?.speedMps === "number" && activePoint.speedMps >= 0.45
        ? 1000 / activePoint.speedMps
        : null;

  const activeX = activePoint ? xForDistance(activePoint.distanceM) : PAD_LEFT;
  const activeY = activePoint ? yForElevation(activePoint.elevationM) : PAD_TOP;

  const distanceTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    x: PAD_LEFT + ratio * PLOT_W,
    label: formatDistanceM(startDist + ratio * distSpan, lang),
  }));

  const overlayCandidates: Array<{
    mode: RouteProfileOverlayMode;
    label: string;
    available: boolean;
  }> = [
    { mode: "none", label: labels.overlayNone, available: true },
    { mode: "heartRate", label: labels.overlayHeartRate, available: hasHeartRate },
    { mode: "pace", label: labels.overlayPace, available: hasPace },
  ];
  const overlayOptions = overlayCandidates.filter((item) => item.available);

  const sliderValueText = activePoint
    ? `${formatDistanceM(activePoint.distanceM, lang)} · ${formatElevationM(activePoint.elevationM, lang)}`
    : "";

  return (
    <div className="rounded-compact border border-neutral-200 bg-white p-3.5 dark:border-border dark:bg-card sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mountain
            aria-hidden="true"
            className="size-4 text-emerald-600 dark:text-emerald-400"
          />
          <span className="text-xs font-bold text-neutral-900 dark:text-white">
            {labels.title}
          </span>
          <span className="hidden text-[11px] text-neutral-500 dark:text-neutral-400 sm:inline">
            {labels.scrubHint}
          </span>
        </div>

        {overlayOptions.length > 1 ? (
          <div
            role="group"
            aria-label={labels.overlayLabel}
            className="inline-flex items-center rounded-compact border border-neutral-200 bg-neutral-100/80 p-0.5 dark:border-border dark:bg-white/[0.04]"
          >
            {overlayOptions.map((item) => {
              const active = overlayMode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onOverlayChange(item.mode)}
                  className={cn(
                    "rounded-xs px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                    active
                      ? "bg-white text-neutral-950 shadow-xs dark:bg-neutral-800 dark:text-white"
                      : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Live telemetry readout strip */}
      <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xs border border-neutral-200/80 bg-neutral-50/80 px-3 py-2 text-xs dark:border-border dark:bg-white/[0.025] sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            {labels.readoutDistance}
          </dt>
          <dd className="font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
            {formatDistanceM(activePoint?.distanceM, lang)}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            {labels.readoutElevation}
          </dt>
          <dd className="font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
            {projected.elevationAvailable
              ? formatElevationM(activePoint?.elevationM, lang)
              : "--"}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            {labels.readoutGrade}
          </dt>
          <dd className="font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
            {formatGradePct(activeGrade, lang)}
          </dd>
        </div>
        {hasPace ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {labels.readoutPace}
            </dt>
            <dd className="font-mono font-bold tabular-nums text-neutral-950 dark:text-white">
              {formatPaceSecPerKm(activePace)}
            </dd>
          </div>
        ) : null}
        {hasHeartRate ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {labels.readoutHeartRate}
            </dt>
            <dd className="font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
              {formatHeartRateBpm(activePoint?.heartRateBpm, lang)}
            </dd>
          </div>
        ) : null}
        {hasPower ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {labels.readoutPower}
            </dt>
            <dd className="font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {formatPowerW(activePoint?.powerW, lang)}
            </dd>
          </div>
        ) : null}
      </dl>

      {/* Keyboard-accessible interactive scrubbing canvas */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={labels.sliderAriaLabel}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, points.length - 1)}
        aria-valuenow={activeIndex}
        aria-valuetext={sliderValueText}
        onKeyDown={handleKeyDown}
        className="mt-2.5 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
          className="h-[144px] w-full touch-none select-none overflow-visible"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={theme.profileStroke} stopOpacity="0.32" />
              <stop offset="100%" stopColor={theme.profileStroke} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal reference gridlines */}
          {[0, 0.5, 1].map((ratio) => {
            const y = PAD_TOP + ratio * PLOT_H;
            const elevVal = maxElevPlot - ratio * elevPlotSpan;
            return (
              <g key={ratio}>
                <line
                  x1={PAD_LEFT}
                  x2={PAD_LEFT + PLOT_W}
                  y1={y}
                  y2={y}
                  className="stroke-neutral-200 dark:stroke-white/10"
                  strokeDasharray="3 4"
                  strokeWidth="1"
                />
                <text
                  x={PAD_LEFT - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-400 font-mono text-[10px]"
                >
                  {projected.elevationAvailable
                    ? `${Math.round(elevVal)}m`
                    : ""}
                </text>
              </g>
            );
          })}

          {/* Shaded numbered climbs */}
          {climbs.map((climb) => {
            const x1 = xForDistance(climb.startDistanceM);
            const x2 = xForDistance(climb.endDistanceM);
            const w = Math.max(4, x2 - x1);
            const midX = x1 + w / 2;
            return (
              <g key={climb.id}>
                <rect
                  x={x1}
                  y={PAD_TOP}
                  width={w}
                  height={PLOT_H}
                  fill={theme.profileClimbFill}
                />
                <text
                  x={midX}
                  y={PAD_TOP + 11}
                  textAnchor="middle"
                  fill={theme.profileClimbStroke}
                  className="font-mono text-[10px] font-bold"
                >
                  #{climb.id}
                </text>
              </g>
            );
          })}

          {/* Elevation area & curve */}
          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke={theme.profileStroke}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Optional Heart Rate or Pace overlay line */}
          {overlayPath ? (
            <path
              d={overlayPath}
              fill="none"
              stroke={overlayMode === "heartRate" ? "#F43F5E" : "#38BDF8"}
              strokeWidth="1.6"
              strokeOpacity="0.88"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Active scrub hairline & dot */}
          <line
            x1={activeX}
            x2={activeX}
            y1={PAD_TOP}
            y2={PAD_TOP + PLOT_H}
            stroke={theme.scrubMarkerHex}
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
          <circle
            cx={activeX}
            cy={activeY}
            r="5.5"
            fill={theme.scrubMarkerHex}
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />

          {/* Distance X-axis ticks */}
          {distanceTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.x}
              y={VIEWBOX_H - 5}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === distanceTicks.length - 1
                    ? "end"
                    : "middle"
              }
              className="fill-neutral-400 font-mono text-[10px]"
            >
              {tick.label}
            </text>
          ))}
        </svg>
      </div>

      {/* Clickable numbered climb pills when climbs exist */}
      {climbs.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {climbs.map((climb) => (
            <button
              key={climb.id}
              type="button"
              onClick={() => onScrubChange(climb.endIndex)}
              title={labels.climbTooltip
                .replace("{id}", String(climb.id))
                .replace("{gain}", formatElevationM(climb.gainM, lang))
                .replace("{avgGrade}", formatGradePct(climb.avgGradePct, lang))
                .replace("{maxGrade}", formatGradePct(climb.maxGradePct, lang))}
              className="inline-flex items-center gap-1.5 rounded-xs border border-amber-500/25 bg-amber-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 dark:text-amber-200"
            >
              <span>
                {labels.climbBadge.replace("{id}", String(climb.id))}
              </span>
              <span className="opacity-80">
                +{climb.gainM}m · {climb.avgGradePct.toFixed(1)}%
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
