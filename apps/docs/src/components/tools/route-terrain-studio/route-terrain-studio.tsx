"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ToggleEvent,
} from "react";
import { Check, ChevronDown, ImageDown, Mountain } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  buildSyntheticHeightfield,
  computeRouteMetricScale,
  detectClimbs,
  fetchTerrariumHeightfield,
  getAvailableMetricModes,
  projectTrackToLocal,
  resolveRouteStudioTheme,
  ROUTE_STUDIO_THEME_ORDER,
  type LiveCameraSnapshot,
  type RouteCameraViewMode,
  type RouteColorMode,
  type RouteMetricMode,
  type RouteProfileOverlayMode,
  type RouteStudioColorScheme,
  type RouteStudioThemeId,
  type RouteTerrainTrack,
  type TerrainHeightfield,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";
import { RouteElevationProfile } from "./route-elevation-profile";
import { RoutePosterDialog } from "./route-poster-dialog";
import { RouteTerrainCanvas } from "./route-terrain-canvas";
import styles from "./route-terrain-studio.module.css";

export type RouteTerrainStudioProps = {
  track: RouteTerrainTrack;
  lang: string;
  initialTheme?: RouteStudioThemeId;
  initialViewMode?: RouteCameraViewMode;
  /** Show the Export Poster trigger pill (default true). */
  allowPosterExport?: boolean;
  /** Show an optional floating Climbs popover next to the legend (default false for minimal viewer HUD). */
  showClimbsPopover?: boolean;
  className?: string;
};

/**
 * Reactively mirrors the active light/dark site theme (`html.dark`) so the
 * 3D terrain canvas, horizon fog, floating HUD pills, and posters blend
 * seamlessly into both light and dark pages.
 */
function useSiteColorScheme(): RouteStudioColorScheme {
  const [scheme, setScheme] = useState<RouteStudioColorScheme>("light");

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      setScheme(root.classList.contains("dark") ? "dark" : "light");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return scheme;
}

/**
 * Fallback placement for browsers lacking CSS Anchor Positioning (`position-area`).
 * Supporting browsers position natively via CSS inside `@supports (position-area: block-end)`.
 */
function positionPopoverFallback(
  trigger: HTMLElement | null,
  popover: HTMLElement | null,
  alignEnd: boolean,
) {
  if (!trigger || !popover || typeof window === "undefined") return;
  if (typeof CSS !== "undefined" && CSS.supports("position-area", "block-end")) {
    return;
  }
  const tRect = trigger.getBoundingClientRect();
  const pRect = popover.getBoundingClientRect();
  const gap = 6;
  const below = tRect.bottom + gap + pRect.height <= window.innerHeight - 8;
  const top = below
    ? tRect.bottom + gap
    : Math.max(8, tRect.top - gap - pRect.height);
  const rawLeft = alignEnd ? tRect.right - pRect.width : tRect.left;
  const left = Math.max(
    8,
    Math.min(rawLeft, window.innerWidth - pRect.width - 8),
  );
  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;
}

