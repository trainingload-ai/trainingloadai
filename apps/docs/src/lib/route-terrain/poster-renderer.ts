import * as THREE from "three";
import { chooseScaleBarMeters, computeCameraFraming } from "./camera";
import { formatElevationM, formatScaleBarMeters } from "./format";
import { detectClimbs, computeRouteMetricScale } from "./metrics";
import { projectTrackToLocal, trimTrackForPrivacy } from "./projection";
import { buildRouteTerrainScene } from "./scene-builder";
import { ROUTE_STUDIO_THEMES } from "./themes";
import type {
  PosterAspectRatio,
  RouteCameraViewMode,
  RouteMetricMode,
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
  label: string;
  value: string;
};

export type RenderPosterOptions = {
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  themeId: RouteStudioThemeId;
  viewMode: RouteCameraViewMode;
  metricMode: RouteMetricMode;
  exaggeration: number;
  aspectRatio: PosterAspectRatio;
  privacyTrimMeters: number;
  title: string;
  subtitle: string;
  stats: PosterStatDisplay[];
  footerText: string;
  lang: string;
  /** Scale down for instant modal previews (e.g. 0.42), or 1 for full PNG export. */
  scale?: number;
};

function renderWebGLMapSnapshot(options: {
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  themeId: RouteStudioThemeId;
  viewMode: RouteCameraViewMode;
  metricMode: RouteMetricMode;
  exaggeration: number;
  width: number;
  height: number;
  lang: string;
}): HTMLCanvasElement | null {
  const projected = projectTrackToLocal(options.track.points);
  if (!projected) return null;

  const metricScale = computeRouteMetricScale(projected.points, options.metricMode);
  const climbs = detectClimbs(projected.points);
  const summitElevationLabel =
    projected.elevationAvailable && projected.elevationRangeM >= 10
      ? formatElevationM(projected.maxElevationM, options.lang)
      : null;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(options.width, options.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const fov = 40;
  const camera = new THREE.PerspectiveCamera(
    fov,
    options.width / Math.max(1, options.height),
    0.5,
    200_000,
  );

  const built = buildRouteTerrainScene({
    projected,
    heightfield: options.heightfield,
    exaggeration: options.exaggeration,
    themeId: options.themeId,
    metricMode: options.metricMode,
    metricScale,
    climbs,
    summitElevationLabel,
    viewportWidth: options.width,
    viewportHeight: options.height,
    routeLineWidth: Math.max(3.5, Math.round(options.width * 0.0042)),
    showClimbBadges: options.themeId === "topoSurvey" && climbs.length > 0,
  });

  const framing = computeCameraFraming(
    projected,
    options.exaggeration,
    options.width / Math.max(1, options.height),
    fov,
    options.viewMode,
    options.heightfield,
  );
  camera.near = framing.near;
  camera.far = framing.far;
  camera.position.set(...framing.position);
  camera.lookAt(...framing.target);
  camera.updateProjectionMatrix();

  renderer.render(built.scene, camera);

  // Copy pixels into a standalone 2D canvas so we can dispose the WebGL context immediately!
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

/**
 * Renders a complete branded TrainingLoad.ai route poster directly onto a client-side
 * HTMLCanvasElement. Supports both instant modal previews (`scale < 1`) and full high-res
 * PNG exports (`scale = 1`).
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
  const pad = Math.round(Math.min(width, height) * (isLandscape ? 0.048 : 0.055));

  // Background fill
  ctx.fillStyle = theme.posterBgHex;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural outer hairline
  ctx.strokeStyle = theme.posterBorderHex;
  ctx.lineWidth = Math.max(1, Math.round(2 * scale));
  ctx.strokeRect(
    pad * 0.5,
    pad * 0.5,
    width - pad,
    height - pad,
  );

  // Layout bands: header -> 3D terrain map -> elevation silhouette -> stats + footer
  const headerHeight = Math.round(height * (isLandscape ? 0.145 : 0.115));
  const footerBandHeight = Math.round(
    height * (isLandscape ? 0.24 : options.aspectRatio === "4:5" ? 0.25 : 0.23),
  );
  const mapX = pad;
  const mapY = pad + headerHeight;
  const mapW = width - pad * 2;
  const mapH = Math.max(
    120,
    height - pad * 2 - headerHeight - footerBandHeight - Math.round(18 * scale),
  );

  // 1. Header: Title + Subtitle + subtle brand mark
  const titleFontSize = Math.round((isLandscape ? 46 : 52) * scale);
  const subtitleFontSize = Math.round((isLandscape ? 22 : 24) * scale);

  ctx.fillStyle = theme.posterTitleHex;
  ctx.font = `800 ${titleFontSize}px "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.textBaseline = "top";
  const displayTitle = options.title.trim() || options.track.summary.title || "";
  ctx.fillText(displayTitle, pad, pad + Math.round(6 * scale), mapW * 0.78);

  if (options.subtitle.trim()) {
    ctx.fillStyle = theme.posterMutedHex;
    ctx.font = `500 ${subtitleFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(
      options.subtitle.trim(),
      pad,
      pad + titleFontSize + Math.round(16 * scale),
      mapW * 0.78,
    );
  }

  // Right-aligned coordinate / theme eyebrow badge in header
  const coordText = `${projected.centerLat.toFixed(3)}° ${projected.centerLat >= 0 ? "N" : "S"} · ${Math.abs(projected.centerLon).toFixed(3)}° ${projected.centerLon >= 0 ? "E" : "W"}`;
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `600 ${Math.round(18 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "right";
  ctx.fillText(coordText, width - pad, pad + Math.round(14 * scale));
  ctx.textAlign = "left";

  // 2. Render 3D / Topo Terrain Snapshot directly at exact mapW x mapH
  const mapSnapshot = renderWebGLMapSnapshot({
    track: trimmed,
    heightfield: options.heightfield,
    themeId: options.themeId,
    viewMode: options.viewMode,
    metricMode: options.metricMode,
    exaggeration: options.exaggeration,
    width: mapW,
    height: mapH,
    lang: options.lang,
  });

  const cornerRadius = Math.round(16 * scale);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(mapX, mapY, mapW, mapH, cornerRadius);
  ctx.clip();
  if (mapSnapshot) {
    ctx.drawImage(mapSnapshot, mapX, mapY, mapW, mapH);
  } else {
    ctx.fillStyle = theme.canvasBgHex;
    ctx.fillRect(mapX, mapY, mapW, mapH);
  }

  // Cartographic scale bar inside bottom-right of map frame
  const visibleMeters = projected.bounds.horizontalExtentM * 1.45;
  const barMeters = chooseScaleBarMeters(visibleMeters);
  const barPx = Math.max(
    Math.round(60 * scale),
    Math.min(Math.round(mapW * 0.22), Math.round((barMeters / visibleMeters) * mapW)),
  );
  const barMargin = Math.round(22 * scale);
  const barRight = mapX + mapW - barMargin;
  const barBottom = mapY + mapH - barMargin;
  const barLabel = formatScaleBarMeters(barMeters, options.lang);

  ctx.fillStyle = theme.isDark ? "rgba(11, 18, 16, 0.72)" : "rgba(255, 255, 255, 0.82)";
  const pillW = barPx + Math.round(28 * scale);
  const pillH = Math.round(40 * scale);
  ctx.beginPath();
  ctx.roundRect(barRight - pillW, barBottom - pillH, pillW, pillH, Math.round(8 * scale));
  ctx.fill();

  ctx.strokeStyle = theme.posterTitleHex;
  ctx.lineWidth = Math.max(1.5, 2.5 * scale);
  const lineStart = barRight - barPx - Math.round(14 * scale);
  const lineEnd = barRight - Math.round(14 * scale);
  const lineY = barBottom - Math.round(12 * scale);
  ctx.beginPath();
  ctx.moveTo(lineStart, lineY - Math.round(5 * scale));
  ctx.lineTo(lineStart, lineY);
  ctx.lineTo(lineEnd, lineY);
  ctx.lineTo(lineEnd, lineY - Math.round(5 * scale));
  ctx.stroke();

  ctx.fillStyle = theme.posterTitleHex;
  ctx.font = `600 ${Math.round(15 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillText(barLabel, lineEnd, lineY - Math.round(6 * scale));
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.restore();

  // Crisp map frame border
  ctx.strokeStyle = theme.posterBorderHex;
  ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
  ctx.beginPath();
  ctx.roundRect(mapX, mapY, mapW, mapH, cornerRadius);
  ctx.stroke();

  // 3. Elevation Silhouette Strip
  const footerTop = mapY + mapH + Math.round(20 * scale);
  const elevStripH = Math.round(footerBandHeight * 0.34);
  if (projected.points.length >= 2) {
    const startDist = projected.points[0].distanceM;
    const distSpan = Math.max(
      1,
      projected.points[projected.points.length - 1].distanceM - startDist,
    );
    const elevSpan = Math.max(1, projected.elevationRangeM);
    const climbs = detectClimbs(projected.points);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, footerTop, mapW, elevStripH, Math.round(10 * scale));
    ctx.fillStyle = theme.posterSurfaceHex;
    ctx.fill();
    ctx.clip();

    const innerPadX = Math.round(16 * scale);
    const innerPadY = Math.round(10 * scale);
    const plotW = mapW - innerPadX * 2;
    const plotH = Math.max(12, elevStripH - innerPadY * 2);

    // Highlight climb bands subtly
    for (const climb of climbs) {
      const cx1 =
        pad + innerPadX + ((climb.startDistanceM - startDist) / distSpan) * plotW;
      const cx2 =
        pad + innerPadX + ((climb.endDistanceM - startDist) / distSpan) * plotW;
      ctx.fillStyle = theme.profileClimbFill;
      ctx.fillRect(cx1, footerTop, Math.max(2, cx2 - cx1), elevStripH);
    }

    // Filled elevation area
    const grad = ctx.createLinearGradient(0, footerTop, 0, footerTop + elevStripH);
    grad.addColorStop(0, theme.profileFillTop);
    grad.addColorStop(1, theme.profileFillBottom);

    ctx.beginPath();
    for (let i = 0; i < projected.points.length; i += 1) {
      const pt = projected.points[i];
      const px = pad + innerPadX + ((pt.distanceM - startDist) / distSpan) * plotW;
      const py =
        projected.elevationAvailable && projected.elevationRangeM > 1
          ? footerTop +
            innerPadY +
            (1 - (pt.elevationM - projected.minElevationM) / elevSpan) * plotH
          : footerTop + innerPadY + plotH * 0.65;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineTo(pad + innerPadX + plotW, footerTop + elevStripH);
    ctx.lineTo(pad + innerPadX, footerTop + elevStripH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp elevation stroke
    ctx.beginPath();
    for (let i = 0; i < projected.points.length; i += 1) {
      const pt = projected.points[i];
      const px = pad + innerPadX + ((pt.distanceM - startDist) / distSpan) * plotW;
      const py =
        projected.elevationAvailable && projected.elevationRangeM > 1
          ? footerTop +
            innerPadY +
            (1 - (pt.elevationM - projected.minElevationM) / elevSpan) * plotH
          : footerTop + innerPadY + plotH * 0.65;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = theme.profileStroke;
    ctx.lineWidth = Math.max(1.5, 2.5 * scale);
    ctx.stroke();

    // Subtle min/max elevation readout inside strip
    if (projected.elevationAvailable) {
      ctx.fillStyle = theme.posterMutedHex;
      ctx.font = `600 ${Math.round(14 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(
        `${formatElevationM(projected.minElevationM, options.lang)} – ${formatElevationM(projected.maxElevationM, options.lang)}`,
        pad + mapW - Math.round(14 * scale),
        footerTop + Math.round(8 * scale),
      );
      ctx.textAlign = "left";
    }
    ctx.restore();
  }

  // 4. Stats Row (up to 4 toggleable FIT metrics)
  const statsTop = footerTop + elevStripH + Math.round(20 * scale);
  const visibleStats = options.stats.slice(0, 4);
  if (visibleStats.length > 0) {
    const colW = mapW / visibleStats.length;
    const labelSize = Math.round((isLandscape ? 16 : 18) * scale);
    const valSize = Math.round((isLandscape ? 34 : 38) * scale);
    for (let i = 0; i < visibleStats.length; i += 1) {
      const stat = visibleStats[i];
      const sx = pad + i * colW;
      if (i > 0) {
        ctx.strokeStyle = theme.posterBorderHex;
        ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
        ctx.beginPath();
        ctx.moveTo(sx - Math.round(10 * scale), statsTop + Math.round(4 * scale));
        ctx.lineTo(sx - Math.round(10 * scale), statsTop + labelSize + valSize + Math.round(10 * scale));
        ctx.stroke();
      }
      ctx.fillStyle = theme.posterMutedHex;
      ctx.font = `600 ${labelSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(stat.label.toUpperCase(), sx, statsTop, colW - Math.round(20 * scale));

      ctx.fillStyle = theme.posterTitleHex;
      ctx.font = `700 ${valSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(
        stat.value,
        sx,
        statsTop + labelSize + Math.round(8 * scale),
        colW - Math.round(20 * scale),
      );
    }
  }

  // 5. Monospace Footer
  const footerY = height - pad - Math.round(6 * scale);
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `500 ${Math.round(16 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = "bottom";
  ctx.fillText(options.footerText, pad, footerY);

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
