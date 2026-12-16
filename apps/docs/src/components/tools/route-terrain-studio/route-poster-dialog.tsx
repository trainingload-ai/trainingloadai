"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Download, Loader2, Shield, X } from "lucide-react";
import {
  downloadPosterCanvasPng,
  formatDistanceM,
  formatElevationM,
  formatHeartRateBpm,
  formatPaceSecPerKm,
  formatPowerW,
  MAX_PRIVACY_TRIM_M,
  POSTER_DIMENSIONS,
  renderRoutePosterCanvas,
  resolveRouteStudioTheme,
  ROUTE_STUDIO_THEME_ORDER,
  type LiveCameraSnapshot,
  type PosterAspectRatio,
  type PosterLegendLabels,
  type PosterStatDisplay,
  type PosterStatKey,
  type RouteCameraViewMode,
  type RouteColorMode,
  type RouteStudioColorScheme,
  type RouteStudioThemeId,
  type RouteTerrainTrack,
  type TerrainHeightfield,
} from "@/lib/route-terrain";
import { cn } from "@/lib/cn";
import styles from "./route-terrain-studio.module.css";

export type RoutePosterDialogLabels = {
  modalTitle: string;
  closeLabel: string;
  themeLabel: string;
  aspectLabel: string;
  aspect16x9: string;
  aspect4x5: string;
  aspect9x16: string;
  privacyTrimLabel: string;
  privacyTrimValue: string;
  privacyTrimHint: string;
  titleLabel: string;
  titlePlaceholder: string;
  subtitleLabel: string;
  subtitlePlaceholder: string;
  statsLabel: string;
  statsLimitHint: string;
  statDistance: string;
  statAscent: string;
  statAvgPace: string;
  statAvgHeartRate: string;
  statAvgPower: string;
  eyebrow: string;
  elevationScale: string;
  footerText: string;
  downloadButton: string;
  downloadingButton: string;
  previewAlt: string;
  themes: Record<RouteStudioThemeId, string>;
};

type RoutePosterDialogProps = {
  open: boolean;
  onClose: () => void;
  track: RouteTerrainTrack;
  heightfield: TerrainHeightfield;
  origin: { centerLat: number; centerLon: number };
  liveCamera: LiveCameraSnapshot | null;
  themeId: RouteStudioThemeId;
  onThemeChange: (themeId: RouteStudioThemeId) => void;
  colorScheme: RouteStudioColorScheme;
  viewMode: RouteCameraViewMode;
  colorMode: RouteColorMode;
  exaggeration: number;
  lang: string;
  labels: RoutePosterDialogLabels;
};

const ASPECT_OPTIONS: PosterAspectRatio[] = ["16:9", "4:5", "9:16"];

function defaultSubtitleFromTrack(track: RouteTerrainTrack, lang: string): string {
  const parts: string[] = [];
  if (track.summary.sport) {
    parts.push(track.summary.sport);
  }
  if (track.summary.dateIso) {
    const parsed = new Date(track.summary.dateIso);
    if (!Number.isNaN(parsed.getTime())) {
      parts.push(
        new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(parsed),
      );
    }
  }
  return parts.join(" · ");
}

