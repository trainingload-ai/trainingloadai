"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
  SelectGroup,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ChevronDown, ImageDown } from "lucide-react";
import { ClimbIcon } from "@/components/icons/client-icons";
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
  type RouteStudioColorScheme,
  type RouteStudioThemeId,
  type RouteTerrainTrack,
  type TerrainHeightfield,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";
import { RouteElevationProfile } from "./route-elevation-profile";
import {
  RoutePosterDialog,
  type RoutePosterAnalyticsCallbacks,
} from "./route-poster-dialog";
import { RouteTerrainCanvas } from "./route-terrain-canvas";
import styles from "./route-terrain-studio.module.css";

export type RouteTerrainStudioAnalytics = {
  onRouteRendered?: (info: {
    renderer: "threejs" | "fallback";
    status: "ready" | "webgl_unavailable";
    terrainSource: TerrainHeightfield["source"];
    pointCount: number;
    hasElevation: boolean;
  }) => void;
  onElevationProfileRendered?: (info: {
    pointCount: number;
    hasElevationVariation: boolean;
  }) => void;
  onLockedHintShown?: () => void;
  onLockToggled?: (locked: boolean) => void;
  onViewReset?: (viewMode: RouteCameraViewMode) => void;
  onViewModeToggled?: (nextViewMode: RouteCameraViewMode) => void;
  onCameraGesture?: (viewMode: RouteCameraViewMode) => void;
  onThemeChanged?: (themeId: RouteStudioThemeId) => void;
  onColorModeChanged?: (colorMode: RouteColorMode) => void;
  onReliefCommitted?: (value: number) => void;
  onSettingsSheetOpened?: () => void;
  onProfileScrub?: (modality: "mouse" | "touch" | "keyboard") => void;
  onPosterOpened?: () => void;
  onPosterClosed?: () => void;
  onPosterThemeChanged?: RoutePosterAnalyticsCallbacks["onThemeChanged"];
  onPosterAspectChanged?: RoutePosterAnalyticsCallbacks["onAspectChanged"];
  onPosterPrivacyTrimCommitted?: RoutePosterAnalyticsCallbacks["onPrivacyTrimCommitted"];
  onPosterExportStart?: RoutePosterAnalyticsCallbacks["onExportStart"];
  onPosterExportSuccess?: RoutePosterAnalyticsCallbacks["onExportSuccess"];
  onPosterExportFailure?: RoutePosterAnalyticsCallbacks["onExportFailure"];
};

