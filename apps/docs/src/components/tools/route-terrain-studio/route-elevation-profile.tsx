"use client";

import { SampleTooltip } from "@/components/tools/sample-tooltip";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  buildElevationProfileModel,
  formatDistanceM,
  formatElevationM,
  formatGradePct,
  formatPaceSecPerKm,
  type ElevationGradientTone,
  type ProjectedTrack,
} from "@/lib/route-terrain";

export type RouteElevationProfileLabels = {
  sliderAriaLabel: string;
  readoutGrade: string;
};
type RouteElevationProfileProps = {
  projected: ProjectedTrack;
  scrubIndex: number | null;
  boundary: HTMLDivElement | null;
  aboveScale: boolean;
  onScrubChange: (index: number | null) => void;
  onRendered?: (info: {
    pointCount: number;
    hasElevationVariation: boolean;
  }) => void;
  onScrubIntent?: (modality: "mouse" | "touch" | "keyboard") => void;
  lang: string;
  labels: RouteElevationProfileLabels;
};

const TONE_CSS_VAR: Record<ElevationGradientTone, string> = {
  flat: "var(--muted-foreground)",
  uphill: "var(--chart-warning)",
  downhill: "var(--chart-fitness)",
};

function profileGeometry(projected: ProjectedTrack) {
  const model = buildElevationProfileModel(projected);
  if (!model) return null;
  const x = model.xNorm.map((v) => v * 100);
  const y = model.yNorm.map((v) => v * 96);
  const line = x.map((v, i) => (i ? "L" : "M") + v + "," + y[i]).join("");
  return {
    span: model.spanM,
    x,
    y,
    line,
    low: model.lowIndex,
    high: model.highIndex,
    hasElevationVariation: model.hasElevationVariation,
    grades: model.grades,
    stops: model.stops.map((stop) => ({
      offset: stop.offset,
      color: TONE_CSS_VAR[stop.tone],
      opacity: stop.opacity,
    })),
    ticks: model.ticks,
  };
}

