/**
 * Museum-print client-side PNG Poster Renderer supporting 5 distinct visual styles:
 * - Trail Sign, Night Ridge, Survey Quad (inspired by geekplux/vert, MIT License)
 * - Manga Ink & Anime Cel (Japanese anime/manga linework poster compositions)
 */
import * as THREE from "three";
import { chooseScaleBarMeters, computeCameraFraming } from "./camera";
import { formatDistanceM, formatScaleBarMeters } from "./format";
import { computeRouteMetricScale } from "./metrics";
import { renderNightRidgeVectorToContext } from "./night-ridge-2d";
import { projectTrackToLocal, trimTrackForPrivacy } from "./projection";
import { buildRouteTerrainScene } from "./scene-builder";
import { renderSurveyQuadToContext } from "./survey-quad-renderer";
import { cropHeightfield } from "./terrarium";
import { ROUTE_STUDIO_THEMES } from "./themes";
import type {
  PosterAspectRatio,
  PosterStatKey,
  ProjectedTrack,
  RouteCameraViewMode,
  RouteColorMode,
  RouteStudioThemeId,
  RouteTerrainTrack,
  TerrainHeightfield,
} from "./types";

export const POSTER_DIMENSIONS: Record<
  PosterAspectRatio,
  { width: number; height: number }
> = {
  "16:9": { width: 1920, height: 1080 },
  "4:5": { width: 1600, height: 2000 },
  "9:16": { width: 1080, height: 1920 },
};

export type PosterStatDisplay = {
  key: PosterStatKey;
  label: string;
  value: string;
};

export type PosterLegendLabels = {
  eyebrow: string;
  quadrangleEyebrow: string;
  elevationScale: string;
  contourInterval: string;
  legendRoute: string;
  legendIndexContour: string;
  legendIntermediateContour: string;
  legendStartFinish: string;
  footerText: string;
};

export type RenderPosterOptions = {
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  themeId: RouteStudioThemeId;
  viewMode: RouteCameraViewMode;
  colorMode: RouteColorMode;
  exaggeration: number;
  aspectRatio: PosterAspectRatio;
  privacyTrimMeters: number;
  title: string;
  subtitle: string;
  stats: PosterStatDisplay[];
  labels: PosterLegendLabels;
  lang: string;
  /** Scale down for fast modal previews (e.g. 0.4), or 1 for full high-res PNG export. */
  scale?: number;
};

const DISPLAY_SANS =
  '"Space Grotesk", "Arial Narrow", "Helvetica Neue", -apple-system, BlinkMacSystemFont, sans-serif';
const DISPLAY_SERIF = 'Georgia, "Times New Roman", "Songti SC", serif';
const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function wrapDisplayText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const words = trimmed.split(/\s+/);
  if (words.length === 1 && ctx.measureText(trimmed).width > maxWidth) {
    return [trimmed];
  }
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function formatDmsCoord(deg: number, posHem: string, negHem: string): string {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const m = Math.round((abs - d) * 60);
  const hem = deg >= 0 ? posHem : negHem;
  return `${d}°${String(m).padStart(2, "0")}' ${hem}`;
}

function buildPosterSlabHeightfield(
  projected: ProjectedTrack,
  heightfield: TerrainHeightfield,
): {
  posterField: TerrainHeightfield;
  slabBounds: ProjectedTrack["terrainBounds"];
} {
  const { bounds } = projected;
  const pad = Math.max(bounds.horizontalExtentM * 0.54, 220);
  const half = Math.max(bounds.widthM, bounds.depthM) / 2 + pad;
  const slabBounds = {
    minX: bounds.centerX - half,
    maxX: bounds.centerX + half,
    minZ: bounds.centerZ - half,
    maxZ: bounds.centerZ + half,
    widthM: half * 2,
    depthM: half * 2,
    centerX: bounds.centerX,
    centerZ: bounds.centerZ,
    horizontalExtentM: half * 2,
  };
  const posterField = cropHeightfield(heightfield, slabBounds, 104);
  return { posterField, slabBounds };
}

