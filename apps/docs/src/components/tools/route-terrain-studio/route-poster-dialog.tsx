"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Download, Loader2, Shield, SlidersHorizontal, X } from "lucide-react";
import {
  downloadPosterCanvasPng,
  MAX_PRIVACY_TRIM_M,
  POSTER_DIMENSIONS,
  renderRoutePosterCanvas,
  resolveRouteStudioTheme,
  ROUTE_STUDIO_THEME_ORDER,
  type LiveCameraSnapshot,
  type PosterAspectRatio,
  type PosterLegendLabels,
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
  configureButton: string;
  exportButton: string;
  configSheetTitle: string;
  doneButton: string;
  previewAlt: string;
  themes: Record<RouteStudioThemeId, string>;
};

export type RoutePosterAnalyticsCallbacks = {
  onThemeChanged?: (themeId: RouteStudioThemeId) => void;
  onAspectChanged?: (aspectRatio: PosterAspectRatio) => void;
  onPrivacyTrimCommitted?: (meters: number) => void;
  onExportStart?: (info: {
    themeId: RouteStudioThemeId;
    aspectRatio: PosterAspectRatio;
    privacyTrimMeters: number;
  }) => void;
  onExportSuccess?: (info: {
    themeId: RouteStudioThemeId;
    aspectRatio: PosterAspectRatio;
    privacyTrimMeters: number;
    durationMs: number;
  }) => void;
  onExportFailure?: (info: {
    themeId: RouteStudioThemeId;
    aspectRatio: PosterAspectRatio;
    privacyTrimMeters: number;
    durationMs: number;
  }) => void;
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
  analytics?: RoutePosterAnalyticsCallbacks;
};

const ASPECT_OPTIONS: PosterAspectRatio[] = ["16:9", "4:5", "9:16"];

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return isMobile;
}

