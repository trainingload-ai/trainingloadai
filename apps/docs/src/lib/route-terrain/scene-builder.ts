/**
 * Three.js 3D terrain & route scene builder for the 2 signature Japanese styles:
 * - Anime Cel (smooth-normal 3-band stepped cel shading + indigo/twilight keylines)
 * - Manga Ink (smooth-normal 3-step G-pen cel hatching/halftone + bold ink strokes)
 *
 * The fwidth anti-aliased parallel ridge-line shader & gamma-space ink blending
 * technique is adapted from geekplux/vert (MIT License, https://github.com/geekplux/vert).
 */
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { sampleHeightfield, smoothHeightfield } from "./terrarium";
import {
  hexToRgbTuple,
  resolveRouteStudioTheme,
  sampleThemeMetricRgb,
  type RouteStudioTheme,
} from "./themes";
import type {
  MetricScale,
  ProjectedTrack,
  RouteColorMode,
  RouteStudioColorScheme,
  RouteStudioThemeId,
  TerrainHeightfield,
} from "./types";

export type BuiltRouteScene = {
  scene: THREE.Scene;
  lineMaterials: LineMaterial[];
  updateCameraDepthRange: (camera: THREE.Camera) => void;
  routeWorldPositions: Array<[number, number, number]>;
  scrubMarker: THREE.Sprite;
  setScrubIndex: (index: number | null) => void;
  dispose: () => void;
};

