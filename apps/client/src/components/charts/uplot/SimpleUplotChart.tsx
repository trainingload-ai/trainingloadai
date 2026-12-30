"use client";

import * as React from "react";
import uPlot from "uplot";
import UplotReact from "uplot-react";
import "uplot/dist/uPlot.min.css";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { cn } from "@/lib/utils";
import { insetPlotRange } from "./plot-labels";
import { DEFAULT_AXIS_FONT } from "./uPlotConfig";

export interface SimpleUplotSeries {
  key: string;
  label?: string;
  values: Array<number | null>;
  type?: "line" | "area" | "bars";
  scale?: "y" | "y2";
  color: string;
  barColors?: Array<string | undefined>;
  barOpacities?: Array<number | undefined>;
  fillOpacity?: number;
  gradientBottomOpacity?: number;
  width?: number;
  dash?: number[];
  spanGaps?: boolean;
  showPoints?: boolean;
  pointSize?: number;
  barMaxWidth?: number;
  barRadius?: number;
  barWidthFactor?: number;
  spline?: boolean;
}

export interface SimpleUplotYAxisConfig {
  side?: "left" | "right" | "inner" | "none";
  domain?:
    | [number | "auto", number | "auto"]
    | ((min: number, max: number) => [number, number]);
  reversed?: boolean;
  ticks?: number[];
  tickCount?: number;
  formatTick?: (value: number) => string;
  size?: number;
  showGrid?: boolean;
  gridDash?: number[];
}

export interface SimpleUplotYBand {
  y1: number;
  y2: number;
  fill: string;
  opacity?: number;
  scale?: "y" | "y2";
}

export interface SimpleUplotXBand {
  x1: number;
  x2: number;
  fill: string;
  opacity?: number;
}

export interface SimpleUplotRefLine {
  y?: number;
  x?: number;
  stroke: string;
  width?: number;
  dash?: number[];
  opacity?: number;
  label?: string;
  labelAlign?: "left" | "right";
  scale?: "y" | "y2";
}

export interface SimpleUplotChartProps {
  xValues: number[];
  xLabels?: string[];
  formatXTick?: (value: number, idx?: number) => string;
  xTime?: boolean;
  hideXAxis?: boolean;
  xAxisSize?: number;
  xAxisSpace?: number;
  series: SimpleUplotSeries[];
  yAxis?: SimpleUplotYAxisConfig;
  y2Axis?: SimpleUplotYAxisConfig;
  yBands?: SimpleUplotYBand[];
  xBands?: SimpleUplotXBand[];
  refLines?: SimpleUplotRefLine[];
  padding?: [number, number, number, number];
  syncKey?: string;
  renderTooltip?: (idx: number) => React.ReactNode;
  showTooltip?: boolean;
  onHoverIndexChange?: (idx: number | null) => void;
  onClickIndex?: (idx: number) => void;
  className?: string;
  ariaLabel?: string;
  testId?: string;
}

function resolveColorFromElement(
  rawColor: string,
  element: HTMLElement | null,
  fallback: string = tokenPalette["slate-500"],
): string {
  const trimmed = rawColor.trim();
  if (!trimmed) return fallback;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return trimmed;
  }
  const target = element ?? document.documentElement;
  const styles = window.getComputedStyle(target);

  const varMatch = trimmed.match(/^var\((--[^,)]+)(?:,\s*([^)]+))?\)$/);
  if (varMatch) {
    const resolved = styles.getPropertyValue(varMatch[1]).trim();
    if (resolved) {
      return resolveColorFromElement(resolved, target, fallback);
    }
    return varMatch[2]?.trim() || fallback;
  }

  if (trimmed === "currentColor") {
    return styles.color || fallback;
  }

  // Handle Tailwind raw HSL channel variables (e.g. "240 5% 64.9%")
  if (/^\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%$/.test(trimmed)) {
    return `hsl(${trimmed})`;
  }

  return trimmed;
}

