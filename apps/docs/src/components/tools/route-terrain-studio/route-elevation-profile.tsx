"use client";

import { useCallback, useMemo, useRef } from "react";
import {
  deriveSmoothedGrades,
  formatDistanceM,
  formatElevationM,
  formatGradePct,
  formatHeartRateBpm,
  formatPaceSecPerKm,
  formatPowerW,
  type DetectedClimb,
  type ProjectedTrack,
  type RouteProfileOverlayMode,
  type RouteStudioThemeId,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";

export type RouteElevationProfileLabels = {
  title: string;
  sliderAriaLabel: string;
  overlayLabel: string;
  overlayNone: string;
  overlayHeartRate: string;
  overlayPace: string;
  readoutGrade: string;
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
const VIEWBOX_H = 128;
const PAD_LEFT = 4;
const PAD_RIGHT = 4;
const PAD_TOP = 14;
const PAD_BOTTOM = 20;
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
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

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

  const elevPadding = Math.max(4, projected.elevationRangeM * 0.14);
  const minElevPlot = projected.minElevationM - elevPadding * 0.45;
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

  const readoutTokens = [
    formatDistanceM(activePoint?.distanceM, lang),
    projected.elevationAvailable
      ? formatElevationM(activePoint?.elevationM, lang)
      : null,
    activeGrade !== null
      ? `${labels.readoutGrade} ${formatGradePct(activeGrade, lang)}`
      : null,
    hasPace && activePace !== null ? formatPaceSecPerKm(activePace) : null,
    hasHeartRate && activePoint?.heartRateBpm
      ? formatHeartRateBpm(activePoint.heartRateBpm, lang)
      : null,
    hasPower && activePoint?.powerW
      ? formatPowerW(activePoint.powerW, lang)
      : null,
  ].filter(Boolean);

  const sliderValueText = activePoint
    ? `${formatDistanceM(activePoint.distanceM, lang)} · ${formatElevationM(activePoint.elevationM, lang)}`
    : "";

  const accentHex =
    themeId === "mangaInk"
      ? "#E11D48"
      : themeId === "animeCel"
        ? "#F05A28"
        : "#D9480F";

  return (
    <div className="pt-1">
      {/* Crisp editorial header strip matching Vert view.png */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-neutral-500 dark:text-neutral-400">
          <span className="font-semibold uppercase tracking-[0.08em] text-[#1B2A3A] dark:text-neutral-200">
            {labels.title}
          </span>
          {projected.elevationAvailable ? (
            <span className="tabular-nums">
              {formatElevationM(projected.minElevationM, lang)}–
              {formatElevationM(projected.maxElevationM, lang)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-medium tabular-nums text-[#1B2A3A] dark:text-neutral-100">
            {readoutTokens.join(" · ")}
          </span>

          {overlayOptions.length > 1 ? (
            <div
              role="group"
              aria-label={labels.overlayLabel}
              className="inline-flex items-center rounded-xs border border-neutral-200 bg-neutral-100/70 p-0.5 dark:border-border dark:bg-white/[0.04]"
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
                      "rounded-xs px-2 py-0.5 font-sans text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/50",
                      active
                        ? "bg-white text-[#1B2A3A] shadow-xs dark:bg-neutral-800 dark:text-white"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* Monochrome crisp SVG elevation strip */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={labels.sliderAriaLabel}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, points.length - 1)}
        aria-valuenow={activeIndex}
        aria-valuetext={sliderValueText}
        onKeyDown={handleKeyDown}
        className="rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/60 dark:focus-visible:ring-white/50"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
          className="h-[118px] w-full touch-none select-none overflow-visible"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Subtle base paper strip */}
          <rect
            x={PAD_LEFT}
            y={PAD_TOP}
            width={PLOT_W}
            height={PLOT_H}
            className="fill-[#EEF1F5]/75 dark:fill-white/[0.03]"
          />

          {/* Shaded numbered climb columns (matching Vert view.png) */}
          {climbs.map((climb) => {
            const x1 = xForDistance(climb.startDistanceM);
            const x2 = xForDistance(climb.endDistanceM);
            const w = Math.max(4, x2 - x1);
            return (
              <g key={climb.id}>
                <rect
                  x={x1}
                  y={PAD_TOP}
                  width={w}
                  height={PLOT_H}
                  className="fill-[#1B2A3A]/[0.07] dark:fill-white/[0.07]"
                />
                <text
                  x={x1 + 5}
                  y={PAD_TOP + 12}
                  textAnchor="start"
                  className="fill-[#5B6875] font-mono text-[10px] font-semibold dark:fill-neutral-400"
                >
                  {climb.id}
                </text>
              </g>
            );
          })}

          {/* Crisp monochrome ink fill (~11% ink) & 2px elevation stroke */}
          {areaPath ? (
            <path
              d={areaPath}
              className="fill-[#1B2A3A]/[0.11] dark:fill-white/[0.12]"
            />
          ) : null}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              className="stroke-[#1B2A3A] dark:stroke-neutral-200"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Optional Heart Rate or Pace telemetry overlay */}
          {overlayPath ? (
            <path
              d={overlayPath}
              fill="none"
              stroke={overlayMode === "heartRate" ? "#C2410C" : "#3B6E8C"}
              strokeWidth="1.4"
              strokeOpacity="0.82"
              strokeDasharray="4 2.5"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Sharp vermilion vertical scrub line + white-ringed dot */}
          <line
            x1={activeX}
            x2={activeX}
            y1={PAD_TOP}
            y2={PAD_TOP + PLOT_H}
            stroke={accentHex}
            strokeWidth="1.5"
          />
          <circle
            cx={activeX}
            cy={activeY}
            r="4.8"
            fill={accentHex}
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />

          {/* Distance X-axis ticks */}
          {distanceTicks.map((tick, idx) => (
            <text
              key={idx}
              x={tick.x}
              y={VIEWBOX_H - 3}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === distanceTicks.length - 1
                    ? "end"
                    : "middle"
              }
              className="fill-[#64717F] font-mono text-[10px] dark:fill-neutral-400"
            >
              {tick.label}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
