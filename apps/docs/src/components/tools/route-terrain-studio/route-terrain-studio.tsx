"use client";

import {
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import {
  Box,
  ImageDown,
  Map as MapIcon,
  RotateCcw,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  buildSyntheticHeightfield,
  computeRouteMetricScale,
  detectClimbs,
  fetchTerrariumHeightfield,
  getAvailableMetricModes,
  projectTrackToLocal,
  ROUTE_STUDIO_THEMES,
  type RouteCameraViewMode,
  type RouteMetricMode,
  type RouteProfileOverlayMode,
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
  className?: string;
};

const ALL_THEMES: RouteStudioThemeId[] = [
  "emeraldRidge",
  "alpinePaper",
  "topoSurvey",
];

export function RouteTerrainStudio({
  track,
  lang,
  initialTheme = "emeraldRidge",
  initialViewMode,
  className,
}: RouteTerrainStudioProps) {
  const t = useTranslations("routeTerrainStudio");
  const exaggerationId = useId();

  const projected = useMemo(
    () => projectTrackToLocal(track.points),
    [track.points],
  );

  const availableModes = useMemo(
    () => (projected ? getAvailableMetricModes(projected.points) : []),
    [projected],
  );

  const climbs = useMemo(
    () => (projected ? detectClimbs(projected.points) : []),
    [projected],
  );

  const trackKey = useMemo(() => {
    if (!projected) return "";
    const first = projected.points[0];
    const last = projected.points[projected.points.length - 1];
    return `${projected.points.length}:${first?.lat.toFixed(5)}:${first?.lon.toFixed(5)}:${last?.lat.toFixed(5)}:${last?.lon.toFixed(5)}`;
  }, [projected]);

  const [themeId, setThemeId] = useState<RouteStudioThemeId>(initialTheme);
  const [viewMode, setViewMode] = useState<RouteCameraViewMode>(
    () => initialViewMode ?? ROUTE_STUDIO_THEMES[initialTheme].defaultViewMode,
  );
  const [preferredMetricMode, setPreferredMetricMode] =
    useState<RouteMetricMode>("pace");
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

  // Start immediately with a fast synthetic local terrain mesh, then upgrade seamlessly to real AWS Terrarium DEM
  const fallbackField = useMemo(
    () => (projected ? buildSyntheticHeightfield(projected, 72) : null),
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
      resolution: 104,
      maxTiles: 9,
      timeoutMs: 6_500,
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

  const activeMetricMode: RouteMetricMode = availableModes.includes(
    preferredMetricMode,
  )
    ? preferredMetricMode
    : (availableModes[0] ?? "pace");

  const metricScale = useMemo(
    () =>
      projected
        ? computeRouteMetricScale(projected.points, activeMetricMode)
        : null,
    [activeMetricMode, projected],
  );

  const activeHeightfield = demField ?? fallbackField;

  const handleThemeSelect = (nextTheme: RouteStudioThemeId) => {
    setThemeId(nextTheme);
    if (nextTheme === "topoSurvey") {
      setViewMode("topDown2d");
    } else if (themeId === "topoSurvey") {
      setViewMode("oblique3d");
    }
  };

  if (!projected || !activeHeightfield || !metricScale) {
    return (
      <div className="grid min-h-80 place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50/60 p-8 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {t("unavailable")}
      </div>
    );
  }

  const maxExaggeration = projected.isFlat ? 3 : 5;
  const minExaggeration = 1;
  const clampedExaggeration = Math.min(
    maxExaggeration,
    Math.max(minExaggeration, exaggeration),
  );

  const metricLabels: Record<RouteMetricMode, string> = {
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
    emeraldRidge: t("themes.emeraldRidge"),
    alpinePaper: t("themes.alpinePaper"),
    topoSurvey: t("themes.topoSurvey"),
  };

  const sliderVars = {
    "--attr-min": minExaggeration,
    "--attr-max": maxExaggeration,
    "--control-value": clampedExaggeration,
  } as CSSProperties;

  return (
    <div className={cn("space-y-3", className)}>
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-compact border border-neutral-200 bg-neutral-50/75 px-3 py-2.5 dark:border-border dark:bg-white/[0.025]">
        {/* Left group: Theme selector + View Mode toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("controls.themeLabel")}
            className="inline-flex items-center rounded-compact border border-neutral-200 bg-white p-0.5 dark:border-border dark:bg-neutral-900"
          >
            {ALL_THEMES.map((id) => {
              const active = themeId === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleThemeSelect(id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xs px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                    active
                      ? "bg-neutral-900 text-white dark:bg-emerald-500 dark:text-neutral-950"
                      : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full border border-black/15"
                    style={{
                      backgroundColor: ROUTE_STUDIO_THEMES[id].posterBgHex,
                    }}
                  />
                  {themeLabels[id]}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label={t("controls.viewModeLabel")}
            className="inline-flex items-center rounded-compact border border-neutral-200 bg-white p-0.5 dark:border-border dark:bg-neutral-900"
          >
            <button
              type="button"
              aria-pressed={viewMode === "oblique3d"}
              onClick={() => setViewMode("oblique3d")}
              className={cn(
                "inline-flex items-center gap-1 rounded-xs px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                viewMode === "oblique3d"
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                  : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white",
              )}
            >
              <Box aria-hidden="true" className="size-3.5" />
              {t("controls.view3d")}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "topDown2d"}
              onClick={() => setViewMode("topDown2d")}
              className={cn(
                "inline-flex items-center gap-1 rounded-xs px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                viewMode === "topDown2d"
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                  : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white",
              )}
            >
              <MapIcon aria-hidden="true" className="size-3.5" />
              {t("controls.view2d")}
            </button>
          </div>
        </div>

        {/* Right group: Metric selector + Exaggeration + Reset + Export Poster */}
        <div className="flex flex-wrap items-center gap-2">
          {availableModes.length > 0 ? (
            <div
              role="group"
              aria-label={t("controls.colorByLabel")}
              className="inline-flex items-center rounded-compact border border-neutral-200 bg-white p-0.5 dark:border-border dark:bg-neutral-900"
            >
              {availableModes.map((mode) => {
                const active = activeMetricMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreferredMetricMode(mode)}
                    className={cn(
                      "rounded-xs px-2 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                      active
                        ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-neutral-950"
                        : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white",
                    )}
                  >
                    {metricLabels[mode]}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Vertical exaggeration native range slider */}
          <div className="flex items-center gap-2 rounded-compact border border-neutral-200 bg-white px-2.5 py-1 dark:border-border dark:bg-neutral-900">
            <label
              htmlFor={exaggerationId}
              className="whitespace-nowrap text-[11px] font-semibold text-neutral-600 dark:text-neutral-300"
            >
              {t("controls.reliefLabel")}
            </label>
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
              className={cn(styles.rangeSlider, "!w-20")}
            />
            <span className="w-8 text-right font-mono text-[11px] font-semibold tabular-nums text-neutral-900 dark:text-white">
              {clampedExaggeration.toFixed(1)}×
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setExaggeration(projected.defaultExaggeration);
              setResetCounter((c) => c + 1);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-compact border border-neutral-200 bg-white px-2.5 text-xs font-semibold text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-border dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-white/10"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            {t("controls.resetView")}
          </button>

          <button
            type="button"
            onClick={() => setPosterOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-compact bg-emerald-600 px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
          >
            <ImageDown aria-hidden="true" className="size-3.5" />
            {t("controls.exportPoster")}
          </button>
        </div>
      </div>

      {/* 3D Terrain WebGL Stage */}
      <RouteTerrainCanvas
        projected={projected}
        heightfield={activeHeightfield}
        isLoadingDem={isLoadingDem}
        themeId={themeId}
        viewMode={viewMode}
        metricMode={activeMetricMode}
        metricScale={metricScale}
        climbs={climbs}
        exaggeration={clampedExaggeration}
        scrubIndex={scrubIndex}
        resetCounter={resetCounter}
        lang={lang}
        labels={{
          interactiveLabel: t("canvas.interactiveLabel"),
          webglUnavailable: t("canvas.webglUnavailable"),
          terrainLoading: t("canvas.terrainLoading"),
          terrainDemBadge: t("canvas.terrainDemBadge"),
          terrainFallbackBadge: t("canvas.terrainFallbackBadge"),
          legendUniform: t("legend.uniform"),
          legendUnavailable: t("legend.unavailable"),
          legendLow: legendEndpoints[activeMetricMode].low,
          legendHigh: legendEndpoints[activeMetricMode].high,
          markerStart: t("markers.start"),
          markerSummit: t("markers.summit"),
          markerCursor: t("markers.cursor"),
          exaggerationBadge: t.raw("canvas.exaggerationBadge") as string,
        }}
      />

      {/* Interactive Elevation & Telemetry Scrubbing Profile */}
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
          scrubHint: t("profile.scrubHint"),
          sliderAriaLabel: t("profile.sliderAriaLabel"),
          overlayLabel: t("profile.overlayLabel"),
          overlayNone: t("profile.overlayNone"),
          overlayHeartRate: t("profile.overlayHeartRate"),
          overlayPace: t("profile.overlayPace"),
          climbBadge: t.raw("profile.climbBadge") as string,
          climbTooltip: t.raw("profile.climbTooltip") as string,
          readoutDistance: t("profile.readoutDistance"),
          readoutElevation: t("profile.readoutElevation"),
          readoutGrade: t("profile.readoutGrade"),
          readoutPace: t("profile.readoutPace"),
          readoutHeartRate: t("profile.readoutHeartRate"),
          readoutPower: t("profile.readoutPower"),
        }}
      />

      {/* Phase 2: Export Share Poster Modal */}
      <RoutePosterDialog
        key={`${track.summary.title ?? ""}-${track.points.length}`}
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        track={track}
        heightfield={activeHeightfield}
        themeId={themeId}
        onThemeChange={handleThemeSelect}
        viewMode={viewMode}
        metricMode={activeMetricMode}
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
          footerText: t("poster.footerText"),
          downloadButton: t.raw("poster.downloadButton") as string,
          downloadingButton: t("poster.downloadingButton"),
          previewAlt: t("poster.previewAlt"),
          themes: themeLabels,
        }}
      />
    </div>
  );
}
