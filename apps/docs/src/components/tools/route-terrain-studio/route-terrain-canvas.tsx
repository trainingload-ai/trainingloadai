"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  buildMetricGradientCss,
  buildRouteTerrainScene,
  chooseScaleBarMeters,
  computeCameraFraming,
  formatElevationM,
  formatMetricValue,
  formatScaleBarMeters,
  ROUTE_STUDIO_THEMES,
  type BuiltRouteScene,
  type DetectedClimb,
  type MetricScale,
  type ProjectedTrack,
  type RouteCameraViewMode,
  type RouteMetricMode,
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
  markerStart: string;
  markerSummit: string;
  markerCursor: string;
  exaggerationBadge: string;
};

type RouteTerrainCanvasProps = {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  isLoadingDem: boolean;
  themeId: RouteStudioThemeId;
  viewMode: RouteCameraViewMode;
  metricMode: RouteMetricMode;
  metricScale: MetricScale;
  climbs: DetectedClimb[];
  exaggeration: number;
  scrubIndex: number | null;
  resetCounter: number;
  lang: string;
  labels: RouteTerrainCanvasLabels;
};

export function RouteTerrainCanvas({
  projected,
  heightfield,
  isLoadingDem,
  themeId,
  viewMode,
  metricMode,
  metricScale,
  climbs,
  exaggeration,
  scrubIndex,
  resetCounter,
  lang,
  labels,
}: RouteTerrainCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const builtSceneRef = useRef<BuiltRouteScene | null>(null);
  const scrubIndexRef = useRef<number | null>(scrubIndex);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const theme = ROUTE_STUDIO_THEMES[themeId];
  const summitElevationLabel = useMemo(
    () =>
      projected.elevationAvailable && projected.elevationRangeM >= 10
        ? formatElevationM(projected.maxElevationM, lang)
        : null,
    [lang, projected.elevationAvailable, projected.elevationRangeM, projected.maxElevationM],
  );

  // Sync scrub marker instantaneously without rebuilding Three.js scene
  useEffect(() => {
    scrubIndexRef.current = scrubIndex;
    builtSceneRef.current?.setScrubIndex(scrubIndex);
    renderOnceRef.current?.();
  }, [scrubIndex]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let visible = true;
    let needsRender = true;
    const fov = 40;

    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      host.replaceChildren(renderer.domElement);

      const initialWidth = Math.max(1, host.clientWidth);
      const initialHeight = Math.max(320, host.clientHeight);
      renderer.setSize(initialWidth, initialHeight, false);

      const camera = new THREE.PerspectiveCamera(
        fov,
        initialWidth / initialHeight,
        0.5,
        200_000,
      );

      const built = buildRouteTerrainScene({
        projected,
        heightfield,
        exaggeration,
        themeId,
        metricMode,
        metricScale,
        climbs,
        summitElevationLabel,
        viewportWidth: initialWidth,
        viewportHeight: initialHeight,
        showClimbBadges: themeId === "topoSurvey" && climbs.length > 0,
      });
      built.setScrubIndex(scrubIndexRef.current);
      builtSceneRef.current = built;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = true;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle =
        viewMode === "topDown2d" ? Math.PI * 0.22 : Math.PI * 0.485;
      controls.minPolarAngle = viewMode === "topDown2d" ? 0 : 0.06;

      const applyFraming = (width: number, height: number) => {
        const framing = computeCameraFraming(
          projected,
          exaggeration,
          width / Math.max(1, height),
          fov,
          viewMode,
          heightfield,
        );
        camera.near = framing.near;
        camera.far = framing.far;
        camera.position.set(...framing.position);
        camera.updateProjectionMatrix();
        controls.target.set(...framing.target);
        controls.minDistance = framing.minDistance;
        controls.maxDistance = framing.maxDistance;
        controls.update();
        needsRender = true;
      };

      applyFraming(initialWidth, initialHeight);

      controls.addEventListener("change", () => {
        needsRender = true;
      });

      const resize = () => {
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(320, host.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        for (const mat of built.lineMaterials) {
          mat.resolution.set(width, height);
        }
        needsRender = true;
      };

      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);

      const intersectionObserver = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        if (visible) needsRender = true;
      });
      intersectionObserver.observe(host);

      const onVisibility = () => {
        visible = document.visibilityState === "visible";
        if (visible) needsRender = true;
      };
      document.addEventListener("visibilitychange", onVisibility);

      renderOnceRef.current = () => {
        needsRender = true;
      };

      renderer.setAnimationLoop(() => {
        if (disposed || !visible) return;
        const moved = controls.update();
        if (moved || needsRender) {
          renderer.render(built.scene, camera);
          needsRender = false;
        }
      });

      return () => {
        disposed = true;
        builtSceneRef.current = null;
        renderOnceRef.current = null;
        renderer.setAnimationLoop(null);
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        document.removeEventListener("visibilitychange", onVisibility);
        controls.dispose();
        built.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    } catch {
      const timer = window.setTimeout(() => setWebglFailed(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, [
    climbs,
    exaggeration,
    heightfield,
    metricMode,
    metricScale,
    projected,
    resetCounter,
    summitElevationLabel,
    themeId,
    viewMode,
  ]);

  const scaleBarMeters = useMemo(
    () => chooseScaleBarMeters(projected.bounds.horizontalExtentM * 1.45),
    [projected.bounds.horizontalExtentM],
  );

  const legendLowFormatted = useMemo(
    () =>
      metricScale.available
        ? formatMetricValue(metricMode, metricScale.lowValue, lang)
        : "",
    [lang, metricMode, metricScale.available, metricScale.lowValue],
  );
  const legendHighFormatted = useMemo(
    () =>
      metricScale.available
        ? formatMetricValue(metricMode, metricScale.highValue, lang)
        : "",
    [lang, metricMode, metricScale.available, metricScale.highValue],
  );

  if (webglFailed) {
    return (
      <div className="grid min-h-[340px] place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50 p-6 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {labels.webglUnavailable}
      </div>
    );
  }

  const overlaySurfaceClass = theme.isDark
    ? "border-white/12 bg-[#0B1210]/78 text-neutral-100"
    : "border-black/12 bg-white/86 text-neutral-900";
  const mutedOverlayText = theme.isDark ? "text-neutral-300" : "text-neutral-600";

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-compact border transition-colors",
        theme.isDark
          ? "border-emerald-400/20 bg-[#0B1210]"
          : "border-neutral-300 bg-[#F6F5F0] dark:border-border",
      )}
    >
      <div
        ref={hostRef}
        className="h-[340px] w-full cursor-grab active:cursor-grabbing sm:h-[470px]"
        role="img"
        aria-label={labels.interactiveLabel}
      />

      {/* Top-left subtle DEM source indicator */}
      <div
        className={cn(
          "pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-xs border px-2 py-1 font-mono text-[11px] font-medium backdrop-blur-sm",
          overlaySurfaceClass,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full",
            isLoadingDem
              ? "animate-pulse bg-amber-400 motion-reduce:animate-none"
              : heightfield.source === "terrarium"
                ? "bg-emerald-500"
                : "bg-neutral-400",
          )}
        />
        <span>
          {isLoadingDem
            ? labels.terrainLoading
            : heightfield.source === "terrarium"
              ? labels.terrainDemBadge
              : labels.terrainFallbackBadge}
        </span>
      </div>

      {/* Top-right cartographic scale bar (always crisp in Topo Survey and useful in all views) */}
      <div
        className={cn(
          "pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1 rounded-xs border px-2.5 py-1.5 font-mono text-[11px] font-semibold tabular-nums backdrop-blur-sm",
          overlaySurfaceClass,
        )}
      >
        <span>{formatScaleBarMeters(scaleBarMeters, lang)}</span>
        <span
          aria-hidden="true"
          className={cn(
            "block h-1.5 w-16 border-x border-b",
            theme.isDark ? "border-neutral-200" : "border-neutral-800",
          )}
        />
      </div>

      {/* Bottom compact legend bar */}
      <div
        className={cn(
          "pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-compact border px-3 py-2 text-[11px] font-semibold backdrop-blur-sm",
          overlaySurfaceClass,
        )}
      >
        {metricScale.variable ? (
          <div className="flex min-w-[13rem] flex-1 items-center gap-2">
            <span className="whitespace-nowrap font-mono tabular-nums">
              {labels.legendLow} · {legendLowFormatted}
            </span>
            <span
              aria-hidden="true"
              className="h-2 min-w-16 flex-1 rounded-full"
              style={{
                background: buildMetricGradientCss(themeId, metricMode),
              }}
            />
            <span className="whitespace-nowrap font-mono tabular-nums">
              {labels.legendHigh} · {legendHighFormatted}
            </span>
          </div>
        ) : (
          <span className={mutedOverlayText}>
            {metricScale.available
              ? `${labels.legendUniform}${legendLowFormatted ? ` · ${legendLowFormatted}` : ""}`
              : labels.legendUnavailable}
          </span>
        )}

        {/* Semantic shape legend (not color-only) */}
        <div
          className={cn(
            "flex flex-wrap items-center gap-2.5 font-mono text-[10px]",
            mutedOverlayText,
          )}
        >
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" style={{ color: theme.startMarkerHex }}>
              ○
            </span>
            {labels.markerStart}
          </span>
          {summitElevationLabel ? (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" style={{ color: theme.summitMarkerHex }}>
                ▲
              </span>
              {labels.markerSummit}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" style={{ color: theme.scrubMarkerHex }}>
              ●
            </span>
            {labels.markerCursor}
          </span>
          <span
            className={cn(
              "rounded px-1.5 py-0.5 tabular-nums",
              theme.isDark ? "bg-white/10 text-white" : "bg-black/8 text-neutral-900",
            )}
          >
            {labels.exaggerationBadge.replace(
              "{scale}",
              exaggeration.toFixed(1),
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
