import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import {
  extractContourSegments,
  sampleHeightfield,
} from "./terrarium";
import {
  interpolateHexRamp,
  ROUTE_STUDIO_THEMES,
  sampleThemeMetricRgb,
  type RouteStudioTheme,
} from "./themes";
import type {
  DetectedClimb,
  MetricScale,
  ProjectedTrack,
  RouteMetricMode,
  RouteStudioThemeId,
  TerrainHeightfield,
} from "./types";

export type BuiltRouteScene = {
  scene: THREE.Scene;
  lineMaterials: LineMaterial[];
  routeWorldPositions: Array<[number, number, number]>;
  scrubMarker: THREE.Sprite;
  setScrubIndex: (index: number | null) => void;
  dispose: () => void;
};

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
    // Outer contrast halo
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.lineWidth = 18;
    ctx.strokeStyle = theme.isDark ? "rgba(7, 14, 12, 0.92)" : "rgba(255, 255, 255, 0.96)";
    ctx.stroke();
    // Inner crisp ring (○)
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = theme.startMarkerHex;
    ctx.stroke();
    // Subtle center fill for crisp silhouette
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fillStyle = theme.isDark ? "rgba(11, 18, 16, 0.85)" : "rgba(255, 255, 255, 0.9)";
    ctx.fill();
  }, 128, 128);
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.038, 0.038, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function buildSummitSprite(
  theme: RouteStudioTheme,
  elevationLabel: string | null,
): THREE.Sprite | null {
  const width = elevationLabel ? 320 : 128;
  const height = 112;
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const triX = elevationLabel ? 44 : w / 2;
    const triY = h / 2 + 12;

    // Pill label beside summit triangle when elevation is available
    if (elevationLabel) {
      ctx.font = "700 28px ui-monospace, SFMono-Regular, Menlo, monospace";
      const textWidth = ctx.measureText(elevationLabel).width;
      const pillX = 16;
      const pillY = 18;
      const pillW = Math.min(w - 24, 62 + textWidth + 24);
      const pillH = 66;
      const r = 14;

      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, r);
      ctx.fillStyle = theme.isDark
        ? "rgba(11, 18, 16, 0.88)"
        : "rgba(255, 255, 255, 0.94)";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = theme.isDark
        ? "rgba(245, 158, 11, 0.55)"
        : "rgba(23, 26, 24, 0.22)";
      ctx.stroke();

      ctx.fillStyle = theme.isDark ? "#FEF3C7" : "#171A18";
      ctx.textBaseline = "middle";
      ctx.fillText(elevationLabel, 70, pillY + pillH / 2 + 1);
    }

    // Summit triangle (▲)
    const size = 18;
    ctx.beginPath();
    ctx.moveTo(triX, triY - size - 8);
    ctx.lineTo(triX + size, triY + size - 8);
    ctx.lineTo(triX - size, triY + size - 8);
    ctx.closePath();
    ctx.lineWidth = 6;
    ctx.strokeStyle = theme.isDark ? "#0B1210" : "#FFFFFF";
    ctx.stroke();
    ctx.fillStyle = theme.summitMarkerHex;
    ctx.fill();
  }, width, height);
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  const aspect = width / height;
  sprite.scale.set(0.044 * aspect, 0.044, 1);
  sprite.center.set(elevationLabel ? 0.14 : 0.5, 0.2);
  sprite.renderOrder = 22;
  return sprite;
}

function buildScrubDotSprite(theme: RouteStudioTheme): THREE.Sprite {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    // Soft outer halo
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.fillStyle = theme.isDark
      ? "rgba(52, 211, 153, 0.28)"
      : "rgba(5, 150, 105, 0.22)";
    ctx.fill();
    // Crisp white ring
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fillStyle = theme.scrubRingHex;
    ctx.fill();
    // Solid inner dot (●)
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = theme.scrubMarkerHex;
    ctx.fill();
  }, 128, 128);
  const material = new THREE.SpriteMaterial({
    map: texture ?? undefined,
    color: texture ? 0xffffff : theme.scrubMarkerHex,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.046, 0.046, 1);
  sprite.renderOrder = 30;
  sprite.visible = false;
  return sprite;
}

function buildClimbBadgeSprite(
  theme: RouteStudioTheme,
  climbId: number,
): THREE.Sprite | null {
  const texture = createMarkerSpriteTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const label = `#${climbId}`;
    ctx.beginPath();
    ctx.roundRect(12, 22, w - 24, h - 44, 24);
    ctx.fillStyle = theme.isDark
      ? "rgba(17, 28, 25, 0.9)"
      : "rgba(255, 255, 255, 0.94)";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = theme.profileClimbStroke;
    ctx.stroke();

    ctx.font = "700 34px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = theme.profileClimbStroke;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w / 2, h / 2 + 2);
  }, 112, 96);
  if (!texture) return null;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    sizeAttenuation: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.042, 0.036, 1);
  sprite.renderOrder = 18;
  return sprite;
}

