"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { Box, Map as MapIcon, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  buildMetricGradientCss,
  buildRouteTerrainScene,
  computeCameraFraming,
  formatElevationM,
  formatMetricValue,
  resolveRouteStudioTheme,
  type BuiltRouteScene,
  type LiveCameraSnapshot,
  type MetricScale,
  type ProjectedTrack,
  type RouteCameraViewMode,
  type RouteColorMode,
  type RouteStudioColorScheme,
  type RouteStudioThemeId,
  type TerrainHeightfield,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";

export type RouteTerrainCanvasLabels = {
  interactiveLabel: string;
  webglUnavailable: string;
  terrainLoading: string;
  terrainDemBadge: string;
  terrainFallbackBadge: string;
  legendUniform: string;
  legendUnavailable: string;
  legendLow: string;
  legendHigh: string;
  markerStartFinish: string;
  markerSummit: string;
  exaggerationBadge: string;
  resetView: string;
  toggle2d3d: string;
};

type RouteTerrainCanvasProps = {
  trackKey: string;
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  isLoadingDem: boolean;
  themeId: RouteStudioThemeId;
  colorScheme: RouteStudioColorScheme;
  viewMode: RouteCameraViewMode;
  onToggleViewMode: () => void;
  onResetView: () => void;
  colorMode: RouteColorMode;
  metricScale: MetricScale | null;
  exaggeration: number;
  scrubIndex: number | null;
  resetCounter: number;
  lang: string;
  labels: RouteTerrainCanvasLabels;
  cameraSnapshotRef?: MutableRefObject<(() => LiveCameraSnapshot | null) | null>;
  topLeftExtra?: ReactNode;
  topRightControls?: ReactNode;
};

const CAMERA_FOV = 36;