const TERRAIN_VERTEX_SHADER = /* glsl */ `
  attribute float aRow;
  attribute float aElevNorm;
  attribute vec2 aNormXZ;

  varying float vRow;
  varying float vElevNorm;
  varying float vWorldY;
  varying vec2 vNormXZ;
  varying vec3 vViewPosition;
  varying vec3 vSmoothNormal;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vRow = aRow;
    vElevNorm = aElevNorm;
    vWorldY = position.y;
    vNormXZ = aNormXZ;
    vViewPosition = mvPosition.xyz;
    vSmoothNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Style codes: 0 = Anime Cel, 1 = Manga Ink
const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
  uniform int uStyle;
  uniform float uIsDark;
  uniform vec3 uInk;
  uniform vec3 uHorizonColor;
  uniform float uRowStep;
  uniform float uFrontRow;
  uniform float uPixelRatio;
  uniform vec2 uDepthRange;
  uniform vec3 uLightDirection;
  uniform float uContourStep;

  varying float vRow;
  varying float vElevNorm;
  varying float vWorldY;
  varying vec2 vNormXZ;
  varying vec3 vViewPosition;
  varying vec3 vSmoothNormal;

  float gridLine(float coord, float widthPx, float crowdPx) {
    float perPixel = max(fwidth(coord), 1e-6);
    float distancePx = abs(fract(coord + 0.5) - 0.5) / perPixel;
    float coverage = 1.0 - smoothstep(widthPx * 0.5 - 0.5, widthPx * 0.5 + 0.5, distancePx);
    return coverage * smoothstep(crowdPx * 0.45, crowdPx, 1.0 / perPixel);
  }

  float edgeLine(float value, float edge, float widthPx) {
    float distancePx = abs(value - edge) / max(fwidth(value), 1e-6);
    return 1.0 - smoothstep(widthPx * 0.5 - 0.5, widthPx * 0.5 + 0.5, distancePx);
  }

  // Screen-space 45-degree manga G-pen hatching
  float mangaHatch(vec2 fragCoord, float spacingPx, float strokePx, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    float proj = (fragCoord.x * c + fragCoord.y * s) / spacingPx;
    float dist = abs(fract(proj) - 0.5) * spacingPx;
    return 1.0 - smoothstep(strokePx * 0.5 - 0.35, strokePx * 0.5 + 0.35, dist);
  }

  // Screen-space manga halftone dot pattern
  float mangaDots(vec2 fragCoord, float cellPx, float radiusFrac) {
    vec2 cell = fract(fragCoord / cellPx) - 0.5;
    float d = length(cell);
    return 1.0 - smoothstep(radiusFrac - 0.08, radiusFrac + 0.08, d);
  }

  void main() {
    vec3 smoothNormal = normalize(vSmoothNormal);
    vec3 lightDir = normalize(uLightDirection);
    float celLight = clamp(dot(smoothNormal, lightDir), 0.0, 1.0);
    float depth = clamp(
      (-vViewPosition.z - uDepthRange.x) / max(uDepthRange.y - uDepthRange.x, 1e-6),
      0.0,
      1.0
    );

    float rowCoord = (uFrontRow - vRow) / uRowStep;
    float contourCoord = vWorldY / max(uContourStep, 1e-4);
    vec3 viewDir = normalize(-vViewPosition);
    float rim = 1.0 - abs(dot(smoothNormal, viewDir));

    vec3 inkGamma = pow(uInk, vec3(1.0 / 2.2));
    vec3 horizonGamma = pow(uHorizonColor, vec3(1.0 / 2.2));
    vec3 outGamma = horizonGamma;

    if (uStyle == 0) {
      // Anime Cel: smooth-normal 3-band crisp stepped cel shading + refined linework
      float litMix = smoothstep(0.655, 0.675, celLight);
      float midMix = smoothstep(0.425, 0.445, celLight);
      float contour = gridLine(contourCoord, 1.0 * uPixelRatio, 5.4 * uPixelRatio);
      float ridge = gridLine(rowCoord, 0.85 * uPixelRatio * mix(1.12, 0.72, depth), 5.2 * uPixelRatio);
      float silhouette = smoothstep(0.77, 0.91, rim);

      if (uIsDark < 0.5) {
        // Light mode: sunlit alpine sage/ivory -> slate-indigo -> deep indigo shadow
        vec3 sunlitValley = vec3(0.780, 0.847, 0.737); // #C7D8BC
        vec3 sunlitPeak = vec3(0.914, 0.933, 0.863);   // #E9EEDC
        vec3 litBand = mix(sunlitValley, sunlitPeak, smoothstep(0.18, 0.82, vElevNorm));
        vec3 midBand = vec3(0.494, 0.608, 0.710);      // #7E9BB5
        vec3 shadowBand = vec3(0.263, 0.353, 0.459);   // #435A75

        vec3 celColor = mix(shadowBand, midBand, midMix);
        celColor = mix(celColor, litBand, litMix);

        float lineInk = clamp(max(max(contour * 0.50, ridge * mix(0.36, 0.12, depth)), silhouette * 0.85), 0.0, 1.0);
        outGamma = mix(celColor, inkGamma, lineInk);
      } else {
        // Dark mode: calm twilight anime cel blended into deep neutral obsidian canvas
        vec3 moonValley = vec3(0.205, 0.275, 0.310);   // #34464F
        vec3 moonPeak = vec3(0.320, 0.415, 0.440);     // #526A70
        vec3 litBand = mix(moonValley, moonPeak, smoothstep(0.16, 0.84, vElevNorm));
        vec3 midBand = vec3(0.140, 0.188, 0.245);      // #24303E
        vec3 shadowBand = vec3(0.088, 0.112, 0.150);   // #161C26

        vec3 celColor = mix(shadowBand, midBand, midMix);
        celColor = mix(celColor, litBand, litMix);

        vec3 deepKeyline = vec3(0.045, 0.055, 0.075);  // #0B0E13
        float lightLine = clamp(max(contour * 0.36, ridge * mix(0.24, 0.08, depth)), 0.0, 1.0);
        outGamma = mix(celColor, inkGamma, lightLine);
        outGamma = mix(outGamma, deepKeyline, silhouette * 0.78);
      }
    } else {
      // Manga Ink: smooth-normal 3-step Japanese G-pen cel + hatching/halftone + bold ink strokes
      float bandEdge1 = edgeLine(celLight, 0.70, 1.1 * uPixelRatio) * 0.68;
      float bandEdge2 = edgeLine(celLight, 0.45, 1.15 * uPixelRatio) * 0.78;
      float ridge = gridLine(rowCoord, 1.1 * uPixelRatio * mix(1.18, 0.82, depth), 4.8 * uPixelRatio);
      float contour = gridLine(contourCoord, 1.05 * uPixelRatio, 5.2 * uPixelRatio);
      float silhouette = smoothstep(0.74, 0.89, rim) * 0.94;

      if (uIsDark < 0.5) {
        // Light mode: crisp pure white manga paper + black G-pen ink
        vec3 paper = vec3(0.992, 0.992, 0.992);
        float tone = 0.0;
        if (celLight < 0.45) {
          float h1 = mangaHatch(gl_FragCoord.xy, 4.2 * uPixelRatio, 1.45 * uPixelRatio, 0.7854);
          float h2 = mangaHatch(gl_FragCoord.xy, 4.6 * uPixelRatio, 1.15 * uPixelRatio, -0.7854);
          tone = max(max(h1, h2) * 0.90, 0.56);
        } else if (celLight < 0.70) {
          float h1 = mangaHatch(gl_FragCoord.xy, 5.2 * uPixelRatio, 1.15 * uPixelRatio, 0.7854);
          float dots = mangaDots(gl_FragCoord.xy, 5.5 * uPixelRatio, 0.23);
          tone = max(h1 * 0.58, dots * 0.20);
        } else {
          float valleyDots = mangaDots(gl_FragCoord.xy, 6.2 * uPixelRatio, 0.17) * (1.0 - smoothstep(0.15, 0.55, vElevNorm));
          tone = valleyDots * 0.13;
        }
        float inkAmount = clamp(
          max(tone, max(max(ridge * mix(0.84, 0.32, depth), contour * 0.72), max(silhouette, max(bandEdge1, bandEdge2)))),
          0.0,
          1.0
        );
        outGamma = mix(paper, inkGamma, inkAmount);
      } else {
        // Dark mode: Manga Nocturne (calm dark graphite engraving with silver ridge lines, zero bright halo)
        vec3 nightPaper = vec3(0.078, 0.080, 0.094);   // #141418
        vec3 litSurface = vec3(0.208, 0.218, 0.242);   // #35383E
        vec3 midSurface = vec3(0.148, 0.155, 0.172);   // #26272C
        vec3 shadowSurface = vec3(0.098, 0.102, 0.116); // #191A1E
        vec3 deepInk = vec3(0.045, 0.047, 0.055);      // #0B0C0E

        vec3 baseShade = shadowSurface;
        if (celLight >= 0.70) {
          float valleyDots = mangaDots(gl_FragCoord.xy, 6.0 * uPixelRatio, 0.17) * (1.0 - smoothstep(0.15, 0.55, vElevNorm));
          baseShade = mix(litSurface, midSurface, valleyDots * 0.45);
        } else if (celLight >= 0.45) {
          float h1 = mangaHatch(gl_FragCoord.xy, 5.2 * uPixelRatio, 1.1 * uPixelRatio, 0.7854);
          float dots = mangaDots(gl_FragCoord.xy, 5.8 * uPixelRatio, 0.19);
          baseShade = mix(midSurface, litSurface, max(h1 * 0.35, dots * 0.22));
        } else {
          float h1 = mangaHatch(gl_FragCoord.xy, 5.0 * uPixelRatio, 1.0 * uPixelRatio, 0.7854);
          float h2 = mangaHatch(gl_FragCoord.xy, 5.4 * uPixelRatio, 0.9 * uPixelRatio, -0.7854);
          baseShade = mix(nightPaper, midSurface, max(h1, h2) * 0.28);
        }

        // Crisp restrained silver-zinc ridges/contours + deep charcoal shadow-band borders
        float lineLight = clamp(max(ridge * mix(0.45, 0.14, depth), contour * 0.40), 0.0, 1.0);
        outGamma = mix(baseShade, inkGamma, lineLight);
        outGamma = mix(outGamma, deepInk, clamp(max(silhouette * 0.85, max(bandEdge1 * 0.7, bandEdge2 * 0.75)), 0.0, 1.0));
      }
    }

    // Seamless elliptical perimeter + aerial perspective horizon fade into canvas background
    float radialDist = length(vNormXZ);
    float boxDist = max(abs(vNormXZ.x), abs(vNormXZ.y));
    float edgeMetric = mix(radialDist, boxDist, 0.32);
    float edgeFade = smoothstep(0.46, 0.95, edgeMetric);
    float aerialFade = smoothstep(0.52, 1.0, depth) * 0.46;
    float horizonMix = clamp(max(edgeFade, aerialFade), 0.0, 1.0);
    outGamma = mix(outGamma, horizonGamma, horizonMix);

    gl_FragColor = vec4(pow(outGamma, vec3(2.2)), 1.0);
    #include <colorspace_fragment>
  }
`;

