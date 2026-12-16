"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Box, Map as MapIcon, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  buildMetricGradientCss,
  buildRouteTerrainScene,
  computeCameraFraming,
  formatElevationM,
  formatMetricValue,
  renderSurveyQuadToContext,
  ROUTE_STUDIO_THEMES,
  type BuiltRouteScene,
  type MetricScale,
  type ProjectedTrack,
  type RouteCameraViewMode,
  type RouteColorMode,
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
  contourIntervalShort: string;
};

type RouteTerrainCanvasProps = {
  projected: ProjectedTrack;
  heightfield: TerrainHeightfield;
  isLoadingDem: boolean;
  themeId: RouteStudioThemeId;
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
  topLeftExtra?: ReactNode;
  topRightControls?: ReactNode;
};

export function RouteTerrainCanvas({
  projected,
  heightfield,
  isLoadingDem,
  themeId,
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
  topLeftExtra,
  topRightControls,
}: RouteTerrainCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const quadCanvasRef = useRef<HTMLCanvasElement>(null);
  const builtSceneRef = useRef<BuiltRouteScene | null>(null);
  const scrubIndexRef = useRef<number | null>(scrubIndex);
  const renderOnceRef = useRef<(() => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Interactive 2D pan/zoom state for Survey Quad
  const [quadView, setQuadView] = useState({ zoom: 1, panX: 0, panY: 0, resetKey: 0 });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const [contourStepM, setContourStepM] = useState<number>(20);

  const effectiveQuadView =
    quadView.resetKey === resetCounter
      ? quadView
      : { zoom: 1, panX: 0, panY: 0, resetKey: resetCounter };

  const isSurveyQuad = themeId === "surveyQuad";
  const theme = ROUTE_STUDIO_THEMES[themeId];
  const summitElevationLabel = useMemo(
    () =>
      projected.elevationAvailable && projected.elevationRangeM >= 15
        ? formatElevationM(projected.maxElevationM, lang)
        : null,
    [lang, projected.elevationAvailable, projected.elevationRangeM, projected.maxElevationM],
  );

  // Sync scrub marker instantaneously in WebGL without rebuilding scene
  useEffect(() => {
    scrubIndexRef.current = scrubIndex;
    builtSceneRef.current?.setScrubIndex(scrubIndex);
    renderOnceRef.current?.();
  }, [scrubIndex]);

  // 2D Survey Quad Canvas Renderer
  useEffect(() => {
    if (!isSurveyQuad) return;
    const canvas = quadCanvasRef.current;
    if (!canvas) return;

    const render2d = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const cssW = Math.max(1, parent.clientWidth);
      const cssH = Math.max(360, parent.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      const result = renderSurveyQuadToContext(ctx, {
        projected,
        heightfield,
        colorMode,
        metricScale,
        scrubIndex,
        width: cssW,
        height: cssH,
        lineScale: 1,
        zoom: effectiveQuadView.zoom,
        panX: effectiveQuadView.panX,
        panY: effectiveQuadView.panY,
      });
      ctx.restore();
      setContourStepM(result.minorIntervalM);
    };

    render2d();
    const ro = new ResizeObserver(render2d);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    return () => ro.disconnect();
  }, [
    colorMode,
    effectiveQuadView.panX,
    effectiveQuadView.panY,
    effectiveQuadView.zoom,
    heightfield,
    isSurveyQuad,
    metricScale,
    projected,
    scrubIndex,
  ]);

  // 3D WebGL Slab / Ridge Renderer (Trail Sign, Night Ridge, Manga Ink, Anime Cel)
  useEffect(() => {
    if (isSurveyQuad) return;
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let visible = true;
    let needsRender = true;
    const fov = 36;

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
        colorMode,
        metricScale,
        viewportWidth: initialWidth,
        viewportHeight: initialHeight,
        pixelRatio: dpr,
        surfaceMode: "landscape",
      });
      built.setScrubIndex(scrubIndexRef.current);
      builtSceneRef.current = built;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = true;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle =
        viewMode === "topDown2d" ? Math.PI * 0.22 : Math.PI * 0.48;
      controls.minPolarAngle = viewMode === "topDown2d" ? 0 : 0.08;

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
        built.updateCameraDepthRange(camera);
        needsRender = true;
      };

      applyFraming(initialWidth, initialHeight);

      controls.addEventListener("change", () => {
        built.updateCameraDepthRange(camera);
        needsRender = true;
      });

      const resize = () => {
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(360, host.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        for (const mat of built.lineMaterials) {
          mat.resolution.set(width, height);
        }
        built.updateCameraDepthRange(camera);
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
          built.updateCameraDepthRange(camera);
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
    colorMode,
    exaggeration,
    heightfield,
    isSurveyQuad,
    metricScale,
    projected,
    resetCounter,
    themeId,
    viewMode,
  ]);

  const showMetricBar =
    colorMode !== "route" && metricScale !== null;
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

  if (webglFailed && !isSurveyQuad) {
    return (
      <div className="grid min-h-[380px] place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50 p-6 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {labels.webglUnavailable}
      </div>
    );
  }

  const hudSurfaceClass = theme.isDark
    ? "border-white/15 bg-[#0F2233]/85 text-[#E5EFF5] shadow-sm"
    : "border-[#1B2A3A]/14 bg-white/90 text-[#1B2A3A] shadow-sm";
  const iconButtonClass = theme.isDark
    ? "border-white/20 bg-[#0F2233]/88 text-[#E5EFF5] hover:bg-[#19354D] shadow-sm"
    : "border-[#1B2A3A]/16 bg-white/92 text-[#1B2A3A] hover:bg-white shadow-sm";

  return (
    <div
      className={cn(
        "relative overflow-hidden transition-colors",
        isSurveyQuad
          ? "border-b-2 border-[#1E1B18] bg-[#F2EFE6]"
          : themeId === "mangaInk"
            ? "border-b-2 border-[#111318] bg-[#FAFAFA]"
            : themeId === "animeCel"
              ? "border-b border-[#1E2E42]/18 bg-[#EEF4F8]"
              : theme.isDark
                ? "border-b border-[#2C4C63] bg-[#0F2233]"
                : "border-b border-[#1B2A3A]/12 bg-[#E6EAEE]",
      )}
    >
      {isSurveyQuad ? (
        <div
          className="h-[420px] w-full cursor-grab active:cursor-grabbing sm:h-[520px] lg:h-[570px]"
          onPointerDown={(event) => {
            dragRef.current = { active: true, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!dragRef.current.active) return;
            const dx = event.clientX - dragRef.current.x;
            const dy = event.clientY - dragRef.current.y;
            dragRef.current.x = event.clientX;
            dragRef.current.y = event.clientY;
            setQuadView((prev) => ({
              zoom: prev.resetKey === resetCounter ? prev.zoom : 1,
              panX: (prev.resetKey === resetCounter ? prev.panX : 0) + dx,
              panY: (prev.resetKey === resetCounter ? prev.panY : 0) + dy,
              resetKey: resetCounter,
            }));
          }}
          onPointerUp={(event) => {
            dragRef.current.active = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onWheel={(event) => {
            event.preventDefault();
            const factor = event.deltaY < 0 ? 1.12 : 0.89;
            setQuadView((prev) => ({
              zoom: Math.min(
                5,
                Math.max(
                  0.65,
                  (prev.resetKey === resetCounter ? prev.zoom : 1) * factor,
                ),
              ),
              panX: prev.resetKey === resetCounter ? prev.panX : 0,
              panY: prev.resetKey === resetCounter ? prev.panY : 0,
              resetKey: resetCounter,
            }));
          }}
        >
          <canvas
            ref={quadCanvasRef}
            role="img"
            aria-label={labels.interactiveLabel}
            className="block size-full"
          />
        </div>
      ) : (
        <div
          ref={hostRef}
          className="h-[420px] w-full cursor-grab active:cursor-grabbing sm:h-[520px] lg:h-[570px]"
          role="img"
          aria-label={labels.interactiveLabel}
        />
      )}

      {/* Responsive floating top HUD bar: legend on left, compact action pills on right */}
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
                className="inline-block size-2.5 rounded-full border-2"
                style={{
                  borderColor: theme.startStrokeHex,
                  backgroundColor: theme.startFillHex,
                }}
              />
              {labels.markerStartFinish}
            </span>

            {summitElevationLabel ? (
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" style={{ color: theme.summitFillHex }}>
                  ▲
                </span>
                {labels.markerSummit} {summitElevationLabel}
              </span>
            ) : null}

            <span className="tabular-nums opacity-80">
              {isSurveyQuad
                ? labels.contourIntervalShort.replace("{meters}", String(contourStepM))
                : labels.exaggerationBadge.replace("{scale}", exaggeration.toFixed(1))}
            </span>

            <span className="inline-flex items-center gap-1 opacity-75">
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  isLoadingDem
                    ? "animate-pulse bg-amber-500 motion-reduce:animate-none"
                    : heightfield.source === "terrarium"
                      ? "bg-emerald-600"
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
                  background: buildMetricGradientCss(themeId, colorMode),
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
            "inline-flex size-9 items-center justify-center rounded-xs border shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F]/60",
            iconButtonClass,
          )}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
        </button>

        {!isSurveyQuad ? (
          <button
            type="button"
            onClick={onToggleViewMode}
            aria-label={labels.toggle2d3d}
            aria-pressed={viewMode === "topDown2d"}
            title={labels.toggle2d3d}
            className={cn(
              "inline-flex size-9 items-center justify-center rounded-xs border shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F]/60",
              iconButtonClass,
            )}
          >
            {viewMode === "topDown2d" ? (
              <Box aria-hidden="true" className="size-4" />
            ) : (
              <MapIcon aria-hidden="true" className="size-4" />
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}
