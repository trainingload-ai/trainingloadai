/**
 * WYSIWYG Full-Bleed Client-Side PNG Poster Renderer for the 2 Japanese styles
 * (`Anime Cel` and `Manga Ink`) in both Light and Dark color schemes.
 *
 * Captures the user's exact live camera angle and expansive horizon-faded terrain
 * filling 100% edge-to-edge of the upper poster hero region, with soft atmospheric
 * scrims so typography stays crisp over any mountain peak.
 */
import * as THREE from "three";
import { computeCameraFraming } from "./camera";
import { computeRouteMetricScale } from "./metrics";
import { projectTrackToLocal, trimTrackForPrivacy } from "./projection";
import { buildRouteTerrainScene } from "./scene-builder";
import { hexToRgbTuple, resolveRouteStudioTheme } from "./themes";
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
  stats: PosterStatDisplay[];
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

function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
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
  const fov = liveCamera?.fov ?? 36;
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

  if (liveCamera) {
    // Preserve exact user viewing angle & target, gently pulling back along the same ray
    // if the poster hero is narrower than the live viewport so the full route stays framed.
    const [px, py, pz] = liveCamera.position;
    const [tx, ty, tz] = liveCamera.target;
    const dx = px - tx;
    const dy = py - ty;
    const dz = pz - tz;
    const liveDist = Math.max(10, Math.hypot(dx, dy, dz));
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
    camera.up.set(...liveCamera.up);
    camera.position.set(
      tx + dx * pullback,
      ty + dy * pullback,
      tz + dz * pullback,
    );
    camera.lookAt(tx, ty, tz);
  } else {
    const framing = computeCameraFraming(
      projected,
      exaggeration,
      heroAspect,
      fov,
      viewMode,
      heightfield,
    );
    camera.near = framing.near;
    camera.far = framing.far;
    camera.position.set(...framing.position);
    camera.lookAt(...framing.target);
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

function drawElevationSilhouette(
  ctx: CanvasRenderingContext2D,
  projected: ProjectedTrack,
  x: number,
  y: number,
  width: number,
  height: number,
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
          ((pt.elevationM - projected.minElevationM) / elevSpan) * (height * 0.84) -
          height * 0.08
        : y + height * 0.65;
    return { px, py };
  });

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(coords[0].px, y + height);
  for (let i = 0; i < coords.length; i += 1) {
    ctx.lineTo(coords[i].px, coords[i].py);
  }
  ctx.lineTo(coords[coords.length - 1].px, y + height);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < coords.length; i += 1) {
    if (i === 0) ctx.moveTo(coords[i].px, coords[i].py);
    else ctx.lineTo(coords[i].px, coords[i].py);
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.5, 2.4 * scale);
  ctx.lineJoin = "round";
  ctx.stroke();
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
  fonts: { display: string; ui: string; mono: string },
  isLandscape: boolean,
) {
  const visible = stats.slice(0, 4);
  if (visible.length === 0) return;
  const colW = width / visible.length;
  const labelSize = Math.round((isLandscape ? 14 : 16) * scale);
  const valSize = Math.round((isLandscape ? 36 : 42) * scale);

  ctx.save();
  ctx.textBaseline = "top";
  for (let i = 0; i < visible.length; i += 1) {
    const stat = visible[i];
    const sx =
      x + i * colW + (colors.divider && i > 0 ? Math.round(16 * scale) : 0);
    if (colors.divider && i > 0) {
      ctx.strokeStyle = colors.divider;
      ctx.lineWidth = Math.max(1.2, 2 * scale);
      ctx.beginPath();
      ctx.moveTo(x + i * colW, y - Math.round(4 * scale));
      ctx.lineTo(x + i * colW, y + labelSize + valSize + Math.round(12 * scale));
      ctx.stroke();
    }
    ctx.fillStyle = colors.label;
    ctx.font = `600 ${labelSize}px ${fonts.mono}`;
    ctx.fillText(stat.label.toUpperCase(), sx, y, colW - Math.round(24 * scale));

    ctx.fillStyle =
      stat.key === "ascent" ? colors.ascentAccent : colors.value;
    ctx.font = `700 ${valSize}px ${fonts.ui}`;
    ctx.fillText(
      stat.value,
      sx,
      y + labelSize + Math.round(8 * scale),
      colW - Math.round(24 * scale),
    );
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

  const baseDims = POSTER_DIMENSIONS[options.aspectRatio];
  const scale = options.scale ?? 1;
  const width = Math.round(baseDims.width * scale);
  const height = Math.round(baseDims.height * scale);
  const theme = resolveRouteStudioTheme(options.themeId, options.colorScheme);
  const trimmed = trimTrackForPrivacy(options.track, options.privacyTrimMeters);
  const projected = projectTrackToLocal(trimmed.points, options.origin);
  if (!projected) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const fonts = resolvePosterFonts();
  const isLandscape = options.aspectRatio === "16:9";
  const pad = Math.round(Math.min(width, height) * (isLandscape ? 0.052 : 0.062));
  const contentW = width - pad * 2;
  const displayTitle = (options.title.trim() || options.track.summary.title || "").trim();
  const displaySubtitle = options.subtitle.trim();

  // Base poster canvas fill
  ctx.fillStyle = theme.posterBgHex;
  ctx.fillRect(0, 0, width, height);

  // 1. Full-Bleed Upper Hero Region (100% edge-to-edge terrain from live viewpoint!)
  const footerBandH = Math.round(height * (isLandscape ? 0.28 : 0.255));
  const heroH = Math.max(220, height - footerBandH);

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
  });

  if (heroSnapshot) {
    ctx.drawImage(heroSnapshot, 0, 0, width, heroH);
  }

  // 2. Soft Top Atmospheric Scrim (keeps overlaid brand/date/title crisp over any peak)
  const topScrimH = Math.round(heroH * (isLandscape ? 0.36 : 0.32));
  const topGrad = ctx.createLinearGradient(0, 0, 0, topScrimH);
  topGrad.addColorStop(0, hexWithAlpha(theme.posterBgHex, theme.isDark ? 0.92 : 0.88));
  topGrad.addColorStop(0.58, hexWithAlpha(theme.posterBgHex, theme.isDark ? 0.56 : 0.5));
  topGrad.addColorStop(1, hexWithAlpha(theme.posterBgHex, 0));
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, topScrimH);

  // Soft Bottom Mist Blend seamlessly melting terrain into the editorial stats band
  const bottomScrimH = Math.round(heroH * 0.14);
  const bottomGrad = ctx.createLinearGradient(0, heroH - bottomScrimH, 0, heroH);
  bottomGrad.addColorStop(0, hexWithAlpha(theme.posterBgHex, 0));
  bottomGrad.addColorStop(1, hexWithAlpha(theme.posterBgHex, 0.96));
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, heroH - bottomScrimH, width, bottomScrimH);

  // 3. Manga Ink Screentone Margin Accent + Clean Editorial Header Overlay
  const frameInset = Math.round(pad * 0.42);
  if (options.themeId === "mangaInk") {
    ctx.save();
    ctx.fillStyle = theme.isDark
      ? "rgba(226, 232, 240, 0.1)"
      : "rgba(17, 19, 24, 0.08)";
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

  // 4. Lower Editorial Band: Horizontal Divider + Stats Row + Elevation Silhouette + Mono Footer
  const dividerY = heroH;
  ctx.strokeStyle = theme.posterBorderHex;
  ctx.lineWidth = Math.max(1.5, (options.themeId === "mangaInk" ? 2.6 : 1.8) * scale);
  ctx.beginPath();
  ctx.moveTo(pad, dividerY);
  ctx.lineTo(width - pad, dividerY);
  ctx.stroke();

  const statsY = dividerY + Math.round((isLandscape ? 22 : 28) * scale);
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
      divider:
        options.themeId === "mangaInk"
          ? hexWithAlpha(theme.posterBorderHex, theme.isDark ? 0.35 : 0.9)
          : undefined,
    },
    fonts,
    isLandscape,
  );

  // Elevation silhouette strip
  const profH = Math.round((isLandscape ? 56 : 82) * scale);
  const profY = height - pad - profH - Math.round((isLandscape ? 34 : 44) * scale);
  drawElevationSilhouette(
    ctx,
    projected,
    pad,
    profY,
    contentW,
    profH,
    options.themeId === "animeCel"
      ? theme.isDark
        ? "rgba(126, 164, 166, 0.24)"
        : "rgba(126, 155, 181, 0.32)"
      : theme.isDark
        ? "rgba(226, 232, 240, 0.16)"
        : "rgba(17, 19, 24, 0.14)",
    theme.posterTitleHex,
    scale,
  );

  // Crisp monospace footer
  const footerY = height - pad;
  ctx.fillStyle = theme.posterMutedHex;
  ctx.font = `500 ${Math.round((isLandscape ? 13 : 14) * scale)}px ${fonts.mono}`;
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
    ctx.strokeStyle = hexWithAlpha(theme.posterBorderHex, theme.isDark ? 0.55 : 0.35);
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
): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png"),
  );
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
