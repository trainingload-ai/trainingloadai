/**
 * Three.js 3D terrain & route scene builder.
 *
 * The architectural slab skirt, fwidth anti-aliased parallel ridge-line shader,
 * and gamma-space ink blending are adapted from geekplux/vert (MIT License,
 * https://github.com/geekplux/vert). Extended here with Japanese Manga Ink
 * (3-step cel + screen-space G-pen hatching/halftone) and Anime Cel (3-band
 * stepped sage/ivory/indigo cel shading + indigo keylines) styles.
 */
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { sampleHeightfield, smoothHeightfield } from "./terrarium";
import {
  hexToRgbTuple,
  ROUTE_STUDIO_THEMES,
  sampleThemeMetricRgb,
  type RouteStudioTheme,
} from "./themes";
import type {
  MetricScale,
  ProjectedTrack,
  RouteColorMode,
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
  attribute float aBase;
  attribute float aWall;
  attribute float aElevNorm;
  attribute vec2 aNormXZ;

  uniform float uBaseY;
  uniform float uBaseDepth;

  varying float vRow;
  varying float vBase;
  varying float vWall;
  varying float vElevNorm;
  varying float vWorldY;
  varying vec2 vNormXZ;
  varying vec3 vViewPosition;
  varying vec3 vSmoothNormal;

  void main() {
    vec3 pos = position;
    if (aBase > 0.5) {
      pos.y = min(uBaseY, pos.y - uBaseDepth);
    }
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vRow = aRow;
    vBase = aBase;
    vWall = aWall;
    vElevNorm = aElevNorm;
    vWorldY = pos.y;
    vNormXZ = aNormXZ;
    vViewPosition = mvPosition.xyz;
    vSmoothNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Style codes: 0 = Trail Sign, 1 = Night Ridge, 2 = Manga Ink, 3 = Anime Cel
const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
  uniform int uStyle;
  uniform vec3 uSurface;
  uniform vec3 uInk;
  uniform vec3 uHorizonColor;
  uniform float uLandscapeMode;
  uniform float uRowStep;
  uniform float uFrontRow;
  uniform float uLineWidth;
  uniform float uPixelRatio;
  uniform vec2 uDepthRange;
  uniform vec3 uLightDirection;
  uniform float uShade;
  uniform float uWallShade;
  uniform float uContourStep;

  varying float vRow;
  varying float vBase;
  varying float vWall;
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
    vec3 flatNormal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    vec3 smoothNormal = normalize(vSmoothNormal);
    vec3 lightDir = normalize(uLightDirection);
    float flatLight = clamp(dot(flatNormal, lightDir), 0.0, 1.0);
    float celLight = clamp(dot(smoothNormal, lightDir), 0.0, 1.0);
    float depth = clamp(
      (-vViewPosition.z - uDepthRange.x) / max(uDepthRange.y - uDepthRange.x, 1e-6),
      0.0,
      1.0
    );

    float rowCoord = (uFrontRow - vRow) / uRowStep;
    float contourCoord = vWorldY / max(uContourStep, 1e-4);

    vec3 inkGamma = pow(uInk, vec3(1.0 / 2.2));
    vec3 outGamma = pow(uSurface, vec3(1.0 / 2.2));

    if (vWall > 0.5) {
      float widthPx = uLineWidth * uPixelRatio;
      float border = max(edgeLine(vBase, 0.0, widthPx * 1.15), edgeLine(vBase, 1.0, widthPx * 1.15));
      if (uStyle == 3) {
        // Anime Cel cool shaded architectural side wall
        vec3 wallColor = vec3(0.62, 0.72, 0.81);
        outGamma = mix(wallColor, inkGamma, border * 0.85);
      } else if (uStyle == 2) {
        // Manga Ink hatched side wall with bold black borders
        float wallHatch = mangaHatch(gl_FragCoord.xy, 6.0 * uPixelRatio, 1.05 * uPixelRatio, 0.7854) * 0.32;
        vec3 wallPaper = mix(vec3(0.95), inkGamma, wallHatch);
        outGamma = mix(wallPaper, inkGamma, border * 0.92);
      } else {
        // Trail Sign crisp light-gray architectural slab wall
        vec3 baseWall = mix(outGamma, inkGamma, uWallShade);
        outGamma = mix(baseWall, inkGamma, border * 0.65);
      }
      gl_FragColor = vec4(pow(outGamma, vec3(2.2)), 1.0);
      #include <colorspace_fragment>
      return;
    }

    if (uStyle == 0) {
      // Trail Sign: crisp matte light paper slab + anti-aliased parallel ink ridge lines
      vec3 fill = uSurface * (1.0 - uShade * (1.0 - flatLight));
      vec3 base = pow(fill, vec3(1.0 / 2.2));
      float widthPx = uLineWidth * uPixelRatio * mix(1.18, 0.82, depth);
      float strength = mix(0.92, 0.30, depth);
      float line = gridLine(rowCoord, widthPx, 4.2 * uPixelRatio);
      outGamma = mix(base, inkGamma, line * strength);
    } else if (uStyle == 1) {
      // Night Ridge: deep navy depth-occluding fill + glowing ice-blue ridge lines fading back
      vec3 base = pow(uSurface, vec3(1.0 / 2.2));
      float widthPx = uLineWidth * uPixelRatio * mix(1.25, 0.85, depth);
      float strength = mix(0.90, 0.16, depth);
      float line = gridLine(rowCoord, widthPx, 3.8 * uPixelRatio);
      outGamma = mix(base, inkGamma, line * strength);
    } else if (uStyle == 2) {
      // Manga Ink: smooth-normal 3-step Japanese G-pen cel + halftone/hatching + bold ink ridge & contour strokes
      vec3 paper = vec3(0.992, 0.992, 0.992);
      float tone = 0.0;
      if (celLight < 0.45) {
        // Deep shadow slope: dense cross-hatching + rich ink
        float h1 = mangaHatch(gl_FragCoord.xy, 4.2 * uPixelRatio, 1.45 * uPixelRatio, 0.7854);
        float h2 = mangaHatch(gl_FragCoord.xy, 4.6 * uPixelRatio, 1.15 * uPixelRatio, -0.7854);
        tone = max(max(h1, h2) * 0.90, 0.56);
      } else if (celLight < 0.70) {
        // Mid-shadow slope: crisp diagonal G-pen hatching + subtle halftone screentone
        float h1 = mangaHatch(gl_FragCoord.xy, 5.2 * uPixelRatio, 1.15 * uPixelRatio, 0.7854);
        float dots = mangaDots(gl_FragCoord.xy, 5.5 * uPixelRatio, 0.23);
        tone = max(h1 * 0.58, dots * 0.20);
      } else {
        // Lit slope: clean pure manga paper with faint screentone in low valleys
        float valleyDots = mangaDots(gl_FragCoord.xy, 6.2 * uPixelRatio, 0.17) * (1.0 - smoothstep(0.15, 0.55, vElevNorm));
        tone = valleyDots * 0.13;
      }

      // Crisp G-pen shadow-band edge keyline where shadow meets lit paper
      float bandEdge1 = edgeLine(celLight, 0.70, 1.1 * uPixelRatio) * 0.65;
      float bandEdge2 = edgeLine(celLight, 0.45, 1.15 * uPixelRatio) * 0.75;

      // Bold ink ridge & topographic contour lines
      float ridge = gridLine(rowCoord, 1.1 * uPixelRatio * mix(1.18, 0.82, depth), 4.8 * uPixelRatio);
      float contour = gridLine(contourCoord, 1.05 * uPixelRatio, 5.2 * uPixelRatio);
      vec3 viewDir = normalize(-vViewPosition);
      float rim = 1.0 - abs(dot(smoothNormal, viewDir));
      float silhouette = smoothstep(0.74, 0.89, rim) * 0.94;

      float inkAmount = clamp(
        max(tone, max(max(ridge * mix(0.84, 0.32, depth), contour * 0.72), max(silhouette, max(bandEdge1, bandEdge2)))),
        0.0,
        1.0
      );
      outGamma = mix(paper, inkGamma, inkAmount);
    } else {
      // Anime Cel: Studio Ghibli / Yuru Camp smooth-boundary 3-band crisp stepped cel shading + deep-indigo keylines
      vec3 sunlitValley = vec3(0.780, 0.847, 0.737); // #C7D8BC warm sage
      vec3 sunlitPeak = vec3(0.914, 0.933, 0.863);   // #E9EEDC warm sunlit alpine ivory
      vec3 litBand = mix(sunlitValley, sunlitPeak, smoothstep(0.18, 0.82, vElevNorm));
      vec3 midBand = vec3(0.494, 0.608, 0.710);      // #7E9BB5 clear anime slate-indigo
      vec3 shadowBand = vec3(0.263, 0.353, 0.459);   // #435A75 clean anime shadow indigo

      // Smooth-normal razor-sharp cel band transitions (zero triangle sawteeth!)
      float litMix = smoothstep(0.655, 0.675, celLight);
      float midMix = smoothstep(0.425, 0.445, celLight);
      vec3 celColor = mix(shadowBand, midBand, midMix);
      celColor = mix(celColor, litBand, litMix);

      // Subtle deep-indigo contour + ridge + cel-rim linework
      float contour = gridLine(contourCoord, 1.0 * uPixelRatio, 5.4 * uPixelRatio);
      float ridge = gridLine(rowCoord, 0.85 * uPixelRatio * mix(1.12, 0.72, depth), 5.2 * uPixelRatio);
      vec3 viewDir = normalize(-vViewPosition);
      float rim = 1.0 - abs(dot(smoothNormal, viewDir));
      float silhouette = smoothstep(0.77, 0.91, rim) * 0.85;

      float lineInk = clamp(max(max(contour * 0.50, ridge * mix(0.36, 0.12, depth)), silhouette), 0.0, 1.0);
      outGamma = mix(celColor, inkGamma, lineInk);
    }

    if (uLandscapeMode > 0.5) {
      vec3 horizonGamma = pow(uHorizonColor, vec3(1.0 / 2.2));
      float radialDist = length(vNormXZ);
      float boxDist = max(abs(vNormXZ.x), abs(vNormXZ.y));
      float edgeMetric = mix(radialDist, boxDist, 0.32);
      float edgeFade = smoothstep(0.58, 0.96, edgeMetric);
      float aerialFade = smoothstep(0.56, 1.0, depth) * 0.42;
      float horizonMix = clamp(max(edgeFade, aerialFade), 0.0, 1.0);
      outGamma = mix(outGamma, horizonGamma, horizonMix);
    }

    gl_FragColor = vec4(pow(outGamma, vec3(2.2)), 1.0);
    #include <colorspace_fragment>
  }
`;

function styleToInt(id: RouteStudioThemeId): number {
  switch (id) {
    case "trailSign":
      return 0;
    case "nightRidge":
      return 1;
    case "mangaInk":
      return 2;
    case "animeCel":
      return 3;
    case "surveyQuad":
      return 0;
  }
}

function buildSlabGeometry(
  field: TerrainHeightfield,
  exaggeration: number,
  hasSkirt: boolean,
): { geometry: THREE.BufferGeometry; minEdgeY: number; worldBounds: THREE.Box3 } {
  const { cols: w, rows: h, heights, minX, maxX, minZ, maxZ, minElevationM } = field;
  const elevSpan = Math.max(field.maxElevationM - minElevationM, 1);
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const xAt = (i: number) => minX + (i / (w - 1)) * spanX;
  const zAt = (j: number) => minZ + (j / (h - 1)) * spanZ;
  const yAt = (i: number, j: number) =>
    ((heights[j * w + i] ?? minElevationM) - minElevationM) * exaggeration;
  const elevNormAt = (i: number, j: number) =>
    Math.min(1, Math.max(0, ((heights[j * w + i] ?? minElevationM) - minElevationM) / elevSpan));

  let minEdgeY = Infinity;
  for (let i = 0; i < w; i += 1) {
    minEdgeY = Math.min(minEdgeY, yAt(i, 0), yAt(i, h - 1));
  }
  for (let j = 0; j < h; j += 1) {
    minEdgeY = Math.min(minEdgeY, yAt(0, j), yAt(w - 1, j));
  }
  if (!Number.isFinite(minEdgeY)) minEdgeY = 0;

  const edgeVerts = hasSkirt ? 2 * (w + h) : 0;
  const vertexCount = w * h + edgeVerts * 2;
  const positions = new Float32Array(vertexCount * 3);
  const rows = new Float32Array(vertexCount);
  const bases = new Float32Array(vertexCount);
  const walls = new Float32Array(vertexCount);
  const elevNorms = new Float32Array(vertexCount);
  const normXZs = new Float32Array(vertexCount * 2);

  const triangleCount =
    (w - 1) * (h - 1) * 2 + (hasSkirt ? 2 * ((w - 1) * 2 + (h - 1) * 2) : 0);
  const IndexArray = vertexCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(triangleCount * 3);

  let v = 0;
  const worldBounds = new THREE.Box3();
  const tmpVec = new THREE.Vector3();

  const addVertex = (i: number, j: number, base: number, wall: number) => {
    const x = xAt(i);
    const y = yAt(i, j);
    const z = zAt(j);
    positions[v * 3] = x;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z;
    rows[v] = j;
    bases[v] = base;
    walls[v] = wall;
    elevNorms[v] = elevNormAt(i, j);
    normXZs[v * 2] = (i / Math.max(1, w - 1)) * 2 - 1;
    normXZs[v * 2 + 1] = (j / Math.max(1, h - 1)) * 2 - 1;
    if (wall < 0.5) {
      tmpVec.set(x, y, z);
      worldBounds.expandByPoint(tmpVec);
    }
    return v++;
  };

  let t = 0;
  const addQuad = (a: number, b: number, c: number, d: number) => {
    indices[t] = a;
    indices[t + 1] = d;
    indices[t + 2] = b;
    indices[t + 3] = b;
    indices[t + 4] = d;
    indices[t + 5] = c;
    t += 6;
  };

  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      addVertex(i, j, 0, 0);
    }
  }
  for (let j = 0; j < h - 1; j += 1) {
    for (let i = 0; i < w - 1; i += 1) {
      const a = j * w + i;
      addQuad(a, a + 1, a + 1 + w, a + w);
    }
  }

  if (hasSkirt) {
    const addWall = (points: Array<[number, number]>, flip: boolean) => {
      const start = v;
      for (const [i, j] of points) {
        addVertex(i, j, 0, 1);
        addVertex(i, j, 1, 1);
      }
      for (let k = 0; k < points.length - 1; k += 1) {
        const top0 = start + k * 2;
        const top1 = top0 + 2;
        if (flip) addQuad(top1, top0, top0 + 1, top1 + 1);
        else addQuad(top0, top1, top1 + 1, top0 + 1);
      }
    };
    const south = Array.from({ length: w }, (_, i): [number, number] => [i, h - 1]);
    const north = Array.from({ length: w }, (_, i): [number, number] => [i, 0]);
    const east = Array.from({ length: h }, (_, j): [number, number] => [w - 1, j]);
    const west = Array.from({ length: h }, (_, j): [number, number] => [0, j]);
    addWall(south, false);
    addWall(north, true);
    addWall(east, true);
    addWall(west, false);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aRow", new THREE.BufferAttribute(rows, 1));
  geometry.setAttribute("aBase", new THREE.BufferAttribute(bases, 1));
  geometry.setAttribute("aWall", new THREE.BufferAttribute(walls, 1));
  geometry.setAttribute("aElevNorm", new THREE.BufferAttribute(elevNorms, 1));
  geometry.setAttribute("aNormXZ", new THREE.BufferAttribute(normXZs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  return { geometry, minEdgeY, worldBounds };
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

function buildStartRingSprite(theme: RouteStudioTheme): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    if (theme.id === "nightRidge") {
      ctx.beginPath();
      ctx.arc(cx, cy, 42, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 217, 160, 0.25)";
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fillStyle = theme.startFillHex;
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = theme.startStrokeHex;
    ctx.stroke();
  });
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.036, 0.036, 1);
  sprite.renderOrder = 24;
  return sprite;
}

function buildSummitSprite(theme: RouteStudioTheme): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2 + 8;
    const size = 34;
    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    ctx.moveTo(cx, cy - size * 1.15);
    ctx.lineTo(cx + size, cy + size * 0.72);
    ctx.lineTo(cx - size, cy + size * 0.72);
    ctx.closePath();
    ctx.lineJoin = "miter";
    ctx.lineWidth = 14;
    ctx.strokeStyle = theme.summitOutlineHex;
    ctx.stroke();
    ctx.fillStyle = theme.summitFillHex;
    ctx.fill();
  });
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.044, 0.044, 1);
  sprite.renderOrder = 25;
  return sprite;
}

function buildScrubDotSprite(theme: RouteStudioTheme): THREE.Sprite {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    if (theme.routeOuterInkHex) {
      ctx.beginPath();
      ctx.arc(cx, cy, 38, 0, Math.PI * 2);
      ctx.fillStyle = theme.routeOuterInkHex;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fillStyle = theme.scrubRingHex;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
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
  sprite.scale.set(0.036, 0.036, 1);
  sprite.renderOrder = 30;
  sprite.visible = false;
  return sprite;
}

export function buildRouteTerrainScene(options: {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  exaggeration: number;
  themeId: RouteStudioThemeId;
  colorMode: RouteColorMode;
  metricScale: MetricScale | null;
  viewportWidth: number;
  viewportHeight: number;
  pixelRatio?: number;
  routeLineWidth?: number;
  transparentBackground?: boolean;
  /** "landscape" fades seamlessly into the horizon with no cut-out walls (live viewer); "slab" renders the cut-out museum block (posters). */
  surfaceMode?: "landscape" | "slab";
}): BuiltRouteScene {
  const {
    projected,
    heightfield: rawHeightfield,
    exaggeration,
    themeId,
    colorMode,
    metricScale,
    viewportWidth,
    viewportHeight,
    pixelRatio = 1,
    routeLineWidth = 4.0,
    transparentBackground = false,
    surfaceMode = "landscape",
  } = options;

  const theme = ROUTE_STUDIO_THEMES[themeId];
  const heightfield = smoothHeightfield(rawHeightfield, 2);
  const scene = new THREE.Scene();
  if (!transparentBackground) {
    scene.background = new THREE.Color(theme.canvasBgHex);
  }

  const disposables: Array<{ dispose: () => void }> = [];
  const lineMaterials: LineMaterial[] = [];

  // 1. Custom GLSL Terrain Surface (expansive horizon-faded landscape OR sculptural poster slab)
  const isLandscape = surfaceMode === "landscape";
  const { geometry: terrainGeo, minEdgeY, worldBounds } = buildSlabGeometry(
    heightfield,
    exaggeration,
    !isLandscape && theme.hasSkirt,
  );
  const longestSide = Math.max(
    heightfield.maxX - heightfield.minX,
    heightfield.maxZ - heightfield.minZ,
  );
  const baseDepth = Math.max(longestSide * 0.022, 16);
  const spanRatio =
    longestSide / Math.max(projected.bounds.horizontalExtentM, 120);
  const effectiveRidgeLines = isLandscape
    ? Math.min(
        heightfield.rows * 1.6,
        theme.ridgeLineCount * Math.min(3.4, Math.max(1.45, spanRatio * 0.58)),
      )
    : theme.ridgeLineCount;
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
  const elevSpanWorld = Math.max(
    (isLandscape ? routeRelativeSpan : fieldElevSpan) * exaggeration,
    12,
  );
  const contourStepWorld = Math.max(elevSpanWorld / 14, 3.5);

  const terrainUniforms = {
    uStyle: { value: styleToInt(themeId) },
    uBaseY: { value: minEdgeY - baseDepth },
    uBaseDepth: { value: baseDepth },
    uSurface: { value: new THREE.Color(theme.surfaceHex) },
    uInk: { value: new THREE.Color(theme.inkHex) },
    uHorizonColor: { value: new THREE.Color(theme.canvasBgHex) },
    uLandscapeMode: { value: isLandscape ? 1.0 : 0.0 },
    uRowStep: { value: rowStep },
    uFrontRow: { value: heightfield.rows - 1 },
    uLineWidth: { value: themeId === "nightRidge" ? 1.15 : 1.0 },
    uPixelRatio: { value: pixelRatio },
    uDepthRange: { value: new THREE.Vector2(100, 10000) },
    uLightDirection: {
      value: new THREE.Vector3(
        themeId === "mangaInk" || themeId === "animeCel" ? -0.58 : -0.3,
        themeId === "mangaInk" || themeId === "animeCel" ? 0.56 : 0.36,
        themeId === "mangaInk" || themeId === "animeCel" ? 0.6 : 0.88,
      ).normalize(),
    },
    uShade: { value: theme.slopeShade },
    uWallShade: { value: theme.wallShade },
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

  // Depth-range updater for front-to-back line strength fade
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

  // 2. Crisp Cartographic / Cel-Inked Route Ribbon Stack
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
        ? sampleThemeMetricRgb(metricScale.normalized[i] ?? null, themeId, colorMode)
        : defaultRgb;
    routeColorsFlat.push(r, g, b);
  }

  if (themeId === "nightRidge") {
    // Soft multi-pass warm amber glow halo for Night Ridge
    const glowWideGeo = new LineGeometry();
    glowWideGeo.setPositions(outerPositionsFlat);
    const glowWideMat = new LineMaterial({
      color: theme.routeHaloHex,
      linewidth: routeLineWidth * 3.4,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      resolution: new THREE.Vector2(viewportWidth, viewportHeight),
    });
    const glowWide = new Line2(glowWideGeo, glowWideMat);
    glowWide.renderOrder = 6;
    scene.add(glowWide);
    lineMaterials.push(glowWideMat);
    disposables.push(glowWideGeo, glowWideMat);

    const glowMidGeo = new LineGeometry();
    glowMidGeo.setPositions(haloPositionsFlat);
    const glowMidMat = new LineMaterial({
      color: theme.routeHaloHex,
      linewidth: routeLineWidth * 1.9,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      resolution: new THREE.Vector2(viewportWidth, viewportHeight),
    });
    const glowMid = new Line2(glowMidGeo, glowMidMat);
    glowMid.renderOrder = 8;
    scene.add(glowMid);
    lineMaterials.push(glowMidMat);
    disposables.push(glowMidGeo, glowMidMat);
  } else {
    // Optional sharp dark outer ink outline for Manga Ink & Anime Cel
    if (theme.routeOuterInkHex) {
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
    }

    // Crisp white paper halo (never a muddy black tube!)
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
  }

  // Main crisp route line (strictly on top of halo via renderOrder 10)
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

  // 3. Clean Semantic Markers: Start Ring (○), Summit Triangle (▲), Scrub Dot (●)
  const markerLift = Math.max(2.4, projected.bounds.horizontalExtentM * 0.0042);
  const startSprite = buildStartRingSprite(theme);
  if (startSprite && routeWorldPositions.length > 0) {
    const [sx, sy, sz] = routeWorldPositions[0];
    startSprite.position.set(sx, sy + markerLift, sz);
    scene.add(startSprite);
    if (startSprite.material.map) disposables.push(startSprite.material.map);
    disposables.push(startSprite.material);
  }

  if (
    projected.elevationAvailable &&
    projected.elevationRangeM >= 15 &&
    routeWorldPositions[projected.summitIndex]
  ) {
    const summitSprite = buildSummitSprite(theme);
    if (summitSprite) {
      const [px, py, pz] = routeWorldPositions[projected.summitIndex];
      summitSprite.position.set(px, py + markerLift * 1.35, pz);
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