export type RouteTerrainStudioProps = {
  track: RouteTerrainTrack;
  lang: string;
  initialTheme?: RouteStudioThemeId;
  initialViewMode?: RouteCameraViewMode;
  /** Show the Export Poster trigger pill (default true). */
  allowPosterExport?: boolean;
  /** Show an optional floating Climbs popover next to the legend (default false for minimal viewer HUD). */
  showClimbsPopover?: boolean;
  analytics?: RouteTerrainStudioAnalytics;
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

export function RouteTerrainStudio({
  track,
  lang,
  initialTheme = "animeCel",
  initialViewMode = "oblique3d",
  allowPosterExport = true,
  showClimbsPopover = false,
  analytics,
  className,
}: RouteTerrainStudioProps) {
  const t = useTranslations("routeTerrainStudio");
  const colorScheme = useSiteColorScheme();
  const cameraSnapshotRef = useRef<(() => LiveCameraSnapshot | null) | null>(
    null,
  );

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
  const [viewMode, setViewMode] =
    useState<RouteCameraViewMode>(initialViewMode);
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

  const [resetCounter, setResetCounter] = useState(0);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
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
    analytics?.onPosterOpened?.();
  }, [analytics]);

  if (!projected || !activeHeightfield) {
    return (
      <div className="grid min-h-80 place-items-center rounded-card bg-surface p-8 text-center text-body text-muted-foreground">
        {t("unavailable")}
      </div>
    );
  }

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

  const legendEndpoints: Record<
    RouteMetricMode,
    { low: string; high: string }
  > = {
    pace: { low: t("legend.slow"), high: t("legend.fast") },
    heartRate: { low: t("legend.low"), high: t("legend.high") },
    power: { low: t("legend.low"), high: t("legend.high") },
    grade: { low: t("legend.downhill"), high: t("legend.steep") },
  };

  const themeLabels: Record<RouteStudioThemeId, string> = {
    animeCel: t("themes.animeCel"),
    mangaInk: t("themes.mangaInk"),
  };

  const activeEndpoint =
    activeColorMode !== "route" ? legendEndpoints[activeColorMode] : null;

  const topLeftClimbsControl = showClimbsPopover && climbs.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="secondary"
          className="pointer-coarse:min-h-11"
        >
          <ClimbIcon aria-hidden="true" /> {t("sidebar.climbsTitle")}{" "}
          {climbs.length}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent collisionPadding={8}>
        <DropdownMenuGroup>
          {climbs.map((climb) => (
            <DropdownMenuItem
              key={climb.id}
              onSelect={() => setScrubIndex(climb.endIndex)}
            >
              {climb.id} · {(climb.startDistanceM / 1000).toFixed(1)} →{" "}
              {(climb.endDistanceM / 1000).toFixed(1)} km
              {climb.id === steepestClimbId &&
                climbs.length > 1 &&
                t("sidebar.steepest")}
              <span className="ml-auto tabular-nums">+{climb.gainM} m</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const triggerClass = cn(
    styles.control,
    "gap-1 bg-popover/92 px-2 py-1 text-popover-foreground shadow-popover backdrop-blur-md focus-visible:ring-foreground/35 pointer-coarse:min-h-11",
  );
  const styleControls = (
    <>
      <Select
        value={themeId}
        onValueChange={(id) => {
          const nextTheme = id as RouteStudioThemeId;
          if (nextTheme !== themeId) {
            setThemeId(nextTheme);
            analytics?.onThemeChanged?.(nextTheme);
          }
        }}
      >
        <span className="text-xs text-muted-foreground sm:hidden">
          {t("controls.themeLabel")}
        </span>
        <SelectTrigger
          size="sm"
          className={triggerClass}
          aria-label={t("controls.themeLabel")}
        >
          <SelectValue>{themeLabels[themeId]}</SelectValue>
        </SelectTrigger>
        <SelectContent collisionPadding={8}>
          <SelectGroup>
            {ROUTE_STUDIO_THEME_ORDER.map((id) => {
              const meta = resolveRouteStudioTheme(id, colorScheme);
              return (
                <SelectItem
                  key={id}
                  value={id}
                  className="pointer-coarse:min-h-11"
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="flex -space-x-1" aria-hidden="true">
                      <span
                        className="size-3 rounded-full"
                        style={{ backgroundColor: meta.swatchBgHex }}
                      />
                      <span
                        className="size-3 rounded-full"
                        style={{ backgroundColor: meta.swatchAccentHex }}
                      />
                    </span>
                    {themeLabels[id]}
                  </span>
                </SelectItem>
              );
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
      {colorModeOptions.length > 1 && (
        <Select
          value={activeColorMode}
          onValueChange={(mode) => {
            const nextMode = mode as RouteColorMode;
            if (nextMode !== activeColorMode) {
              setPreferredColorMode(nextMode);
              analytics?.onColorModeChanged?.(nextMode);
            }
          }}
        >
          <span className="text-xs text-muted-foreground sm:hidden">
            {t("controls.colorByLabel")}
          </span>
          <SelectTrigger
            size="sm"
            className={triggerClass}
            aria-label={t("controls.colorByLabel")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent collisionPadding={8}>
            <SelectGroup>
              {colorModeOptions.map((mode) => (
                <SelectItem
                  className="pointer-coarse:min-h-11"
                  key={mode}
                  value={mode}
                >
                  {colorModeLabels[mode]}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
    </>
  );
  const posterButton = allowPosterExport && (
    <Button
      size="sm"
      onClick={handleOpenPoster}
      aria-label={t("controls.exportPoster")}
      className={cn(
        styles.control,
        "min-h-8 px-2 shadow-popover focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 max-sm:size-11 pointer-coarse:min-h-11",
      )}
    >
      <ImageDown aria-hidden="true" />
      <span className="max-sm:sr-only">{t("controls.exportPoster")}</span>
    </Button>
  );

  return (
    <div
      ref={setStage}
      className={cn("overflow-hidden rounded-card bg-surface", className)}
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
        onToggleViewMode={() => {
          const nextViewMode: RouteCameraViewMode =
            viewMode === "oblique3d" ? "topDown2d" : "oblique3d";
          setViewMode(nextViewMode);
          analytics?.onViewModeToggled?.(nextViewMode);
        }}
        onResetView={() => {
          setExaggeration(projected.defaultExaggeration);
          setResetCounter((c) => c + 1);
          analytics?.onViewReset?.(viewMode);
        }}
        onRendered={analytics?.onRouteRendered}
        onLockedHintShown={analytics?.onLockedHintShown}
        onLockToggled={analytics?.onLockToggled}
        onCameraGesture={analytics?.onCameraGesture}
        onSettingsSheetOpened={analytics?.onSettingsSheetOpened}
        colorMode={activeColorMode}
        metricScale={metricScale}
        exaggeration={clampedExaggeration}
        scrubIndex={scrubIndex}
        resetCounter={resetCounter}
        lang={lang}
        cameraSnapshotRef={cameraSnapshotRef}
        reliefControl={
          <Slider
            min={minExaggeration}
            max={maxExaggeration}
            step={0.1}
            value={[clampedExaggeration]}
            aria-label={t("controls.reliefLabel")}
            aria-valuetext={clampedExaggeration.toFixed(1) + "×"}
            onValueChange={([value]) => setExaggeration(value)}
            onValueCommit={([value]) => analytics?.onReliefCommitted?.(value)}
            className="pointer-events-auto h-6 w-14 max-sm:h-11 max-sm:w-36 pointer-coarse:h-11"
          />
        }
        topLeftExtra={topLeftClimbsControl}
        styleControls={styleControls}
        posterButton={posterButton}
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
          settings: t("controls.settings"),
          closeSettings: t("controls.closeSettings"),
          lockView: t("controls.lockView"),
          unlockView: t("controls.unlockView"),
          viewLocked: t("controls.viewLocked"),
          resetView: t("controls.resetView"),
          toggle2d3d: t("controls.viewModeLabel"),
        }}
      />

      {projected.elevationAvailable && (
        <RouteElevationProfile
          projected={projected}
          scrubIndex={scrubIndex}
          boundary={stage}
          aboveScale={activeColorMode !== "route" && metricScale !== null}
          onScrubChange={setScrubIndex}
          onRendered={analytics?.onElevationProfileRendered}
          onScrubIntent={analytics?.onProfileScrub}
          lang={lang}
          labels={{
            sliderAriaLabel: t("profile.sliderAriaLabel"),
            readoutGrade: t("profile.readoutGrade"),
          }}
        />
      )}

      {/* WYSIWYG Full-Bleed Poster Export Modal */}
      {allowPosterExport ? (
        <RoutePosterDialog
          key={`${track.summary.title ?? ""}-${track.points.length}`}
          open={posterOpen}
          onClose={() => {
            setPosterOpen(false);
            analytics?.onPosterClosed?.();
          }}
          analytics={{
            onThemeChanged: analytics?.onPosterThemeChanged,
            onAspectChanged: analytics?.onPosterAspectChanged,
            onPrivacyTrimCommitted: analytics?.onPosterPrivacyTrimCommitted,
            onExportStart: analytics?.onPosterExportStart,
            onExportSuccess: analytics?.onPosterExportSuccess,
            onExportFailure: analytics?.onPosterExportFailure,
          }}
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
            configureButton: t("poster.configureButton"),
            exportButton: t("poster.exportButton"),
            configSheetTitle: t("poster.configSheetTitle"),
            doneButton: t("poster.doneButton"),
            previewAlt: t("poster.previewAlt"),
            themes: themeLabels,
          }}
        />
      ) : null}
    </div>
  );
}