function defaultSubtitleFromTrack(
  track: RouteTerrainTrack,
  lang: string,
): string {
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
  analytics,
}: RoutePosterDialogProps) {
  const isMobile = useIsMobileViewport();
  const [previewContainer, setPreviewContainer] =
    useState<HTMLDivElement | null>(null);
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const titleInputId = useId();
  const subtitleInputId = useId();

  const [aspectRatio, setAspectRatio] = useState<PosterAspectRatio>("4:5");
  const [privacyTrimMeters, setPrivacyTrimMeters] = useState(200);
  const [title, setTitle] = useState(() => track.summary.title ?? "");
  const [subtitle, setSubtitle] = useState(() =>
    defaultSubtitleFromTrack(track, lang),
  );
  const [isExporting, setIsExporting] = useState(false);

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

  const handleCloseMain = useCallback(() => {
    setConfigSheetOpen(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const host = previewContainer;
    if (!host) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        await document.fonts?.ready;
      } catch {
        // Proceed with fallback system fonts if font readiness fails.
      }
      if (cancelled) return;
      const dpr =
        typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
          ? window.devicePixelRatio
          : 1;
      const previewScale = Math.min(0.72, Math.max(0.5, dpr * 0.34));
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
        labels: posterLegendLabels,
        lang,
        scale: previewScale,
      });
      if (previewCanvas && !cancelled) {
        previewCanvas.setAttribute("aria-label", labels.previewAlt);
        previewCanvas.style.maxWidth = "100%";
        previewCanvas.style.maxHeight = "100%";
        previewCanvas.style.width = "auto";
        previewCanvas.style.height = "auto";
        previewCanvas.style.borderRadius = "4px";
        previewCanvas.style.boxShadow = "var(--shadow-popover)";
        host.replaceChildren(previewCanvas);
      }
    }, 55);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    aspectRatio,
    colorMode,
    colorScheme,
    exaggeration,
    heightfield,
    isMobile,
    labels.previewAlt,
    lang,
    liveCamera,
    open,
    previewContainer,
    origin,
    posterLegendLabels,
    privacyTrimMeters,
    subtitle,
    themeId,
    title,
    track,
    viewMode,
  ]);

  const handleDownload = useCallback(async () => {
    if (isExporting) return;
    const startedAt = performance.now();
    analytics?.onExportStart?.({
      themeId,
      aspectRatio,
      privacyTrimMeters,
    });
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
        labels: posterLegendLabels,
        lang,
        scale: 1,
      });
      if (!canvas) {
        analytics?.onExportFailure?.({
          themeId,
          aspectRatio,
          privacyTrimMeters,
          durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        });
        return;
      }
      const safeSlug =
        (title || track.summary.title || "route-poster")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "route-poster";
      const ratioSlug = aspectRatio.replace(":", "x");
      const exported = await downloadPosterCanvasPng(
        canvas,
        `${safeSlug}-${themeId}-${ratioSlug}.png`,
      );
      const durationMs = Math.max(
        0,
        Math.round(performance.now() - startedAt),
      );
      if (exported) {
        analytics?.onExportSuccess?.({
          themeId,
          aspectRatio,
          privacyTrimMeters,
          durationMs,
        });
      } else {
        analytics?.onExportFailure?.({
          themeId,
          aspectRatio,
          privacyTrimMeters,
          durationMs,
        });
      }
    } catch {
      analytics?.onExportFailure?.({
        themeId,
        aspectRatio,
        privacyTrimMeters,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      });
    } finally {
      setIsExporting(false);
    }
  }, [
    analytics,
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

  const aspectRatioControl = (
    <div className="grid grid-cols-3 gap-2">
      {ASPECT_OPTIONS.map((ratio) => {
        const active = aspectRatio === ratio;
        return (
          <Button
            variant="ghost"
            key={ratio}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (ratio !== aspectRatio) {
                setAspectRatio(ratio);
                analytics?.onAspectChanged?.(ratio);
              }
            }}
            className={cn(
              "h-auto min-w-0 flex-col whitespace-normal [overflow-wrap:anywhere] rounded-control px-2 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:min-h-11",
              active
                ? "bg-primary text-primary-foreground"
                : "bg-surface text-foreground hover:bg-muted",
            )}
          >
            <span className="block font-mono text-caption font-semibold">
              {ratio}
            </span>
            <span
              className={cn(
                "mt-1 block text-caption font-normal",
                active
                  ? "text-primary-foreground/80"
                  : "text-muted-foreground",
              )}
            >
              {aspectLabels[ratio]}
            </span>
          </Button>
        );
      })}
    </div>
  );

  const renderConfigFields = (includeAspect: boolean) => (
    <div className="space-y-5">
      {/* 2-Style Theme Picker */}
      <div>
        <span className="block text-caption font-semibold text-muted-foreground">
          {labels.themeLabel}
        </span>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {ROUTE_STUDIO_THEME_ORDER.map((id) => {
            const active = themeId === id;
            const t = resolveRouteStudioTheme(id, colorScheme);
            return (
              <Button
                variant="ghost"
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (id !== themeId) {
                    onThemeChange(id);
                    analytics?.onThemeChanged?.(id);
                  }
                }}
                className={cn(
                  "flex h-auto min-w-0 whitespace-normal pointer-coarse:min-h-11 items-center gap-2 rounded-control px-3 py-2 text-left text-caption font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface text-foreground hover:bg-muted",
                )}
              >
                <span className="flex shrink-0 items-center -space-x-1">
                  <span
                    aria-hidden="true"
                    className="size-3.5 rounded-full ring-1 ring-black/20"
                    style={{ backgroundColor: t.swatchBgHex }}
                  />
                  <span
                    aria-hidden="true"
                    className="size-3.5 rounded-full ring-1 ring-black/20"
                    style={{ backgroundColor: t.swatchAccentHex }}
                  />
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {labels.themes[id]}
                </span>
              </Button>
            );
          })}
        </div>
      </div>

      {/* Aspect ratio presets (shown here on desktop; moved directly below preview on mobile) */}
      {includeAspect ? (
        <div>
          <span className="block text-caption font-semibold text-muted-foreground">
            {labels.aspectLabel}
          </span>
          <div className="mt-2">{aspectRatioControl}</div>
        </div>
      ) : null}

      {/* Privacy trim slider (0–500m, default 200m) */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              styles.posterLabel,
              "inline-flex items-center gap-2 text-caption font-semibold text-muted-foreground",
            )}
          >
            <Shield aria-hidden="true" className="size-3.5" />
            {labels.privacyTrimLabel}
          </span>
          <span className="font-mono text-caption font-semibold tabular-nums text-foreground">
            {labels.privacyTrimValue.replace(
              "{meters}",
              String(privacyTrimMeters),
            )}
          </span>
        </div>
        <Slider
          min={0}
          max={MAX_PRIVACY_TRIM_M}
          step={25}
          value={[privacyTrimMeters]}
          aria-label={labels.privacyTrimLabel}
          aria-valuetext={labels.privacyTrimValue.replace(
            "{meters}",
            String(privacyTrimMeters),
          )}
          onValueChange={([value]) => setPrivacyTrimMeters(value)}
          onValueCommit={([value]) => analytics?.onPrivacyTrimCommitted?.(value)}
          className="h-9 pointer-coarse:h-11"
        />
        <p className="text-caption font-normal text-muted-foreground">
          {labels.privacyTrimHint}
        </p>
      </div>

      {/* Editable Title & Subtitle */}
      <div className="space-y-3">
        <div>
          <label
            htmlFor={titleInputId}
            className={cn(
              styles.posterLabel,
              "block text-caption font-semibold text-muted-foreground",
            )}
          >
            {labels.titleLabel}
          </label>
          <Input
            id={titleInputId}
            type="text"
            maxLength={64}
            value={title}
            placeholder={labels.titlePlaceholder}
            onChange={(event) => setTitle(event.target.value)}
            className={cn(
              styles.posterInput,
              "mt-2 h-10 w-full rounded-control border-0 px-3 text-body text-foreground placeholder:text-muted-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-foreground/35",
            )}
          />
        </div>
        <div>
          <label
            htmlFor={subtitleInputId}
            className={cn(
              styles.posterLabel,
              "block text-caption font-semibold text-muted-foreground",
            )}
          >
            {labels.subtitleLabel}
          </label>
          <Input
            id={subtitleInputId}
            type="text"
            maxLength={80}
            value={subtitle}
            placeholder={labels.subtitlePlaceholder}
            onChange={(event) => setSubtitle(event.target.value)}
            className={cn(
              styles.posterInput,
              "mt-2 h-10 w-full rounded-control border-0 px-3 text-body text-foreground placeholder:text-muted-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-foreground/35",
            )}
          />
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <>
        <Sheet
          open={open}
          onOpenChange={(value) => {
            if (!value) handleCloseMain();
          }}
        >
          <SheetContent
            side="bottom"
            showCloseButton={false}
            aria-describedby={undefined}
            className={cn(
              styles.posterSheet,
              "flex h-[88svh] max-h-[88svh] flex-col gap-3 overflow-hidden rounded-t-card border-none bg-card px-4 pb-6 text-card-foreground",
            )}
          >
            <SheetHeader className="flex-row items-center justify-between px-0 pb-0 pt-2">
              <SheetTitle>{labels.modalTitle}</SheetTitle>
              <SheetClose asChild>
                <Button
                  size="icon-lg"
                  variant="ghost"
                  aria-label={labels.closeLabel}
                  className="size-11 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35"
                >
                  <X aria-hidden="true" />
                </Button>
              </SheetClose>
            </SheetHeader>

            {/* Prominent preview stage */}
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-control bg-surface p-3">
              <div
                ref={setPreviewContainer}
                className="flex size-full items-center justify-center"
              />
            </div>

            {/* Aspect ratio switcher directly beneath preview */}
            <div aria-label={labels.aspectLabel}>{aspectRatioControl}</div>

            {/* Clean two-action footer: Configure + Export */}
            <div className="grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConfigSheetOpen(true)}
                className="inline-flex h-11 min-w-0 items-center justify-center gap-2 rounded-control bg-surface px-4 text-body font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35"
              >
                <SlidersHorizontal aria-hidden="true" className="size-4" />
                <span>{labels.configureButton}</span>
              </Button>
              <Button
                type="button"
                disabled={isExporting}
                aria-busy={isExporting}
                onClick={handleDownload}
                className="inline-flex h-11 min-w-0 items-center justify-center gap-2 rounded-control bg-primary px-4 text-body font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35 disabled:opacity-60"
              >
                {isExporting ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Download aria-hidden="true" className="size-4" />
                )}
                <span>
                  {isExporting ? labels.downloadingButton : labels.exportButton}
                </span>
              </Button>
            </div>
          </SheetContent>
        </Sheet>

        {/* Nested Configuration BottomSheet matching Map Settings style */}
        <Sheet open={configSheetOpen} onOpenChange={setConfigSheetOpen}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            aria-describedby={undefined}
            className={cn(
              styles.posterSheet,
              "flex max-h-[85svh] flex-col gap-4 overflow-y-auto rounded-t-card border-none bg-card px-4 pb-6 text-card-foreground",
            )}
          >
            <SheetHeader className="flex-row items-center justify-between px-0 pb-0 pt-2">
              <SheetTitle>{labels.configSheetTitle}</SheetTitle>
              <SheetClose asChild>
                <Button
                  size="icon-lg"
                  variant="ghost"
                  aria-label={labels.doneButton}
                  className="size-11 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35"
                >
                  <X aria-hidden="true" />
                </Button>
              </SheetClose>
            </SheetHeader>

            {renderConfigFields(false)}

            <Button
              type="button"
              onClick={() => setConfigSheetOpen(false)}
              className="inline-flex h-11 w-full shrink-0 items-center justify-center rounded-control bg-primary px-4 text-body font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/35"
            >
              {labels.doneButton}
            </Button>
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) handleCloseMain();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className={styles.posterDialog}
      >
        <div className="flex max-h-[min(92dvh,58rem)] flex-col overflow-hidden rounded-surface bg-card text-card-foreground shadow-popover">
          <header className="flex items-center justify-between gap-4 border-b border-divider px-5 py-4 sm:px-6">
            <DialogTitle className="text-subheading font-semibold tracking-tight text-foreground">
              {labels.modalTitle}
            </DialogTitle>
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={labels.closeLabel}
                className="inline-flex size-9 pointer-coarse:size-11 items-center justify-center rounded-control bg-surface text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </DialogClose>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_23rem]">
            {/* Preview stage (distinct surface layer from controls column) */}
            <div className="flex min-h-[20rem] items-center justify-center bg-surface p-5 sm:p-6 lg:min-h-[34rem]">
              <div
                ref={setPreviewContainer}
                className="flex h-full max-h-[28rem] w-full items-center justify-center lg:max-h-[40rem]"
              />
            </div>

            {/* Controls sidebar */}
            <div className="space-y-5 bg-card p-3 sm:p-6 lg:overflow-y-auto">
              {renderConfigFields(true)}

              {/* Primary Download CTA */}
              <div className="pt-1">
                <Button
                  type="button"
                  disabled={isExporting}
                  aria-busy={isExporting}
                  onClick={handleDownload}
                  className="inline-flex h-auto min-h-11 w-full whitespace-normal items-center justify-center gap-2 rounded-control bg-primary px-4 text-body font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-60"
                >
                  {isExporting ? (
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin"
                    />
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
                </Button>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