function styleToInt(id: RouteStudioThemeId): number {
  return id === "mangaInk" ? 1 : 0;
}

function buildTerrainGeometry(
  field: TerrainHeightfield,
  exaggeration: number,
): { geometry: THREE.BufferGeometry; worldBounds: THREE.Box3 } {
  const { cols: w, rows: h, heights, minX, maxX, minZ, maxZ, minElevationM } = field;
  const elevSpan = Math.max(field.maxElevationM - minElevationM, 1);
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const vertexCount = w * h;
  const positions = new Float32Array(vertexCount * 3);
  const rows = new Float32Array(vertexCount);
  const elevNorms = new Float32Array(vertexCount);
  const normXZs = new Float32Array(vertexCount * 2);

  const triangleCount = (w - 1) * (h - 1) * 2;
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(triangleCount * 3);

  const worldBounds = new THREE.Box3();
  const tmpVec = new THREE.Vector3();

  let v = 0;
  for (let j = 0; j < h; j += 1) {
    const z = minZ + (j / (h - 1)) * spanZ;
    const normZ = (j / Math.max(1, h - 1)) * 2 - 1;
    for (let i = 0; i < w; i += 1) {
      const x = minX + (i / (w - 1)) * spanX;
      const elev = heights[j * w + i] ?? minElevationM;
      const y = (elev - minElevationM) * exaggeration;
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      rows[v] = j;
      elevNorms[v] = Math.min(1, Math.max(0, (elev - minElevationM) / elevSpan));
      normXZs[v * 2] = (i / Math.max(1, w - 1)) * 2 - 1;
      normXZs[v * 2 + 1] = normZ;
      tmpVec.set(x, y, z);
      worldBounds.expandByPoint(tmpVec);
      v += 1;
    }
  }

  let t = 0;
  for (let j = 0; j < h - 1; j += 1) {
    for (let i = 0; i < w - 1; i += 1) {
      const a = j * w + i;
      const b = a + 1;
      const c = a + 1 + w;
      const d = a + w;
      indices[t] = a;
      indices[t + 1] = d;
      indices[t + 2] = b;
      indices[t + 3] = b;
      indices[t + 4] = d;
      indices[t + 5] = c;
      t += 6;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aRow", new THREE.BufferAttribute(rows, 1));
  geometry.setAttribute("aElevNorm", new THREE.BufferAttribute(elevNorms, 1));
  geometry.setAttribute("aNormXZ", new THREE.BufferAttribute(normXZs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  return { geometry, worldBounds };
}

function createMarkerSpriteTexture(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  width = 128,
  height = 128,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function buildStartBeaconSprite(theme: RouteStudioTheme): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture(
    (ctx, w, h) => {
      const cx = w / 2;
      const baseY = h - 22;
      const headY = h / 2 - 14;
      ctx.clearRect(0, 0, w, h);

      // Subtle soft ground anchor ring
      ctx.beginPath();
      ctx.ellipse(cx, baseY, 15, 6.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = theme.isDark
        ? "rgba(0, 0, 0, 0.45)"
        : "rgba(15, 23, 42, 0.18)";
      ctx.fill();

      // Delicate vertical pin stem
      ctx.beginPath();
      ctx.moveTo(cx, baseY);
      ctx.lineTo(cx, headY + 18);
      ctx.lineWidth = 4.5;
      ctx.lineCap = "round";
      ctx.strokeStyle = theme.isDark ? "#F8FAFC" : theme.startStrokeHex;
      ctx.stroke();

      // Sleek minimalist beacon head: crisp outer ring -> white rim -> vibrant emerald core
      ctx.beginPath();
      ctx.arc(cx, headY, 22, 0, Math.PI * 2);
      ctx.fillStyle = theme.isDark ? "#0F1722" : theme.startStrokeHex;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, headY, 17.5, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, headY, 10.5, 0, Math.PI * 2);
      ctx.fillStyle = "#10B981";
      ctx.fill();
    },
    128,
    160,
  );
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0.14);
  sprite.scale.set(0.024, 0.03, 1);
  sprite.renderOrder = 24;
  return sprite;
}

function buildFinishPinSprite(theme: RouteStudioTheme): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture(
    (ctx, w, h) => {
      const cx = w / 2;
      const baseY = h - 22;
      const headY = h / 2 - 14;
      ctx.clearRect(0, 0, w, h);

      // Subtle ground anchor shadow
      ctx.beginPath();
      ctx.ellipse(cx, baseY, 14, 6, 0, 0, Math.PI * 2);
      ctx.fillStyle = theme.isDark
        ? "rgba(0, 0, 0, 0.45)"
        : "rgba(15, 23, 42, 0.18)";
      ctx.fill();

      // Crisp pin stem
      ctx.beginPath();
      ctx.moveTo(cx, baseY);
      ctx.lineTo(cx, headY + 18);
      ctx.lineWidth = 4.5;
      ctx.lineCap = "round";
      ctx.strokeStyle = theme.isDark ? "#F8FAFC" : theme.startStrokeHex;
      ctx.stroke();

      // Refined double-ring accent finish beacon (distinct coral/crimson target)
      ctx.beginPath();
      ctx.arc(cx, headY, 22, 0, Math.PI * 2);
      ctx.fillStyle = theme.routeOuterInkHex;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, headY, 17.5, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, headY, 12.5, 0, Math.PI * 2);
      ctx.fillStyle = theme.routeDefaultHex;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, headY, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
    },
    128,
    160,
  );
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0.14);
  sprite.scale.set(0.024, 0.03, 1);
  sprite.renderOrder = 24;
  return sprite;
}