export function RouteElevationProfile({
  projected,
  scrubIndex,
  boundary,
  aboveScale,
  onScrubChange,
  onRendered,
  onScrubIntent,
  lang,
  labels,
}: RouteElevationProfileProps) {
  const gradient = useId();
  const dragging = useRef(false);
  const pointerInteractingRef = useRef(false);
  const activeScrubModalityRef = useRef<Set<"mouse" | "touch" | "keyboard">>(
    new Set(),
  );
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const g = useMemo(() => profileGeometry(projected), [projected]);
  const { points } = projected;
  const index = scrubIndex ?? g?.high ?? 0;
  const point = points[index];
  const hasRenderedPlot = Boolean(g && point && g.span > 0);
  const hasElevationVariation = g?.hasElevationVariation ?? false;

  useEffect(() => {
    if (!hasRenderedPlot) return;
    onRendered?.({
      pointCount: points.length,
      hasElevationVariation,
    });
  }, [hasElevationVariation, hasRenderedPlot, onRendered, points.length]);

  const emitScrubIntent = (modality: "mouse" | "touch" | "keyboard") => {
    if (activeScrubModalityRef.current.has(modality)) return;
    activeScrubModalityRef.current.add(modality);
    onScrubIntent?.(modality);
  };

  function scrub(event: React.PointerEvent<HTMLDivElement>) {
    if (!g) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const target = (100 * (event.clientX - bounds.left)) / bounds.width;
    let lo = 0,
      hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (g.x[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    onScrubChange(
      lo > 0 && Math.abs(g.x[lo - 1] - target) < Math.abs(g.x[lo] - target)
        ? lo - 1
        : lo,
    );
    emitScrubIntent(event.pointerType === "touch" ? "touch" : "mouse");
  }
  if (!g || !point || g.span <= 0) return null;
  const readings = [
    formatDistanceM(point.distanceM, lang),
    formatElevationM(point.elevationM, lang),
    labels.readoutGrade +
      " " +
      (g.grades[index] == null ? "—" : formatGradePct(g.grades[index], lang)),
    point.paceSecPerKm == null ? "—" : formatPaceSecPerKm(point.paceSecPerKm),
  ];
  const readout = readings.join(" · ");
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={labels.sliderAriaLabel}
      aria-valuemin={0}
      aria-valuemax={points.length - 1}
      aria-valuenow={index}
      aria-valuetext={readout}
      data-keyboard-focus={keyboardFocused ? "true" : undefined}
      className="relative cursor-crosshair touch-pan-y select-none bg-card text-foreground outline-none data-[keyboard-focus=true]:ring-2 data-[keyboard-focus=true]:ring-inset data-[keyboard-focus=true]:ring-foreground/35"
      onPointerDown={(e) => {
        pointerInteractingRef.current = true;
        setKeyboardFocused(false);
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        scrub(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current || e.pointerType === "mouse") scrub(e);
      }}
      onPointerUp={(e) => {
        dragging.current = false;
        if (e.pointerType === "touch") {
          activeScrubModalityRef.current.delete("touch");
        }
      }}
      onPointerCancel={() => {
        dragging.current = false;
        activeScrubModalityRef.current.clear();
        onScrubChange(null);
      }}
      onPointerLeave={(e) => {
        if (!dragging.current && e.pointerType === "mouse") {
          activeScrubModalityRef.current.delete("mouse");
          onScrubChange(null);
        }
      }}
      onFocus={() => {
        if (!pointerInteractingRef.current) setKeyboardFocused(true);
      }}
      onBlur={() => {
        pointerInteractingRef.current = false;
        activeScrubModalityRef.current.delete("keyboard");
        setKeyboardFocused(false);
        onScrubChange(null);
      }}
      onKeyDown={(e) => {
        setKeyboardFocused(true);
        const step = e.shiftKey
          ? Math.max(1, Math.round(points.length / 20))
          : 1;
        if (e.key === "Home") {
          onScrubChange(0);
          emitScrubIntent("keyboard");
        } else if (e.key === "End") {
          onScrubChange(points.length - 1);
          emitScrubIntent("keyboard");
        } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          onScrubChange(Math.min(points.length - 1, index + step));
          emitScrubIntent("keyboard");
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          onScrubChange(Math.max(0, index - step));
          emitScrubIntent("keyboard");
        } else if (e.key === "Escape") {
          activeScrubModalityRef.current.delete("keyboard");
          onScrubChange(null);
        } else return;
        e.preventDefault();
      }}
    >
      <div className="relative h-36 sm:h-40">
        <svg
          className="absolute inset-0 size-full"
          viewBox="0 0 100 176"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradient}>
              {g.stops.map((stop) => (
                <stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.color}
                  stopOpacity={stop.opacity}
                />
              ))}
            </linearGradient>
          </defs>
          <rect
            width="100"
            height="176"
            fillOpacity=".18"
            fill={`url(#${gradient})`}
          />
          <g transform="translate(0 36)">
            <path
              d={g.line + "L100,140 L0,140 Z"}
              fill={`url(#${gradient})`}
              fillOpacity=".75"
            />
            <path
              d={g.line}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </svg>
        {[g.high, ...(g.hasElevationVariation ? [g.low] : [])].map((i, j) => (
          <div key={i}>
            <span
              className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-xs bg-card/85 px-1 text-caption font-semibold leading-4 tabular-nums backdrop-blur-[2px]"
              style={{
                left: `clamp(3.5rem, ${g.x[i]}%, 100% - 3.5rem)`,
                ...(j ? { bottom: "8px" } : { top: "8px" }),
              }}
            >
              {j ? "↓" : "↑"} {formatElevationM(points[i].elevationM, lang)}
            </span>
            <span
              className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-card"
              style={{
                left: `clamp(5px, ${g.x[i]}%, 100% - 5px)`,
                top: ((36 + g.y[i]) * 100) / 176 + "%",
              }}
            />
          </div>
        ))}
        {scrubIndex != null && (
          <div
            className="pointer-events-none absolute inset-y-0 w-px bg-foreground/50"
            style={{ left: g.x[index] + "%" }}
          >
            <span
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-2 ring-card"
              style={{ top: ((36 + g.y[index]) * 100) / 176 + "%" }}
            />
          </div>
        )}
      </div>
      {scrubIndex != null && (
        <SampleTooltip
          onDismiss={() => onScrubChange(null)}
          percent={g.x[index]}
          boundary={boundary}
          aboveScale={aboveScale}
        >
          {readings.map((reading, i) => (
            <span key={i}>{reading}</span>
          ))}
        </SampleTooltip>
      )}
      <div className="flex justify-between px-3 py-2 text-xs tabular-nums text-muted-foreground">
        {g.ticks.map((tick) => (
          <span
            key={tick.ratio}
            className={
              tick.ratio === 0.25 || tick.ratio === 0.75
                ? "hidden sm:inline"
                : ""
            }
          >
            {formatDistanceM(tick.distanceM, lang)}
          </span>
        ))}
      </div>
    </div>
  );
}
