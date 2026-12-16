/**
 * Pure 2D HTML5 Canvas cartographic USGS quadrangle renderer for Survey Quad.
 * Adapted from the cartographic design of geekplux/vert (MIT License).
 */
import {
  extractContourSegments,
  smoothHeightfield,
} from "./terrarium";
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

export type SurveyQuadRenderOptions = {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  colorMode: RouteColorMode;
  metricScale: MetricScale | null;
  scrubIndex?: number | null;
  width: number;
  height: number;
  /** Scale factor for stroke widths when exporting high-res posters. */
  lineScale?: number;
  /** Optional interactive pan/zoom transform (used in live canvas). */
  zoom?: number;
  panX?: number;
  panY?: number;
};

export type SurveyQuadRenderResult = {
  minorIntervalM: number;
  majorIntervalM: number;
  visibleWidthMeters: number;
};

/**
 * Draws a crisp USGS-style warm-brown topographic contour map filling 100% of
 * `ctx` (width x height) with a dashed ink route + white halo (or FIT metric ramp).
 */
export function renderSurveyQuadToContext(
  ctx: CanvasRenderingContext2D,
  options: SurveyQuadRenderOptions,
): SurveyQuadRenderResult {
  const {
    projected,
    heightfield: rawField,
    colorMode,
    metricScale,
    scrubIndex = null,
    width,
    height,
    lineScale = 1,
    zoom = 1,
    panX = 0,
    panY = 0,
  } = options;

  const theme = ROUTE_STUDIO_THEMES.surveyQuad;
  const field = smoothHeightfield(rawField, 2);

  // Fill warm vintage survey paper
  ctx.save();
  ctx.fillStyle = theme.canvasBgHex;
  ctx.fillRect(0, 0, width, height);

  // Fit terrainBounds cleanly to cover the entire map frame edge-to-edge while keeping route centered
  const routeW = Math.max(projected.bounds.widthM, 40);
  const routeD = Math.max(projected.bounds.depthM, 40);
  const fieldW = field.maxX - field.minX;
  const fieldD = field.maxZ - field.minZ;

  // Pick a meters-per-pixel scale so the route fills ~64% of the frame AND never exposes empty margin outside field
  const targetRoutePxPerM = Math.min(
    (width * 0.64) / routeW,
    (height * 0.64) / routeD,
  );
  const minCoverPxPerM = Math.max(width / fieldW, height / fieldD);
  const basePxPerM = Math.max(targetRoutePxPerM, minCoverPxPerM);
  const pxPerM = basePxPerM * zoom;

  const toCanvasX = (xM: number) =>
    width / 2 + (xM - projected.bounds.centerX) * pxPerM + panX;
  const toCanvasY = (zM: number) =>
    height / 2 + (zM - projected.bounds.centerZ) * pxPerM + panY;

  // Choose dense USGS contour interval scaled to the visible route corridor so contours stay rich even on flat runs inside wide DEMs
  const fieldRange = Math.max(0, field.maxElevationM - field.minElevationM);
  const elevRange =
    projected.elevationAvailable && projected.elevationRangeM > 0.5
      ? Math.min(fieldRange, Math.max(projected.elevationRangeM * 2.2, 8))
      : fieldRange;
  let targetMinorM = 20;
  if (elevRange <= 10) targetMinorM = 2;
  else if (elevRange <= 35) targetMinorM = 5;
  else if (elevRange <= 110) targetMinorM = 10;
  else if (elevRange <= 550) targetMinorM = 20;
  else if (elevRange <= 1050) targetMinorM = 25;
  else targetMinorM = 40;

  const { minor, major, minorStepM, majorStepM } = extractContourSegments(
    field,
    targetMinorM,
  );

  // 1. Intermediate warm-brown contours (fine 0.75px)
  if (minor.length > 0) {
    ctx.beginPath();
    for (let i = 0; i < minor.length; i += 1) {
      const [x1, , z1, x2, , z2] = minor[i];
      ctx.moveTo(toCanvasX(x1), toCanvasY(z1));
      ctx.lineTo(toCanvasX(x2), toCanvasY(z2));
    }
    ctx.strokeStyle = theme.minorContourHex;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = Math.max(0.65, 0.78 * lineScale);
    ctx.lineCap = "round";
    ctx.stroke();
  }

  // 2. Bold every-5th index contours (1.6px)
  if (major.length > 0) {
    ctx.beginPath();
    for (let i = 0; i < major.length; i += 1) {
      const [x1, , z1, x2, , z2] = major[i];
      ctx.moveTo(toCanvasX(x1), toCanvasY(z1));
      ctx.lineTo(toCanvasX(x2), toCanvasY(z2));
    }
    ctx.strokeStyle = theme.majorContourHex;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(1.3, 1.65 * lineScale);
    ctx.lineCap = "round";
    ctx.stroke();
  }

  ctx.globalAlpha = 1;

  // 3. Route path: clean paper halo + dashed ink line (or FIT telemetry colored line)
  const pts = projected.points;
  if (pts.length >= 2) {
    const useMetric =
      colorMode !== "route" && Boolean(metricScale?.variable);

    // Clean light paper halo so route never tangles into brown contours
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = toCanvasX(pts[i].xM);
      const py = toCanvasY(pts[i].zM);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = theme.routeHaloHex;
    ctx.lineWidth = 6.2 * lineScale;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.setLineDash([]);
    ctx.stroke();

    if (useMetric && metricScale) {
      ctx.lineWidth = 3.2 * lineScale;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 0; i < pts.length - 1; i += 1) {
        const rgb = sampleThemeMetricRgb(
          metricScale.normalized[i] ?? null,
          "surveyQuad",
          colorMode,
        );
        ctx.beginPath();
        ctx.moveTo(toCanvasX(pts[i].xM), toCanvasY(pts[i].zM));
        ctx.lineTo(toCanvasX(pts[i + 1].xM), toCanvasY(pts[i + 1].zM));
        ctx.strokeStyle = rgbTupleToCss(rgb);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        const px = toCanvasX(pts[i].xM);
        const py = toCanvasY(pts[i].zM);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = theme.routeDefaultHex;
      ctx.lineWidth = 2.8 * lineScale;
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
      ctx.setLineDash([8.5 * lineScale, 5.2 * lineScale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. Semantic markers: Start ring (○), Summit triangle (▲), Scrub dot (●)
    const startPt = pts[0];
    const sx = toCanvasX(startPt.xM);
    const sy = toCanvasY(startPt.zM);
    const r = 6.5 * lineScale;
    ctx.beginPath();
    ctx.arc(sx, sy, r + 2.2 * lineScale, 0, Math.PI * 2);
    ctx.fillStyle = theme.routeHaloHex;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = theme.startFillHex;
    ctx.fill();
    ctx.lineWidth = 2.6 * lineScale;
    ctx.strokeStyle = theme.startStrokeHex;
    ctx.stroke();

    if (projected.elevationAvailable && projected.elevationRangeM >= 15) {
      const summit = pts[projected.summitIndex];
      if (summit) {
        const tx = toCanvasX(summit.xM);
        const ty = toCanvasY(summit.zM);
        const ts = 7.5 * lineScale;
        ctx.beginPath();
        ctx.moveTo(tx, ty - ts * 1.1);
        ctx.lineTo(tx + ts, ty + ts * 0.72);
        ctx.lineTo(tx - ts, ty + ts * 0.72);
        ctx.closePath();
        ctx.lineWidth = 3 * lineScale;
        ctx.strokeStyle = theme.summitOutlineHex;
        ctx.stroke();
        ctx.fillStyle = theme.summitFillHex;
        ctx.fill();
      }
    }

    if (scrubIndex !== null && scrubIndex >= 0 && scrubIndex < pts.length) {
      const cur = pts[scrubIndex];
      const cx = toCanvasX(cur.xM);
      const cy = toCanvasY(cur.zM);
      ctx.beginPath();
      ctx.arc(cx, cy, 7 * lineScale, 0, Math.PI * 2);
      ctx.fillStyle = theme.scrubRingHex;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 4.4 * lineScale, 0, Math.PI * 2);
      ctx.fillStyle = theme.scrubFillHex;
      ctx.fill();
    }
  }

  ctx.restore();

  return {
    minorIntervalM: minorStepM,
    majorIntervalM: majorStepM,
    visibleWidthMeters: width / Math.max(pxPerM, 1e-6),
  };
}