export function RoutePosterDialog({
  open,
  onClose,
  track,
  heightfield,
  origin,
  liveCamera,
  themeId,
  onThemeChange,
  colorScheme,
  viewMode,
  colorMode,
  exaggeration,
  lang,
  labels,
}: RoutePosterDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const trimInputId = useId();
  const titleInputId = useId();
  const subtitleInputId = useId();

  const [aspectRatio, setAspectRatio] = useState<PosterAspectRatio>("4:5");
  const [privacyTrimMeters, setPrivacyTrimMeters] = useState(200);
  const [title, setTitle] = useState(() => track.summary.title ?? "");
  const [subtitle, setSubtitle] = useState(() =>
    defaultSubtitleFromTrack(track, lang),
  );
  const [isExporting, setIsExporting] = useState(false);

  const availableStats = useMemo<PosterStatDisplay[]>(() => {
    const items: PosterStatDisplay[] = [];
    if (track.summary.totalDistanceM > 0) {
      items.push({
        key: "distance",
        label: labels.statDistance,
        value: formatDistanceM(track.summary.totalDistanceM, lang),
      });
    }
    if (
      typeof track.summary.totalAscentM === "number" &&
      Number.isFinite(track.summary.totalAscentM) &&
      track.summary.totalAscentM >= 1
    ) {
      items.push({
        key: "ascent",
        label: labels.statAscent,
        value: `+${formatElevationM(track.summary.totalAscentM, lang)}`,
      });
    }
    if (
      typeof track.summary.avgPaceSecPerKm === "number" &&
      Number.isFinite(track.summary.avgPaceSecPerKm) &&
      track.summary.avgPaceSecPerKm > 0
    ) {
      items.push({
        key: "avgPace",
        label: labels.statAvgPace,
        value: formatPaceSecPerKm(track.summary.avgPaceSecPerKm),
      });
    }
    if (
      typeof track.summary.avgHeartRateBpm === "number" &&
      Number.isFinite(track.summary.avgHeartRateBpm) &&
      track.summary.avgHeartRateBpm > 0
    ) {
      items.push({
        key: "avgHeartRate",
        label: labels.statAvgHeartRate,
        value: formatHeartRateBpm(track.summary.avgHeartRateBpm, lang),
      });
    }
    if (
      typeof track.summary.avgPowerW === "number" &&
      Number.isFinite(track.summary.avgPowerW) &&
      track.summary.avgPowerW > 0
    ) {
      items.push({
        key: "avgPower",
        label: labels.statAvgPower,
        value: formatPowerW(track.summary.avgPowerW, lang),
      });
    }
    return items;
  }, [
    labels.statAscent,
    labels.statAvgHeartRate,
    labels.statAvgPace,
    labels.statAvgPower,
    labels.statDistance,
    lang,
    track.summary,
  ]);

  const [selectedStatKeys, setSelectedStatKeys] = useState<PosterStatKey[]>(() =>
    availableStats.slice(0, 4).map((s) => s.key),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for closedby="any" light dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (
      typeof HTMLDialogElement !== "undefined" &&
      "closedBy" in HTMLDialogElement.prototype
    ) {
      return;
    }
    let pressedOutside = false;
    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const activeStats = useMemo(
    () =>
      availableStats
        .filter((item) => selectedStatKeys.includes(item.key))
        .slice(0, 4),
    [availableStats, selectedStatKeys],
  );

  const posterLegendLabels = useMemo<PosterLegendLabels>(
    () => ({
      eyebrow: labels.eyebrow,
      elevationScale: labels.elevationScale.replace(
        "{scale}",
        exaggeration.toFixed(1),
      ),
      footerText: labels.footerText,
    }),
    [exaggeration, labels],
  );

  useEffect(() => {
    if (!open) return;
    const host = previewContainerRef.current;
    if (!host) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        await document.fonts?.ready;
      } catch {
        // Proceed with fallback system fonts if font readiness fails.
      }
      if (cancelled) return;
      const previewCanvas = renderRoutePosterCanvas({
        track,
        heightfield,
        origin,
        liveCamera,
        themeId,
        colorScheme,
        viewMode,
        colorMode,
        exaggeration,
        aspectRatio,
        privacyTrimMeters,
        title,
        subtitle,
        stats: activeStats,
        labels: posterLegendLabels,
        lang,
        scale: 0.42,
      });
      if (previewCanvas && !cancelled) {
        previewCanvas.setAttribute("aria-label", labels.previewAlt);
        previewCanvas.style.maxWidth = "100%";
        previewCanvas.style.maxHeight = "100%";
        previewCanvas.style.width = "auto";
        previewCanvas.style.height = "auto";
        previewCanvas.style.borderRadius = "4px";
        previewCanvas.style.boxShadow = "0 18px 42px rgba(15, 23, 32, 0.24)";
        host.replaceChildren(previewCanvas);
      }
    }, 55);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeStats,
    aspectRatio,
    colorMode,
    colorScheme,
    exaggeration,
    heightfield,
    labels.previewAlt,
    lang,
    liveCamera,
    open,
    origin,
    posterLegendLabels,
    privacyTrimMeters,
    subtitle,
    themeId,
    title,
    track,
    viewMode,
  ]);

  const toggleStat = useCallback((key: PosterStatKey) => {
    setSelectedStatKeys((prev) => {
      if (prev.includes(key)) {
        return prev.filter((item) => item !== key);
      }
      if (prev.length >= 4) return prev;
      return [...prev, key];
    });
  }, []);

  const handleDownload = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    try {
      await document.fonts?.ready;
    } catch {
      // Proceed with fallback fonts if font loading fails.
    }
    try {
      const canvas = renderRoutePosterCanvas({
        track,
        heightfield,
        origin,
        liveCamera,
        themeId,
        colorScheme,
        viewMode,
        colorMode,
        exaggeration,
        aspectRatio,
        privacyTrimMeters,
        title,
        subtitle,
        stats: activeStats,
        labels: posterLegendLabels,
        lang,
        scale: 1,
      });
      if (canvas) {
        const safeSlug =
          (title || track.summary.title || "route-poster")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "route-poster";
        const ratioSlug = aspectRatio.replace(":", "x");
        await downloadPosterCanvasPng(
          canvas,
          `${safeSlug}-${themeId}-${ratioSlug}.png`,
        );
      }
    } finally {
      setIsExporting(false);
    }
  }, [
    activeStats,
    aspectRatio,
    colorMode,
    colorScheme,
    exaggeration,
    heightfield,
    isExporting,
    lang,
    liveCamera,
    origin,
    posterLegendLabels,
    privacyTrimMeters,
    subtitle,
    themeId,
    title,
    track,
    viewMode,
  ]);

  const dims = POSTER_DIMENSIONS[aspectRatio];
  const aspectLabels: Record<PosterAspectRatio, string> = {
    "16:9": labels.aspect16x9,
    "4:5": labels.aspect4x5,
    "9:16": labels.aspect9x16,
  };

  const sliderVars = {
    "--attr-min": 0,
    "--attr-max": MAX_PRIVACY_TRIM_M,
    "--control-value": privacyTrimMeters,
  } as CSSProperties;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      className={styles.posterDialog}
    >
      <div className="flex max-h-[min(92dvh,58rem)] flex-col overflow-hidden rounded-surface border border-neutral-200 bg-white text-neutral-900 shadow-2xl dark:border-border dark:bg-neutral-950 dark:text-neutral-100">
        <header className="flex items-center justify-between gap-4 border-b border-neutral-200 px-5 py-3.5 dark:border-border">
          <h1 id={titleId} className="text-base font-black tracking-tight">
            {labels.modalTitle}
          </h1>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={labels.closeLabel}
            className="inline-flex size-9 items-center justify-center rounded-compact border border-neutral-200 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/60 dark:border-border dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_23rem]">
          {/* Preview stage */}
          <div className="flex min-h-[20rem] items-center justify-center bg-[#DFE4E9] p-5 dark:bg-[#0A1118] sm:p-6 lg:min-h-[34rem]">
            <div
              ref={previewContainerRef}
              className="flex h-full max-h-[28rem] w-full items-center justify-center lg:max-h-[40rem]"
            />
          </div>

          {/* Controls sidebar */}
          <div className="space-y-4 border-t border-neutral-200 p-5 dark:border-border lg:overflow-y-auto lg:border-l lg:border-t-0">
            {/* 2-Style Theme Picker (Anime Cel & Manga Ink) */}
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">
                {labels.themeLabel}
              </span>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {ROUTE_STUDIO_THEME_ORDER.map((id) => {
                  const active = themeId === id;
                  const t = resolveRouteStudioTheme(id, colorScheme);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onThemeChange(id)}
                      className={cn(
                        "flex items-center gap-2 rounded-compact border px-2.5 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/60",
                        active
                          ? "border-[#1B2A3A] bg-[#1B2A3A]/[0.06] text-[#1B2A3A] dark:border-white dark:bg-white/10 dark:text-white"
                          : "border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-border dark:text-neutral-300 dark:hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="flex shrink-0 items-center -space-x-1">
                        <span
                          aria-hidden="true"
                          className="size-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: t.swatchBgHex }}
                        />
                        <span
                          aria-hidden="true"
                          className="size-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: t.swatchAccentHex }}
                        />
                      </span>
                      <span className="truncate">{labels.themes[id]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aspect ratio presets */}
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">
                {labels.aspectLabel}
              </span>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {ASPECT_OPTIONS.map((ratio) => {
                  const active = aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAspectRatio(ratio)}
                      className={cn(
                        "rounded-compact border px-2 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/60",
                        active
                          ? "border-[#1B2A3A] bg-[#1B2A3A]/[0.06] text-[#1B2A3A] dark:border-white dark:bg-white/10 dark:text-white"
                          : "border-neutral-200 text-neutral-700 hover:bg-neutral-50 dark:border-border dark:text-neutral-300 dark:hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="block font-mono text-xs font-bold">
                        {ratio}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-neutral-500 dark:text-neutral-400">
                        {aspectLabels[ratio]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Privacy trim slider (0–500m, default 200m) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={trimInputId}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400"
                >
                  <Shield aria-hidden="true" className="size-3.5" />
                  {labels.privacyTrimLabel}
                </label>
                <span className="font-mono text-xs font-semibold tabular-nums text-neutral-900 dark:text-white">
                  {labels.privacyTrimValue.replace(
                    "{meters}",
                    String(privacyTrimMeters),
                  )}
                </span>
              </div>
              <input
                id={trimInputId}
                type="range"
                min={0}
                max={MAX_PRIVACY_TRIM_M}
                step={25}
                value={privacyTrimMeters}
                aria-valuetext={labels.privacyTrimValue.replace(
                  "{meters}",
                  String(privacyTrimMeters),
                )}
                onChange={(event) =>
                  setPrivacyTrimMeters(Number(event.target.value))
                }
                style={sliderVars}
                className={cn(styles.rangeSlider, "mt-1")}
              />
              <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                {labels.privacyTrimHint}
              </p>
            </div>

            {/* Editable Title & Subtitle */}
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor={titleInputId}
                  className="block text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400"
                >
                  {labels.titleLabel}
                </label>
                <input
                  id={titleInputId}
                  type="text"
                  maxLength={64}
                  value={title}
                  placeholder={labels.titlePlaceholder}
                  onChange={(event) => setTitle(event.target.value)}
                  className="mt-1 h-9 w-full rounded-compact border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none focus-visible:border-[#1B2A3A] focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/20 dark:border-border dark:bg-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor={subtitleInputId}
                  className="block text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400"
                >
                  {labels.subtitleLabel}
                </label>
                <input
                  id={subtitleInputId}
                  type="text"
                  maxLength={80}
                  value={subtitle}
                  placeholder={labels.subtitlePlaceholder}
                  onChange={(event) => setSubtitle(event.target.value)}
                  className="mt-1 h-9 w-full rounded-compact border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none focus-visible:border-[#1B2A3A] focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/20 dark:border-border dark:bg-neutral-900 dark:text-white"
                />
              </div>
            </div>

            {/* Toggleable up to 4 FIT summary stats */}
            {availableStats.length > 0 ? (
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">
                    {labels.statsLabel}
                  </span>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {labels.statsLimitHint}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {availableStats.map((stat) => {
                    const checked = selectedStatKeys.includes(stat.key);
                    const disabled = !checked && selectedStatKeys.length >= 4;
                    return (
                      <button
                        key={stat.key}
                        type="button"
                        aria-pressed={checked}
                        disabled={disabled}
                        onClick={() => toggleStat(stat.key)}
                        className={cn(
                          "rounded-xs border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A]/60 disabled:cursor-not-allowed disabled:opacity-45",
                          checked
                            ? "border-[#1B2A3A] bg-[#1B2A3A] text-white dark:border-white dark:bg-white dark:text-neutral-950"
                            : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-border dark:bg-neutral-900 dark:text-neutral-300",
                        )}
                      >
                        {stat.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Primary Download CTA */}
            <div className="pt-1">
              <button
                type="button"
                autoFocus
                disabled={isExporting}
                aria-busy={isExporting}
                onClick={handleDownload}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-compact bg-[#1B2A3A] px-4 text-sm font-bold text-white transition-colors hover:bg-[#273B50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B2A3A] focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {isExporting ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Download aria-hidden="true" className="size-4" />
                )}
                <span>
                  {isExporting
                    ? labels.downloadingButton
                    : labels.downloadButton
                        .replace("{width}", String(dims.width))
                        .replace("{height}", String(dims.height))}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