function canRenderCanvas(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  if (
    typeof navigator !== "undefined" &&
    /jsdom/i.test(navigator.userAgent)
  ) {
    return false;
  }
  return true;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  topRadius: number,
  bottomRadius: number,
) {
  const rTop = Math.max(0, Math.min(topRadius, w / 2, h / 2));
  const rBot = Math.max(0, Math.min(bottomRadius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rTop, y);
  ctx.lineTo(x + w - rTop, y);
  if (rTop > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rTop);
  ctx.lineTo(x + w, y + h - rBot);
  if (rBot > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rBot, y + h);
  ctx.lineTo(x + rBot, y + h);
  if (rBot > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rBot);
  ctx.lineTo(x, y + rTop);
  if (rTop > 0) ctx.quadraticCurveTo(x, y, x + rTop, y);
  ctx.closePath();
}

function buildYScaleRange(
  cfg: SimpleUplotYAxisConfig | undefined,
): uPlot.Scale["range"] | undefined {
  if (!cfg?.domain) return undefined;
  const domain = cfg.domain;
  return (_u: uPlot, min: number, max: number) => {
    const safeMin = Number.isFinite(min) ? min : 0;
    const safeMax = Number.isFinite(max) ? max : 1;
    if (typeof domain === "function") {
      return domain(safeMin, safeMax);
    }
    const lo = domain[0] === "auto" ? safeMin : domain[0];
    const hi = domain[1] === "auto" ? safeMax : domain[1];
    if (lo === hi) {
      return [lo, hi + 1];
    }
    return [lo, hi];
  };
}

export function SimpleUplotChart({
  xValues,
  xLabels,
  formatXTick,
  xTime = false,
  hideXAxis = false,
  xAxisSize = 24,
  xAxisSpace,
  series,
  yAxis,
  y2Axis,
  yBands,
  xBands,
  refLines,
  padding,
  syncKey,
  renderTooltip,
  showTooltip = true,
  onHoverIndexChange,
  onClickIndex,
  className,
  ariaLabel,
  testId,
}: SimpleUplotChartProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  const [themeRevision, setThemeRevision] = React.useState(0);
  const [hoverState, setHoverState] = React.useState<{
    idx: number;
    left: number;
    top: number;
  } | null>(null);

  const onHoverRef = React.useRef(onHoverIndexChange);
  onHoverRef.current = onHoverIndexChange;
  const onClickRef = React.useRef(onClickIndex);
  onClickRef.current = onClickIndex;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.max(0, Math.floor(entry.contentRect.width));
      const nextHeight = Math.max(0, Math.floor(entry.contentRect.height));
      if (nextWidth <= 0 || nextHeight <= 0) return;
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      setThemeRevision((rev) => rev + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return () => observer.disconnect();
  }, []);

  const hasBarSeries = series.some((s) => s.type === "bars");

  const data = React.useMemo<uPlot.AlignedData>(() => {
    const aligned: Array<Array<number | null>> = [xValues];
    for (const s of series) {
      aligned.push(s.values);
    }
    return aligned as uPlot.AlignedData;
  }, [series, xValues]);

  const options = React.useMemo<uPlot.Options | null>(() => {
    void themeRevision;
    if (size.width <= 0 || size.height <= 0 || xValues.length === 0) {
      return null;
    }

    const el = containerRef.current;
    const resolve = (c: string, fallback?: string) =>
      resolveColorFromElement(c, el, fallback);
    const mutedFg = resolve("var(--muted-foreground)", tokenPalette["slate-500"]);
    const gridColor = resolve("var(--chart-grid)", tokenPalette["slate-300"]);
    const cardBg = resolve("var(--card)", tokenPalette["white"]);

    const ySide = yAxis?.side ?? "left";
    const hasY2 = Boolean(y2Axis) || series.some((s) => s.scale === "y2");
    const y2Side = y2Axis?.side ?? "none";

    const barSeriesList = series
      .map((s, idx) => ({ spec: s, dataIndex: idx + 1 }))
      .filter((entry) => entry.spec.type === "bars");

    const plugins: uPlot.Plugin[] = [];

    // Background bands (yBands + xBands) drawn beneath series
    if ((yBands && yBands.length > 0) || (xBands && xBands.length > 0)) {
      plugins.push({
        hooks: {
          drawAxes: [
            (u) => {
              const ctx = u.ctx;
              const { left, top, width, height } = u.bbox;
              ctx.save();
              ctx.beginPath();
              ctx.rect(left, top, width, height);
              ctx.clip();

              if (xBands) {
                for (const band of xBands) {
                  const px1 = u.valToPos(band.x1, "x", true);
                  const px2 = u.valToPos(band.x2, "x", true);
                  const bx = Math.min(px1, px2);
                  const bw = Math.abs(px2 - px1);
                  if (bw <= 0) continue;
                  ctx.globalAlpha = band.opacity ?? 0.08;
                  ctx.fillStyle = resolve(band.fill);
                  ctx.fillRect(bx, top, bw, height);
                }
              }

              if (yBands) {
                for (const band of yBands) {
                  const scaleKey = band.scale ?? "y";
                  if (!u.scales[scaleKey]) continue;
                  const py1 = u.valToPos(band.y1, scaleKey, true);
                  const py2 = u.valToPos(band.y2, scaleKey, true);
                  const by = Math.min(py1, py2);
                  const bh = Math.abs(py2 - py1);
                  if (bh <= 0) continue;
                  ctx.globalAlpha = band.opacity ?? 0.12;
                  ctx.fillStyle = resolve(band.fill);
                  ctx.fillRect(left, by, width, bh);
                }
              }

              ctx.restore();
            },
          ],
        },
      });
    }

    // Custom bar renderer supporting rounded corners, gradients, and per-point colors
    if (barSeriesList.length > 0) {
      plugins.push({
        hooks: {
          drawSeries: [
            (u, seriesIdx) => {
              const barEntry = barSeriesList.find(
                (entry) => entry.dataIndex === seriesIdx,
              );
              if (!barEntry) return;
              const { spec } = barEntry;
              const scaleKey = spec.scale ?? "y";
              const yScale = u.scales[scaleKey];
              if (!yScale) return;

              const vals = u.data[seriesIdx] as Array<number | null>;
              const xs = u.data[0] as number[];
              if (!xs.length) return;

              const ctx = u.ctx;
              const { left, top, width, height } = u.bbox;
              const pxRatio =
                (typeof window !== "undefined" && window.devicePixelRatio) || 1;
              const baseColor = resolve(spec.color);
              const zeroVal =
                (yScale.min ?? 0) <= 0 && (yScale.max ?? 0) >= 0
                  ? 0
                  : (yScale.min ?? 0);
              const zeroY = Math.max(
                top,
                Math.min(top + height, u.valToPos(zeroVal, scaleKey, true)),
              );

              let stepPx = width / Math.max(1, xs.length);
              if (xs.length >= 2) {
                const p0 = u.valToPos(xs[0], "x", true);
                const p1 = u.valToPos(xs[1], "x", true);
                stepPx = Math.abs(p1 - p0);
              }

              const factor = spec.barWidthFactor ?? 0.62;
              const maxW = (spec.barMaxWidth ?? 20) * pxRatio;
              const barW = Math.max(2 * pxRatio, Math.min(maxW, stepPx * factor));
              const radius = (spec.barRadius ?? 3) * pxRatio;

              ctx.save();
              ctx.beginPath();
              ctx.rect(left, top, width, height);
              ctx.clip();

              for (let i = 0; i < xs.length; i++) {
                const v = vals[i];
                if (v == null || !Number.isFinite(v)) continue;
                const cx = u.valToPos(xs[i], "x", true);
                const vy = u.valToPos(v, scaleKey, true);
                const barTop = Math.min(vy, zeroY);
                const barH = Math.max(1 * pxRatio, Math.abs(vy - zeroY));
                const barX = cx - barW / 2;

                const ptColor = spec.barColors?.[i]
                  ? resolve(spec.barColors[i]!)
                  : baseColor;
                const ptOpacity =
                  spec.barOpacities?.[i] ?? spec.fillOpacity ?? 0.85;

                const isNegative = v < zeroVal;
                if (spec.gradientBottomOpacity != null) {
                  // Fade towards the baseline for both signs, including per-point colors.
                  const fadeGrad = ctx.createLinearGradient(
                    0,
                    isNegative ? barTop + barH : barTop,
                    0,
                    isNegative ? barTop : barTop + barH,
                  );
                  fadeGrad.addColorStop(
                    0,
                    `color-mix(in srgb, ${ptColor} ${Math.round(ptOpacity * 100)}%, transparent)`,
                  );
                  fadeGrad.addColorStop(
                    1,
                    `color-mix(in srgb, ${ptColor} ${Math.round(spec.gradientBottomOpacity * 100)}%, transparent)`,
                  );
                  ctx.globalAlpha = 1;
                  ctx.fillStyle = fadeGrad;
                } else {
                  ctx.globalAlpha = ptOpacity;
                  ctx.fillStyle = ptColor;
                }

                drawRoundedRectPath(
                  ctx,
                  barX,
                  barTop,
                  barW,
                  barH,
                  isNegative ? 1 * pxRatio : radius,
                  isNegative ? radius : 1 * pxRatio,
                );
                ctx.fill();
              }
              ctx.restore();
            },
          ],
        },
      });
    }

    // Reference lines + optional labels
    if (refLines && refLines.length > 0) {
      plugins.push({
        hooks: {
          draw: [
            (u) => {
              const ctx = u.ctx;
              const { left, top, width, height } = u.bbox;
              const pxRatio =
                (typeof window !== "undefined" && window.devicePixelRatio) || 1;
              ctx.save();
              ctx.beginPath();
              ctx.rect(left, top, width, height);
              ctx.clip();

              for (const line of refLines) {
                const stroke = resolve(line.stroke);
                ctx.save();
                ctx.strokeStyle = stroke;
                ctx.globalAlpha = line.opacity ?? 0.65;
                ctx.lineWidth = (line.width ?? 1) * pxRatio;
                if (line.dash?.length) {
                  ctx.setLineDash(line.dash.map((d) => d * pxRatio));
                }

                if (line.y != null && Number.isFinite(line.y)) {
                  const scaleKey = line.scale ?? "y";
                  const py = u.valToPos(line.y, scaleKey, true);
                  if (py >= top && py <= top + height) {
                    ctx.beginPath();
                    ctx.moveTo(left, py);
                    ctx.lineTo(left + width, py);
                    ctx.stroke();

                    if (line.label) {
                      ctx.setLineDash([]);
                      ctx.globalAlpha = 0.95;
                      ctx.fillStyle = stroke;
                      ctx.font = `600 ${Math.round(11 * pxRatio)}px system-ui, -apple-system, sans-serif`;
                      const alignRight = line.labelAlign === "right";
                      ctx.textAlign = alignRight ? "right" : "left";
                      ctx.textBaseline = "bottom";
                      const tx = alignRight
                        ? left + width - 6 * pxRatio
                        : left + 6 * pxRatio;
                      const ty = Math.max(
                        top + 14 * pxRatio,
                        py - 4 * pxRatio,
                      );
                      ctx.fillText(line.label, tx, ty);
                    }
                  }
                } else if (line.x != null && Number.isFinite(line.x)) {
                  const px = u.valToPos(line.x, "x", true);
                  if (px >= left && px <= left + width) {
                    ctx.beginPath();
                    ctx.moveTo(px, top);
                    ctx.lineTo(px, top + height);
                    ctx.stroke();
                  }
                }
                ctx.restore();
              }

              ctx.restore();
            },
          ],
        },
      });
    }

    // Inner Y-axis labels plugin (mirrors Recharts <YAxis mirror />)
    if (ySide === "inner") {
      plugins.push({
        hooks: {
          draw: [
            (u) => {
              const yScale = u.scales.y;
              if (!yScale || yScale.min == null || yScale.max == null) return;
              const ctx = u.ctx;
              const { left, top, height } = u.bbox;
              const pxRatio =
                (typeof window !== "undefined" && window.devicePixelRatio) || 1;
              const ticks =
                yAxis?.ticks ??
                (() => {
                  const count = yAxis?.tickCount ?? 4;
                  const min = yScale.min!;
                  const max = yScale.max!;
                  const span = Math.max(1e-6, max - min);
                  return Array.from(
                    { length: count },
                    (_, i) => min + (span * i) / Math.max(1, count - 1),
                  );
                })();

              ctx.save();
              ctx.fillStyle = mutedFg;
              ctx.globalAlpha = 0.72;
              ctx.font = `${Math.round(10 * pxRatio)}px system-ui, -apple-system, sans-serif`;
              ctx.textAlign = "left";
              const seen = new Set<string>();
              const labelCenters: number[] = [];
              // In short panels, reserve room for the zero baseline first.
              const orderedTicks = ticks.includes(0)
                ? [0, ...ticks.filter((tick) => tick !== 0)]
                : ticks;
              for (const tickVal of orderedTicks) {
                const py = u.valToPos(tickVal, "y", true);
                if (py < top - 2 || py > top + height + 2) continue;
                const text = yAxis?.formatTick
                  ? yAxis.formatTick(tickVal)
                  : Number.isInteger(tickVal)
                    ? String(tickVal)
                    : tickVal.toFixed(1);
                if (!text || seen.has(text)) continue;
                const nearTop = py - top < 14 * pxRatio;
                const center = py + (nearTop ? 8 : -8) * pxRatio;
                if (labelCenters.some((y) => Math.abs(y - center) < 12 * pxRatio)) continue;
                seen.add(text);
                labelCenters.push(center);
                ctx.textBaseline = "middle";
                ctx.fillText(text, left + 4 * pxRatio, center);
              }
              ctx.restore();
            },
          ],
        },
      });
    }

    // Tooltip & hover/click synchronization plugin
    plugins.push({
      hooks: {
        init: [
          (u) => {
            const overEl = u.over;
            const handleLeave = () => {
              setHoverState(null);
              onHoverRef.current?.(null);
            };
            const handleClick = () => {
              const idx = u.cursor.idx;
              if (idx != null && onClickRef.current) {
                onClickRef.current(idx);
              }
            };
            overEl.addEventListener("mouseleave", handleLeave);
            overEl.addEventListener("touchend", handleLeave);
            overEl.addEventListener("click", handleClick);
            (overEl as unknown as { __tlCleanup?: () => void }).__tlCleanup =
              () => {
                overEl.removeEventListener("mouseleave", handleLeave);
                overEl.removeEventListener("touchend", handleLeave);
                overEl.removeEventListener("click", handleClick);
              };
          },
        ],
        destroy: [
          (u) => {
            (
              u.over as unknown as { __tlCleanup?: () => void }
            ).__tlCleanup?.();
          },
        ],
        setCursor: [
          (u) => {
            const idx = u.cursor.idx;
            const cLeft = u.cursor.left;
            const cTop = u.cursor.top;
            if (idx == null || cLeft == null || cTop == null || cLeft < 0) {
              setHoverState(null);
              onHoverRef.current?.(null);
              return;
            }
            const wrapEl = containerRef.current;
            if (!wrapEl) return;
            const overRect = u.over.getBoundingClientRect();
            const wrapRect = wrapEl.getBoundingClientRect();
            const left = overRect.left - wrapRect.left + cLeft;
            const top = overRect.top - wrapRect.top + cTop;
            setHoverState((prev) =>
              prev &&
              prev.idx === idx &&
              Math.abs(prev.left - left) < 2 &&
              Math.abs(prev.top - top) < 2
                ? prev
                : { idx, left, top },
            );
            onHoverRef.current?.(idx);
          },
        ],
      },
    });

    const scales: uPlot.Scales = {
      x: {
        time: xTime,
        range: (_u, min, max) => {
          if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
          if (hasBarSeries) {
            const step =
              xValues.length >= 2
                ? Math.max(1e-6, Math.abs(xValues[1] - xValues[0]))
                : 1;
            min -= step * 0.5;
            max += step * 0.5;
          } else if (min === max) {
            return [min - 0.5, max + 0.5];
          }
          // Both PMC panels must use the same time scale for synced tooltips.
          return ySide === "inner"
            ? insetPlotRange([min, max], size.width - resolvedPadding[1] - resolvedPadding[3] - 6, 30, "left")
            : [min, max];
        },
      },
      y: {
        auto: true,
        dir: yAxis?.reversed ? -1 : 1,
        range: buildYScaleRange(yAxis),
      },
    };

    if (hasY2) {
      scales.y2 = {
        auto: true,
        dir: y2Axis?.reversed ? -1 : 1,
        range: buildYScaleRange(y2Axis),
      };
    }

    const xAxisConfig: uPlot.Axis = {
      show: !hideXAxis,
      stroke: mutedFg,
      grid: { show: false },
      ticks: { show: false },
      font: DEFAULT_AXIS_FONT,
      size: hideXAxis ? 0 : xAxisSize,
      space: xAxisSpace ?? (size.width < 360 ? 52 : 64),
      splits:
        xLabels && xLabels.length <= 12
          ? () => xValues
          : undefined,
      values: (_u, vals) =>
        vals.map((v) => {
          if (xLabels) {
            const idx = Math.round(v);
            if (Math.abs(v - idx) > 0.01) return "";
            const label = xLabels[idx] ?? "";
            return formatXTick ? formatXTick(v, idx) : label;
          }
          return formatXTick ? formatXTick(v) : String(v);
        }),
    };

    const yAxisConfig: uPlot.Axis = {
      scale: "y",
      side: ySide === "right" ? 1 : 3,
      show: ySide !== "none",
      stroke: mutedFg,
      grid: {
        show: yAxis?.showGrid !== false,
        stroke: gridColor,
        width: 1,
        dash: yAxis?.gridDash ?? [3, 3],
      },
      ticks: { show: false },
      font: DEFAULT_AXIS_FONT,
      size:
        ySide === "inner" || ySide === "none" ? 6 : (yAxis?.size ?? 40),
      splits: yAxis?.ticks
        ? () => yAxis.ticks!
        : yAxis?.tickCount
          ? (u) => {
              const min = u.scales.y?.min ?? 0;
              const max = u.scales.y?.max ?? 1;
              const count = Math.max(2, yAxis.tickCount!);
              const step = (max - min) / (count - 1);
              return Array.from({ length: count }, (_, i) => min + i * step);
            }
          : undefined,
      values:
        ySide === "inner" || ySide === "none"
          ? () => []
          : (_u, vals) =>
              vals.map((v) =>
                yAxis?.formatTick
                  ? yAxis.formatTick(v)
                  : Number.isInteger(v)
                    ? String(v)
                    : v.toFixed(1),
              ),
    };

    const axes: uPlot.Axis[] = [xAxisConfig, yAxisConfig];

    if (hasY2) {
      axes.push({
        scale: "y2",
        side: y2Side === "left" ? 3 : 1,
        show: y2Side !== "none",
        stroke: mutedFg,
        grid: { show: false },
        ticks: { show: false },
        font: DEFAULT_AXIS_FONT,
        size: y2Side === "none" ? 0 : (y2Axis?.size ?? 44),
        values:
          y2Side === "none"
            ? () => []
            : (_u, vals) =>
                vals.map((v) =>
                  y2Axis?.formatTick
                    ? y2Axis.formatTick(v)
                    : Number.isInteger(v)
                      ? String(v)
                      : v.toFixed(1),
                ),
      });
    }

    const uSeries: uPlot.Series[] = [
      {},
      ...series.map((s): uPlot.Series => {
        const stroke = resolve(s.color);
        if (s.type === "bars") {
          return {
            label: s.label ?? s.key,
            scale: s.scale ?? "y",
            stroke,
            width: 0,
            paths: () => null,
            points: { show: false },
          };
        }

        const finiteCount = s.values.filter(
          (v) => v != null && Number.isFinite(v),
        ).length;
        const useSpline = Boolean(s.spline) && finiteCount >= 3;
        const isolatedPointIndices =
          !(s.spanGaps ?? false) && !s.showPoints
            ? s.values.reduce<number[]>((acc, value, index) => {
                if (value == null || !Number.isFinite(value)) return acc;
                const prev = index > 0 ? s.values[index - 1] : null;
                const next =
                  index + 1 < s.values.length ? s.values[index + 1] : null;
                const hasPrev = prev != null && Number.isFinite(prev);
                const hasNext = next != null && Number.isFinite(next);
                if (!hasPrev && !hasNext) acc.push(index);
                return acc;
              }, [])
            : [];
        const hasIsolatedPoints = isolatedPointIndices.length > 0;

        const fill: uPlot.Series.Fill | undefined =
          s.type === "area"
            ? (u) => {
                const { top, height } = u.bbox;
                if (!height) return stroke;
                const grad = u.ctx.createLinearGradient(0, top, 0, top + height);
                const topAlpha = Math.round((s.fillOpacity ?? 0.2) * 100);
                const botAlpha = Math.round(
                  (s.gradientBottomOpacity ?? 0) * 100,
                );
                grad.addColorStop(
                  0,
                  `color-mix(in srgb, ${stroke} ${topAlpha}%, transparent)`,
                );
                grad.addColorStop(
                  1,
                  `color-mix(in srgb, ${stroke} ${botAlpha}%, transparent)`,
                );
                return grad;
              }
            : undefined;

        return {
          label: s.label ?? s.key,
          scale: s.scale ?? "y",
          stroke,
          width: s.width ?? 2,
          dash: s.dash,
          fill,
          spanGaps: s.spanGaps ?? false,
          paths: useSpline ? uPlot.paths.spline!() : undefined,
          points: s.showPoints
            ? {
                show: true,
                size: s.pointSize ?? 6,
                fill: stroke,
                stroke: cardBg,
                width: 1.5,
              }
            : hasIsolatedPoints
              ? {
                  show: true,
                  size: s.pointSize ?? 6,
                  fill: stroke,
                  stroke: cardBg,
                  width: 1.5,
                  filter: () => isolatedPointIndices,
                }
              : {
                  show: false,
                  size: 7,
                  fill: stroke,
                  stroke: cardBg,
                  width: 2,
                },
        };
      }),
    ];

    const resolvedPadding: [number, number, number, number] = padding ?? [
      10,
      ySide === "right" || y2Side === "right" ? 8 : 10,
      hideXAxis ? 2 : 4,
      ySide === "inner" || ySide === "none" ? 4 : 4,
    ];

    return {
      width: size.width,
      height: size.height,
      padding: resolvedPadding,
      legend: { show: false },
      cursor: {
        y: false,
        drag: { x: false, y: false },
        sync: syncKey ? { key: syncKey } : undefined,
        points: {
          show: true,
          size: 7,
          stroke: cardBg,
          width: 2,
        },
      },
      scales,
      axes,
      series: uSeries,
      plugins,
    };
  }, [
    hasBarSeries,
    hideXAxis,
    padding,
    refLines,
    series,
    size.height,
    size.width,
    syncKey,
    themeRevision,
    xAxisSize,
    xAxisSpace,
    xBands,
    xLabels,
    xTime,
    xValues,
    formatXTick,
    y2Axis,
    yAxis,
    yBands,
  ]);

  const tooltipContent =
    showTooltip && hoverState && renderTooltip
      ? renderTooltip(hoverState.idx)
      : null;

  const isRightSide = hoverState ? hoverState.left > size.width / 2 : false;
  const tooltipLeft = hoverState
    ? isRightSide
      ? Math.max(8, hoverState.left - 12)
      : Math.min(Math.max(8, size.width - 8), hoverState.left + 12)
    : 0;
  const tooltipTop = hoverState
    ? Math.max(8, Math.min(Math.max(8, size.height - 56), hoverState.top - 12))
    : 0;

  return (
    <div
      ref={containerRef}
      data-uplot-chart="true"
      data-testid={testId}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      className={cn(
        "relative h-full w-full min-h-0 min-w-0 select-none tabular-nums",
        onClickIndex && "cursor-pointer",
        className,
      )}
    >
      {canRenderCanvas() && options ? (
        <UplotReact options={options} data={data} />
      ) : null}

      {tooltipContent && hoverState ? (
        <div
          data-chart-tooltip=""
          className="pointer-events-none absolute top-0 left-0 z-20"
          style={{
            transform: isRightSide
              ? `translate3d(${tooltipLeft}px, ${tooltipTop}px, 0) translateX(-100%)`
              : `translate3d(${tooltipLeft}px, ${tooltipTop}px, 0)`,
          }}
        >
          {tooltipContent}
        </div>
      ) : null}
    </div>
  );
}
