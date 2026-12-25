"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetClose,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { frameMobileRoute } from "./fit-route-camera";
import { useLockedViewHint } from "./use-locked-view-hint";
import styles from "./route-terrain-studio.module.css";
import {
  SlidersHorizontal,
  X,
  Lock,
  LockOpen,
  Box,
  Map as MapIcon,
  RotateCcw,
} from "lucide-react";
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
  settings: string;
  closeSettings: string;
  lockView: string;
  unlockView: string;
  viewLocked: string;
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
  cameraSnapshotRef?: MutableRefObject<
    (() => LiveCameraSnapshot | null) | null
  >;
  onRendered?: (info: {
    renderer: "threejs" | "fallback";
    status: "ready" | "webgl_unavailable";
    terrainSource: TerrainHeightfield["source"];
    pointCount: number;
    hasElevation: boolean;
  }) => void;
  onLockedHintShown?: () => void;
  onLockToggled?: (locked: boolean) => void;
  onCameraGesture?: (viewMode: RouteCameraViewMode) => void;
  onSettingsSheetOpened?: () => void;
  reliefControl: ReactNode;
  topLeftExtra?: ReactNode;
  styleControls: ReactNode;
  posterButton: ReactNode;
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
  onRendered,
  onLockedHintShown,
  onLockToggled,
  onCameraGesture,
  onSettingsSheetOpened,
  reliefControl,
  topLeftExtra,
  styleControls,
  posterButton,
}: RouteTerrainCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const [locked, setLocked] = useState(true);
  const [viewportWidth, setViewportWidth] = useState(0);
  const framedWidthRef = useRef(0);
  const sheetOpenedByPointerRef = useRef(false);
  const hint = useLockedViewHint(locked, onLockedHintShown);
  const onRenderedRef = useRef(onRendered);
  const onLockToggledRef = useRef(onLockToggled);
  const onCameraGestureRef = useRef(onCameraGesture);
  const viewModeRef = useRef(viewMode);
  const cameraGestureTimerRef = useRef<number | undefined>(undefined);
  const gestureActiveRef = useRef(false);
  const toggleLockRef = useRef<(() => void) | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const builtSceneRef = useRef<BuiltRouteScene | null>(null);
  const scrubIndexRef = useRef<number | null>(scrubIndex);
  const needsRenderRef = useRef(true);
  const userInteractedRef = useRef(false);
  const lastFrameKeyRef = useRef<string>("");
  const framedDemSourceRef = useRef<string>("");
  const heightfieldSourceRef = useRef<TerrainHeightfield["source"]>(
    heightfield.source,
  );
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    onRenderedRef.current = onRendered;
    onLockToggledRef.current = onLockToggled;
    onCameraGestureRef.current = onCameraGesture;
    viewModeRef.current = viewMode;
  }, [onCameraGesture, onLockToggled, onRendered, viewMode]);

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
      const initialHeight = Math.max(1, host.clientHeight);
      renderer.setSize(initialWidth, initialHeight, false);

      const camera = new THREE.PerspectiveCamera(
        CAMERA_FOV,
        initialWidth / initialHeight,
        0.5,
        250_000,
      );

      rendererRef.current = renderer;
      cameraRef.current = camera;

      const createControls = (previous?: OrbitControls) => {
        const next = new OrbitControls(camera, renderer.domElement);
        next.enableDamping = true;
        next.dampingFactor = 0.08;
        next.maxPolarAngle = previous?.maxPolarAngle ?? Math.PI * 0.48;
        next.minPolarAngle = previous?.minPolarAngle ?? 0.08;
        if (previous) {
          next.minDistance = previous.minDistance;
          next.maxDistance = previous.maxDistance;
          next.target.copy(previous.target);
          next.update();
        }
        next.addEventListener("start", () => {
          userInteractedRef.current = true;
          gestureActiveRef.current = true;
        });
        next.addEventListener("end", () => {
          if (!gestureActiveRef.current) return;
          gestureActiveRef.current = false;
          window.clearTimeout(cameraGestureTimerRef.current);
          cameraGestureTimerRef.current = window.setTimeout(() => {
            onCameraGestureRef.current?.(viewModeRef.current);
          }, 400);
        });
        next.addEventListener("change", () => {
          builtSceneRef.current?.updateCameraDepthRange(camera);
          needsRenderRef.current = true;
        });
        controlsRef.current = next;
        return next;
      };
      let controls = createControls();
      const disconnect = () => {
        controls.enabled = false;
        controls.dispose();
        renderer.domElement.style.touchAction = "pan-y";
      };
      disconnect();
      toggleLockRef.current = () => {
        if (controls.enabled) {
          // Disconnect wheel and pointer listeners. A disabled OrbitControls still
          // applies residual damping on update, so skip updates while locked.
          userInteractedRef.current = true;
          window.clearTimeout(cameraGestureTimerRef.current);
          gestureActiveRef.current = false;
          disconnect();
        } else {
          // Preserve the camera and target, discarding pending gestures and inertia.
          controls = createControls(controls);
        }
        const nextLocked = !controls.enabled;
        setLocked(nextLocked);
        onLockToggledRef.current?.(nextLocked);
      };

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
            userAdjusted: userInteractedRef.current,
            heightfieldSource: heightfieldSourceRef.current,
          };
        };
      }

      const resize = () => {
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(1, host.clientHeight);
        renderer.setSize(width, height, false);
        setViewportWidth(width);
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
        const moved = controls.enabled && controls.update();
        if ((moved || needsRenderRef.current) && builtSceneRef.current) {
          builtSceneRef.current.updateCameraDepthRange(camera);
          renderer.render(builtSceneRef.current.scene, camera);
          needsRenderRef.current = false;
        }
      });

      return () => {
        toggleLockRef.current = null;
        disposed = true;
        window.clearTimeout(cameraGestureTimerRef.current);
        gestureActiveRef.current = false;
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
      const timer = window.setTimeout(() => {
        setWebglFailed(true);
        onRenderedRef.current?.({
          renderer: "fallback",
          status: "webgl_unavailable",
          terrainSource: heightfieldSourceRef.current,
          pointCount: projected.points.length,
          hasElevation: projected.elevationAvailable,
        });
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [cameraSnapshotRef, projected.elevationAvailable, projected.points.length]);

  // 2. Rebuild 3D Scene on Style / ColorScheme / ColorMode / Relief / Heightfield updates
  //    WITHOUT touching camera.position or controls.target!
  useEffect(() => {
    const host = hostRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!host || !camera || !renderer) return;

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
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
    onRenderedRef.current?.({
      renderer: "threejs",
      status: "ready",
      terrainSource: heightfield.source,
      pointCount: projected.points.length,
      hasElevation: projected.elevationAvailable,
    });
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
    // Only an untouched view follows changes in the available canvas width.
    const isResize =
      !userInteractedRef.current &&
      viewportWidth > 0 &&
      viewportWidth !== framedWidthRef.current;
    const isInitialDemUpgrade =
      !isExplicitFrame &&
      !userInteractedRef.current &&
      heightfield.source === "terrarium" &&
      framedDemSourceRef.current !== `${trackKey}:terrarium`;

    if (!isExplicitFrame && !isInitialDemUpgrade && !isResize) {
      return;
    }

    if (isExplicitFrame) {
      lastFrameKeyRef.current = frameKey;
      userInteractedRef.current = false;
    }
    heightfieldSourceRef.current = heightfield.source;
    if (heightfield.source === "terrarium") {
      framedDemSourceRef.current = `${trackKey}:terrarium`;
    }

    controls.maxPolarAngle =
      viewMode === "topDown2d" ? Math.PI * 0.22 : Math.PI * 0.48;
    controls.minPolarAngle = viewMode === "topDown2d" ? 0 : 0.08;

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    framedWidthRef.current = width;
    const framing = computeCameraFraming(
      projected,
      exaggeration,
      width / height,
      CAMERA_FOV,
      viewMode,
      heightfield,
    );
    // Consume any pending motion before applying the requested framing.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    camera.near = framing.near;
    camera.far = framing.far;
    camera.up.set(0, 1, 0);
    camera.position.set(...framing.position);
    camera.updateProjectionMatrix();
    controls.target.set(...framing.target);
    if (width < 640 && builtSceneRef.current) {
      frameMobileRoute(
        camera,
        controls.target,
        builtSceneRef.current.routeWorldPositions,
        width,
        height,
      );
    }
    controls.minDistance = Math.min(
      framing.minDistance,
      camera.position.distanceTo(controls.target) * 0.2,
    );
    controls.maxDistance = framing.maxDistance;
    controls.update();
    builtSceneRef.current?.updateCameraDepthRange(camera);
    needsRenderRef.current = true;
    // Deliberately omit `exaggeration` so moving the Relief slider never jumps the user's camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heightfield, projected, resetCounter, trackKey, viewMode, viewportWidth]);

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
      <div className="grid min-h-[380px] place-items-center rounded-card bg-surface p-6 text-center text-body text-muted-foreground">
        {labels.webglUnavailable}
      </div>
    );
  }

  const settings = (
    <>
      <span className="inline-flex items-center justify-between gap-2 tabular-nums">
        {labels.exaggerationBadge.replace("{scale}", exaggeration.toFixed(1))}
        {reliefControl}
      </span>

      <span className="inline-flex items-center gap-1">
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full",
            isLoadingDem
              ? "animate-pulse bg-warning motion-reduce:animate-none"
              : heightfield.source === "terrarium"
                ? "bg-brand"
                : "bg-muted-foreground",
          )}
        />
        {isLoadingDem
          ? labels.terrainLoading
          : heightfield.source === "terrarium"
            ? labels.terrainDemBadge
            : labels.terrainFallbackBadge}
      </span>
    </>
  );

  const hudSurfaceClass =
    "bg-popover/92 text-popover-foreground shadow-popover backdrop-blur-md";
  const iconButtonClass =
    "bg-popover/92 text-popover-foreground hover:bg-muted shadow-popover focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-11 backdrop-blur-md";

  return (
    <div
      className="relative flex flex-col overflow-hidden motion-safe:transition-colors"
      style={{ backgroundColor: theme.canvasBgHex }}
    >
      <div
        ref={hostRef}
        className={cn(
          "h-[440px] w-full sm:h-[520px] lg:h-[570px]",
          !locked && "cursor-grab active:cursor-grabbing",
        )}
        {...hint.handlers}
        role="img"
        aria-label={locked ? labels.viewLocked : labels.interactiveLabel}
      />

      {/* Responsive floating top HUD bar: layered legend + terrain controls on left, compact action controls on right */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-2 sm:inset-x-3 sm:top-3">
        <div className="flex min-w-0 max-w-full flex-col items-start gap-2">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <div
              className={cn(
                styles.legend,
                "flex min-h-8 flex-wrap items-center gap-x-3 rounded-control px-3 py-1 font-medium pointer-coarse:py-1",
                hudSurfaceClass,
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-1 sm:gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block size-2 shrink-0 rounded-full bg-brand ring-2 ring-card"
                />
                <span className="max-sm:truncate">
                  {labels.markerStartFinish}
                </span>
              </span>

              {summitElevationLabel ? (
                <span className="inline-flex min-w-0 items-center gap-1 sm:gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 shrink-0 rotate-45 rounded-[1px]"
                    style={{ backgroundColor: theme.summitFillHex }}
                  />
                  <span className="max-sm:truncate">{labels.markerSummit}</span>
                  <span className="shrink-0 tabular-nums">
                    {summitElevationLabel}
                  </span>
                </span>
              ) : null}
            </div>

            {topLeftExtra ? (
              <div className="pointer-events-auto">{topLeftExtra}</div>
            ) : null}
          </div>

          <div
            className={cn(
              styles.legend,
              "pointer-events-auto hidden min-h-8 items-center gap-3 rounded-control px-3 py-1 font-medium text-muted-foreground sm:inline-flex",
              hudSurfaceClass,
            )}
          >
            {settings}
          </div>
        </div>

        <div className="pointer-events-auto flex max-w-full shrink-0 items-center gap-1 sm:flex-wrap sm:justify-end sm:gap-2">
          <div className="hidden sm:contents">{styleControls}</div>
          <Sheet
            onOpenChange={(open) => {
              if (open) onSettingsSheetOpened?.();
            }}
          >
            <SheetTrigger asChild>
              <Button
                size="icon-lg"
                variant="secondary"
                className={cn(iconButtonClass, "size-11 sm:hidden")}
                aria-label={labels.settings}
                onPointerDown={() => {
                  sheetOpenedByPointerRef.current = true;
                }}
                onKeyDown={() => {
                  sheetOpenedByPointerRef.current = false;
                }}
              >
                <SlidersHorizontal aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="bottom"
              showCloseButton={false}
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                if (sheetOpenedByPointerRef.current) {
                  event.preventDefault();
                }
              }}
              className="max-h-[85svh] overflow-y-auto rounded-t-card border-none bg-card px-4 pb-6"
            >
              <SheetHeader className="flex-row items-center justify-between px-0 pb-0 pt-2">
                <SheetTitle>{labels.settings}</SheetTitle>
                <SheetClose asChild>
                  <Button
                    size="icon-lg"
                    variant="ghost"
                    className="size-11 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35"
                    aria-label={labels.closeSettings}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </SheetClose>
              </SheetHeader>
              <div className="grid gap-2 text-sm [&>button]:mb-1 [&>button]:min-h-11 [&>button]:w-full [&>button]:bg-surface [&>button]:shadow-none">
                {styleControls}
                {settings}
              </div>
            </SheetContent>
          </Sheet>
          {posterButton}
        </div>
      </div>

      {/* Bottom-left compact metric color scale ONLY when a FIT telemetry mode is active */}
      {showMetricBar && metricScale ? (
        <div
          className={cn(
            "pointer-events-none absolute bottom-3 left-3 z-10 flex w-fit max-w-[calc(100%-5rem)] items-center gap-2 rounded-control px-2 py-1 font-mono text-xs font-medium leading-4 sm:px-3",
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
                className="h-1.5 w-12 shrink-0 rounded-full sm:w-28"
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
            <span className="text-muted-foreground">
              {metricScale.available
                ? `${labels.legendUniform}${legendLowFormatted ? ` · ${legendLowFormatted}` : ""}`
                : labels.legendUnavailable}
            </span>
          )}
        </div>
      ) : null}

      <div className="absolute bottom-3 right-3 z-10 flex flex-col gap-2">
        <TooltipProvider>
          <Tooltip open={hint.visible}>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="icon-lg"
                className={cn(
                  iconButtonClass,
                  hint.visible &&
                    "bg-primary text-primary-foreground ring-4 ring-brand motion-reduce:transition-none",
                )}
                aria-label={labels.lockView}
                aria-pressed={locked}
                title={locked ? labels.unlockView : labels.lockView}
                onClick={() => {
                  hint.dismiss();
                  toggleLockRef.current?.();
                }}
              >
                {locked ? (
                  <Lock aria-hidden="true" />
                ) : (
                  <LockOpen aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent
              onEscapeKeyDown={hint.dismiss}
              side="left"
              sideOffset={10}
              collisionPadding={8}
              className="max-w-[calc(100vw-5rem)]"
            >
              {labels.viewLocked} · {labels.unlockView}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <Button
          variant="secondary"
          size="icon-lg"
          disabled={locked}
          onClick={onResetView}
          aria-label={labels.resetView}
          title={labels.resetView}
          className={iconButtonClass}
        >
          <RotateCcw aria-hidden="true" className="size-4" />
        </Button>

        <Button
          variant="secondary"
          size="icon-lg"
          disabled={locked}
          onClick={onToggleViewMode}
          aria-label={labels.toggle2d3d}
          aria-pressed={viewMode === "topDown2d"}
          title={labels.toggle2d3d}
          className={iconButtonClass}
        >
          {viewMode === "topDown2d" ? (
            <Box aria-hidden="true" className="size-4" />
          ) : (
            <MapIcon aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