export function buildRouteTerrainScene(options: {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  exaggeration: number;
  themeId: RouteStudioThemeId;
  metricMode: RouteMetricMode;
  metricScale: MetricScale;
  climbs: DetectedClimb[];
  summitElevationLabel: string | null;
  viewportWidth: number;
  viewportHeight: number;
  routeLineWidth?: number;
  showClimbBadges?: boolean;
}): BuiltRouteScene {
  const {
    projected,
    heightfield,
    exaggeration,
    themeId,
    metricMode,
    metricScale,
    climbs,
    summitElevationLabel,
    viewportWidth,
    viewportHeight,
    routeLineWidth = 4.6,
    showClimbBadges = false,
  } = options;

  const theme = ROUTE_STUDIO_THEMES[themeId];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.canvasBgHex);
  if (theme.fogDensity > 0) {
    // Scale fog gently to scene size so 100km rides never fog out!
    const fogFactor = Math.min(
      0.0005,
      theme.fogDensity * (2500 / Math.max(projected.bounds.horizontalExtentM, 400)),
    );
    scene.fog = new THREE.FogExp2(theme.fogHex, fogFactor);
  }

  const disposables: Array<{ dispose: () => void }> = [];
  const lineMaterials: LineMaterial[] = [];

  // Directional hillshade lighting
  const hemiLight = new THREE.HemisphereLight(
    theme.ambientLightHex,
    theme.canvasBgHex,
    theme.ambientLightIntensity,
  );
  scene.add(hemiLight);

  const sunDist = Math.max(projected.terrainBounds.horizontalExtentM * 1.4, 500);
  const sunLight = new THREE.DirectionalLight(
    theme.sunLightHex,
    theme.sunLightIntensity,
  );
  sunLight.position.set(
    projected.bounds.centerX - sunDist * 0.72,
    sunDist * 0.95,
    projected.bounds.centerZ - sunDist * 0.58,
  );
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(
    theme.rimLightHex,
    theme.rimLightIntensity,
  );
  rimLight.position.set(
    projected.bounds.centerX + sunDist * 0.8,
    sunDist * 0.4,
    projected.bounds.centerZ + sunDist * 0.7,
  );
  scene.add(rimLight);

  // 1. Displaced 3D DEM Terrain Mesh
  const spanX = heightfield.maxX - heightfield.minX;
  const spanZ = heightfield.maxZ - heightfield.minZ;
  const baseElevation = heightfield.minElevationM;
  const elevSpan = Math.max(heightfield.maxElevationM - heightfield.minElevationM, 1);

  const terrainGeo = new THREE.PlaneGeometry(
    spanX,
    spanZ,
    heightfield.cols - 1,
    heightfield.rows - 1,
  );
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i += 1) {
    const col = i % heightfield.cols;
    const row = Math.floor(i / heightfield.cols);
    const h = heightfield.heights[row * heightfield.cols + col];
    const y = (h - baseElevation) * exaggeration;
    posAttr.setY(i, y);

    const t = Math.min(1, Math.max(0, (h - baseElevation) / elevSpan));
    const [r, g, b] = interpolateHexRamp(theme.terrainStopsHex, t);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.translate(
    (heightfield.minX + heightfield.maxX) / 2,
    0,
    (heightfield.minZ + heightfield.maxZ) / 2,
  );
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: theme.id === "alpinePaper" ? 0.94 : theme.id === "topoSurvey" ? 0.98 : 0.86,
    metalness: theme.id === "emeraldRidge" ? 0.05 : 0.01,
    flatShading: theme.id === "alpinePaper",
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // 2. Crisp Topographic Contour Lines
  const contours = extractContourSegments(heightfield);
  const contourLift = Math.max(0.35, projected.bounds.horizontalExtentM * 0.00055);
  const addContourLayer = (
    segments: typeof contours.minor,
    hex: string,
    opacity: number,
  ) => {
    if (segments.length === 0) return;
    const arr = new Float32Array(segments.length * 6);
    for (let i = 0; i < segments.length; i += 1) {
      const [x1, elev1, z1, x2, elev2, z2] = segments[i];
      const y1 = (elev1 - baseElevation) * exaggeration + contourLift;
      const y2 = (elev2 - baseElevation) * exaggeration + contourLift;
      const offset = i * 6;
      arr[offset] = x1;
      arr[offset + 1] = y1;
      arr[offset + 2] = z1;
      arr[offset + 3] = x2;
      arr[offset + 4] = y2;
      arr[offset + 5] = z2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.LineBasicMaterial({
      color: hex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    scene.add(new THREE.LineSegments(geo, mat));
    disposables.push(geo, mat);
  };
  addContourLayer(contours.minor, theme.minorContourHex, theme.minorContourOpacity);
  addContourLayer(contours.major, theme.majorContourHex, theme.majorContourOpacity);

  // 3. Route Ribbon / Tube + Ground Projection Shadow
  const routeLift = Math.max(1.8, projected.bounds.horizontalExtentM * 0.0036);
  const casingLift = Math.max(1.1, routeLift * 0.68);
  const shadowLift = Math.max(0.45, projected.bounds.horizontalExtentM * 0.0008);

  const routeWorldPositions: Array<[number, number, number]> = [];
  const shadowPositionsFlat: number[] = [];
  const casingPositionsFlat: number[] = [];
  const routePositionsFlat: number[] = [];
  const routeColorsFlat: number[] = [];

  for (let i = 0; i < projected.points.length; i += 1) {
    const pt = projected.points[i];
    const demElev = sampleHeightfield(heightfield, pt.xM, pt.zM);
    const groundY = (demElev - baseElevation) * exaggeration;
    const routeY = groundY + routeLift;

    routeWorldPositions.push([pt.xM, routeY, pt.zM]);
    shadowPositionsFlat.push(pt.xM, groundY + shadowLift, pt.zM);
    casingPositionsFlat.push(pt.xM, groundY + casingLift, pt.zM);
    routePositionsFlat.push(pt.xM, routeY, pt.zM);

    const norm = metricScale.variable ? (metricScale.normalized[i] ?? null) : null;
    const [r, g, b] = sampleThemeMetricRgb(norm, themeId, metricMode);
    routeColorsFlat.push(r, g, b);
  }

  // Ground projection shadow
  const shadowGeo = new LineGeometry();
  shadowGeo.setPositions(shadowPositionsFlat);
  const shadowMat = new LineMaterial({
    color: theme.routeShadowHex,
    linewidth: routeLineWidth * 1.9,
    transparent: true,
    opacity: theme.routeShadowOpacity,
    depthWrite: false,
    resolution: new THREE.Vector2(viewportWidth, viewportHeight),
  });
  const shadowLine = new Line2(shadowGeo, shadowMat);
  shadowLine.renderOrder = 6;
  scene.add(shadowLine);
  lineMaterials.push(shadowMat);
  disposables.push(shadowGeo, shadowMat);

  // Subtle contrast casing strictly below the colored route ribbon
  const casingGeo = new LineGeometry();
  casingGeo.setPositions(casingPositionsFlat);
  const casingMat = new LineMaterial({
    color: theme.isDark ? "#050B09" : "#FFFFFF",
    linewidth: routeLineWidth + 3.2,
    transparent: true,
    opacity: theme.isDark ? 0.85 : 0.94,
    depthWrite: false,
    resolution: new THREE.Vector2(viewportWidth, viewportHeight),
  });
  const casingLine = new Line2(casingGeo, casingMat);
  casingLine.renderOrder = 8;
  scene.add(casingLine);
  lineMaterials.push(casingMat);
  disposables.push(casingGeo, casingMat);

  // Main continuous anti-aliased vertex-colored route ribbon (rendered strictly AFTER casing)
  const routeGeo = new LineGeometry();
  routeGeo.setPositions(routePositionsFlat);
  routeGeo.setColors(routeColorsFlat);
  const routeMat = new LineMaterial({
    color: 0xffffff,
    linewidth: routeLineWidth + 0.6,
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

  // 4. Semantic Markers: Start Ring (○), Summit Triangle (▲), Scrub Dot (●)
  const markerLift = Math.max(2, projected.bounds.horizontalExtentM * 0.004);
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
    projected.elevationRangeM >= 10 &&
    routeWorldPositions[projected.summitIndex]
  ) {
    const summitSprite = buildSummitSprite(theme, summitElevationLabel);
    if (summitSprite) {
      const [px, py, pz] = routeWorldPositions[projected.summitIndex];
      summitSprite.position.set(px, py + markerLift * 1.4, pz);
      scene.add(summitSprite);
      if (summitSprite.material.map) disposables.push(summitSprite.material.map);
      disposables.push(summitSprite.material);
    }
  }

  if (showClimbBadges && climbs.length > 0) {
    for (const climb of climbs) {
      const midIdx = Math.min(
        routeWorldPositions.length - 1,
        Math.round((climb.startIndex + climb.endIndex) / 2),
      );
      const badge = buildClimbBadgeSprite(theme, climb.id);
      if (badge && routeWorldPositions[midIdx]) {
        const [cx, cy, cz] = routeWorldPositions[midIdx];
        badge.position.set(cx, cy + markerLift * 1.5, cz);
        scene.add(badge);
        if (badge.material.map) disposables.push(badge.material.map);
        disposables.push(badge.material);
      }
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
