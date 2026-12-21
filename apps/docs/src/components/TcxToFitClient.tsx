"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  ActivityIcon,
  ClimbIcon,
  DistanceIcon,
  DurationIcon,
} from "@/components/icons/client-icons";
import type { ConverterDirection } from "@/lib/converter-directions";
import { ConverterRelatedTools } from "@/components/ConverterRelatedTools";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import layout from "@/components/calculators/tool-page.module.css";
import {
  ToolCard,
  ToolFaqSection,
  ToolSection,
} from "@/components/ToolPageLayout";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { EmailOff } from "@/components/EmailOff";
import {
  TimelessGpxPacePanel,
  type TimelessGpxCopy,
} from "@/components/TimelessGpxPacePanel";
import { cn } from "@/lib/cn";
import { withLocalePath } from "@/lib/locale-url";
import {
  fileAnalyticsProperties,
  trackMarketingEvent,
} from "@/lib/analytics";
import { elapsedMilliseconds, trackToolEvent } from "@/lib/tool-analytics";
import { buildToolAppUrl } from "@shared/product-analytics";
import { downloadConversionBlob } from "@/lib/conversion-download";
import {
  DEFAULT_FLAT_PACE_SEC_PER_KM,
  formatPaceClock,
} from "@shared/timeless-gpx-pacing";
import {
  buildSampleTcxFile,
  convertParsedTcxToFit,
  detectTrackFileFormat,
  formatActivityDistance,
  formatActivityDuration,
  formatFitFileSize,
  MAX_TCX_FILE_BYTES,
  parseTcxForFit,
  toTimelessPaceTarget,
  type ParsedTcxActivity,
  type TcxToFitResult,
} from "@/lib/tcx-to-fit";
import {
  FIT_VIEWER_HANDOFF_PARAM,
  storeFitViewerHandoff,
} from "@/lib/fit-viewer-handoff";

const TOOL_ID = "activity_file_converter_tcx-to-fit" as const;

type WrongFormatNotice =
  | { kind: "gpx"; fileName: string }
  | { kind: "fit"; fileName: string; bytes: Uint8Array };

interface CompletedConversion {
  outputFilename: string;
  sourceFileName: string;
  result: TcxToFitResult;
  parsed: ParsedTcxActivity;
}

function outputFitFilename(sourceName: string): string {
  const base = sourceName.trim().replace(/\.[^.]+$/, "");
  return `${base || "activity"}.fit`;
}

function TopographicTcxBanner({
  badge,
  title,
  subtitle,
  ecosystemHint,
  lang,
  toolsLabel,
  converterLabel,
  directionLabel,
}: {
  badge: string;
  title: string;
  subtitle: string;
  ecosystemHint: string;
  lang: string;
  toolsLabel: string;
  converterLabel: string;
  directionLabel: string;
}) {
  const atmosphereMask = {
    maskImage:
      "linear-gradient(to bottom, transparent 0%, black 16%, black 54%, transparent 100%)",
    WebkitMaskImage:
      "linear-gradient(to bottom, transparent 0%, black 16%, black 54%, transparent 100%)",
  } as const;

  return (
    <header className={cn(layout.bleed, "relative overflow-visible")}>
      <div
        aria-hidden="true"
        style={atmosphereMask}
        className="pointer-events-none absolute -top-6 right-0 -bottom-24 left-0 overflow-hidden"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 58% 68% at 50% 18%, color-mix(in srgb, var(--brand) 7%, transparent), transparent 72%)",
          }}
        />
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 size-full text-foreground/[0.045]"
        >
          <g fill="none" stroke="currentColor" strokeWidth="1.25">
            <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
            <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
            <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
            <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
            <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
            <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
            <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
            <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
            <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
            <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
          </g>
        </svg>
      </div>

      <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-4 pb-3 text-center sm:px-6 sm:pt-10 sm:pb-7">
        <nav
          aria-label="Breadcrumb"
          className="mb-2.5 flex flex-wrap items-center justify-center gap-1.5 text-caption font-medium text-muted-foreground sm:mb-4"
        >
          <Link
            href={withLocalePath(lang, "/tools")}
            className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {toolsLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <Link
            href={withLocalePath(lang, "/converter")}
            className="transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {converterLabel}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-foreground">{directionLabel}</span>
        </nav>

        <div className="inline-flex items-center gap-2 rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold text-brand-text">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-brand"
          />
          {badge}
        </div>

        <h1 className="mt-2.5 font-display text-3xl font-bold tracking-tight text-balance text-foreground sm:mt-4 sm:text-5xl">
          {title}
        </h1>

        <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-pretty text-muted-foreground sm:mt-3.5 sm:text-base sm:leading-7">
          {subtitle}
        </p>

        <p className="mt-1.5 text-caption text-muted-foreground sm:mt-3">
          {ecosystemHint}
        </p>
      </div>
    </header>
  );
}