export function RouteTerrainCanvas({
  trackKey,
  projected,
  heightfield,
  isLoadingDem,
  themeId,
  colorScheme,
  viewMode,
  onToggleViewMode,
  onResetView,
  colorMode,
  metricScale,
  exaggeration,
  scrubIndex,
  resetCounter,
  lang,
  labels,
  cameraSnapshotRef,
  topLeftExtra,
  topRightControls,
}: RouteTerrainCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const builtSceneRef = useRef<BuiltRouteScene | null>(null);
  const scrubIndexRef = useRef<number | null>(scrubIndex);
  const needsRenderRef = useRef(true);
  const userInteractedRef = useRef(false);
  const lastFrameKeyRef = useRef<string>("");
  const framedDemSourceRef = useRef<string>("");
  const [webglFailed, setWebglFailed] = useState(false);

  const theme = resolveRouteStudioTheme(themeId, colorScheme);
  const summitElevationLabel = useMemo(
    () =>
      projected.elevationAvailable && projected.elevationRangeM >= 15
        ? formatElevationM(projected.maxElevationM, lang)
        : null,
    [
      lang,
      projected.elevationAvailable,
      projected.elevationRangeM,
      projected.maxElevationM,
    ],
  );

  // 1. Mount persistent WebGLRenderer + PerspectiveCamera + OrbitControls ONCE
  //    so switching Style / Color / Relief NEVER recreates or resets the camera!
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let visible = true;

    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(dpr);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      host.replaceChildren(renderer.domElement);

      const initialWidth = Math.max(1, host.clientWidth);
      const initialHeight = Math.max(360, host.clientHeight);
      renderer.setSize(initialWidth, initialHeight, false);

      const camera = new THREE.PerspectiveCamera(
        CAMERA_FOV,
        initialWidth / initialHeight,
        0.5,
        250_000,
      );

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = true;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI * 0.48;
      controls.minPolarAngle = 0.08;

      rendererRef.current = renderer;
      cameraRef.current = camera;
      controlsRef.current = controls;

      controls.addEventListener("start", () => {
        userInteractedRef.current = true;
      });
      controls.addEventListener("change", () => {
        builtSceneRef.current?.updateCameraDepthRange(camera);
        needsRenderRef.current = true;
      });

      if (cameraSnapshotRef) {
        cameraSnapshotRef.current = () => {
          const cam = cameraRef.current;
          const ctrl = controlsRef.current;
          if (!cam || !ctrl) return null;
          return {
            position: [cam.position.x, cam.position.y, cam.position.z],
            target: [ctrl.target.x, ctrl.target.y, ctrl.target.z],
            up: [cam.up.x, cam.up.y, cam.up.z],
            fov: cam.fov,
            aspect: cam.aspect,
          };
        };
      }

      const resize = () => {
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(360, host.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (builtSceneRef.current) {
          for (const mat of builtSceneRef.current.lineMaterials) {
            mat.resolution.set(width, height);
          }
          builtSceneRef.current.updateCameraDepthRange(camera);
        }
        needsRenderRef.current = true;
      };

      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);

      const intersectionObserver = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) needsRenderRef.current = true;
      });
      intersectionObserver.observe(host);

      const onVisibility = () => {
        visible = document.visibilityState === "visible";
        if (visible) needsRenderRef.current = true;
      };
      document.addEventListener("visibilitychange", onVisibility);

      renderer.setAnimationLoop(() => {
        if (disposed || !visible) return;
        const moved = controls.update();
        if ((moved || needsRenderRef.current) && builtSceneRef.current) {
          builtSceneRef.current.updateCameraDepthRange(camera);
          renderer.render(builtSceneRef.current.scene, camera);
          needsRenderRef.current = false;
        }
      });

      return () => {
        disposed = true;
        if (cameraSnapshotRef) {
          cameraSnapshotRef.current = null;
        }
        lastFrameKeyRef.current = "";
        framedDemSourceRef.current = "";
        renderer.setAnimationLoop(null);
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        document.removeEventListener("visibilitychange", onVisibility);
        controls.dispose();
        builtSceneRef.current?.dispose();
        builtSceneRef.current = null;
        renderer.dispose();
        renderer.domElement.remove();
        rendererRef.current = null;
        cameraRef.current = null;
        controlsRef.current = null;
      };
    } catch {
      const timer = window.setTimeout(() => setWebglFailed(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, [cameraSnapshotRef]);

  // 2. Rebuild 3D Scene on Style / ColorScheme / ColorMode / Relief / Heightfield updates
  //    WITHOUT touching camera.position or controls.target!
  useEffect(() => {
    const host = hostRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!host || !camera || !renderer) return;

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(360, host.clientHeight);
    const dpr = renderer.getPixelRatio();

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
      pixelRatio: dpr,
    });
    built.setScrubIndex(scrubIndexRef.current);
    built.updateCameraDepthRange(camera);

    const prev = builtSceneRef.current;
    builtSceneRef.current = built;
    prev?.dispose();

    needsRenderRef.current = true;
  }, [
    colorMode,
    colorScheme,
    exaggeration,
    heightfield,
    metricScale,
    projected,
    themeId,
  ]);

  // 3. Apply Camera Framing ONLY on new track, 2D/3D view toggle, explicit Reset View,
  //    or initial DEM arrival before the user has moved the camera.
  useEffect(() => {
    const host = hostRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!host || !camera || !controls) return;

    const frameKey = `${trackKey}:${viewMode}:${resetCounter}`;
    const isExplicitFrame = lastFrameKeyRef.current !== frameKey;
    const isInitialDemUpgrade =
      !isExplicitFrame &&
      !userInteractedRef.current &&
      heightfield.source === "terrarium" &&
      framedDemSourceRef.current !== `${trackKey}:terrarium`;

    if (!isExplicitFrame && !isInitialDemUpgrade) {
      return;
    }

    if (isExplicitFrame) {
      lastFrameKeyRef.current = frameKey;
      userInteractedRef.current = false;
    }
    if (heightfield.source === "terrarium") {
      framedDemSourceRef.current = `${trackKey}:terrarium`;
    }

    controls.maxPolarAngle =
      viewMode === "topDown2d" ? Math.PI * 0.22 : Math.PI * 0.48;
    controls.minPolarAngle = viewMode === "topDown2d" ? 0 : 0.08;

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(360, host.clientHeight);
    const framing = computeCameraFraming(
      projected,
      exaggeration,
      width / height,
      CAMERA_FOV,
      viewMode,
      heightfield,
    );
    camera.near = framing.near;
    camera.far = framing.far;
    camera.up.set(0, 1, 0);
    camera.position.set(...framing.position);
    camera.updateProjectionMatrix();
    controls.target.set(...framing.target);
    controls.minDistance = framing.minDistance;
    controls.maxDistance = framing.maxDistance;
    controls.update();
    builtSceneRef.current?.updateCameraDepthRange(camera);
    needsRenderRef.current = true;
    // Deliberately omit `exaggeration` so moving the Relief slider never jumps the user's camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heightfield, projected, resetCounter, trackKey, viewMode]);

  // 4. Sync scrub marker instantaneously without rebuilding scene or camera
  useEffect(() => {
    scrubIndexRef.current = scrubIndex;
    builtSceneRef.current?.setScrubIndex(scrubIndex);
    needsRenderRef.current = true;
  }, [scrubIndex]);

  const showMetricBar = colorMode !== "route" && metricScale !== null;
  const legendLowFormatted = useMemo(
    () =>
      colorMode !== "route" && metricScale?.available
        ? formatMetricValue(colorMode, metricScale.lowValue, lang)
        : "",
    [colorMode, lang, metricScale],
  );
  const legendHighFormatted = useMemo(
    () =>
      colorMode !== "route" && metricScale?.available
        ? formatMetricValue(colorMode, metricScale.highValue, lang)
        : "",
    [colorMode, lang, metricScale],
  );

  if (webglFailed) {
    return (
      <div className="grid min-h-[380px] place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50 p-6 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {labels.webglUnavailable}
      </div>
    );
  }

  const hudSurfaceClass = theme.isDark
    ? "border-white/12 bg-zinc-900/85 text-zinc-100 shadow-sm"
    : "border-[#1B2A3A]/14 bg-white/90 text-[#1B2A3A] shadow-sm";
  const iconButtonClass = theme.isDark
    ? "border-white/14 bg-zinc-900/88 text-zinc-100 hover:bg-zinc-800 shadow-sm"
    : "border-[#1B2A3A]/16 bg-white/92 text-[#1B2A3A] hover:bg-white shadow-sm";

  return (
    <div
      className={cn(
        "relative overflow-hidden border-b transition-colors",
        theme.isDark
          ? "border-white/10"
          : themeId === "mangaInk"
            ? "border-[#111318]"
            : "border-[#1E2E42]/16",
      )}
      style={{ backgroundColor: theme.canvasBgHex }}
    >
      <div
        ref={hostRef}
        className="h-[420px] w-full cursor-grab active:cursor-grabbing sm:h-[520px] lg:h-[570px]"
        role="img"
        aria-label={labels.interactiveLabel}
      />

      {/* Responsive floating top HUD bar: legend on left, at most 3 compact action pills on right */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className={cn(
              "flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xs border px-2.5 py-1.5 font-mono text-[11px] font-medium backdrop-blur-xs",
              hudSurfaceClass,
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-full border-2 border-white bg-emerald-500 ring-1 ring-black/25 dark:ring-white/30"
              />
              {labels.markerStartFinish}
            </span>

            {summitElevationLabel ? (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block size-2 rotate-45 rounded-[1px]"
                  style={{ backgroundColor: theme.summitFillHex }}
                />
                {labels.markerSummit} {summitElevationLabel}
              </span>
            ) : null}

            <span className="tabular-nums opacity-80">
              {labels.exaggerationBadge.replace(
                "{scale}",
                exaggeration.toFixed(1),
              )}
            </span>

            <span className="inline-flex items-center gap-1 opacity-75">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  isLoadingDem
                    ? "animate-pulse bg-amber-500 motion-reduce:animate-none"
                    : heightfield.source === "terrarium"
                      ? "bg-emerald-500"
                      : "bg-neutral-400",
                )}
              />
              {isLoadingDem
                ? labels.terrainLoading
                : heightfield.source === "terrarium"
                  ? labels.terrainDemBadge
                  : labels.terrainFallbackBadge}
            </span>
          </div>

          {topLeftExtra ? (
            <div className="pointer-events-auto">{topLeftExtra}</div>
          ) : null}
        </div>

        {topRightControls ? (
          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
            {topRightControls}
          </div>
        ) : null}
      </div>

      {/* Bottom-left compact metric color scale ONLY when a FIT telemetry mode is active */}
      {showMetricBar && metricScale ? (
        <div
          className={cn(
            "pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 rounded-xs border px-2.5 py-1.5 font-mono text-[11px] font-medium backdrop-blur-xs",
            hudSurfaceClass,
          )}
        >
          {metricScale.variable ? (
            <>
              <span className="whitespace-nowrap tabular-nums">
                {labels.legendLow} {legendLowFormatted}
              </span>
              <span
                aria-hidden="true"
                className="h-2 w-24 rounded-full sm:w-32"
                style={{
                  background: buildMetricGradientCss(
                    themeId,
                    colorMode,
                    colorScheme,
                  ),
                }}
              />
              <span className="whitespace-nowrap tabular-nums">
                {labels.legendHigh} {legendHighFormatted}
              </span>
            </>
          ) : (
            <span className="opacity-80">
              {metricScale.available
                ? `${labels.legendUniform}${legendLowFormatted ? ` · ${legendLowFormatted}` : ""}`
                : labels.legendUnavailable}
            </span>
          )}
        </div>
      ) : null}

      {/* Bottom-right compact square icon buttons (Reset View, 2D/3D toggle) */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onResetView}
          aria-label={labels.resetView}
          title={labels.resetView}
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-xs border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
            iconButtonClass,
          )}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
        </button>

        <button
          type="button"
          onClick={onToggleViewMode}
          aria-label={labels.toggle2d3d}
          aria-pressed={viewMode === "topDown2d"}
          title={labels.toggle2d3d}
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-xs border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
            iconButtonClass,
          )}
        >
          {viewMode === "topDown2d" ? (
            <Box aria-hidden="true" className="size-4" />
          ) : (
            <MapIcon aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>
    </div>
  );
}
