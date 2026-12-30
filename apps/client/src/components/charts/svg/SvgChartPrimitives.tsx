"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface ChartSize {
  width: number;
  height: number;
}

/**
 * Measures a chart container via ResizeObserver while providing stable
 * fallback dimensions for SSR and jsdom unit tests.
 */
export function useSvgChartSize(
  fallbackWidth = 480,
  fallbackHeight = 200,
): {
  ref: React.RefObject<HTMLDivElement | null>;
  size: ChartSize;
  measured: boolean;
} {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = React.useState<ChartSize | null>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = (w: number, h: number) => {
      const nextW = Math.max(0, Math.floor(w));
      const nextH = Math.max(0, Math.floor(h));
      if (nextW <= 0 || nextH <= 0) return;
      setMeasured((prev) =>
        prev && prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH },
      );
    };
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      update(rect.width, rect.height);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return {
    ref,
    size: measured ?? { width: fallbackWidth, height: fallbackHeight },
    measured: measured !== null,
  };
}

export function computeNiceTicks(
  minVal: number,
  maxVal: number,
  targetCount = 4,
  integerOnly = false,
): { min: number; max: number; ticks: number[] } {
  let lo = Number.isFinite(minVal) ? minVal : 0;
  let hi = Number.isFinite(maxVal) ? maxVal : 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) {
    if (lo === 0) {
      hi = 1;
    } else {
      const delta = Math.abs(lo) * 0.1 || 1;
      lo -= delta;
      hi += delta;
    }
  }

  const count = Math.max(2, targetCount);
  const rawStep = (hi - lo) / (count - 1);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(rawStep, 1e-9)));
  const normalized = rawStep / magnitude;
  let stepFactor = 10;
  if (normalized <= 1) stepFactor = 1;
  else if (normalized <= 2) stepFactor = 2;
  else if (normalized <= 2.5) stepFactor = 2.5;
  else if (normalized <= 5) stepFactor = 5;

  let step = stepFactor * magnitude;
  if (integerOnly && step < 1) {
    step = 1;
  }

  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  const maxIterations = 20;
  for (let i = 0; i <= maxIterations; i++) {
    const value = Number((niceMin + i * step).toPrecision(12));
    ticks.push(Object.is(value, -0) ? 0 : value);
    if (value >= niceMax - step * 1e-6) break;
  }
  return {
    min: ticks[0] ?? niceMin,
    max: ticks[ticks.length - 1] ?? niceMax,
    ticks,
  };
}

export interface SvgPoint {
  x: number;
  y: number;
}

/**
 * Generates a linear SVG path, splitting into separate subpaths across null gaps.
 */
export function buildLinearPath(points: Array<SvgPoint | null>): string {
  const segments: string[] = [];
  let current: SvgPoint[] = [];
  for (const pt of points) {
    if (pt == null || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      if (current.length > 0) {
        segments.push(
          current
            .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
            .join(" "),
        );
        current = [];
      }
      continue;
    }
    current.push(pt);
  }
  if (current.length > 0) {
    segments.push(
      current
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" "),
    );
  }
  return segments.join(" ");
}

