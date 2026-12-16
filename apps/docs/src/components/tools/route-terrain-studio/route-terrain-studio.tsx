"use client";

import {
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { ImageDown } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  buildSyntheticHeightfield,
  computeRouteMetricScale,
  detectClimbs,
  fetchTerrariumHeightfield,
  formatDistanceM,
  formatElevationM,
  formatHeartRateBpm,
  formatPaceSecPerKm,
  formatPowerW,
  getAvailableMetricModes,
  projectTrackToLocal,
  ROUTE_STUDIO_THEME_ORDER,
  ROUTE_STUDIO_THEMES,
  type RouteCameraViewMode,
  type RouteColorMode,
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

function formatMovingTime(seconds: number | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export function RouteTerrainStudio({
  track,
  lang,
  initialTheme = "trailSign",
  initialViewMode,
  className,
}: RouteTerrainStudioProps) {
  const t = useTranslations("routeTerrainStudio");
  const exaggerationId = useId();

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
  const [viewMode, setViewMode] = useState<RouteCameraViewMode>(
    () => initialViewMode ?? ROUTE_STUDIO_THEMES[initialTheme].defaultViewMode,
  );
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
      resolution: 112,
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

  const handleThemeSelect = (nextTheme: RouteStudioThemeId) => {
    setThemeId(nextTheme);
    if (nextTheme === "surveyQuad") {
      setViewMode("topDown2d");
    } else if (themeId === "surveyQuad") {
      setViewMode("oblique3d");
    }
  };

  if (!projected || !activeHeightfield) {
    return (
      <div className="grid min-h-80 place-items-center rounded-compact border border-dashed border-neutral-300 bg-neutral-50/60 p-8 text-center text-sm text-neutral-500 dark:border-border dark:bg-white/[0.02] dark:text-neutral-400">
        {t("unavailable")}
      </div>
    );
  }

  const maxExaggeration = projected.isFlat ? 2.5 : 4.5;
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
    trailSign: t("themes.trailSign"),
    nightRidge: t("themes.nightRidge"),
    surveyQuad: t("themes.surveyQuad"),
    mangaInk: t("themes.mangaInk"),
    animeCel: t("themes.animeCel"),
  };

  const sliderVars = {
    "--attr-min": minExaggeration,
    "--attr-max": maxExaggeration,
    "--control-value": clampedExaggeration,
  } as CSSProperties;

  const formattedDate = (() => {
    if (!track.summary.dateIso) return null;
    const d = new Date(track.summary.dateIso);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat(lang, {
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  })();

  const movingTime = formatMovingTime(track.summary.durationSec);
  const activeEndpoint =
    activeColorMode !== "route" ? legendEndpoints[activeColorMode] : null;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-compact border border-[#1B2A3A]/12 bg-[#FAFBFD] dark:border-border dark:bg-card",
        className,
      )}
    >
      {/* Crisp 2-Column Editorial Studio Layout matching Vert view.png */}
      <div className="grid lg:grid-cols-[17.75rem_minmax(0,1fr)]">
        {/* Left Editorial Sidebar */}
        <aside className="flex flex-col justify-between gap-5 border-b border-[#1B2A3A]/10 bg-white p-5 dark:border-border dark:bg-card lg:border-b-0 lg:border-r">
          <div className="space-y-5">
            {/* Eyebrow + Route Display Title */}
            <div>
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5B6875] dark:text-neutral-400">
                {[formattedDate, track.summary.sport].filter(Boolean).join(" · ")}
              </div>
              <h4 className="mt-1.5 text-2xl font-black leading-[1.06] tracking-tight text-[#1B2A3A] dark:text-white">
                {track.summary.title || t("poster.titlePlaceholder")}
              </h4>
            </div>

            {/* Clean 2x2 Tabular Stats Grid (Vert highlighted in vermilion) */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              <div>
                <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64717F] dark:text-neutral-400">
                  {t("poster.statDistance")}
                </dt>
                <dd className="mt-0.5 text-lg font-black tabular-nums tracking-tight text-[#1B2A3A] dark:text-white">
                  {formatDistanceM(track.summary.totalDistanceM, lang)}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64717F] dark:text-neutral-400">
                  {t("poster.statAscent")}
                </dt>
                <dd className="mt-0.5 text-lg font-black tabular-nums tracking-tight text-[#D9480F] dark:text-orange-400">
                  {typeof track.summary.totalAscentM === "number"
                    ? `+${formatElevationM(track.summary.totalAscentM, lang)}`
                    : "--"}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64717F] dark:text-neutral-400">
                  {movingTime ? t("sidebar.movingTime") : t("poster.statAvgPace")}
                </dt>
                <dd className="mt-0.5 text-lg font-black tabular-nums tracking-tight text-[#1B2A3A] dark:text-white">
                  {movingTime ?? formatPaceSecPerKm(track.summary.avgPaceSecPerKm)}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64717F] dark:text-neutral-400">
                  {t("sidebar.highPoint")}
                </dt>
                <dd className="mt-0.5 text-lg font-black tabular-nums tracking-tight text-[#1B2A3A] dark:text-white">
                  {projected.elevationAvailable
                    ? formatElevationM(projected.maxElevationM, lang)
                    : "--"}
                </dd>
              </div>
            </dl>

            {/* Compact FIT Telemetry Strip (Avg Pace / HR / Power when present) */}
            {(track.summary.avgPaceSecPerKm ||
              track.summary.avgHeartRateBpm ||
              track.summary.avgPowerW) ? (
              <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-[#1B2A3A]/10 pt-3 font-mono text-[11px] tabular-nums text-[#5B6875] dark:border-border dark:text-neutral-400">
                {track.summary.avgPaceSecPerKm ? (
                  <span>{formatPaceSecPerKm(track.summary.avgPaceSecPerKm)}</span>
                ) : null}
                {track.summary.avgHeartRateBpm ? (
                  <span>{formatHeartRateBpm(track.summary.avgHeartRateBpm, lang)}</span>
                ) : null}
                {track.summary.avgPowerW ? (
                  <span>{formatPowerW(track.summary.avgPowerW, lang)}</span>
                ) : null}
              </div>
            ) : null}

            {/* Climbs Editorial List (matching Vert view.png with STEEPEST highlight) */}
            {climbs.length > 0 ? (
              <div className="border-t border-[#1B2A3A]/10 pt-3.5 dark:border-border">
                <div className="border-b border-[#1B2A3A] pb-1 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#1B2A3A] dark:border-neutral-400 dark:text-neutral-200">
                  {t("sidebar.climbsTitle")}
                </div>
                <ul className="mt-1.5 space-y-1">
                  {climbs.map((climb) => {
                    const isSteepest = climb.id === steepestClimbId && climbs.length > 1;
                    const startKm = (climb.startDistanceM / 1000).toFixed(1);
                    const endKm = (climb.endDistanceM / 1000).toFixed(1);
                    return (
                      <li key={climb.id}>
                        <button
                          type="button"
                          onClick={() => setScrubIndex(climb.endIndex)}
                          className={cn(
                            "flex w-full items-baseline justify-between gap-2 rounded-xs px-2 py-1.5 text-left font-mono text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/50",
                            isSteepest
                              ? "bg-[#E6EAEE]/75 text-[#1B2A3A] dark:bg-white/[0.08] dark:text-white"
                              : "text-[#1B2A3A] hover:bg-[#E6EAEE]/45 dark:text-neutral-200 dark:hover:bg-white/[0.04]",
                          )}
                        >
                          <span className="min-w-0">
                            <span className="mr-2 font-bold">{climb.id}</span>
                            <span className="tabular-nums opacity-85">
                              {startKm}→{endKm} km
                            </span>
                            {isSteepest ? (
                              <span className="mt-0.5 block pl-4 text-[9px] font-bold uppercase tracking-[0.1em] text-[#5B6875] dark:text-neutral-400">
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
            ) : null}

            {/* 5-Theme Visual Style Picker */}
            <div className="border-t border-[#1B2A3A]/10 pt-3.5 dark:border-border">
              <span className="block font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#64717F] dark:text-neutral-400">
                {t("controls.themeLabel")}
              </span>
              <div
                role="group"
                aria-label={t("controls.themeLabel")}
                className="mt-2 grid grid-cols-2 gap-1.5"
              >
                {ROUTE_STUDIO_THEME_ORDER.map((id) => {
                  const active = themeId === id;
                  const meta = ROUTE_STUDIO_THEMES[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleThemeSelect(id)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-xs border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/50",
                        active
                          ? "border-[#1B2A3A] bg-[#1B2A3A] text-white dark:border-white dark:bg-white dark:text-neutral-950"
                          : "border-[#1B2A3A]/15 bg-white text-[#1B2A3A] hover:bg-[#E6EAEE]/55 dark:border-border dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-white/[0.06]",
                      )}
                    >
                      <span className="flex shrink-0 items-center -space-x-1">
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full border border-black/25"
                          style={{ backgroundColor: meta.swatchBgHex }}
                        />
                        <span
                          aria-hidden="true"
                          className="size-2.5 rounded-full border border-black/25"
                          style={{ backgroundColor: meta.swatchAccentHex }}
                        />
                      </span>
                      <span className="truncate">{themeLabels[id]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Route Color Mode (Cartographic Route default + FIT telemetry modes) */}
            <div>
              <span className="block font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#64717F] dark:text-neutral-400">
                {t("controls.colorByLabel")}
              </span>
              <div
                role="group"
                aria-label={t("controls.colorByLabel")}
                className="mt-1.5 flex flex-wrap gap-1"
              >
                {colorModeOptions.map((mode) => {
                  const active = activeColorMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPreferredColorMode(mode)}
                      className={cn(
                        "rounded-xs border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/50",
                        active
                          ? "border-[#D9480F] bg-[#D9480F] text-white"
                          : "border-[#1B2A3A]/15 bg-white text-[#1B2A3A] hover:bg-[#E6EAEE]/55 dark:border-border dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-white/[0.06]",
                      )}
                    >
                      {colorModeLabels[mode]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vertical Exaggeration Slider (hidden in 2D Survey Quad) */}
            {themeId !== "surveyQuad" ? (
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor={exaggerationId}
                    className="font-medium text-[#1B2A3A] dark:text-neutral-200"
                  >
                    {t("controls.reliefLabel")}
                  </label>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1B2A3A] dark:text-white">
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
            ) : null}
          </div>

          {/* Bottom Poster CTA + Privacy Note */}
          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPosterOpen(true)}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xs bg-[#1B2A3A] px-4 text-xs font-bold tracking-wide text-white transition-colors hover:bg-[#273B50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A] focus-visible:ring-offset-1 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              <ImageDown aria-hidden="true" className="size-4" />
              {t("controls.exportPoster")}
            </button>
            <p className="text-[11px] leading-relaxed text-[#64717F] dark:text-neutral-400">
              {t("sidebar.privacyHint")}
            </p>
          </div>
        </aside>

        {/* Right Main Column: Spacious Terrain Stage + Clean Elevation Strip */}
        <div className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
          <RouteTerrainCanvas
            projected={projected}
            heightfield={activeHeightfield}
            isLoadingDem={isLoadingDem}
            themeId={themeId}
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
              contourIntervalShort: t.raw("canvas.contourIntervalShort") as string,
            }}
          />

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
      </div>

      {/* Museum-Print Poster Export Modal */}
      <RoutePosterDialog
        key={`${track.summary.title ?? ""}-${track.points.length}`}
        open={posterOpen}
        onClose={() => setPosterOpen(false)}
        track={track}
        heightfield={activeHeightfield}
        themeId={themeId}
        onThemeChange={handleThemeSelect}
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
          quadrangleEyebrow: t("poster.quadrangleEyebrow"),
          elevationScale: t.raw("poster.elevationScale") as string,
          contourInterval: t.raw("poster.contourInterval") as string,
          legendRoute: t("poster.legendRoute"),
          legendIndexContour: t("poster.legendIndexContour"),
          legendIntermediateContour: t("poster.legendIntermediateContour"),
          legendStartFinish: t("poster.legendStartFinish"),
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