function buildSummitSprite(theme: RouteStudioTheme): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture(
    (ctx, w, h) => {
      const cx = w / 2;
      const baseY = h - 22;
      const headY = h / 2 - 14;
      const r = 21;
      ctx.clearRect(0, 0, w, h);

      // Subtle ground anchor dot
      ctx.beginPath();
      ctx.ellipse(cx, baseY, 13, 5.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = theme.isDark
        ? "rgba(0, 0, 0, 0.45)"
        : "rgba(15, 23, 42, 0.16)";
      ctx.fill();

      // Delicate vertical stem
      ctx.beginPath();
      ctx.moveTo(cx, baseY);
      ctx.lineTo(cx, headY + r);
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.strokeStyle = theme.isDark ? "#F8FAFC" : theme.summitFillHex;
      ctx.stroke();

      // Sleek compact alpine peak diamond with clean mountain chevron inside
      const traceDiamond = (radius: number) => {
        ctx.beginPath();
        ctx.moveTo(cx, headY - radius);
        ctx.lineTo(cx + radius, headY);
        ctx.lineTo(cx, headY + radius);
        ctx.lineTo(cx - radius, headY);
        ctx.closePath();
      };

      traceDiamond(r + 4);
      ctx.fillStyle = theme.summitOutlineHex;
      ctx.fill();

      traceDiamond(r);
      ctx.fillStyle = theme.summitFillHex;
      ctx.fill();

      // Crisp minimalist mountain-peak chevron inside diamond
      ctx.beginPath();
      ctx.moveTo(cx - 8.5, headY + 4.5);
      ctx.lineTo(cx, headY - 6);
      ctx.lineTo(cx + 8.5, headY + 4.5);
      ctx.lineWidth = 3.8;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = theme.summitOutlineHex;
      ctx.stroke();
    },
    128,
    160,
  );
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0.14);
  sprite.scale.set(0.025, 0.031, 1);
  sprite.renderOrder = 25;
  return sprite;
}