function buildMonotoneSegment(pts: SvgPoint[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    return `M${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
  }
  if (pts.length === 2) {
    return `M${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)} L${pts[1].x.toFixed(2)},${pts[1].y.toFixed(2)}`;
  }

  const n = pts.length;
  const dx: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    slopes[i] = dx[i] !== 0 ? (pts[i + 1].y - pts[i].y) / dx[i] : 0;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] =
        (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  let d = `M${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3;
    const cp1x = pts[i].x + step;
    const cp1y = pts[i].y + tangents[i] * step;
    const cp2x = pts[i + 1].x - step;
    const cp2y = pts[i + 1].y - tangents[i + 1] * step;
    d += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${pts[i + 1].x.toFixed(2)},${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

/**
 * Generates a Fritsch-Carlson monotone cubic spline SVG path across non-null runs.
 */
export function buildMonotonePath(points: Array<SvgPoint | null>): string {
  const runs: SvgPoint[][] = [];
  let current: SvgPoint[] = [];
  for (const pt of points) {
    if (pt == null || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      continue;
    }
    current.push(pt);
  }
  if (current.length > 0) runs.push(current);
  return runs.map(buildMonotoneSegment).join(" ");
}

/**
 * Generates a closed area SVG path from a series down to a baseline Y (or lower curve).
 */
export function buildAreaPath(
  points: Array<SvgPoint | null>,
  baselineY: number,
  monotone = true,
): string {
  const runs: SvgPoint[][] = [];
  let current: SvgPoint[] = [];
  for (const pt of points) {
    if (pt == null || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      continue;
    }
    current.push(pt);
  }
  if (current.length > 0) runs.push(current);

  return runs
    .filter((run) => run.length >= 2)
    .map((run) => {
      const top = monotone
        ? buildMonotoneSegment(run)
        : run
            .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
            .join(" ");
      const last = run[run.length - 1];
      const first = run[0];
      return `${top} L${last.x.toFixed(2)},${baselineY.toFixed(2)} L${first.x.toFixed(2)},${baselineY.toFixed(2)} Z`;
    })
    .join(" ");
}

/**
 * Generates a closed band SVG path between an upper curve and a lower curve.
 */
export function buildBandAreaPath(
  points: Array<{ x: number; yHigh: number; yLow: number } | null>,
  monotone = true,
): string {
  const runs: Array<Array<{ x: number; yHigh: number; yLow: number }>> = [];
  let current: Array<{ x: number; yHigh: number; yLow: number }> = [];
  for (const pt of points) {
    if (
      pt == null ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.yHigh) ||
      !Number.isFinite(pt.yLow)
    ) {
      if (current.length > 0) {
        runs.push(current);
        current = [];
      }
      continue;
    }
    current.push(pt);
  }
  if (current.length > 0) runs.push(current);

  return runs
    .filter((run) => run.length >= 2)
    .map((run) => {
      const upperPts = run.map((p) => ({ x: p.x, y: p.yHigh }));
      const lowerPts = [...run].reverse().map((p) => ({ x: p.x, y: p.yLow }));
      const upper = monotone
        ? buildMonotoneSegment(upperPts)
        : buildLinearPath(upperPts);
      const lowerRaw = monotone
        ? buildMonotoneSegment(lowerPts)
        : buildLinearPath(lowerPts);
      const lower = lowerRaw.replace(/^M/, "L");
      return `${upper} ${lower} Z`;
    })
    .join(" ");
}

/**
 * Generates a rounded-corner bar path supporting per-corner radii [tl, tr, br, bl].
 */
export function buildRoundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: [number, number, number, number] = [0, 0, 0, 0],
): string {
  if (width <= 0 || height <= 0) return "";
  const [rawTl, rawTr, rawBr, rawBl] = radii;
  const maxR = Math.min(width / 2, height / 2);
  const tl = Math.max(0, Math.min(rawTl, maxR));
  const tr = Math.max(0, Math.min(rawTr, maxR));
  const br = Math.max(0, Math.min(rawBr, maxR));
  const bl = Math.max(0, Math.min(rawBl, maxR));

  return [
    `M${(x + tl).toFixed(2)},${y.toFixed(2)}`,
    `L${(x + width - tr).toFixed(2)},${y.toFixed(2)}`,
    tr > 0
      ? `Q${(x + width).toFixed(2)},${y.toFixed(2)} ${(x + width).toFixed(2)},${(y + tr).toFixed(2)}`
      : "",
    `L${(x + width).toFixed(2)},${(y + height - br).toFixed(2)}`,
    br > 0
      ? `Q${(x + width).toFixed(2)},${(y + height).toFixed(2)} ${(x + width - br).toFixed(2)},${(y + height).toFixed(2)}`
      : "",
    `L${(x + bl).toFixed(2)},${(y + height).toFixed(2)}`,
    bl > 0
      ? `Q${x.toFixed(2)},${(y + height).toFixed(2)} ${x.toFixed(2)},${(y + height - bl).toFixed(2)}`
      : "",
    `L${x.toFixed(2)},${(y + tl).toFixed(2)}`,
    tl > 0
      ? `Q${x.toFixed(2)},${y.toFixed(2)} ${(x + tl).toFixed(2)},${y.toFixed(2)}`
      : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Selects evenly spaced category label indices that fit cleanly without overlapping.
 */
export function selectTickIndices(
  count: number,
  availableWidth: number,
  minGapPx = 48,
  preserveEnd = false,
): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const maxTicks = Math.max(2, Math.floor(availableWidth / Math.max(24, minGapPx)));
  if (count <= maxTicks) {
    return Array.from({ length: count }, (_, i) => i);
  }
  const step = Math.ceil((count - 1) / (maxTicks - 1));
  const result: number[] = [];
  for (let i = 0; i < count; i += step) {
    result.push(i);
  }
  if (preserveEnd && result[result.length - 1] !== count - 1) {
    if (count - 1 - result[result.length - 1] < step * 0.5 && result.length > 1) {
      result[result.length - 1] = count - 1;
    } else {
      result.push(count - 1);
    }
  }
  return result;
}

export function SvgTooltipPortal({
  x,
  y,
  containerWidth,
  containerHeight,
  children,
  className,
}: {
  x: number;
  y: number;
  containerWidth: number;
  containerHeight: number;
  children: React.ReactNode;
  className?: string;
}) {
  if (children == null) return null;
  const placeLeft = x > containerWidth * 0.55;
  // Transform percentages resolve against the tooltip, including translated labels and units.
  const anchorX = placeLeft ? `${x - 12}px - 100%` : `${x + 12}px`;
  const clampedX = `clamp(8px, ${anchorX}, ${containerWidth - 8}px - 100%)`;
  const clampedY = `clamp(8px, ${y}px, ${containerHeight - 8}px - 100%)`;

  return (
    <div
      data-chart-tooltip=""
      className={cn(
        "pointer-events-none absolute top-0 left-0 z-20",
        className,
      )}
      style={{
        maxWidth: "calc(100% - 16px)",
        transform: `translate3d(${clampedX}, ${clampedY}, 0)`,
      }}
    >
      {children}
    </div>
  );
}