function KpiTile({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof ActivityIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-card bg-surface p-3.5 sm:p-4">
      <div className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Icon
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 leading-4">{label}</span>
      </div>
      <div className="mt-2 font-display text-lg font-semibold tracking-tight tabular-nums text-foreground sm:mt-2.5 sm:text-2xl">
        {value}
      </div>
    </div>
  );
}

export function TcxToFitClient({
  direction,
  relatedDirections,
  lang,
}: {
  direction: ConverterDirection;
  relatedDirections: ConverterDirection[];
  lang: string;
}) {
  const router = useRouter();
  const t = useTranslations("tcxToFit");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const processVersionRef = useRef(0);
  const supportedId = useId();

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isOpeningViewer, setIsOpeningViewer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrongFormat, setWrongFormat] = useState<WrongFormatNotice | null>(null);

  // Timeless TCX confirmation state (paused so user can optionally adjust flat pace)
  const [pendingTimeless, setPendingTimeless] = useState<{
    file: File;
    parsed: ParsedTcxActivity;
  } | null>(null);
  const [flatPaceSecPerKm, setFlatPaceSecPerKm] = useState<number>(
    DEFAULT_FLAT_PACE_SEC_PER_KM,
  );
  const [paceInvalid, setPaceInvalid] = useState(false);

  // Completed conversion Bento summary state
  const [completed, setCompleted] = useState<CompletedConversion | null>(null);

  const ui = direction.ui;
  const sourceInfo = direction.sourceInfo;
  const targetInfo = direction.targetInfo;

  const timelessCopy: TimelessGpxCopy = useMemo(
    () => ({
      timelessNoticeTitle: t.raw("timeless.timelessNoticeTitle") as string,
      timelessNoticeBody: t.raw("timeless.timelessNoticeBody") as string,
      paceLabel: t.raw("timeless.paceLabel") as string,
      paceHint: t.raw("timeless.paceHint") as string,
      paceUnitLabel: t.raw("timeless.paceUnitLabel") as string,
      unitKm: t.raw("timeless.unitKm") as string,
      unitMi: t.raw("timeless.unitMi") as string,
      presetsLabel: t.raw("timeless.presetsLabel") as string,
      estimatedDuration: t.raw("timeless.estimatedDuration") as string,
      invalidPace: t.raw("timeless.invalidPace") as string,
    }),
    [t],
  );

  const timelessPaceTarget = useMemo(
    () => (pendingTimeless ? toTimelessPaceTarget(pendingTimeless.parsed) : null),
    [pendingTimeless],
  );

  const importAppHref = useMemo(
    () =>
      buildToolAppUrl({
        locale: lang,
        toolId: TOOL_ID,
        ctaPlacement: "post_conversion_prompt",
        destination: "ai_coach",
        intent: "training-plan",
      }),
    [lang],
  );

  const resetAll = useCallback(() => {
    processVersionRef.current += 1;
    setIsProcessing(false);
    setIsOpeningViewer(false);
    setError(null);
    setWrongFormat(null);
    setPendingTimeless(null);
    setCompleted(null);
    setPaceInvalid(false);
    setFlatPaceSecPerKm(DEFAULT_FLAT_PACE_SEC_PER_KM);
  }, []);

  const runConversion = useCallback(
    (
      sourceFile: File,
      parsed: ParsedTcxActivity,
      paceSecPerKm: number,
      action: "auto_convert" | "sample_tcx" | "timeless_convert",
    ) => {
      const startedAt = performance.now();
      try {
        const result = convertParsedTcxToFit(parsed, {
          flatPaceSecPerKm: paceSecPerKm,
        });
        const outputFilename = outputFitFilename(sourceFile.name);
        setPendingTimeless(null);
        setError(null);
        setWrongFormat(null);
        setCompleted({
          outputFilename,
          sourceFileName: sourceFile.name,
          result,
          parsed,
        });
        trackToolEvent("tool_completed", TOOL_ID, {
          action,
          duration_ms: elapsedMilliseconds(startedAt),
          source_format: "tcx",
          output_format: "fit",
          ...fileAnalyticsProperties(sourceFile),
        });
      } catch {
        setError(t("errors.convertFailed"));
        trackToolEvent("tool_failed", TOOL_ID, {
          action,
          duration_ms: elapsedMilliseconds(startedAt),
          error_code: "export_failed",
          source_format: "tcx",
          output_format: "fit",
          ...fileAnalyticsProperties(sourceFile),
        });
      }
    },
    [t],
  );

  const handleIncomingFile = useCallback(
    async (
      nextFile: File,
      method: "drop" | "picker" | "sample",
    ) => {
      const version = processVersionRef.current + 1;
      processVersionRef.current = version;

      setError(null);
      setWrongFormat(null);
      setPendingTimeless(null);
      setCompleted(null);
      setPaceInvalid(false);
      setFlatPaceSecPerKm(DEFAULT_FLAT_PACE_SEC_PER_KM);
      setIsProcessing(true);

      trackToolEvent("tool_file_selected", TOOL_ID, {
        input_method: method,
        ...fileAnalyticsProperties(nextFile),
      });

      if (nextFile.size > MAX_TCX_FILE_BYTES) {
        if (processVersionRef.current !== version) return;
        setIsProcessing(false);
        setError(t("errors.tooLarge"));
        trackToolEvent("tool_failed", TOOL_ID, {
          action: "select_file",
          error_code: "file_too_large",
          source_format: "tcx",
          output_format: "fit",
          ...fileAnalyticsProperties(nextFile),
        });
        return;
      }

      try {
        const buffer = await nextFile.arrayBuffer();
        if (processVersionRef.current !== version) return;
        const bytes = new Uint8Array(buffer);
        const detected = detectTrackFileFormat(nextFile.name, bytes);

        if (detected === "gpx") {
          setIsProcessing(false);
          setWrongFormat({ kind: "gpx", fileName: nextFile.name });
          trackToolEvent("tool_failed", TOOL_ID, {
            action: "select_file",
            error_code: "file_type_unsupported",
            source_format: "gpx",
            output_format: "fit",
            ...fileAnalyticsProperties(nextFile),
          });
          return;
        }

        if (detected === "fit") {
          setIsProcessing(false);
          setWrongFormat({ kind: "fit", fileName: nextFile.name, bytes });
          trackToolEvent("tool_failed", TOOL_ID, {
            action: "select_file",
            error_code: "file_type_unsupported",
            source_format: "fit",
            output_format: "fit",
            ...fileAnalyticsProperties(nextFile),
          });
          return;
        }

        const xmlText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
        const parsed = parseTcxForFit(xmlText);
        if (processVersionRef.current !== version) return;

        if (!parsed) {
          setIsProcessing(false);
          setError(t("errors.emptyOrInvalid"));
          trackToolEvent("tool_failed", TOOL_ID, {
            action: "select_file",
            error_code: "invalid_file",
            source_format: "tcx",
            output_format: "fit",
            ...fileAnalyticsProperties(nextFile),
          });
          return;
        }

        // Pause only for timeless TCX with GPS so user can confirm/adjust target flat pace
        if (parsed.needsSyntheticTimestamps && parsed.hasGps) {
          setPendingTimeless({ file: nextFile, parsed });
          setIsProcessing(false);
          return;
        }

        // Auto-convert immediately — zero extra manual button click!
        runConversion(
          nextFile,
          parsed,
          DEFAULT_FLAT_PACE_SEC_PER_KM,
          method === "sample" ? "sample_tcx" : "auto_convert",
        );
        if (processVersionRef.current === version) {
          setIsProcessing(false);
        }
      } catch {
        if (processVersionRef.current !== version) return;
        setIsProcessing(false);
        setError(t("errors.convertFailed"));
      }
    },
    [runConversion, t],
  );

  const handleTrySample = useCallback(() => {
    const sampleFile = buildSampleTcxFile();
    void handleIncomingFile(sampleFile, "sample");
  }, [handleIncomingFile]);

  const handleTimelessConvert = useCallback(() => {
    if (!pendingTimeless || paceInvalid) return;
    runConversion(
      pendingTimeless.file,
      pendingTimeless.parsed,
      flatPaceSecPerKm,
      "timeless_convert",
    );
  }, [flatPaceSecPerKm, paceInvalid, pendingTimeless, runConversion]);

  const handleDownloadFit = useCallback(() => {
    if (!completed) return;
    const blob = new Blob([completed.result.bytes.slice().buffer], {
      type: "application/octet-stream",
    });
    downloadConversionBlob(blob, completed.outputFilename);
    trackToolEvent("tool_exported", TOOL_ID, {
      action: "download_fit",
      export_format: "fit",
    });
  }, [completed]);

  const openInFitViewer = useCallback(
    async (payload: { name: string; bytes: Uint8Array }) => {
      setIsOpeningViewer(true);
      const viewerBase = withLocalePath(lang, "/fit-file-viewer");
      try {
        const handoffId = await storeFitViewerHandoff(payload);
        trackMarketingEvent("related_tool_clicked", {
          href: viewerBase,
          location: "tcx_to_fit_3d_handoff",
        });
        if (handoffId) {
          router.push(
            `${viewerBase}?${FIT_VIEWER_HANDOFF_PARAM}=${encodeURIComponent(handoffId)}`,
          );
        } else {
          router.push(viewerBase);
        }
      } catch {
        router.push(viewerBase);
      } finally {
        setIsOpeningViewer(false);
      }
    },
    [lang, router],
  );

  const handlePreview3d = useCallback(() => {
    if (!completed) return;
    void openInFitViewer({
      name: completed.outputFilename,
      bytes: completed.result.bytes,
    });
  }, [completed, openInFitViewer]);

  const handleAdjustTimelessPace = useCallback(() => {
    if (!completed) return;
    const dummyFile = new File([], completed.sourceFileName, {
      type: "application/vnd.garmin.tcx+xml",
    });
    setPendingTimeless({ file: dummyFile, parsed: completed.parsed });
    setCompleted(null);
  }, [completed]);

  const openPicker = useCallback(() => {
    if (isProcessing) return;
    trackToolEvent("tool_file_picker_opened", TOOL_ID);
    fileInputRef.current?.click();
  }, [isProcessing]);

  const preservedChips = useMemo(() => {
    if (!completed) return [];
    const { summary } = completed.result;
    const chips: string[] = [];
    if (summary.hasGps && summary.gpsPointCount > 0) {
      chips.push(
        t("chips.gps", {
          points: new Intl.NumberFormat(lang).format(summary.gpsPointCount),
        }),
      );
    }
    if (summary.hasHeartRate) chips.push(t("chips.heartRate"));
    if (summary.hasCadence) chips.push(t("chips.cadence"));
    if (summary.hasPower) chips.push(t("chips.power"));
    if (summary.lapCount > 0) {
      chips.push(t("chips.laps", { count: summary.lapCount }));
    }
    return chips;
  }, [completed, lang, t]);

  const cleanedCount = completed
    ? completed.result.summary.skippedEmptyPoints +
      completed.result.summary.sanitizedAnomalyCount
    : 0;

  return (
    <div className={cn(layout.page, "!pt-0")}>
      <TopographicTcxBanner
        badge={ui.badge}
        title={direction.title}
        subtitle={direction.subtitle}
        ecosystemHint={t("ecosystemHint")}
        lang={lang}
        toolsLabel={ui.tools}
        converterLabel={ui.gpxConverter}
        directionLabel={direction.label}
      />

      <div className="relative z-10 mx-auto w-full max-w-[1132px] space-y-12 pt-1 sm:space-y-16 sm:pt-3">
        <section id="converter" className="scroll-mt-24">
          <input
            ref={fileInputRef}
            type="file"
            accept=".tcx,.gpx,.fit,.xml,application/xml,text/xml"
            aria-label={ui.uploadAria}
            className="hidden"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (selected) {
                void handleIncomingFile(selected, "picker");
              }
              event.target.value = "";
            }}
          />

          {completed ? (
            <div
              data-testid="tcx-conversion-result"
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget as Node | null)
                ) {
                  setIsDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) void handleIncomingFile(dropped, "drop");
              }}
              className={cn(
                "space-y-4 rounded-surface p-4 transition-colors sm:space-y-5 sm:p-7",
                isDragging
                  ? "bg-brand-soft ring-2 ring-brand"
                  : "bg-card shadow-card",
              )}
            >
              {/* Result header */}
              <div
                role="status"
                aria-live="polite"
                className="flex min-w-0 items-start gap-3"
              >
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text sm:size-10"
                >
                  <CheckCircle2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-subheading font-semibold text-foreground">
                    {t("readyTitle")}
                  </p>
                  <p className="mt-0.5 font-mono text-caption tabular-nums wrap-break-word text-muted-foreground">
                    {t("readySubtitle", {
                      filename: completed.outputFilename,
                      size: formatFitFileSize(
                        completed.result.bytes.byteLength,
                      ),
                    })}
                  </p>
                </div>
              </div>

              {/* Primary / Secondary Actions pinned at top of result card */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  data-testid="download-fit-button"
                  onClick={handleDownloadFit}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Download aria-hidden="true" className="size-4 shrink-0" />
                  <span>{t("actions.downloadFit")}</span>
                  <span className="font-mono text-xs font-normal opacity-80 tabular-nums">
                    ({formatFitFileSize(completed.result.bytes.byteLength)})
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="preview-3d-viewer-button"
                  disabled={isOpeningViewer}
                  onClick={handlePreview3d}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-muted px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60"
                >
                  {isOpeningViewer ? (
                    <Loader2
                      aria-hidden="true"
                      className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                    />
                  ) : (
                    <ClimbIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  )}
                  <span>
                    {isOpeningViewer
                      ? t("actions.openingViewer")
                      : t("actions.preview3d")}
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                </button>

                <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
                  {completed.result.summary.usedSyntheticTimestamps &&
                  completed.parsed.hasGps ? (
                    <button
                      type="button"
                      onClick={handleAdjustTimelessPace}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-control px-3 py-1.5 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <SlidersHorizontal
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                      />
                      {t("actions.adjustPace")}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    data-testid="convert-another-button"
                    onClick={resetAll}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-control px-3 py-1.5 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <RotateCcw
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    {t("actions.convertAnother")}
                  </button>
                </div>
              </div>

              {/* Soft semantic notice banners (borderless) */}
              {(completed.result.summary.usedSyntheticTimestamps &&
                completed.result.summary.flatPaceSecPerKm) ||
              cleanedCount > 0 ? (
                <div className="space-y-2">
                  {completed.result.summary.usedSyntheticTimestamps &&
                  completed.result.summary.flatPaceSecPerKm ? (
                    <div
                      data-testid="synthetic-timestamps-notice"
                      className="flex items-start gap-2.5 rounded-card bg-warning-soft px-3.5 py-2.5 text-caption leading-5 font-medium text-foreground"
                    >
                      <Clock
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-warning"
                      />
                      <span>
                        {t("syntheticNotice", {
                          pace: formatPaceClock(
                            completed.result.summary.flatPaceSecPerKm,
                          ),
                        })}
                      </span>
                    </div>
                  ) : null}
                  {cleanedCount > 0 ? (
                    <div
                      data-testid="cleaned-entries-notice"
                      className="flex items-start gap-2.5 rounded-card bg-info-soft px-3.5 py-2.5 text-caption leading-5 font-medium text-foreground"
                    >
                      <Sparkles
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-info"
                      />
                      <span>
                        {t("cleanedNotice", { count: cleanedCount })}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Top KPI Bento Tiles (omits Ascent completely if absent) */}
              <div
                className={cn(
                  "grid grid-cols-2 gap-3",
                  completed.result.summary.ascentMeters !== null
                    ? "sm:grid-cols-4"
                    : "sm:grid-cols-3",
                )}
              >
                <KpiTile
                  icon={ActivityIcon}
                  label={t("kpi.sport")}
                  value={t(`sports.${completed.result.summary.sportKey}`)}
                />
                <KpiTile
                  icon={DistanceIcon}
                  label={t("kpi.distance")}
                  value={formatActivityDistance(
                    completed.result.summary.distanceMeters,
                  )}
                />
                <KpiTile
                  icon={DurationIcon}
                  label={t("kpi.duration")}
                  value={formatActivityDuration(
                    completed.result.summary.durationSeconds,
                  )}
                />
                {completed.result.summary.ascentMeters !== null ? (
                  <KpiTile
                    icon={ClimbIcon}
                    label={t("kpi.ascent")}
                    value={`+${new Intl.NumberFormat(lang).format(completed.result.summary.ascentMeters)} m`}
                  />
                ) : null}
              </div>

              {/* Preserved Data Integrity Chips (restrained neutral pills) */}
              {preservedChips.length > 0 ? (
                <ul
                  role="list"
                  aria-label={t("chipsLabel")}
                  className="flex flex-wrap items-center gap-2"
                >
                  {preservedChips.map((chip) => (
                    <li
                      key={chip}
                      className="inline-flex items-center gap-1.5 rounded-badge bg-muted px-3 py-1 text-caption font-medium tabular-nums text-foreground"
                    >
                      <Check
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span>{chip}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {/* Restrained Trainingload.ai training analysis link */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-surface px-4 py-3 text-caption">
                <p className="text-muted-foreground">{t("promo.text")}</p>
                <a
                  href={importAppHref}
                  className="inline-flex items-center gap-1 font-semibold text-foreground underline decoration-divider underline-offset-4 transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {t("promo.cta")}
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </a>
              </div>
            </div>
          ) : pendingTimeless && timelessPaceTarget ? (
            /* Timeless TCX Confirmation + Grade-Adjusted Flat Pace Selector */
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                ) {
                  setIsDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) void handleIncomingFile(dropped, "drop");
              }}
              className={cn(
                "space-y-4 rounded-surface p-4 transition-colors sm:p-6",
                isDragging
                  ? "bg-brand-soft ring-2 ring-brand"
                  : "bg-card shadow-card",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 font-mono text-caption font-medium wrap-break-word text-foreground">
                  {pendingTimeless.file.name}
                </p>
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-caption font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  {t("actions.convertAnother")}
                </button>
              </div>

              <TimelessGpxPacePanel
                copy={timelessCopy}
                parsed={timelessPaceTarget}
                flatPaceSecPerKm={flatPaceSecPerKm}
                onFlatPaceChange={setFlatPaceSecPerKm}
                onPaceValidityChange={setPaceInvalid}
                className="bg-surface p-4 sm:p-5"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="timeless-convert-button"
                  disabled={paceInvalid}
                  onClick={handleTimelessConvert}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {ui.convertTo}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div
                data-slot="file-dropzone"
                data-dragging={isDragging}
                onDragEnter={(event) => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null,
                    )
                  ) {
                    setIsDragging(false);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDragging(false);
                  if (!isProcessing) {
                    const dropped = event.dataTransfer.files?.[0];
                    if (dropped) void handleIncomingFile(dropped, "drop");
                  }
                }}
                className={cn(
                  "relative overflow-hidden rounded-surface transition-colors duration-200",
                  isDragging
                    ? "bg-brand-soft ring-2 ring-brand"
                    : "bg-card shadow-card",
                )}
              >
                <div className="flex flex-col items-center justify-center px-4 py-6 text-center sm:px-10 sm:py-12">
                  <div className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand-text sm:size-12">
                    {isProcessing ? (
                      <Loader2
                        aria-hidden="true"
                        className="size-5 animate-spin motion-reduce:animate-none"
                      />
                    ) : (
                      <Upload aria-hidden="true" className="size-5" />
                    )}
                  </div>

                  {isProcessing ? (
                    <div className="mt-3.5 space-y-2">
                      <p className="text-subheading text-foreground">
                        {t("convertingFile")}
                      </p>
                      <progress
                        aria-label={t("convertingFile")}
                        className="w-44 accent-brand"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:mt-5 sm:gap-3">
                        <button
                          type="button"
                          aria-describedby={supportedId}
                          onClick={openPicker}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-5"
                        >
                          <Upload aria-hidden="true" className="size-4 shrink-0" />
                          {ui.pickStrong}
                        </button>

                        <button
                          type="button"
                          data-testid="try-sample-tcx-button"
                          onClick={handleTrySample}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-muted px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-4"
                        >
                          <FileCode2
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground"
                          />
                          {t("trySample")}
                        </button>
                      </div>

                      <p className="mt-3 text-sm text-muted-foreground sm:mt-4">
                        {ui.pickRest}
                      </p>

                      <p
                        id={supportedId}
                        className="mt-1 text-caption text-muted-foreground"
                      >
                        {ui.supported}
                      </p>
                    </>
                  )}

                  {/* Smart Wrong-Format Redirect Banner (soft semantic fill, borderless) */}
                  {wrongFormat ? (
                    <div
                      role="alert"
                      data-testid={`wrong-format-${wrongFormat.kind}`}
                      className={cn(
                        "mt-5 flex w-full max-w-xl flex-col gap-3 rounded-card p-4 text-left sm:flex-row sm:items-center sm:justify-between",
                        wrongFormat.kind === "gpx"
                          ? "bg-warning-soft"
                          : "bg-info-soft",
                      )}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <AlertCircle
                          aria-hidden="true"
                          className={cn(
                            "mt-0.5 size-4 shrink-0",
                            wrongFormat.kind === "gpx"
                              ? "text-warning"
                              : "text-info",
                          )}
                        />
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-foreground">
                            {wrongFormat.kind === "gpx"
                              ? t("wrongFormat.gpxTitle")
                              : t("wrongFormat.fitTitle")}
                          </p>
                          <p className="text-caption leading-5 text-muted-foreground">
                            {wrongFormat.kind === "gpx"
                              ? t("wrongFormat.gpxBody")
                              : t("wrongFormat.fitBody")}
                          </p>
                        </div>
                      </div>

                      {wrongFormat.kind === "gpx" ? (
                        <Link
                          href={withLocalePath(lang, "/gpx-to-fit")}
                          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-control bg-primary px-4 py-2 text-caption font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {t("wrongFormat.gpxAction")}
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled={isOpeningViewer}
                          onClick={() =>
                            void openInFitViewer({
                              name: wrongFormat.fileName,
                              bytes: wrongFormat.bytes,
                            })
                          }
                          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-control bg-primary px-4 py-2 text-caption font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
                        >
                          {isOpeningViewer ? (
                            <Loader2
                              aria-hidden="true"
                              className="size-3.5 animate-spin motion-reduce:animate-none"
                            />
                          ) : null}
                          {t("wrongFormat.fitAction")}
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ) : null}

                  {/* Friendly Error Alert */}
                  {error ? (
                    <div
                      role="alert"
                      className="mt-5 flex w-full max-w-xl items-start gap-2.5 rounded-card bg-destructive-soft px-4 py-3 text-left text-sm text-destructive"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0"
                      />
                      <span>{error}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Two balanced borderless trust cards aligned to /fit-file-viewer */}
              <div
                data-testid="tcx-trust-cards"
                className="grid gap-4 md:grid-cols-2"
              >
                <div className="flex h-full items-start gap-3.5 rounded-surface bg-surface p-5 sm:p-6">
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text"
                  >
                    <ShieldCheck className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-subheading text-balance text-foreground">
                      {t("trust.privacy.title")}
                    </p>
                    <p className="mt-1.5 text-body leading-6 text-muted-foreground">
                      {t("trust.privacy.body")}
                    </p>
                  </div>
                </div>

                <div className="flex h-full items-start gap-3.5 rounded-surface bg-surface p-5 sm:p-6">
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-control bg-muted text-foreground"
                  >
                    <ClimbIcon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-subheading text-balance text-foreground">
                      {t("trust.fidelity.title")}
                    </p>
                    <p className="mt-1.5 text-body leading-6 text-muted-foreground">
                      {t("trust.fidelity.body")}
                    </p>
                  </div>
                </div>
              </div>

              <p className="text-center text-caption leading-5 text-muted-foreground">
                {ui.feedbackTitle}{" "}
                <EmailOff>
                  <a
                    href="mailto:support@trainingload.ai"
                    className="inline-block py-0.5 font-medium underline underline-offset-4 transition-colors hover:text-foreground focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    support@trainingload.ai
                  </a>
                </EmailOff>
              </p>
            </div>
          )}
        </section>

        {/* Below-the-fold SEO content preserved 100% verbatim in Scheme A surfaces */}
        <ToolSection id="how-to" title={ui.howToTitle}>
          <div className="grid gap-3 md:grid-cols-3">
            {direction.howTo.map((step, index) => (
              <ToolCard key={step}>
                <div className="mb-3 font-mono text-caption font-semibold tabular-nums text-brand-text">
                  0{index + 1}
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step}
                </p>
              </ToolCard>
            ))}
          </div>
        </ToolSection>

        {direction.preserved ? (
          <ToolSection
            id="preserved-data"
            title={direction.preserved.title}
            description={direction.preserved.intro || undefined}
          >
            <ScrollableRegion
              label={direction.preserved.title}
              className="overflow-x-auto rounded-surface bg-surface"
            >
              <table className="w-full min-w-[520px] border-separate border-spacing-0 text-left text-sm">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky left-0 z-10 border-b border-divider bg-surface px-4 py-3 font-semibold whitespace-nowrap text-foreground"
                    >
                      {direction.preserved.fieldLabel}
                    </th>
                    <th
                      scope="col"
                      className="border-b border-divider bg-surface px-4 py-3 font-semibold whitespace-nowrap text-foreground"
                    >
                      {direction.preserved.statusLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {direction.preserved.rows.map((row, index) => {
                    const isLast = index === direction.preserved!.rows.length - 1;
                    return (
                      <tr key={row.field}>
                        <th
                          scope="row"
                          className={cn(
                            "sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-foreground",
                            !isLast && "border-b border-divider",
                          )}
                        >
                          {row.field}
                        </th>
                        <td
                          className={cn(
                            "px-4 py-3 text-muted-foreground",
                            !isLast && "border-b border-divider",
                          )}
                        >
                          {row.detail}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollableRegion>
            {direction.preserved.footnote ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {direction.preserved.footnote}
              </p>
            ) : null}
          </ToolSection>
        ) : null}

        {direction.scenarios ? (
          <ToolSection id="use-cases" title={direction.scenarios.title}>
            <div className="grid gap-3 md:grid-cols-2">
              {direction.scenarios.items.map((item) => (
                <ToolCard key={item.title} className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {item.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </ToolCard>
              ))}
            </div>
          </ToolSection>
        ) : null}

        {direction.comparison ? (
          <ToolSection id="format-compare" title={direction.comparison.title}>
            <ToolCard className="space-y-3">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {direction.comparison.body}
              </p>
              {direction.comparison.courseNote ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {direction.comparison.courseNote}{" "}
                  <Link
                    href={withLocalePath(lang, "/fit-course-converter")}
                    className="font-semibold text-brand-text underline-offset-2 hover:underline"
                  >
                    {ui.relatedFitCourseConverter}
                  </Link>
                </p>
              ) : null}
            </ToolCard>
          </ToolSection>
        ) : null}

        <ConverterRelatedTools
          currentDirection={direction}
          directions={relatedDirections}
          lang={lang}
        />

        <div className="grid gap-5 lg:grid-cols-2">
          <ToolSection id="source-file" title={ui.sourceTitle}>
            <ToolCard>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {sourceInfo.description}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {direction.sourceDescription}
              </p>
            </ToolCard>
          </ToolSection>

          <ToolSection id="target-file" title={ui.targetTitle}>
            <ToolCard>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {targetInfo.description}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {direction.targetDescription}
              </p>
            </ToolCard>
          </ToolSection>
        </div>

        <ToolFaqSection id="faq" title={ui.faqTitle} items={direction.faq} />

        <div className={layout.bleed}>
          <CalculatorPromo
            lang={lang}
            toolId={TOOL_ID}
            namespace="toolExperience.files.promo"
          />
        </div>
      </div>
    </div>
  );
}