function renderWebGLSlabSnapshot(options: {
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  themeId: RouteStudioThemeId;
  viewMode: RouteCameraViewMode;
  colorMode: RouteColorMode;
  exaggeration: number;
  width: number;
  height: number;
  scale: number;
}): HTMLCanvasElement | null {
  const projected = projectTrackToLocal(options.track.points);
  if (!projected) return null;

  const metricScale =
    options.colorMode !== "route"
      ? computeRouteMetricScale(projected.points, options.colorMode)
      : null;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(1);
  renderer.setSize(options.width, options.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const fov = 36;
  const camera = new THREE.PerspectiveCamera(
    fov,
    options.width / Math.max(1, options.height),
    0.5,
    200_000,
  );

  const { posterField, slabBounds } = buildPosterSlabHeightfield(
    projected,
    options.heightfield,
  );

  const built = buildRouteTerrainScene({
    projected,
    heightfield: posterField,
    exaggeration: options.exaggeration,
    themeId: options.themeId,
    colorMode: options.colorMode,
    metricScale,
    viewportWidth: options.width,
    viewportHeight: options.height,
    pixelRatio: Math.max(1, Math.round(options.scale * 2)),
    routeLineWidth: Math.max(3.4, Math.round(options.width * 0.0048)),
    transparentBackground: true,
    surfaceMode: "slab",
  });

  // Frame the FULL sculptural poster slab cleanly so all 4 corners float with breathing room above the divider
  const slabProjected = {
    ...projected,
    bounds: slabBounds,
    terrainBounds: slabBounds,
  };
  const framing = computeCameraFraming(
    slabProjected,
    options.exaggeration,
    options.width / Math.max(1, options.height),
    fov,
    options.viewMode,
    posterField,
  );
  // Pull slightly further back (1.12x) so oblique slab corners never touch the poster divider
  const dx = framing.position[0] - framing.target[0];
  const dy = framing.position[1] - framing.target[1];
  const dz = framing.position[2] - framing.target[2];
  camera.near = framing.near;
  camera.far = framing.far * 1.4;
  camera.position.set(
    framing.target[0] + dx * 1.12,
    framing.target[1] + dy * 1.12,
    framing.target[2] + dz * 1.12,
  );
  camera.lookAt(...framing.target);
  camera.updateProjectionMatrix();
  built.updateCameraDepthRange(camera);

  renderer.render(built.scene, camera);

  const snapshot = document.createElement("canvas");
  snapshot.width = options.width;
  snapshot.height = options.height;
  const sCtx = snapshot.getContext("2d");
  if (sCtx) {
    sCtx.drawImage(renderer.domElement, 0, 0);
  }

  built.dispose();
  renderer.dispose();
  return snapshot;
}

function drawElevationSilhouette(
  ctx: CanvasRenderingContext2D,
  projected: ProjectedTrack,
  x: number,
  y: number,
  width: number,
  height: number,
  style: "solid" | "line" | "cel",
  fillColor: string,
  strokeColor: string,
  scale: number,
) {
  const pts = projected.points;
  if (pts.length < 2) return;
  const startDist = pts[0].distanceM;
  const distSpan = Math.max(1, pts[pts.length - 1].distanceM - startDist);
  const elevSpan = Math.max(1, projected.elevationRangeM);

  const coords = pts.map((pt) => {
    const px = x + ((pt.distanceM - startDist) / distSpan) * width;
    const py =
      projected.elevationAvailable && projected.elevationRangeM > 1
        ? y +
          height -
          ((pt.elevationM - projected.minElevationM) / elevSpan) * (height * 0.86) -
          height * 0.06
        : y + height * 0.65;
    return { px, py };
  });

  ctx.save();
  if (style === "solid" || style === "cel") {
    ctx.beginPath();
    ctx.moveTo(coords[0].px, y + height);
    for (let i = 0; i < coords.length; i += 1) {
      ctx.lineTo(coords[i].px, coords[i].py);
    }
    ctx.lineTo(coords[coords.length - 1].px, y + height);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  if (style === "line" || style === "cel") {
    ctx.beginPath();
    for (let i = 0; i < coords.length; i += 1) {
      if (i === 0) ctx.moveTo(coords[i].px, coords[i].py);
      else ctx.lineTo(coords[i].px, coords[i].py);
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(1.5, 2.4 * scale);
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  ctx.restore();
}

function drawStatsRow(
  ctx: CanvasRenderingContext2D,
  stats: PosterStatDisplay[],
  x: number,
  y: number,
  width: number,
  scale: number,
  colors: {
    label: string;
    value: string;
    ascentAccent: string;
    divider?: string;
  },
  isLandscape: boolean,
) {
  const visible = stats.slice(0, 4);
  if (visible.length === 0) return;
  const colW = width / visible.length;
  const labelSize = Math.round((isLandscape ? 16 : 18) * scale);
  const valSize = Math.round((isLandscape ? 42 : 48) * scale);

  ctx.save();
  ctx.textBaseline = "top";
  for (let i = 0; i < visible.length; i += 1) {
    const stat = visible[i];
    const sx = x + i * colW + (colors.divider && i > 0 ? Math.round(16 * scale) : 0);
    if (colors.divider && i > 0) {
      ctx.strokeStyle = colors.divider;
      ctx.lineWidth = Math.max(1.5, 2.2 * scale);
      ctx.beginPath();
      ctx.moveTo(x + i * colW, y - Math.round(6 * scale));
      ctx.lineTo(x + i * colW, y + labelSize + valSize + Math.round(16 * scale));
      ctx.stroke();
    }
    ctx.fillStyle = colors.label;
    ctx.font = `600 ${labelSize}px ${MONO_FONT}`;
    ctx.fillText(stat.label.toUpperCase(), sx, y, colW - Math.round(24 * scale));

    ctx.fillStyle =
      stat.key === "ascent" ? colors.ascentAccent : colors.value;
    ctx.font = `800 ${valSize}px ${DISPLAY_SANS}`;
    ctx.fillText(
      stat.value,
      sx,
      y + labelSize + Math.round(8 * scale),
      colW - Math.round(24 * scale),
    );
  }
  ctx.restore();
}

function drawSegmentedScaleBar(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  topY: number,
  visibleWidthMeters: number,
  maxPx: number,
  scale: number,
  inkColor: string,
  paperColor: string,
  lang: string,
) {
  const totalMeters = chooseScaleBarMeters(visibleWidthMeters);
  const segments = 4;
  const barW = Math.max(Math.round(140 * scale), Math.min(maxPx, Math.round(240 * scale)));
  const segW = barW / segments;
  const barH = Math.round(11 * scale);
  const startX = rightX - barW;

  ctx.save();
  for (let i = 0; i < segments; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? inkColor : paperColor;
    ctx.fillRect(startX + i * segW, topY, segW, barH);
  }
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.strokeRect(startX, topY, barW, barH);

  ctx.fillStyle = inkColor;
  ctx.font = `500 ${Math.round(14 * scale)}px ${MONO_FONT}`;
  ctx.textBaseline = "top";
  const labelY = topY + barH + Math.round(7 * scale);
  const isKm = totalMeters >= 1000;
  for (let i = 0; i <= segments; i += 1) {
    const rawVal = (totalMeters * i) / segments;
    const text =
      i === 0
        ? "0"
        : i === segments
          ? formatScaleBarMeters(totalMeters, lang)
          : isKm
            ? String(Math.round((rawVal / 1000) * 10) / 10)
            : String(Math.round(rawVal));
    ctx.textAlign = i === 0 ? "left" : i === segments ? "right" : "center";
    ctx.fillText(text, startX + i * segW, labelY);
  }
  ctx.restore();
}

/**
 * Renders one of the 5 museum-print poster layouts onto a client-side canvas.
 */
export function renderRoutePosterCanvas(
  options: RenderPosterOptions,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  const baseDims = POSTER_DIMENSIONS[options.aspectRatio];
  const scale = options.scale ?? 1;
  const width = Math.round(baseDims.width * scale);
  const height = Math.round(baseDims.height * scale);
  const theme = ROUTE_STUDIO_THEMES[options.themeId];
  const trimmed = trimTrackForPrivacy(options.track, options.privacyTrimMeters);
  const projected = projectTrackToLocal(trimmed.points);
  if (!projected) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const isLandscape = options.aspectRatio === "16:9";
  const pad = Math.round(Math.min(width, height) * (isLandscape ? 0.055 : 0.068));
  const contentW = width - pad * 2;
  const displayTitle = (options.title.trim() || options.track.summary.title || "").trim();
  const displaySubtitle = options.subtitle.trim();
  const metricScale =
    options.colorMode !== "route"
      ? computeRouteMetricScale(projected.points, options.colorMode)
      : null;

  // =========================================================================
  // STYLE 1: SURVEY QUAD (Vintage USGS Quadrangle Print)
  // =========================================================================
  if (options.themeId === "surveyQuad") {
    ctx.fillStyle = theme.posterBgHex;
    ctx.fillRect(0, 0, width, height);

    // Top tiny monospace eyebrow row
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `600 ${Math.round(16 * scale)}px ${MONO_FONT}`;
    ctx.textBaseline = "top";
    ctx.fillText(options.labels.quadrangleEyebrow.toUpperCase(), pad, pad);
    ctx.textAlign = "right";
    ctx.fillText(options.labels.eyebrow.toUpperCase(), width - pad, pad);
    ctx.textAlign = "left";

    // Classic serif title
    const titleSize = Math.round((isLandscape ? 54 : 74) * scale);
    ctx.fillStyle = theme.posterTitleHex;
    ctx.font = `400 ${titleSize}px ${DISPLAY_SERIF}`;
    const titleLines = wrapDisplayText(ctx, displayTitle, contentW, isLandscape ? 1 : 2);
    let cursorY = pad + Math.round(34 * scale);
    for (const line of titleLines) {
      ctx.fillText(line, pad, cursorY);
      cursorY += Math.round(titleSize * 1.08);
    }

    // Coordinate strip directly above the 2px map border
    const coordY = cursorY + Math.round(12 * scale);
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `500 ${Math.round(15 * scale)}px ${MONO_FONT}`;
    ctx.fillText(formatDmsCoord(projected.centerLat, "N", "S"), pad, coordY);
    ctx.textAlign = "center";
    if (displaySubtitle) {
      ctx.fillText(displaySubtitle.toUpperCase(), width / 2, coordY, contentW * 0.55);
    }
    ctx.textAlign = "right";
    ctx.fillText(formatDmsCoord(projected.centerLon, "E", "W"), width - pad, coordY);
    ctx.textAlign = "left";

    // Framed dense warm-brown USGS contour map
    const mapTop = coordY + Math.round(28 * scale);
    const bottomBlockH = Math.round(height * (isLandscape ? 0.25 : 0.25));
    const mapH = Math.max(160, height - mapTop - bottomBlockH - pad);

    const mapCanvas = document.createElement("canvas");
    mapCanvas.width = contentW;
    mapCanvas.height = mapH;
    const mapCtx = mapCanvas.getContext("2d");
    let quadMeta = { minorIntervalM: 20, majorIntervalM: 100, visibleWidthMeters: projected.bounds.horizontalExtentM * 1.4 };
    if (mapCtx) {
      quadMeta = renderSurveyQuadToContext(mapCtx, {
        projected,
        heightfield: options.heightfield,
        colorMode: options.colorMode,
        metricScale,
        width: contentW,
        height: mapH,
        lineScale: scale * 1.15,
      });
      ctx.drawImage(mapCanvas, pad, mapTop, contentW, mapH);
    }

    // Crisp 2px black frame around map
    ctx.strokeStyle = theme.posterBorderHex;
    ctx.lineWidth = Math.max(1.5, 2.5 * scale);
    ctx.strokeRect(pad, mapTop, contentW, mapH);

    // Subtle caption beneath map frame + horizontal rule
    const capY = mapTop + mapH + Math.round(12 * scale);
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `500 ${Math.round(14 * scale)}px ${MONO_FONT}`;
    ctx.fillText(options.labels.footerText.toUpperCase(), pad, capY);

    const rule1Y = capY + Math.round(32 * scale);
    ctx.strokeStyle = theme.posterBorderHex;
    ctx.lineWidth = Math.max(1, 1.6 * scale);
    ctx.beginPath();
    ctx.moveTo(pad, rule1Y);
    ctx.lineTo(width - pad, rule1Y);
    ctx.stroke();

    // Stats row
    const statsY = rule1Y + Math.round(18 * scale);
    drawStatsRow(
      ctx,
      options.stats,
      pad,
      statsY,
      contentW,
      scale * 0.9,
      {
        label: theme.posterMutedHex,
        value: theme.posterTitleHex,
        ascentAccent: theme.posterTitleHex,
      },
      isLandscape,
    );

    const rule2Y = statsY + Math.round((isLandscape ? 82 : 96) * scale);
    ctx.beginPath();
    ctx.moveTo(pad, rule2Y);
    ctx.lineTo(width - pad, rule2Y);
    ctx.stroke();

    // Bottom cartographic legend (left) & 4-segment scale bar + contour interval (right)
    const keyTop = rule2Y + Math.round(22 * scale);
    const keyStep = Math.round(28 * scale);
    const swatchW = Math.round(58 * scale);
    ctx.font = `500 ${Math.round(15 * scale)}px ${MONO_FONT}`;
    ctx.textBaseline = "middle";

    // Row 1: Dashed route
    ctx.strokeStyle = theme.routeDefaultHex;
    ctx.lineWidth = Math.max(2, 3 * scale);
    ctx.setLineDash([9 * scale, 5 * scale]);
    ctx.beginPath();
    ctx.moveTo(pad, keyTop + Math.round(8 * scale));
    ctx.lineTo(pad + swatchW, keyTop + Math.round(8 * scale));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = theme.posterTitleHex;
    ctx.fillText(options.labels.legendRoute, pad + swatchW + Math.round(16 * scale), keyTop + Math.round(8 * scale));

    // Row 2: Index contour
    ctx.strokeStyle = theme.majorContourHex;
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(pad, keyTop + keyStep + Math.round(8 * scale));
    ctx.lineTo(pad + swatchW, keyTop + keyStep + Math.round(8 * scale));
    ctx.stroke();
    ctx.fillStyle = theme.posterMutedHex;
    ctx.fillText(options.labels.legendIndexContour, pad + swatchW + Math.round(16 * scale), keyTop + keyStep + Math.round(8 * scale));

    // Row 3: Intermediate contour
    ctx.strokeStyle = theme.minorContourHex;
    ctx.lineWidth = Math.max(0.8, 1.1 * scale);
    ctx.beginPath();
    ctx.moveTo(pad, keyTop + keyStep * 2 + Math.round(8 * scale));
    ctx.lineTo(pad + swatchW, keyTop + keyStep * 2 + Math.round(8 * scale));
    ctx.stroke();
    ctx.fillText(options.labels.legendIntermediateContour, pad + swatchW + Math.round(16 * scale), keyTop + keyStep * 2 + Math.round(8 * scale));

    // Row 4: Start / finish circle
    const circY = keyTop + keyStep * 3 + Math.round(8 * scale);
    ctx.beginPath();
    ctx.arc(pad + swatchW / 2, circY, Math.round(7.5 * scale), 0, Math.PI * 2);
    ctx.fillStyle = theme.posterBgHex;
    ctx.fill();
    ctx.lineWidth = Math.max(1.8, 2.8 * scale);
    ctx.strokeStyle = theme.posterTitleHex;
    ctx.stroke();
    ctx.fillStyle = theme.posterTitleHex;
    ctx.fillText(options.labels.legendStartFinish, pad + swatchW + Math.round(16 * scale), circY);

    // Right: Segmented scale bar + Contour interval note
    drawSegmentedScaleBar(
      ctx,
      width - pad,
      keyTop + Math.round(14 * scale),
      quadMeta.visibleWidthMeters,
      contentW * 0.35,
      scale,
      theme.posterTitleHex,
      theme.posterBgHex,
      options.lang,
    );
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `500 ${Math.round(15 * scale)}px ${MONO_FONT}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText(
      options.labels.contourInterval
        .replace("{meters}", String(quadMeta.minorIntervalM))
        .toUpperCase(),
      width - pad,
      keyTop + Math.round(62 * scale),
    );
    ctx.textAlign = "left";
    return canvas;
  }

  // =========================================================================
  // STYLE 2: NIGHT RIDGE (Joy-Division Navy + Ice-Blue Ridges + Glowing Amber)
  // =========================================================================
  if (options.themeId === "nightRidge") {
    ctx.fillStyle = theme.posterBgHex;
    ctx.fillRect(0, 0, width, height);

    ctx.textBaseline = "top";
    ctx.fillStyle = theme.posterTitleHex;
    ctx.font = `800 ${Math.round(24 * scale)}px ${DISPLAY_SANS}`;
    ctx.fillText(options.labels.eyebrow.toUpperCase(), pad, pad);

    if (displaySubtitle) {
      ctx.fillStyle = theme.posterMutedHex;
      ctx.font = `500 ${Math.round(17 * scale)}px ${MONO_FONT}`;
      ctx.fillText(displaySubtitle.toUpperCase(), pad, pad + Math.round(44 * scale));
    }

    // Bold condensed uppercase white display title
    const titleSize = Math.round((isLandscape ? 72 : 108) * scale);
    ctx.fillStyle = theme.posterTitleHex;
    ctx.font = `900 ${titleSize}px ${DISPLAY_SANS}`;
    const titleLines = wrapDisplayText(
      ctx,
      displayTitle.toUpperCase(),
      isLandscape ? contentW * 0.56 : contentW,
      isLandscape ? 2 : 3,
    );
    let cursorY = pad + Math.round(80 * scale);
    for (const line of titleLines) {
      ctx.fillText(line, pad, cursorY);
      cursorY += Math.round(titleSize * 0.94);
    }

    // Hero amber accent stat (ascent if present, else first stat)
    const heroStat =
      options.stats.find((s) => s.key === "ascent") ?? options.stats[0];
    const otherStats = options.stats.filter((s) => s !== heroStat);
    if (heroStat) {
      const heroSize = Math.round((isLandscape ? 54 : 74) * scale);
      ctx.fillStyle = theme.posterAccentHex;
      ctx.font = `800 ${heroSize}px ${DISPLAY_SANS}`;
      ctx.fillText(heroStat.value, pad, cursorY + Math.round(12 * scale));
      cursorY += Math.round(heroSize * 1.15);
    }
    if (otherStats.length > 0) {
      ctx.fillStyle = theme.posterMutedHex;
      ctx.font = `500 ${Math.round(21 * scale)}px ${MONO_FONT}`;
      ctx.fillText(
        otherStats.map((s) => s.value).join("  ·  "),
        pad,
        cursorY + Math.round(8 * scale),
      );
      cursorY += Math.round(38 * scale);
    }

    // Pure vector hidden-line Joy-Division ridge figure (NO box border!)
    const ridgeTop = isLandscape ? pad + Math.round(40 * scale) : cursorY + Math.round(14 * scale);
    const ridgeX = isLandscape ? Math.round(width * 0.44) : pad * 0.6;
    const ridgeW = isLandscape ? width - ridgeX - pad * 0.6 : width - pad * 1.2;
    const bottomStripH = Math.round(height * (isLandscape ? 0.16 : 0.15));
    const ridgeH = Math.max(180, height - ridgeTop - bottomStripH - pad);

    const { posterField } = buildPosterSlabHeightfield(
      projected,
      options.heightfield,
    );

    renderNightRidgeVectorToContext(ctx, {
      projected,
      heightfield: posterField,
      exaggeration: options.exaggeration,
      colorMode: options.colorMode,
      metricScale,
      x: ridgeX,
      y: ridgeTop,
      width: ridgeW,
      height: ridgeH,
      lineScale: scale * 1.2,
    });

    // Crisp thin ice-blue elevation line at bottom
    const profH = Math.round(78 * scale);
    const profY = height - pad - profH - Math.round(62 * scale);
    drawElevationSilhouette(
      ctx,
      projected,
      pad,
      profY,
      contentW,
      profH,
      "line",
      "transparent",
      theme.inkHex,
      scale,
    );

    const kmY = profY + profH + Math.round(10 * scale);
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `500 ${Math.round(15 * scale)}px ${MONO_FONT}`;
    ctx.fillText("0 KM", pad, kmY);
    ctx.textAlign = "right";
    ctx.fillText(
      formatDistanceM(projected.totalDistanceM, options.lang).toUpperCase(),
      width - pad,
      kmY,
    );
    ctx.textAlign = "left";

    // Monospace footer
    const footerY = height - pad;
    ctx.textBaseline = "bottom";
    ctx.fillText(options.labels.elevationScale.toUpperCase(), pad, footerY);
    ctx.textAlign = "right";
    ctx.fillText(options.labels.footerText.toUpperCase(), width - pad, footerY);
    ctx.textAlign = "left";
    return canvas;
  }

  // =========================================================================
  // STYLES 3, 4, 5: TRAIL SIGN, MANGA INK, ANIME CEL (Floating 3D Relief Slab)
  // =========================================================================
  if (options.themeId === "animeCel") {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
    skyGrad.addColorStop(0, "#DCEAF5");
    skyGrad.addColorStop(0.45, "#EEF4F8");
    skyGrad.addColorStop(1, "#F7F9FB");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = theme.posterBgHex;
    ctx.fillRect(0, 0, width, height);
  }

  // Manga Ink: dramatic thick 3.5px manga panel frame + subtle top screentone margin band
  if (options.themeId === "mangaInk") {
    const frameInset = Math.round(pad * 0.45);
    // Subtle halftone screentone strip along top edge inside panel
    ctx.save();
    ctx.fillStyle = "rgba(17, 19, 24, 0.09)";
    const dotStep = Math.max(4, Math.round(8 * scale));
    const bandH = Math.round(28 * scale);
    for (let dy = frameInset + dotStep; dy < frameInset + bandH; dy += dotStep) {
      for (let dx = frameInset + dotStep; dx < width - frameInset; dx += dotStep) {
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(1, 1.5 * scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.strokeStyle = theme.posterBorderHex;
    ctx.lineWidth = Math.max(2.5, 4 * scale);
    ctx.strokeRect(
      frameInset,
      frameInset,
      width - frameInset * 2,
      height - frameInset * 2,
    );
  } else if (options.themeId === "animeCel") {
    // Anime Cel: clean refined indigo theatrical keyline border
    const frameInset = Math.round(pad * 0.48);
    ctx.strokeStyle = theme.posterBorderHex;
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.strokeRect(
      frameInset,
      frameInset,
      width - frameInset * 2,
      height - frameInset * 2,
    );
  }

  // Top header eyebrow & date/subtitle
  const headerTop = pad + (options.themeId === "mangaInk" ? Math.round(14 * scale) : 0);
  ctx.textBaseline = "top";
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `600 ${Math.round(17 * scale)}px ${MONO_FONT}`;
  ctx.fillText(options.labels.eyebrow.toUpperCase(), pad, headerTop);
  if (displaySubtitle) {
    ctx.textAlign = "right";
    ctx.fillText(displaySubtitle.toUpperCase(), width - pad, headerTop);
    ctx.textAlign = "left";
  }

  // Bold condensed uppercase title
  const titleSize = Math.round((isLandscape ? 68 : 104) * scale);
  ctx.fillStyle = theme.posterTitleHex;
  ctx.font = `900 ${titleSize}px ${DISPLAY_SANS}`;
  const titleLines = wrapDisplayText(
    ctx,
    displayTitle.toUpperCase(),
    isLandscape ? contentW * 0.44 : contentW,
    isLandscape ? 3 : 3,
  );
  let cursorY = headerTop + Math.round(44 * scale);
  for (const line of titleLines) {
    ctx.fillText(line, pad, cursorY);
    cursorY += Math.round(titleSize * 0.95);
  }

  // Manga Ink crisp crimson editorial rule under title
  if (options.themeId === "mangaInk") {
    ctx.fillStyle = theme.posterAccentHex;
    ctx.fillRect(pad, cursorY + Math.round(6 * scale), Math.round(72 * scale), Math.round(6 * scale));
    cursorY += Math.round(20 * scale);
  }

  // Floating 3D terrain slab snapshot (NO box frame around it — merges directly into paper!)
  const footerBandH = Math.round(height * (isLandscape ? 0.27 : 0.265));
  const mapX = isLandscape ? Math.round(width * 0.44) : pad * 0.55;
  const mapY = isLandscape ? headerTop + Math.round(28 * scale) : cursorY + Math.round(8 * scale);
  const mapW = isLandscape ? width - mapX - pad * 0.6 : width - pad * 1.1;
  const mapH = Math.max(
    180,
    height - mapY - footerBandH - Math.round(pad * 0.85),
  );

  const slabSnapshot = renderWebGLSlabSnapshot({
    track: trimmed,
    heightfield: options.heightfield,
    themeId: options.themeId,
    viewMode: options.viewMode,
    colorMode: options.colorMode,
    exaggeration: options.exaggeration,
    width: mapW,
    height: mapH,
    scale,
  });
  if (slabSnapshot) {
    ctx.drawImage(slabSnapshot, mapX, mapY, mapW, mapH);
  }

  // Crisp horizontal divider above stats
  const dividerY = height - pad - footerBandH + Math.round(14 * scale);
  ctx.strokeStyle = theme.posterBorderHex;
  ctx.lineWidth = Math.max(1.5, (options.themeId === "mangaInk" ? 3 : 2.2) * scale);
  ctx.beginPath();
  ctx.moveTo(pad, dividerY);
  ctx.lineTo(width - pad, dividerY);
  ctx.stroke();

  // Tabular stats row
  const statsY = dividerY + Math.round(22 * scale);
  drawStatsRow(
    ctx,
    options.stats,
    pad,
    statsY,
    contentW,
    scale,
    {
      label: theme.posterMutedHex,
      value: theme.posterTitleHex,
      ascentAccent: theme.posterAccentHex,
      divider: options.themeId === "mangaInk" ? theme.posterBorderHex : undefined,
    },
    isLandscape,
  );

  // Elevation silhouette strip
  const silH = Math.round((isLandscape ? 72 : 96) * scale);
  const silY = height - pad - silH - Math.round(44 * scale);
  drawElevationSilhouette(
    ctx,
    projected,
    pad,
    silY,
    contentW,
    silH,
    options.themeId === "animeCel" ? "cel" : "solid",
    options.themeId === "animeCel" ? "rgba(126, 155, 181, 0.36)" : theme.posterTitleHex,
    theme.posterTitleHex,
    scale,
  );

  // Crisp mono footer
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `500 ${Math.round(15 * scale)}px ${MONO_FONT}`;
  ctx.textBaseline = "bottom";
  ctx.fillText(options.labels.elevationScale.toUpperCase(), pad, height - pad);
  ctx.textAlign = "right";
  ctx.fillText(options.labels.footerText.toUpperCase(), width - pad, height - pad);
  ctx.textAlign = "left";

  return canvas;
}

export function downloadPosterCanvasPng(
  canvas: HTMLCanvasElement,
  fileName: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("POSTER_BLOB_FAILED"));
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, "image/png");
  });
}
