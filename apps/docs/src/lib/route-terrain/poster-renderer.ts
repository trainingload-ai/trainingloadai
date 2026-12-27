/**
 * WYSIWYG Full-Bleed Client-Side PNG Poster Renderer for the 2 Japanese styles
 * (`Anime Cel` and `Manga Ink`) in both Light and Dark color schemes.
 *
 * Captures the user's exact live camera angle and expansive horizon-faded terrain
 * filling 100% edge-to-edge of the upper poster hero region, with soft atmospheric
 * scrims so typography stays crisp over any mountain peak.
 */
import { withAlpha } from "@trainingloadai/design-tokens/colors";
import * as THREE from "three";
import { computeCameraFraming } from "./camera";
import {
  buildElevationProfileModel,
  resolveElevationProfilePalette,
  type ElevationGradientTone,
  type ElevationProfileModel,
} from "./elevation-profile";
import { formatDistanceM, formatElevationM } from "./format";
import { computeRouteMetricScale } from "./metrics";
import { projectTrackToLocal, trimTrackForPrivacy } from "./projection";
import { buildRouteTerrainScene } from "./scene-builder";
import { resolveRouteStudioTheme } from "./themes";
import type {
  LiveCameraSnapshot,
  PosterAspectRatio,
  PosterStatKey,
  ProjectedTrack,
  RouteCameraViewMode,
  RouteColorMode,
  RouteStudioColorScheme,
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
  elevationScale: string;
  footerText: string;
};

export type RenderPosterOptions = {
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  /** Live coordinate origin so privacy-trimmed routes stay aligned with heightfield & liveCamera. */
  origin?: { centerLat: number; centerLon: number };
  liveCamera?: LiveCameraSnapshot | null;
  themeId: RouteStudioThemeId;
  colorScheme: RouteStudioColorScheme;
  viewMode: RouteCameraViewMode;
  colorMode: RouteColorMode;
  exaggeration: number;
  aspectRatio: PosterAspectRatio;
  privacyTrimMeters: number;
  title: string;
  subtitle: string;
  stats?: PosterStatDisplay[];
  labels: PosterLegendLabels;
  lang: string;
  /** Scale down for fast modal previews (e.g. 0.42), or 1 for full high-res PNG export. */
  scale?: number;
};

const FALLBACK_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const FALLBACK_MONO =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

