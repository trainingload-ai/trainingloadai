/**
 * Pure 2D vector Joy-Division / Unknown Pleasures hidden-line ridgeline renderer
 * for Night Ridge posters.
 *
 * Technique adapted from geekplux/vert `src/poster/ridges.ts` (MIT License):
 * 64 back-to-front parallel terrain slices filled underneath with the deep navy
 * paper color so front peaks occlude rear lines, with front-to-back opacity fade
 * and a multi-pass glowing amber route draped on top.
 */
import { sampleHeightfield, smoothHeightfield } from "./terrarium";
import {
  rgbTupleToCss,
  ROUTE_STUDIO_THEMES,
  sampleThemeMetricRgb,
} from "./themes";
import type {
  MetricScale,
  ProjectedTrack,
  RouteColorMode,
  TerrainHeightfield,
} from "./types";

export function renderNightRidgeVectorToContext(
  ctx: CanvasRenderingContext2D,
  options: {
    projected: ProjectedTrack;
    heightfield: TerrainHeightfield;
    exaggeration: number;
    colorMode: RouteColorMode;
    metricScale: MetricScale | null;
    x: number;
    y: number;
    width: number;
    height: number;
    lineScale?: number;
  },
): void {
  const {
    projected,
    heightfield: rawField,
    exaggeration,
    colorMode,
    metricScale,
    x,
    y,
    width,
    height,
    lineScale = 1,
  } = options;

  const theme = ROUTE_STUDIO_THEMES.nightRidge;
  const field = smoothHeightfield(rawField, 2);

  const rowCount = 62;
  const colSamples = 140;
  const skew = 0.085;
  const elevRange = Math.max(field.maxElevationM - field.minElevationM, 1);

  // Subtle horizontal & vertical padding inside the box
  const padX = width * 0.05;
  const padTop = height * 0.14;
  const padBottom = height * 0.06;
  const usableW = width - padX * 2;
  const usableH = height - padTop - padBottom;
  const skewPx = usableW * skew;
  const rowDrawW = usableW - skewPx;

  // Lift height proportional to exaggeration (boosted slightly so ridges read like sculptural strata)
  const reliefBoost = projected.isFlat ? 0.035 : 0.17;
  const liftScalePx = usableH * reliefBoost * Math.min(2.6, Math.max(0.8, exaggeration * 0.85));

  const projectPoint = (xM: number, zM: number, elevM: number) => {
    const u = (xM - field.minX) / Math.max(field.maxX - field.minX, 1e-6);
    const v = (zM - field.minZ) / Math.max(field.maxZ - field.minZ, 1e-6); // 0 = north (back), 1 = south (front)
    const rowOffsetX = (1 - v) * skewPx;
    const baseScreenY = y + padTop + v * usableH;
    const elevNorm = (elevM - field.minElevationM) / elevRange;
    return {
      sx: x + padX + rowOffsetX + u * rowDrawW,
      sy: baseScreenY - elevNorm * liftScalePx,
      baseScreenY,
    };
  };

  ctx.save();

  // Draw 62 rows back (north, v=0) to front (south, v=1)
  for (let r = 0; r < rowCount; r += 1) {
    const v = r / (rowCount - 1);
    const zM = field.minZ + v * (field.maxZ - field.minZ);
    const opacity = 0.16 + 0.74 * (v ** 1.15);

    const rowPts: Array<{ sx: number; sy: number }> = [];
    let rowBaseY = y + padTop + v * usableH;
    for (let c = 0; c < colSamples; c += 1) {
      const u = c / (colSamples - 1);
      const xM = field.minX + u * (field.maxX - field.minX);
      const elev = sampleHeightfield(field, xM, zM);
      const pt = projectPoint(xM, zM, elev);
      rowPts.push({ sx: pt.sx, sy: pt.sy });
      rowBaseY = pt.baseScreenY;
    }

    // Fill navy curtain below the ridge line to cleanly occlude all rows behind it
    ctx.beginPath();
    ctx.moveTo(rowPts[0].sx, rowBaseY + liftScalePx * 0.5 + 8 * lineScale);
    for (let c = 0; c < rowPts.length; c += 1) {
      ctx.lineTo(rowPts[c].sx, rowPts[c].sy);
    }
    ctx.lineTo(
      rowPts[rowPts.length - 1].sx,
      rowBaseY + liftScalePx * 0.5 + 8 * lineScale,
    );
    ctx.closePath();
    ctx.fillStyle = theme.posterBgHex;
    ctx.fill();

    // Crisp ice-blue ridge stroke
    ctx.beginPath();
    for (let c = 0; c < rowPts.length; c += 1) {
      if (c === 0) ctx.moveTo(rowPts[c].sx, rowPts[c].sy);
      else ctx.lineTo(rowPts[c].sx, rowPts[c].sy);
    }
    ctx.strokeStyle = theme.inkHex;
    ctx.globalAlpha = opacity;
    ctx.lineWidth = Math.max(0.8, (0.95 + 0.35 * v) * lineScale);
    ctx.lineJoin = "round";
    ctx.stroke();
  }

  ctx.globalAlpha = 1;

  // Drape glowing warm amber route (or metric-colored glowing route)
  const pts = projected.points;
  if (pts.length >= 2) {
    const projectedRoute = pts.map((pt) => {
      const elev = sampleHeightfield(field, pt.xM, pt.zM);
      return projectPoint(pt.xM, pt.zM, elev);
    });
    const useMetric =
      colorMode !== "route" && Boolean(metricScale?.variable);

    const traceRoute = () => {
      ctx.beginPath();
      for (let i = 0; i < projectedRoute.length; i += 1) {
        const p = projectedRoute[i];
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
    };

    // Multi-pass warm outer glow
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    traceRoute();
    ctx.strokeStyle = theme.routeDefaultHex;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 14 * lineScale;
    ctx.stroke();

    traceRoute();
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 7.5 * lineScale;
    ctx.stroke();

    ctx.globalAlpha = 1;
    if (useMetric && metricScale) {
      ctx.lineWidth = 3.2 * lineScale;
      for (let i = 0; i < projectedRoute.length - 1; i += 1) {
        const rgb = sampleThemeMetricRgb(
          metricScale.normalized[i] ?? null,
          "nightRidge",
          colorMode,
        );
        ctx.beginPath();
        ctx.moveTo(projectedRoute[i].sx, projectedRoute[i].sy);
        ctx.lineTo(projectedRoute[i + 1].sx, projectedRoute[i + 1].sy);
        ctx.strokeStyle = rgbTupleToCss(rgb);
        ctx.stroke();
      }
    } else {
      traceRoute();
      ctx.strokeStyle = theme.routeDefaultHex;
      ctx.lineWidth = 3.2 * lineScale;
      ctx.stroke();
    }

    // Glowing start ring (○)
    const start = projectedRoute[0];
    ctx.beginPath();
    ctx.arc(start.sx, start.sy, 11 * lineScale, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 217, 160, 0.22)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(start.sx, start.sy, 6.8 * lineScale, 0, Math.PI * 2);
    ctx.fillStyle = theme.posterBgHex;
    ctx.fill();
    ctx.lineWidth = 2.8 * lineScale;
    ctx.strokeStyle = theme.routeDefaultHex;
    ctx.stroke();
  }

  ctx.restore();
}