export function RouteTerrainStudio({
  track,
  lang,
  initialTheme = "animeCel",
  initialViewMode = "oblique3d",
  allowPosterExport = true,
  showClimbsPopover = false,
  className,
}: RouteTerrainStudioProps) {
  const t = useTranslations("routeTerrainStudio");
  const colorScheme = useSiteColorScheme();
  const exaggerationId = useId();
  const stylePopoverId = useId();
  const colorPopoverId = useId();
  const climbsPopoverId = useId();

  const styleTriggerRef = useRef<HTMLButtonElement>(null);
  const stylePopoverRef = useRef<HTMLDivElement>(null);
  const colorTriggerRef = useRef<HTMLButtonElement>(null);
  const colorPopoverRef = useRef<HTMLDivElement>(null);
  const climbsTriggerRef = useRef<HTMLButtonElement>(null);
  const climbsPopoverRef = useRef<HTMLDivElement>(null);
  const cameraSnapshotRef = useRef<(() => LiveCameraSnapshot | null) | null>(
    null,
  );

  const [styleOpen, setStyleOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [climbsOpen, setClimbsOpen] = useState(false);
  const [capturedCamera, setCapturedCamera] =
    useState<LiveCameraSnapshot | null>(null);

  const projected = useMemo(
    () => projectTrackToLocal(track.points),
    [track.points],
  );

  const trackKey = useMemo(() => {
    if (!projected) return "";
    const first = projected.points[0];
    const last = projected.points[projected.points.length - 1];
    return `${projected.points.length}:${first?.lat.toFixed(5)}:${first?.lon.toFixed(5)}:${last?.lat.toFixed(5)}:${last?.lon.toFixed(5)}`;
  }, [projected]);

  const availableMetricModes = useMemo(
    () => (projected ? getAvailableMetricModes(projected.points) : []),
    [projected],
  );

  const climbs = useMemo(
    () => (projected ? detectClimbs(projected.points) : []),
    [projected],
  );

  const steepestClimbId = useMemo(() => {
    if (climbs.length === 0) return null;
    let best = climbs[0];
    for (const c of climbs) {
      if (c.avgGradePct > best.avgGradePct) best = c;
    }
    return best.id;
  }, [climbs]);

  const [themeId, setThemeId] = useState<RouteStudioThemeId>(initialTheme);
  const [viewMode, setViewMode] = useState<RouteCameraViewMode>(initialViewMode);
  // Default to clean cartographic "route" mode; FIT telemetry modes are 1 click away.
  const [preferredColorMode, setPreferredColorMode] =
    useState<RouteColorMode>("route");
  const [exaggerationOverride, setExaggerationOverride] = useState<{
    trackKey: string;
    value: number;
  } | null>(null);
  const [scrubState, setScrubState] = useState<{
    trackKey: string;
    index: number | null;
  }>({ trackKey: "", index: null });
  const [profileOverlay, setProfileOverlay] =
    useState<RouteProfileOverlayMode>("none");
  const [resetCounter, setResetCounter] = useState(0);
  const [posterOpen, setPosterOpen] = useState(false);

  const exaggeration =
    exaggerationOverride?.trackKey === trackKey
      ? exaggerationOverride.value
      : (projected?.defaultExaggeration ?? 1);
  const scrubIndex = scrubState.trackKey === trackKey ? scrubState.index : null;

  const setExaggeration = (value: number) => {
    setExaggerationOverride({ trackKey, value });
  };
  const setScrubIndex = (index: number | null) => {
    setScrubState({ trackKey, index });
  };

  const fallbackField = useMemo(
    () => (projected ? buildSyntheticHeightfield(projected, 80) : null),
    [projected],
  );
  const [demResult, setDemResult] = useState<{
    trackKey: string;
    field: TerrainHeightfield;
  } | null>(null);

  useEffect(() => {
    if (!projected) return;
    const controller = new AbortController();
    let active = true;

    fetchTerrariumHeightfield(projected, {
      resolution: 144,
      maxTiles: 16,
      timeoutMs: 15_000,
      signal: controller.signal,
    }).then((field) => {
      if (!active) return;
      setDemResult({ trackKey, field });
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [projected, trackKey]);

  const demField = demResult?.trackKey === trackKey ? demResult.field : null;
  const isLoadingDem = Boolean(projected) && demField === null;

  const activeColorMode: RouteColorMode =
    preferredColorMode === "route" ||
    availableMetricModes.includes(preferredColorMode)
      ? preferredColorMode
      : "route";

  const metricScale = useMemo(
    () =>
      projected && activeColorMode !== "route"
        ? computeRouteMetricScale(projected.points, activeColorMode)
        : null,
    [activeColorMode, projected],
  );

  const activeHeightfield = demField ?? fallbackField;

  const handleOpenPoster = useCallback(() => {
    setCapturedCamera(cameraSnapshotRef.current?.() ?? null);
    setPosterOpen(true);
  }, []);

  const handleStyleToggle = useCallback((event: ToggleEvent<HTMLDivElement>) => {
    const isOpen = event.newState === "open";
    setStyleOpen(isOpen);
    if (isOpen) {
      positionPopoverFallback(styleTriggerRef.current, stylePopoverRef.current, true);
    }
  }, []);

  const handleColorToggle = useCallback((event: ToggleEvent<HTMLDivElement>) => {
    const isOpen = event.newState === "open";
    setColorOpen(isOpen);
    if (isOpen) {
      positionPopoverFallback(colorTriggerRef.current, colorPopoverRef.current, true);
    }
  }, []);

  const handleClimbsToggle = useCallback((event: ToggleEvent<HTMLDivElement>) => {
    const isOpen = event.newState === "open";
    setClimbsOpen(isOpen);
    if (isOpen) {
      positionPopoverFallback(climbsTriggerRef.current, climbsPopoverRef.current, false);
    }
  }, []);

  if (!projected || !activeHeightfield) {
    return (
      <div className="grid min-h-80 place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50/60 p-8 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {t("unavailable")}
      </div>
    );
  }

  const theme = resolveRouteStudioTheme(themeId, colorScheme);
  const maxExaggeration = projected.isFlat ? 6.0 : 4.5;
  const minExaggeration = 1;
  const clampedExaggeration = Math.min(
    maxExaggeration,
    Math.max(minExaggeration, exaggeration),
  );

  const colorModeOptions: RouteColorMode[] = ["route", ...availableMetricModes];
  const colorModeLabels: Record<RouteColorMode, string> = {
    route: t("metrics.route"),
    pace: t("metrics.pace"),
    heartRate: t("metrics.heartRate"),
    power: t("metrics.power"),
    grade: t("metrics.grade"),
  };

  const legendEndpoints: Record<RouteMetricMode, { low: string; high: string }> =
    {
      pace: { low: t("legend.slow"), high: t("legend.fast") },
      heartRate: { low: t("legend.low"), high: t("legend.high") },
      power: { low: t("legend.low"), high: t("legend.high") },
      grade: { low: t("legend.downhill"), high: t("legend.steep") },
    };

  const themeLabels: Record<RouteStudioThemeId, string> = {
    animeCel: t("themes.animeCel"),
    mangaInk: t("themes.mangaInk"),
  };

  const sliderVars = {
    "--attr-min": minExaggeration,
    "--attr-max": maxExaggeration,
    "--control-value": clampedExaggeration,
  } as CSSProperties;

  const activeEndpoint =
    activeColorMode !== "route" ? legendEndpoints[activeColorMode] : null;

  // Light/dark adaptive floating glass HUD styling
  const pillBaseClass = theme.isDark
    ? "border-white/12 bg-zinc-900/85 text-zinc-100 hover:bg-zinc-800 shadow-sm"
    : "border-[#1B2A3A]/16 bg-white/92 text-[#1B2A3A] hover:bg-white shadow-sm";
  const popoverPanelClass = theme.isDark
    ? cn(
        styles.hudDarkSurface,
        "border border-white/14 bg-zinc-900/95 text-zinc-100 shadow-lg backdrop-blur-md",
      )
    : cn(
        styles.hudLightSurface,
        "border border-[#1B2A3A]/15 bg-white/96 text-[#1B2A3A] shadow-lg backdrop-blur-md",
      );
  const posterPillClass = theme.isDark
    ? "border-white/15 bg-zinc-100 text-zinc-950 hover:bg-white shadow-sm"
    : "border-[#1B2A3A] bg-[#1B2A3A] text-white hover:bg-[#273B50] shadow-sm";

  const topLeftClimbsControl =
    showClimbsPopover && climbs.length > 0 ? (
      <>
        <button
          ref={climbsTriggerRef}
          type="button"
          popoverTarget={climbsPopoverId}
          aria-expanded={climbsOpen}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-xs border px-2.5 text-[11px] font-semibold backdrop-blur-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
            pillBaseClass,
          )}
        >
          <Mountain aria-hidden="true" className="size-3.5 opacity-80" />
          <span>{t("sidebar.climbsTitle")}</span>
          <span className="font-mono text-[10px] opacity-75">
            {climbs.length}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3 opacity-70 transition-transform",
              climbsOpen && "rotate-180",
            )}
          />
        </button>

        <div
          ref={climbsPopoverRef}
          id={climbsPopoverId}
          popover="auto"
          onToggle={handleClimbsToggle}
          className={cn(styles.floatingPopover, styles.floatingPopoverStart)}
        >
          <div className={cn("w-60 rounded-xs p-2", popoverPanelClass)}>
            <div className="px-2 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] opacity-65">
              {t("sidebar.climbsTitle")}
            </div>
            <ul className="space-y-1">
              {climbs.map((climb) => {
                const isSteepest =
                  climb.id === steepestClimbId && climbs.length > 1;
                const startKm = (climb.startDistanceM / 1000).toFixed(1);
                const endKm = (climb.endDistanceM / 1000).toFixed(1);
                return (
                  <li key={climb.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setScrubIndex(climb.endIndex);
                        climbsPopoverRef.current?.hidePopover?.();
                      }}
                      className={cn(
                        "flex w-full items-baseline justify-between gap-2 rounded-xs px-2 py-1.5 text-left font-mono text-[11px] transition-colors",
                        theme.isDark
                          ? "hover:bg-white/10"
                          : "hover:bg-[#E6EAEE]/70",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="mr-1.5 font-bold">{climb.id}</span>
                        <span className="tabular-nums opacity-85">
                          {startKm}→{endKm} km
                        </span>
                        {isSteepest ? (
                          <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-[#F05A28]">
                            {t("sidebar.steepest")}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        +{climb.gainM} m
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </>
    ) : null;

  const topRightControls = (
    <>
      {/* 1. Style ▾ (2 Signature Japanese Themes + Vertical Exaggeration slider tucked inside) */}
      <button
        ref={styleTriggerRef}
        type="button"
        popoverTarget={stylePopoverId}
        aria-expanded={styleOpen}
        aria-label={`${t("controls.themeLabel")}: ${themeLabels[themeId]}`}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-xs border px-2.5 text-[11px] font-semibold backdrop-blur-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
          pillBaseClass,
        )}
      >
        <span className="flex shrink-0 items-center -space-x-1">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full border border-black/25"
            style={{ backgroundColor: theme.swatchBgHex }}
          />
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full border border-black/25"
            style={{ backgroundColor: theme.swatchAccentHex }}
          />
        </span>
        <span>{themeLabels[themeId]}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-3.5 opacity-70 transition-transform",
            styleOpen && "rotate-180",
          )}
        />
      </button>

      <div
        ref={stylePopoverRef}
        id={stylePopoverId}
        popover="auto"
        onToggle={handleStyleToggle}
        className={styles.floatingPopover}
      >
        <div className={cn("w-56 rounded-xs p-2", popoverPanelClass)}>
          <div className="px-2 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] opacity-65">
            {t("controls.themeLabel")}
          </div>
          <div
            role="group"
            aria-label={t("controls.themeLabel")}
            className="space-y-0.5"
          >
            {ROUTE_STUDIO_THEME_ORDER.map((id) => {
              const active = themeId === id;
              const meta = resolveRouteStudioTheme(id, colorScheme);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setThemeId(id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xs px-2 py-1.5 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
                    active
                      ? theme.isDark
                        ? "bg-white/14 text-white"
                        : "bg-[#1B2A3A]/10 text-[#1B2A3A]"
                      : theme.isDark
                        ? "text-zinc-200 hover:bg-white/8"
                        : "text-[#1B2A3A]/85 hover:bg-[#1B2A3A]/6",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex shrink-0 items-center -space-x-1">
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-full border border-black/25"
                        style={{ backgroundColor: meta.swatchBgHex }}
                      />
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-full border border-black/25"
                        style={{ backgroundColor: meta.swatchAccentHex }}
                      />
                    </span>
                    <span className="truncate">{themeLabels[id]}</span>
                  </span>
                  {active ? (
                    <Check
                      aria-hidden="true"
                      className="size-3.5 shrink-0 opacity-90"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Vertical exaggeration slider tucked cleanly inside Style popover */}
          <div
            className={cn(
              "mt-2 border-t px-2 pt-2.5",
              theme.isDark ? "border-white/12" : "border-[#1B2A3A]/12",
            )}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <label htmlFor={exaggerationId} className="font-medium opacity-85">
                {t("controls.reliefLabel")}
              </label>
              <span className="font-mono font-semibold tabular-nums">
                {clampedExaggeration.toFixed(1)}×
              </span>
            </div>
            <input
              id={exaggerationId}
              type="range"
              min={minExaggeration}
              max={maxExaggeration}
              step={0.1}
              value={clampedExaggeration}
              aria-valuetext={`${clampedExaggeration.toFixed(1)}x`}
              onChange={(event) => setExaggeration(Number(event.target.value))}
              style={sliderVars}
              className={styles.rangeSlider}
            />
          </div>
        </div>
      </div>

      {/* 2. Color ▾ (Route default + available FIT telemetry color modes) */}
      {colorModeOptions.length > 1 ? (
        <>
          <button
            ref={colorTriggerRef}
            type="button"
            popoverTarget={colorPopoverId}
            aria-expanded={colorOpen}
            aria-label={`${t("controls.colorByLabel")}: ${colorModeLabels[activeColorMode]}`}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-xs border px-2.5 text-[11px] font-semibold backdrop-blur-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
              pillBaseClass,
            )}
          >
            <span
              aria-hidden="true"
              className="size-2 rounded-full"
              style={{
                backgroundColor:
                  activeColorMode === "route"
                    ? theme.swatchAccentHex
                    : theme.posterAccentHex,
              }}
            />
            <span>{colorModeLabels[activeColorMode]}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 opacity-70 transition-transform",
                colorOpen && "rotate-180",
              )}
            />
          </button>

          <div
            ref={colorPopoverRef}
            id={colorPopoverId}
            popover="auto"
            onToggle={handleColorToggle}
            className={styles.floatingPopover}
          >
            <div className={cn("w-44 rounded-xs p-2", popoverPanelClass)}>
              <div className="px-2 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] opacity-65">
                {t("controls.colorByLabel")}
              </div>
              <div
                role="group"
                aria-label={t("controls.colorByLabel")}
                className="space-y-0.5"
              >
                {colorModeOptions.map((mode) => {
                  const active = activeColorMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setPreferredColorMode(mode);
                        colorPopoverRef.current?.hidePopover?.();
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xs px-2 py-1.5 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
                        active
                          ? theme.isDark
                            ? "bg-white/14 text-white"
                            : "bg-[#1B2A3A]/10 text-[#1B2A3A]"
                          : theme.isDark
                            ? "text-zinc-200 hover:bg-white/8"
                            : "text-[#1B2A3A]/85 hover:bg-[#1B2A3A]/6",
                      )}
                    >
                      <span>{colorModeLabels[mode]}</span>
                      {active ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 shrink-0 opacity-90"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* 3. Export Poster pill button */}
      {allowPosterExport ? (
        <button
          type="button"
          onClick={handleOpenPoster}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-xs border px-3 text-[11px] font-bold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F05A28]/60",
            posterPillClass,
          )}
        >
          <ImageDown aria-hidden="true" className="size-3.5" />
          <span>{t("controls.exportPoster")}</span>
        </button>
      ) : null}
    </>
  );

  return (
    <div
      className={cn(
        "overflow-hidden rounded-compact border border-[#1B2A3A]/14 bg-white dark:border-border dark:bg-card",
        className,
      )}
    >
      {/* Full-Width Immersive Terrain Stage with Floating HUD Controls */}
      <RouteTerrainCanvas
        trackKey={trackKey}
        projected={projected}
        heightfield={activeHeightfield}
        isLoadingDem={isLoadingDem}
        themeId={themeId}
        colorScheme={colorScheme}
        viewMode={viewMode}
        onToggleViewMode={() =>
          setViewMode((prev) =>
            prev === "oblique3d" ? "topDown2d" : "oblique3d",
          )
        }
        onResetView={() => {
          setExaggeration(projected.defaultExaggeration);
          setResetCounter((c) => c + 1);
        }}
        colorMode={activeColorMode}
        metricScale={metricScale}
        exaggeration={clampedExaggeration}
        scrubIndex={scrubIndex}
        resetCounter={resetCounter}
        lang={lang}
        cameraSnapshotRef={cameraSnapshotRef}
        topLeftExtra={topLeftClimbsControl}
        topRightControls={topRightControls}
        labels={{
          interactiveLabel: t("canvas.interactiveLabel"),
          webglUnavailable: t("canvas.webglUnavailable"),
          terrainLoading: t("canvas.terrainLoading"),
          terrainDemBadge: t("canvas.terrainDemBadge"),
          terrainFallbackBadge: t("canvas.terrainFallbackBadge"),
          legendUniform: t("legend.uniform"),
          legendUnavailable: t("legend.unavailable"),
          legendLow: activeEndpoint?.low ?? "",
          legendHigh: activeEndpoint?.high ?? "",
          markerStartFinish: t("markers.startFinish"),
          markerSummit: t("markers.summit"),
          exaggerationBadge: t.raw("canvas.exaggerationBadge") as string,
          resetView: t("controls.resetView"),
          toggle2d3d: t("controls.viewModeLabel"),
        }}
      />

      {/* Full-Width Compact Elevation & Telemetry Scrubber */}
      <div className="px-4 py-3 sm:px-5">
        <RouteElevationProfile
          projected={projected}
          climbs={climbs}
          themeId={themeId}
          overlayMode={profileOverlay}
          onOverlayChange={setProfileOverlay}
          scrubIndex={scrubIndex}
          onScrubChange={setScrubIndex}
          lang={lang}
          labels={{
            title: t("profile.title"),
            sliderAriaLabel: t("profile.sliderAriaLabel"),
            overlayLabel: t("profile.overlayLabel"),
            overlayNone: t("profile.overlayNone"),
            overlayHeartRate: t("profile.overlayHeartRate"),
            overlayPace: t("profile.overlayPace"),
            readoutGrade: t("profile.readoutGrade"),
          }}
        />
      </div>

      {/* WYSIWYG Full-Bleed Poster Export Modal */}
      {allowPosterExport ? (
        <RoutePosterDialog
          key={`${track.summary.title ?? ""}-${track.points.length}`}
          open={posterOpen}
          onClose={() => setPosterOpen(false)}
          track={track}
          heightfield={activeHeightfield}
          origin={{
            centerLat: projected.centerLat,
            centerLon: projected.centerLon,
          }}
          liveCamera={capturedCamera}
          themeId={themeId}
          onThemeChange={setThemeId}
          colorScheme={colorScheme}
          viewMode={viewMode}
          colorMode={activeColorMode}
          exaggeration={clampedExaggeration}
          lang={lang}
          labels={{
            modalTitle: t("poster.modalTitle"),
            closeLabel: t("poster.closeLabel"),
            themeLabel: t("poster.themeLabel"),
            aspectLabel: t("poster.aspectLabel"),
            aspect16x9: t("poster.aspect16x9"),
            aspect4x5: t("poster.aspect4x5"),
            aspect9x16: t("poster.aspect9x16"),
            privacyTrimLabel: t("poster.privacyTrimLabel"),
            privacyTrimValue: t.raw("poster.privacyTrimValue") as string,
            privacyTrimHint: t("poster.privacyTrimHint"),
            titleLabel: t("poster.titleLabel"),
            titlePlaceholder: t("poster.titlePlaceholder"),
            subtitleLabel: t("poster.subtitleLabel"),
            subtitlePlaceholder: t("poster.subtitlePlaceholder"),
            statsLabel: t("poster.statsLabel"),
            statsLimitHint: t("poster.statsLimitHint"),
            statDistance: t("poster.statDistance"),
            statAscent: t("poster.statAscent"),
            statAvgPace: t("poster.statAvgPace"),
            statAvgHeartRate: t("poster.statAvgHeartRate"),
            statAvgPower: t("poster.statAvgPower"),
            eyebrow: t("poster.eyebrow"),
            elevationScale: t.raw("poster.elevationScale") as string,
            footerText: t("poster.footerText"),
            downloadButton: t.raw("poster.downloadButton") as string,
            downloadingButton: t("poster.downloadingButton"),
            previewAlt: t("poster.previewAlt"),
            themes: themeLabels,
          }}
        />
      ) : null}
    </div>
  );
}