function buildScrubDotSprite(theme: RouteStudioTheme): THREE.Sprite {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.fillStyle = theme.routeOuterInkHex;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fillStyle = theme.scrubRingHex;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fillStyle = theme.scrubFillHex;
    ctx.fill();
  });
  const material = new THREE.SpriteMaterial({
    map: texture ?? undefined,
    color: texture ? 0xffffff : theme.scrubFillHex,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.024, 0.024, 1);
  sprite.renderOrder = 30;
  sprite.visible = false;
  return sprite;
}

export function buildRouteTerrainScene(options: {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  exaggeration: number;
  themeId: RouteStudioThemeId;
  colorScheme?: RouteStudioColorScheme;
  colorMode: RouteColorMode;
  metricScale: MetricScale | null;
  viewportWidth: number;
  viewportHeight: number;
  pixelRatio?: number;
  routeLineWidth?: number;
}): BuiltRouteScene {
  const {
    projected,
    heightfield: rawHeightfield,
    exaggeration,
    themeId,
    colorScheme = "light",
    colorMode,
    metricScale,
    viewportWidth,
    viewportHeight,
    pixelRatio = 1,
    routeLineWidth = 4.0,
  } = options;

  const theme = resolveRouteStudioTheme(themeId, colorScheme);
  const heightfield = smoothHeightfield(rawHeightfield, 2);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.canvasBgHex);

  const disposables: Array<{ dispose: () => void }> = [];
  const lineMaterials: LineMaterial[] = [];

  // 1. Expansive Horizon-Faded Japanese Anime Cel / Manga Ink Terrain
  const { geometry: terrainGeo, worldBounds } = buildTerrainGeometry(
    heightfield,
    exaggeration,
  );
  const longestSide = Math.max(
    heightfield.maxX - heightfield.minX,
    heightfield.maxZ - heightfield.minZ,
  );
  const spanRatio =
    longestSide / Math.max(projected.bounds.horizontalExtentM, 120);
  const effectiveRidgeLines = Math.min(
    heightfield.rows * 1.6,
    theme.ridgeLineCount * Math.min(3.4, Math.max(1.45, spanRatio * 0.58)),
  );
  const rowStep = Math.max(
    0.6,
    (heightfield.rows - 1) / Math.max(12, effectiveRidgeLines),
  );
  const fieldElevSpan = Math.max(
    heightfield.maxElevationM - heightfield.minElevationM,
    4,
  );
  const routeRelativeSpan =
    projected.elevationRangeM > 1
      ? Math.min(fieldElevSpan, Math.max(projected.elevationRangeM * 1.8, 28))
      : fieldElevSpan;
  const elevSpanWorld = Math.max(routeRelativeSpan * exaggeration, 12);
  const contourStepWorld = Math.max(elevSpanWorld / 14, 3.5);

  const terrainUniforms = {
    uStyle: { value: styleToInt(themeId) },
    uIsDark: { value: theme.isDark ? 1.0 : 0.0 },
    uInk: { value: new THREE.Color(theme.inkHex) },
    uHorizonColor: { value: new THREE.Color(theme.canvasBgHex) },
    uRowStep: { value: rowStep },
    uFrontRow: { value: heightfield.rows - 1 },
    uPixelRatio: { value: pixelRatio },
    uDepthRange: { value: new THREE.Vector2(100, 10000) },
    uLightDirection: { value: new THREE.Vector3(-0.58, 0.56, 0.6).normalize() },
    uContourStep: { value: contourStepWorld },
  };

  const terrainMat = new THREE.ShaderMaterial({
    uniforms: terrainUniforms,
    vertexShader: TERRAIN_VERTEX_SHADER,
    fragmentShader: TERRAIN_FRAGMENT_SHADER,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.frustumCulled = false;
  terrainMesh.renderOrder = 0;
  scene.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // Depth-range updater for front-to-back aerial perspective & line fade
  const corners = [
    new THREE.Vector3(worldBounds.min.x, worldBounds.min.y, worldBounds.min.z),
    new THREE.Vector3(worldBounds.max.x, worldBounds.min.y, worldBounds.min.z),
    new THREE.Vector3(worldBounds.min.x, worldBounds.min.y, worldBounds.max.z),
    new THREE.Vector3(worldBounds.max.x, worldBounds.min.y, worldBounds.max.z),
    new THREE.Vector3(worldBounds.min.x, worldBounds.max.y, worldBounds.min.z),
    new THREE.Vector3(worldBounds.max.x, worldBounds.max.y, worldBounds.min.z),
    new THREE.Vector3(worldBounds.min.x, worldBounds.max.y, worldBounds.max.z),
    new THREE.Vector3(worldBounds.max.x, worldBounds.max.y, worldBounds.max.z),
  ];
  const tmpCorner = new THREE.Vector3();
  const updateCameraDepthRange = (camera: THREE.Camera) => {
    camera.updateMatrixWorld();
    let near = Infinity;
    let far = -Infinity;
    for (const c of corners) {
      tmpCorner.copy(c).applyMatrix4(camera.matrixWorldInverse);
      const z = -tmpCorner.z;
      if (z < near) near = z;
      if (z > far) far = z;
    }
    const clampedNear = Math.max(1, near);
    if (Number.isFinite(clampedNear) && Number.isFinite(far) && far > clampedNear) {
      terrainUniforms.uDepthRange.value.set(clampedNear, far);
    }
  };

  // 2. Crisp 3-Layer Cel-Inked Route Stack (Outer Ink -> White Halo -> Vibrant Core)
  const baseElevation = heightfield.minElevationM;
  const routeLift = Math.max(2.2, projected.bounds.horizontalExtentM * 0.0038);
  const haloLift = Math.max(1.4, routeLift * 0.72);
  const outerLift = Math.max(0.8, routeLift * 0.5);

  const routeWorldPositions: Array<[number, number, number]> = [];
  const outerPositionsFlat: number[] = [];
  const haloPositionsFlat: number[] = [];
  const routePositionsFlat: number[] = [];
  const routeColorsFlat: number[] = [];

  const defaultRgb = hexToRgbTuple(theme.routeDefaultHex);
  const useMetricColors =
    colorMode !== "route" && Boolean(metricScale?.variable);

  for (let i = 0; i < projected.points.length; i += 1) {
    const pt = projected.points[i];
    const demElev = sampleHeightfield(heightfield, pt.xM, pt.zM);
    const groundY = (demElev - baseElevation) * exaggeration;
    const routeY = groundY + routeLift;

    routeWorldPositions.push([pt.xM, routeY, pt.zM]);
    outerPositionsFlat.push(pt.xM, groundY + outerLift, pt.zM);
    haloPositionsFlat.push(pt.xM, groundY + haloLift, pt.zM);
    routePositionsFlat.push(pt.xM, routeY, pt.zM);

    const [r, g, b] =
      useMetricColors && metricScale
        ? sampleThemeMetricRgb(
            metricScale.normalized[i] ?? null,
            themeId,
            colorMode,
            colorScheme,
          )
        : defaultRgb;
    routeColorsFlat.push(r, g, b);
  }

  // Outer crisp cel/manga ink outline
  const outerGeo = new LineGeometry();
  outerGeo.setPositions(outerPositionsFlat);
  const outerMat = new LineMaterial({
    color: theme.routeOuterInkHex,
    linewidth: routeLineWidth + 4.8,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    resolution: new THREE.Vector2(viewportWidth, viewportHeight),
  });
  const outerLine = new Line2(outerGeo, outerMat);
  outerLine.renderOrder = 6;
  scene.add(outerLine);
  lineMaterials.push(outerMat);
  disposables.push(outerGeo, outerMat);

  // Crisp inner white highlight halo
  const haloGeo = new LineGeometry();
  haloGeo.setPositions(haloPositionsFlat);
  const haloMat = new LineMaterial({
    color: theme.routeHaloHex,
    linewidth: routeLineWidth + 2.8,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    resolution: new THREE.Vector2(viewportWidth, viewportHeight),
  });
  const haloLine = new Line2(haloGeo, haloMat);
  haloLine.renderOrder = 8;
  scene.add(haloLine);
  lineMaterials.push(haloMat);
  disposables.push(haloGeo, haloMat);

  // Vibrant core route line
  const routeGeo = new LineGeometry();
  routeGeo.setPositions(routePositionsFlat);
  routeGeo.setColors(routeColorsFlat);
  const routeMat = new LineMaterial({
    color: 0xffffff,
    linewidth: routeLineWidth,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    resolution: new THREE.Vector2(viewportWidth, viewportHeight),
  });
  const routeLine = new Line2(routeGeo, routeMat);
  routeLine.renderOrder = 10;
  scene.add(routeLine);
  lineMaterials.push(routeMat);
  disposables.push(routeGeo, routeMat);

  // 3. Sleek Refined Map Pins: Start Beacon, optional Finish Beacon (> 80m apart), Summit Diamond Pin, Scrub Dot
  const markerLift = Math.max(1.2, projected.bounds.horizontalExtentM * 0.0018);
  const startSprite = buildStartBeaconSprite(theme);
  if (startSprite && routeWorldPositions.length > 0) {
    const [sx, sy, sz] = routeWorldPositions[0];
    startSprite.position.set(sx, sy + markerLift, sz);
    scene.add(startSprite);
    if (startSprite.material.map) disposables.push(startSprite.material.map);
    disposables.push(startSprite.material);
  }

  if (projected.points.length >= 2 && routeWorldPositions.length >= 2) {
    const firstPt = projected.points[0];
    const lastPt = projected.points[projected.points.length - 1];
    const startToEndDist = Math.hypot(
      lastPt.xM - firstPt.xM,
      lastPt.zM - firstPt.zM,
    );
    if (startToEndDist > 80) {
      const finishSprite = buildFinishPinSprite(theme);
      if (finishSprite) {
        const [ex, ey, ez] = routeWorldPositions[routeWorldPositions.length - 1];
        finishSprite.position.set(ex, ey + markerLift, ez);
        scene.add(finishSprite);
        if (finishSprite.material.map) {
          disposables.push(finishSprite.material.map);
        }
        disposables.push(finishSprite.material);
      }
    }
  }

  if (
    projected.elevationAvailable &&
    projected.elevationRangeM >= 15 &&
    routeWorldPositions[projected.summitIndex]
  ) {
    const summitSprite = buildSummitSprite(theme);
    if (summitSprite) {
      const [px, py, pz] = routeWorldPositions[projected.summitIndex];
      summitSprite.position.set(px, py + markerLift, pz);
      scene.add(summitSprite);
      if (summitSprite.material.map) disposables.push(summitSprite.material.map);
      disposables.push(summitSprite.material);
    }
  }

  const scrubMarker = buildScrubDotSprite(theme);
  scene.add(scrubMarker);
  if (scrubMarker.material.map) disposables.push(scrubMarker.material.map);
  disposables.push(scrubMarker.material);

  const setScrubIndex = (index: number | null) => {
    if (index === null || index < 0 || index >= routeWorldPositions.length) {
      scrubMarker.visible = false;
      return;
    }
    const [x, y, z] = routeWorldPositions[index];
    scrubMarker.position.set(x, y + markerLift * 1.25, z);
    scrubMarker.visible = true;
  };

  return {
    scene,
    lineMaterials,
    updateCameraDepthRange,
    routeWorldPositions,
    scrubMarker,
    setScrubIndex,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