function resolvePosterFonts(): { display: string; ui: string; mono: string } {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      display: FALLBACK_SANS,
      ui: FALLBACK_SANS,
      mono: FALLBACK_MONO,
    };
  }
  const bodyStyle = window.getComputedStyle(document.body);
  const rootStyle = window.getComputedStyle(document.documentElement);
  const uiFont = bodyStyle.fontFamily?.trim() || FALLBACK_SANS;
  const displayVar = rootStyle.getPropertyValue("--tl-font-display").trim();
  const monoVar = rootStyle.getPropertyValue("--font-mono").trim();
  // Strip any accidental condensed/narrow fallback and prefer the active docs UI/Display font.
  const sanitize = (stack: string) =>
    stack
      .replace(/["']?Arial Narrow["']?\s*,?/gi, "")
      .replace(/,\s*,/g, ",")
      .trim() || FALLBACK_SANS;

  // Resolve CSS var() if --tl-font-display references another custom property
  let displayFont = uiFont;
  if (displayVar && !displayVar.includes("var(")) {
    displayFont = sanitize(displayVar);
  } else {
    // Probe computed font-family on a detached .font-display element to resolve var(--tl-font-display) cleanly
    const probe = document.createElement("span");
    probe.className = "font-display";
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    document.body.appendChild(probe);
    const computedDisplay = window.getComputedStyle(probe).fontFamily?.trim();
    probe.remove();
    if (computedDisplay) {
      displayFont = sanitize(computedDisplay);
    }
  }

  return {
    display: displayFont,
    ui: sanitize(uiFont),
    mono: monoVar && !monoVar.includes("var(") ? monoVar : FALLBACK_MONO,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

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

/**
 * Fits displaced 3D route vertices cleanly inside the poster hero's safe margins
 * (clearing the top title/eyebrow scrim and bottom mist blend) along the camera's
 * current viewing ray, so default desktop and mobile posters share identical centered framing.
 */
export function fitRouteToPosterHero(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  vertices: ReadonlyArray<readonly [number, number, number]>,
  width: number,
  height: number,
  isLandscape: boolean,
): void {
  if (!vertices.length || width <= 0 || height <= 0) return;

  const back = camera.position.clone().sub(target);
  if (back.lengthSq() < 1e-8) return;
  back.normalize();

  const right = new THREE.Vector3().crossVectors(camera.up, back);
  if (right.lengthSq() < 1e-8) {
    right.set(1, 0, 0);
  } else {
    right.normalize();
  }
  const up = new THREE.Vector3().crossVectors(back, right).normalize();

  const aspect = Math.max(0.35, width / Math.max(1, height));
  const tanHalfV = Math.tan((camera.fov * Math.PI) / 360);
  const tanHalfH = tanHalfV * aspect;

  const leftPad = isLandscape ? 0.09 : 0.1;
  const rightPad = isLandscape ? 0.09 : 0.1;
  const topPad = isLandscape ? 0.25 : 0.22;
  const bottomPad = isLandscape ? 0.12 : 0.13;

  const xMin = (-1 + 2 * leftPad) * tanHalfH;
  const xMax = (1 - 2 * rightPad) * tanHalfH;
  const yMin = (-1 + 2 * bottomPad) * tanHalfV;
  const yMax = (1 - 2 * topPad) * tanHalfV;

  let left = Infinity;
  let rightmost = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  let maxZ = -Infinity;
  const v = new THREE.Vector3();

  for (const vertex of vertices) {
    v.set(vertex[0], vertex[1], vertex[2]).sub(target);
    const x = v.dot(right);
    const y = v.dot(up);
    const z = v.dot(back);
    left = Math.min(left, x + xMin * z);
    rightmost = Math.max(rightmost, x + xMax * z);
    bottom = Math.min(bottom, y + yMin * z);
    top = Math.max(top, y + yMax * z);
    if (z > maxZ) maxZ = z;
  }

  const distance = Math.max(
    60,
    maxZ + 20,
    (rightmost - left) / (xMax - xMin),
    (top - bottom) / (yMax - yMin),
  );

  target.addScaledVector(
    right,
    (rightmost + left - (xMax + xMin) * distance) / 2,
  );
  target.addScaledVector(up, (top + bottom - (yMax + yMin) * distance) / 2);
  camera.position.copy(target).addScaledVector(back, distance);
}

function renderFullBleedHeroSnapshot(options: {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  liveCamera?: LiveCameraSnapshot | null;
  themeId: RouteStudioThemeId;
  colorScheme: RouteStudioColorScheme;
  viewMode: RouteCameraViewMode;
  colorMode: RouteColorMode;
  exaggeration: number;
  width: number;
  height: number;
  scale: number;
  isLandscape: boolean;
}): HTMLCanvasElement | null {
  const {
    projected,
    heightfield,
    liveCamera,
    themeId,
    colorScheme,
    viewMode,
    colorMode,
    exaggeration,
    width,
    height,
    scale,
    isLandscape,
  } = options;

  const metricScale =
    colorMode !== "route"
      ? computeRouteMetricScale(projected.points, colorMode)
      : null;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const heroAspect = width / Math.max(1, height);
  const useUserCamera = Boolean(liveCamera?.userAdjusted);
  const fov = useUserCamera && liveCamera ? liveCamera.fov : 36;
  const camera = new THREE.PerspectiveCamera(fov, heroAspect, 0.5, 250_000);

  const built = buildRouteTerrainScene({
    projected,
    heightfield,
    exaggeration,
    themeId,
    colorScheme,
    colorMode,
    metricScale,
    viewportWidth: width,
    viewportHeight: height,
    pixelRatio: Math.max(1, Math.round(scale * 2)),
    routeLineWidth: Math.max(3.6, Math.round(Math.min(width, height) * 0.0052)),
  });

  if (useUserCamera && liveCamera) {
    const [px, py, pz] = liveCamera.position;
    const [tx, ty, tz] = liveCamera.target;
    const dx = px - tx;
    const dy = py - ty;
    const dz = pz - tz;
    const liveDist = Math.max(10, Math.hypot(dx, dy, dz));
    const heightfieldMismatch =
      Boolean(liveCamera.heightfieldSource) &&
      liveCamera.heightfieldSource !== heightfield.source;

    camera.up.set(...liveCamera.up);

    if (heightfieldMismatch) {
      // Preserve the user's chosen viewing direction while re-fitting to the newly arrived DEM.
      const target = new THREE.Vector3(tx, ty, tz);
      camera.position.set(px, py, pz);
      fitRouteToPosterHero(
        camera,
        target,
        built.routeWorldPositions,
        width,
        height,
        isLandscape,
      );
      const refitDist = Math.max(10, camera.position.distanceTo(target));
      camera.near = Math.max(0.5, refitDist * 0.002);
      camera.far = Math.max(
        refitDist * 18,
        projected.terrainBounds.horizontalExtentM * 6,
      );
      camera.lookAt(target);
    } else {
      // Preserve exact user viewing angle & target, gently pulling back along the same ray
      // if the poster hero is narrower than the live viewport so the full route stays framed.
      const liveAspect = Math.max(0.5, liveCamera.aspect);
      const pullback =
        heroAspect < liveAspect
          ? Math.min(1.68, Math.max(1.0, (liveAspect / heroAspect) * 0.84))
          : 1.0;

      camera.near = Math.max(0.5, liveDist * pullback * 0.002);
      camera.far = Math.max(
        liveDist * pullback * 18,
        projected.terrainBounds.horizontalExtentM * 6,
      );
      camera.position.set(
        tx + dx * pullback,
        ty + dy * pullback,
        tz + dz * pullback,
      );
      camera.lookAt(tx, ty, tz);
    }
  } else {
    // Default untouched view (or before DEM upgrade): compute terrain-aware framing
    // directly for the poster hero and fit actual displaced route vertices into safe margins.
    const framing = computeCameraFraming(
      projected,
      exaggeration,
      heroAspect,
      fov,
      viewMode,
      heightfield,
    );
    const target = new THREE.Vector3(...framing.target);
    camera.up.set(0, 1, 0);
    camera.position.set(...framing.position);
    fitRouteToPosterHero(
      camera,
      target,
      built.routeWorldPositions,
      width,
      height,
      isLandscape,
    );
    const fittedDist = Math.max(10, camera.position.distanceTo(target));
    camera.near = Math.max(0.5, fittedDist * 0.002);
    camera.far = Math.max(
      fittedDist * 18,
      projected.terrainBounds.horizontalExtentM * 6,
    );
    camera.lookAt(target);
  }

  camera.updateProjectionMatrix();
  built.updateCameraDepthRange(camera);
  renderer.render(built.scene, camera);

  const snapshot = document.createElement("canvas");
  snapshot.width = width;
  snapshot.height = height;
  const sCtx = snapshot.getContext("2d");
  if (sCtx) {
    sCtx.drawImage(renderer.domElement, 0, 0);
  }

  built.dispose();
  renderer.dispose();
  return snapshot;
}

export type PosterLayoutMetrics = {
  width: number;
  height: number;
  pad: number;
  contentW: number;
  heroH: number;
  profileBox: { x: number; y: number; width: number; height: number } | null;
  footerY: number;
  footerFontSize: number;
};

export function computePosterLayoutMetrics(options: {
  aspectRatio: PosterAspectRatio;
  scale: number;
  hasElevationProfile: boolean;
}): PosterLayoutMetrics {
  const { aspectRatio, scale, hasElevationProfile } = options;
  const baseDims = POSTER_DIMENSIONS[aspectRatio];
  const width = Math.round(baseDims.width * scale);
  const height = Math.round(baseDims.height * scale);
  const isLandscape = aspectRatio === "16:9";
  const padRatio = isLandscape ? 0.044 : aspectRatio === "4:5" ? 0.056 : 0.058;
  const pad = Math.round(Math.min(width, height) * padRatio);
  const contentW = width - pad * 2;
  const footerFontSize = Math.round((isLandscape ? 13 : 14) * scale);
  const footerY = height - pad;
  const footerTopY = footerY - footerFontSize;

  const profTopGap = Math.round((isLandscape ? 8 : 16) * scale);
  const profBottomGap = Math.round((isLandscape ? 14 : 22) * scale);

  const footerBandH = hasElevationProfile
    ? Math.round(height * (isLandscape ? 0.275 : 0.236))
    : pad + footerFontSize + Math.round((isLandscape ? 22 : 28) * scale);

  const heroH = Math.max(Math.round(220 * scale), height - footerBandH);
  const profTop = heroH + profTopGap;
  const profBottom = footerTopY - profBottomGap;
  const profHeight = Math.max(0, profBottom - profTop);

  return {
    width,
    height,
    pad,
    contentW,
    heroH,
    profileBox:
      hasElevationProfile && profHeight > 0
        ? { x: pad, y: profTop, width: contentW, height: profHeight }
        : null,
    footerY,
    footerFontSize,
  };
}

function drawPosterElevationProfile(
  ctx: CanvasRenderingContext2D,
  profile: ElevationProfileModel,
  box: { x: number; y: number; width: number; height: number },
  options: {
    aspectRatio: PosterAspectRatio;
    colorScheme: RouteStudioColorScheme;
    isDark: boolean;
    posterBgHex: string;
    titleHex: string;
    mutedHex: string;
    fonts: { display: string; ui: string; mono: string };
    lang: string;
    scale: number;
  },
) {
  const {
    aspectRatio,
    colorScheme,
    isDark,
    posterBgHex,
    titleHex,
    mutedHex,
    fonts,
    lang,
    scale,
  } = options;
  const isLandscape = aspectRatio === "16:9";
  const palette = resolveElevationProfilePalette(colorScheme);
  const toneHex: Record<ElevationGradientTone, string> = {
    flat: palette.flatHex,
    uphill: palette.uphillHex,
    downhill: palette.downhillHex,
  };

  const axisFontSize = Math.round(
    (isLandscape ? 17 : aspectRatio === "4:5" ? 21 : 19) * scale,
  );
  const axisTopGap = Math.round((isLandscape ? 10 : 14) * scale);
  const axisH = axisTopGap + Math.round(axisFontSize * 1.2);
  const plotX = box.x;
  const plotY = box.y;
  const plotW = box.width;
  const plotH = Math.max(Math.round(80 * scale), box.height - axisH);

  const badgeFontSize = Math.round(
    (isLandscape ? 19 : aspectRatio === "4:5" ? 24 : 21) * scale,
  );
  const badgePadX = Math.round((isLandscape ? 8 : 11) * scale);
  const badgePadY = Math.round((isLandscape ? 4 : 5) * scale);
  const badgeH = badgeFontSize + badgePadY * 2;
  const padTop = Math.round((isLandscape ? 4 : 6) * scale);
  const padBottom = Math.round((isLandscape ? 6 : 8) * scale);
  const badgeCurveGap = Math.round((isLandscape ? 10 : 14) * scale);
  const curveTop = plotY + padTop + badgeH + badgeCurveGap;
  const curveBottom = plotY + plotH - padBottom - badgeH - badgeCurveGap;
  const curveH = Math.max(Math.round(28 * scale), curveBottom - curveTop);

  const coords = profile.xNorm.map((xNorm, i) => ({
    x: plotX + clamp(xNorm, 0, 1) * plotW,
    y: curveTop + clamp(profile.yNorm[i], 0, 1) * curveH,
  }));

  // 1. Seamless under-curve upward gradient (transparent sky on posterBgHex,
  //    smoothly rising warm-uphill / cool-downhill tint from bottom up onto the curve)
  const offW = Math.max(1, Math.ceil(plotW));
  const offH = Math.max(1, Math.ceil(plotH));
  const offCanvas = document.createElement("canvas");
  offCanvas.width = offW;
  offCanvas.height = offH;
  const offCtx = offCanvas.getContext("2d");

  if (offCtx) {
    // Horizontal slope color gradient (smoothed opacity weight so uphill/downhill transitions feel organic)
    const slopeGrad = offCtx.createLinearGradient(0, 0, offW, 0);
    for (let i = 0; i < profile.stops.length; i += 1) {
      const stop = profile.stops[i];
      const prev = profile.stops[Math.max(0, i - 1)];
      const next = profile.stops[Math.min(profile.stops.length - 1, i + 1)];
      const smoothedStrength =
        (prev.opacity + stop.opacity * 2 + next.opacity) / 4;
      const intensity =
        stop.tone === "flat"
          ? isDark
            ? 0.36
            : 0.3
          : clamp(0.62 + smoothedStrength * 1.15, 0.65, 1);
      slopeGrad.addColorStop(
        clamp(stop.offset, 0, 1),
        withAlpha(toneHex[stop.tone], intensity),
      );
    }

    offCtx.beginPath();
    offCtx.moveTo(coords[0].x - plotX, offH);
    for (let i = 0; i < coords.length; i += 1) {
      offCtx.lineTo(coords[i].x - plotX, coords[i].y - plotY);
    }
    offCtx.lineTo(coords[coords.length - 1].x - plotX, offH);
    offCtx.closePath();
    offCtx.fillStyle = slopeGrad;
    offCtx.fill();

    // Vertical upward fade: dissolves invisibly at the bottom baseline and rises smoothly onto the curve crest
    const topTargetY = profile.hasElevationVariation
      ? Math.max(0, curveTop - plotY)
      : Math.max(0, curveTop + curveH * 0.5 - plotY);
    const peakAlpha = profile.hasElevationVariation
      ? isDark
        ? 0.64
        : 0.54
      : isDark
        ? 0.34
        : 0.26;

    const fadeMask = offCtx.createLinearGradient(0, offH, 0, topTargetY);
    fadeMask.addColorStop(0, withAlpha(titleHex, 0));
    fadeMask.addColorStop(0.24, withAlpha(titleHex, peakAlpha * 0.22));
    fadeMask.addColorStop(0.58, withAlpha(titleHex, peakAlpha * 0.62));
    fadeMask.addColorStop(1, withAlpha(titleHex, peakAlpha));

    offCtx.globalCompositeOperation = "destination-in";
    offCtx.fillStyle = fadeMask;
    offCtx.fillRect(0, 0, offW, offH);

    ctx.drawImage(offCanvas, plotX, plotY, plotW, plotH);
  }

  // Crisp proportional elevation curve directly atop the upward-fading fill
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < coords.length; i += 1) {
    if (i === 0) ctx.moveTo(coords[i].x, coords[i].y);
    else ctx.lineTo(coords[i].x, coords[i].y);
  }
  ctx.strokeStyle = titleHex;
  ctx.lineWidth = Math.max(1.6, (isLandscape ? 2.6 : 3.2) * scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();

  // 2. High & Low dots + arrow elevation labels (seamless poster-paper backing, dedicated top/bottom safe bands)
  const dotOuterR = (isLandscape ? 6.8 : 8.5) * scale;
  const dotInnerR = (isLandscape ? 4.4 : 5.5) * scale;
  const edgePad = Math.round((isLandscape ? 4 : 6) * scale);
  const badgeRadius = Math.round(5 * scale);

  const extrema: Array<{
    index: number;
    elevationM: number;
    isLow: boolean;
  }> = [
    {
      index: profile.highIndex,
      elevationM: profile.highElevationM,
      isLow: false,
    },
  ];
  if (profile.hasElevationVariation) {
    extrema.push({
      index: profile.lowIndex,
      elevationM: profile.lowElevationM,
      isLow: true,
    });
  }

  ctx.save();
  ctx.font = `600 ${badgeFontSize}px ${fonts.ui}`;
  for (const marker of extrema) {
    const pt = coords[marker.index];
    if (!pt) continue;
    const dotX = clamp(pt.x, plotX + dotOuterR + 1, plotX + plotW - dotOuterR - 1);
    const dotY = pt.y;

    // Halo matching poster paper + high-contrast dot
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotOuterR, 0, Math.PI * 2);
    ctx.fillStyle = posterBgHex;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(dotX, dotY, dotInnerR, 0, Math.PI * 2);
    ctx.fillStyle = titleHex;
    ctx.fill();

    // Seamless poster-toned backing keeps >= 10:1 WCAG contrast without a stark box sticker
    const label = `${marker.isLow ? "↓" : "↑"} ${formatElevationM(marker.elevationM, lang)}`;
    const textW = ctx.measureText(label).width;
    const badgeW = Math.min(plotW - edgePad * 2, textW + badgePadX * 2);
    const badgeX = clamp(
      dotX - badgeW / 2,
      plotX + edgePad,
      plotX + plotW - edgePad - badgeW,
    );
    const badgeY = marker.isLow
      ? plotY + plotH - padBottom - badgeH
      : plotY + padTop;

    drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, badgeRadius);
    ctx.fillStyle = withAlpha(posterBgHex, isDark ? 0.86 : 0.88);
    ctx.fill();

    ctx.fillStyle = titleHex;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      label,
      badgeX + badgeW / 2,
      badgeY + badgeH / 2 + 0.5 * scale,
      badgeW - badgePadX,
    );
  }
  ctx.restore();

  // 3. Distance axis ticks and units
  ctx.save();
  ctx.font = `500 ${axisFontSize}px ${fonts.ui}`;
  ctx.fillStyle = mutedHex;
  ctx.textBaseline = "top";
  const tickY = plotY + plotH + axisTopGap;
  const minTickGap = Math.round(16 * scale);

  const formattedTicks = profile.ticks.map((tick, idx) => {
    const text = formatDistanceM(tick.distanceM, lang);
    const width = ctx.measureText(text).width;
    const isFirst = idx === 0;
    const isLast = idx === profile.ticks.length - 1;
    const anchorX = plotX + tick.ratio * plotW;
    const left = isFirst ? anchorX : isLast ? anchorX - width : anchorX - width / 2;
    const right = left + width;
    const align: CanvasTextAlign = isFirst ? "left" : isLast ? "right" : "center";
    return { text, anchorX, left, right, align, isFirst, isLast };
  });

  const lastTick = formattedTicks[formattedTicks.length - 1];
  let lastDrawnRight = -Infinity;
  let lastDrawnText = "";

  for (const tick of formattedTicks) {
    if (tick.isFirst) {
      ctx.textAlign = tick.align;
      ctx.fillText(tick.text, tick.anchorX, tickY);
      lastDrawnRight = tick.right;
      lastDrawnText = tick.text;
      continue;
    }
    if (tick.isLast) {
      if (tick.left >= lastDrawnRight + minTickGap * 0.5) {
        ctx.textAlign = tick.align;
        ctx.fillText(tick.text, tick.anchorX, tickY);
      }
      continue;
    }
    const clearsPrev = tick.left >= lastDrawnRight + minTickGap;
    const clearsLast = tick.right + minTickGap <= lastTick.left;
    const distinctText =
      tick.text !== lastDrawnText && tick.text !== lastTick.text;
    if (clearsPrev && clearsLast && distinctText) {
      ctx.textAlign = tick.align;
      ctx.fillText(tick.text, tick.anchorX, tickY);
      lastDrawnRight = tick.right;
      lastDrawnText = tick.text;
    }
  }
  ctx.restore();
}

/**
 * Renders a full-bleed WYSIWYG Anime Cel or Manga Ink poster onto a client-side canvas.
 */
export function renderRoutePosterCanvas(
  options: RenderPosterOptions,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;

  const scale = options.scale ?? 1;
  const theme = resolveRouteStudioTheme(options.themeId, options.colorScheme);
  const trimmed = trimTrackForPrivacy(options.track, options.privacyTrimMeters);
  const projected = projectTrackToLocal(trimmed.points, options.origin);
  if (!projected) return null;

  const privacyTrimmed =
    options.privacyTrimMeters > 0 &&
    (trimmed.points.length < options.track.points.length ||
      (trimmed.points[0]?.distanceM ?? 0) >
        (options.track.points[0]?.distanceM ?? 0));
  const elevationProfile = buildElevationProfileModel(projected, {
    rebaseDistanceToZero: privacyTrimmed,
  });

  const layout = computePosterLayoutMetrics({
    aspectRatio: options.aspectRatio,
    scale,
    hasElevationProfile: Boolean(elevationProfile),
  });
  const { width, height, pad, contentW, heroH } = layout;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const fonts = resolvePosterFonts();
  const isLandscape = options.aspectRatio === "16:9";
  const displayTitle = (options.title.trim() || options.track.summary.title || "").trim();
  const displaySubtitle = options.subtitle.trim();

  // Base poster canvas fill
  ctx.fillStyle = theme.posterBgHex;
  ctx.fillRect(0, 0, width, height);

  // 1. Full-Bleed Upper Hero Region (100% edge-to-edge terrain from live viewpoint!)
  const heroSnapshot = renderFullBleedHeroSnapshot({
    projected,
    heightfield: options.heightfield,
    liveCamera: options.liveCamera,
    themeId: options.themeId,
    colorScheme: options.colorScheme,
    viewMode: options.viewMode,
    colorMode: options.colorMode,
    exaggeration: options.exaggeration,
    width,
    height: heroH,
    scale,
    isLandscape,
  });

  if (heroSnapshot) {
    ctx.drawImage(heroSnapshot, 0, 0, width, heroH);
  }

  // 2. Soft Top Atmospheric Scrim (keeps overlaid brand/date/title crisp over any peak)
  const topScrimH = Math.round(heroH * (isLandscape ? 0.34 : 0.3));
  const topGrad = ctx.createLinearGradient(0, 0, 0, topScrimH);
  topGrad.addColorStop(0, withAlpha(theme.posterBgHex, theme.isDark ? 0.92 : 0.88));
  topGrad.addColorStop(0.55, withAlpha(theme.posterBgHex, theme.isDark ? 0.54 : 0.48));
  topGrad.addColorStop(1, withAlpha(theme.posterBgHex, 0));
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, topScrimH);

  // Multi-stop bottom atmospheric mist seamlessly melting terrain into the elevation chart
  const bottomScrimH = Math.round(heroH * 0.24);
  const bottomGrad = ctx.createLinearGradient(0, heroH - bottomScrimH, 0, heroH);
  bottomGrad.addColorStop(0, withAlpha(theme.posterBgHex, 0));
  bottomGrad.addColorStop(0.28, withAlpha(theme.posterBgHex, 0.08));
  bottomGrad.addColorStop(0.58, withAlpha(theme.posterBgHex, 0.38));
  bottomGrad.addColorStop(0.84, withAlpha(theme.posterBgHex, 0.82));
  bottomGrad.addColorStop(1, withAlpha(theme.posterBgHex, 1));
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, heroH - bottomScrimH, width, bottomScrimH);

  // 3. Manga Ink Screentone Margin Accent + Clean Editorial Header Overlay
  const frameInset = Math.round(pad * 0.42);
  if (options.themeId === "mangaInk") {
    ctx.save();
    ctx.fillStyle = withAlpha(theme.posterTitleHex, theme.isDark ? 0.1 : 0.08);
    const dotStep = Math.max(4, Math.round(8 * scale));
    const bandH = Math.round(24 * scale);
    for (let dy = frameInset + dotStep; dy < frameInset + bandH; dy += dotStep) {
      for (let dx = frameInset + dotStep; dx < width - frameInset; dx += dotStep) {
        ctx.beginPath();
        ctx.arc(dx, dy, Math.max(1, 1.4 * scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  const headerTop = pad + (options.themeId === "mangaInk" ? Math.round(12 * scale) : 0);
  ctx.textBaseline = "top";
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `600 ${Math.round((isLandscape ? 14 : 16) * scale)}px ${fonts.mono}`;
  ctx.fillText(options.labels.eyebrow.toUpperCase(), pad, headerTop);

  if (displaySubtitle) {
    ctx.textAlign = "right";
    ctx.fillText(displaySubtitle.toUpperCase(), width - pad, headerTop);
    ctx.textAlign = "left";
  }

  const titleSize = Math.round((isLandscape ? 50 : 72) * scale);
  ctx.fillStyle = theme.posterTitleHex;
  ctx.font = `700 ${titleSize}px ${fonts.display}`;
  const titleLines = wrapDisplayText(
    ctx,
    displayTitle,
    contentW,
    2,
  );
  let cursorY = headerTop + Math.round((isLandscape ? 30 : 38) * scale);
  for (const line of titleLines) {
    ctx.fillText(line, pad, cursorY);
    cursorY += Math.round(titleSize * 1.08);
  }

  if (options.themeId === "mangaInk") {
    ctx.fillStyle = theme.posterAccentHex;
    ctx.fillRect(
      pad,
      cursorY + Math.round(4 * scale),
      Math.round(68 * scale),
      Math.round(5 * scale),
    );
  }

  // 4. Lower Band: Seamless Upward-Gradient Elevation Profile + Mono Footer
  if (elevationProfile && layout.profileBox) {
    drawPosterElevationProfile(ctx, elevationProfile, layout.profileBox, {
      aspectRatio: options.aspectRatio,
      colorScheme: options.colorScheme,
      isDark: theme.isDark,
      posterBgHex: theme.posterBgHex,
      titleHex: theme.posterTitleHex,
      mutedHex: theme.posterMutedHex,
      fonts,
      lang: options.lang,
      scale,
    });
  }

  // Crisp monospace footer
  const footerY = layout.footerY;
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `500 ${layout.footerFontSize}px ${fonts.mono}`;
  ctx.textBaseline = "bottom";
  ctx.fillText(options.labels.elevationScale.toUpperCase(), pad, footerY);
  ctx.textAlign = "right";
  ctx.fillText(options.labels.footerText.toUpperCase(), width - pad, footerY);
  ctx.textAlign = "left";

  // 5. Outer Editorial Frame (Manga Ink bold 3px panel frame; Anime Cel crisp keyline)
  if (options.themeId === "mangaInk") {
    ctx.strokeStyle = theme.posterBorderHex;
    ctx.lineWidth = Math.max(2.5, 3.6 * scale);
    ctx.strokeRect(
      frameInset,
      frameInset,
      width - frameInset * 2,
      height - frameInset * 2,
    );
  } else {
    ctx.strokeStyle = withAlpha(theme.posterBorderHex, theme.isDark ? 0.55 : 0.35);
    ctx.lineWidth = Math.max(1.2, 1.8 * scale);
    ctx.strokeRect(
      frameInset,
      frameInset,
      width - frameInset * 2,
      height - frameInset * 2,
    );
  }

  return canvas;
}

export async function downloadPosterCanvasPng(
  canvas: HTMLCanvasElement,
  fileName: string,
): Promise<boolean> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png"),
  );
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
