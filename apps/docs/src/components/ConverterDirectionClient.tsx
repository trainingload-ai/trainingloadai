"use client";

import { ToolActionButton } from "@/components/ToolActionButton";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { EmailOff } from "@/components/EmailOff";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  Loader2,
} from "lucide-react";
import type { ConverterDirection } from "@/lib/converter-directions";
import { ConverterRelatedTools } from "@/components/ConverterRelatedTools";
import { withLocalePath } from "@/lib/locale-url";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import { ToolProductPreview } from "@/components/calculators/tool-product-preview";
import layout from "@/components/calculators/tool-page.module.css";
import {
  ToolCard,
  ToolFaqSection,
  ToolHero,
  ToolPageMain,
  ToolSection,
} from "@/components/ToolPageLayout";
import { ToolFileDropzone } from "@/components/ToolClientControls";
import { TrainingPlanAfterConvertDialog } from "@/components/TrainingPlanAfterConvertDialog";
import { TrackFileInspectionStatus } from "@/components/TrackFileInspectionStatus";
import { useTrackFileInspection } from "@/hooks/use-track-file-inspection";
import {
  fileAnalyticsProperties,
  getErrorDebugInfo,
  trackMarketingEvent,
} from "@/lib/analytics";
import { buildToolAppUrl } from "@shared/product-analytics";
import {
  appendErrorReference,
  buildToolRequestError,
  createClientTraceId,
  getToolRequestErrorMeta,
  isFileInputToolRequestError,
  ToolRequestError,
} from "@/lib/tool-request-error";
import { elapsedMilliseconds, trackToolEvent } from "@/lib/tool-analytics";
import { DOCS_BROWSER_API_BASE_URL } from "@/lib/docs-api-base-url";
import {
  ConversionInputNotice,
  ConversionReviewNotice,
} from "@/components/ConversionQualityNotice";
import { useConversionDownload } from "@/hooks/use-conversion-download";
import {
  conversionHasNoGps,
  downloadConversionBlob,
} from "@/lib/conversion-download";
import {
  TimelessGpxPacePanel,
  type TimelessGpxCopy,
} from "@/components/TimelessGpxPacePanel";
import {
  convertParsedTimelessGpxToFit,
  DEFAULT_FLAT_PACE_SEC_PER_KM,
  parseGpxForTimelessFit,
  type ParsedTimelessGpx,
} from "@/lib/timeless-gpx-to-fit";

function parseFilenameFromContentDisposition(
  value: string | null,
): string | null {
  if (!value) return null;

  const utf8Match = value.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, "").trim());
    } catch {
      return utf8Match[1].replace(/["']/g, "").trim();
    }
  }

  const asciiMatch = value.match(/filename\s*=\s*("?)([^";]+)\1/i);
  if (asciiMatch?.[2]) return asciiMatch[2].trim();
  return null;
}

export function ConverterDirectionClient({
  direction,
  relatedDirections,
  lang,
  timelessGpxCopy,
}: {
  direction: ConverterDirection;
  relatedDirections: ConverterDirection[];
  lang: string;
  timelessGpxCopy?: TimelessGpxCopy;
}) {
  const convertButtonRef = useRef<HTMLButtonElement>(null);
  const timelessCheckIdRef = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState<string | null>(null);
  const [trainingPlanPromptOpen, setTrainingPlanPromptOpen] = useState(false);
  const [timelessGpx, setTimelessGpx] = useState<ParsedTimelessGpx | null>(
    null,
  );
  const [isCheckingTimeless, setIsCheckingTimeless] = useState(false);
  const [flatPaceSecPerKm, setFlatPaceSecPerKm] = useState<number>(
    DEFAULT_FLAT_PACE_SEC_PER_KM,
  );
  const [paceInvalid, setPaceInvalid] = useState(false);
  const { inspection, isInspecting, inspectionError, inspectFile } =
    useTrackFileInspection();
  const tQuality = useTranslations("conversionQuality");
  const tInspection = useTranslations("fileInspection");
  const isGpxToFit = direction.slug === "gpx-to-fit";
  const isTimelessGpxMode =
    isGpxToFit && Boolean(timelessGpx?.needsSyntheticTimestamps);
  const noGps = conversionHasNoGps(inspection, direction.target);
  const {
    pending,
    report,
    reset: resetDownload,
    acceptResponse,
    downloadPending,
    isCurrent,
  } = useConversionDownload(direction.target);

  const sourceInfo = direction.sourceInfo;
  const targetInfo = direction.targetInfo;
  const ui = direction.ui;
  const toolId = `activity_file_converter_${direction.slug}` as const;
  const trainingPlanPromptHref = buildToolAppUrl({
    locale: lang,
    toolId,
    ctaPlacement: "post_conversion_prompt",
    destination: "ai_coach",
    intent: "training-plan",
  });

  const onSubmit = useCallback(async () => {
    const startedAt = performance.now();
    trackToolEvent("tool_started", toolId, {
      action: "convert_file",
      source_format: direction.source,
      output_format: direction.target,
      ...fileAnalyticsProperties(file),
    });

    if (!file) {
      setError(ui.noFile);
      trackToolEvent("tool_failed", toolId, {
        action: "convert_file",
        error_code: "file_missing",
        source_format: direction.source,
        output_format: direction.target,
      });
      return;
    }

    if (isTimelessGpxMode && timelessGpx) {
      if (paceInvalid) return;
      resetDownload();
      setError(null);
      setDownloadName(null);
      setIsSubmitting(true);
      try {
        const result = convertParsedTimelessGpxToFit(timelessGpx, {
          flatPaceSecPerKm,
        });
        const filename = `${file.name.replace(/\.[^.]+$/, "")}.fit`;
        const blob = new Blob([result.bytes.slice().buffer], {
          type: "application/octet-stream",
        });
        downloadConversionBlob(blob, filename);
        setDownloadName(filename);
        const successProperties = {
          action: "convert_file",
          conversion: direction.slug,
          source_format: direction.source,
          target_format: direction.target,
          tool: "activity_file_direction_converter",
          ...fileAnalyticsProperties(file),
        };
        trackToolEvent("tool_completed", toolId, {
          action: "convert_file",
          duration_ms: elapsedMilliseconds(startedAt),
          source_format: direction.source,
          output_format: direction.target,
          ...fileAnalyticsProperties(file),
        });
        trackToolEvent("tool_exported", toolId, {
          action: "convert_file",
          export_format: direction.target,
        });
        trackMarketingEvent("converter_training_plan_prompt_shown", {
          ...successProperties,
          filename_extension: direction.target,
        });
        setTrainingPlanPromptOpen(true);
      } catch (e) {
        const message = e instanceof Error ? e.message : ui.convertFailed;
        setError(message);
        trackToolEvent("tool_failed", toolId, {
          action: "convert_file",
          duration_ms: elapsedMilliseconds(startedAt),
          error_code: "response_invalid",
          source_format: direction.source,
          output_format: direction.target,
          ...fileAnalyticsProperties(file),
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (isInspecting || isCheckingTimeless) return;
    if (inspectionError) {
      setError(inspectionError);
      return;
    }

    if (noGps) return;
    const conversionRequestId = resetDownload();

    setError(null);
    setDownloadName(null);
    setIsSubmitting(true);

    const url = `${DOCS_BROWSER_API_BASE_URL}/public/convert`;
    const clientTraceId = createClientTraceId("converterdir");
    const formData = new FormData();
    formData.append("files", file, file.name);
    formData.append("type", direction.target);
    formData.append("sourceType", direction.source);

    try {
      const res = await fetch(url, {
        method: "POST",
        body: formData,
        headers: {
          "x-lang": lang,
          "x-client-trace-id": clientTraceId,
        },
      });

      if (!res.ok) {
        throw await buildToolRequestError(
          res,
          res.status >= 500
            ? tQuality("serviceFailed")
            : ui.requestFailed.replace("{status}", String(res.status)),
          clientTraceId,
        );
      }

      const headerName = parseFilenameFromContentDisposition(
        res.headers.get("content-disposition"),
      );
      const fallbackName = `${file.name.replace(/\.[^.]+$/, "")}.${direction.target}`;
      const filename = headerName || fallbackName;

      await acceptResponse(
        res,
        filename,
        conversionRequestId,
        (hasWarnings) => {
          setDownloadName(filename);
          const successProperties = {
            action: "convert_file",
            conversion: direction.slug,
            source_format: direction.source,
            target_format: direction.target,
            tool: "activity_file_direction_converter",
            ...fileAnalyticsProperties(file),
          };
          trackToolEvent("tool_completed", toolId, {
            action: "convert_file",
            duration_ms: elapsedMilliseconds(startedAt),
            source_format: direction.source,
            output_format: direction.target,
            ...fileAnalyticsProperties(file),
          });
          trackToolEvent("tool_exported", toolId, {
            action: "convert_file",
            export_format: direction.target,
          });
          if (!hasWarnings) {
            trackMarketingEvent("converter_training_plan_prompt_shown", {
              ...successProperties,
              filename_extension: direction.target,
            });
            setTrainingPlanPromptOpen(true);
          }
        },
      );
    } catch (e) {
      if (!isCurrent(conversionRequestId)) return;
      const errorInfo = getErrorDebugInfo(e);
      const requestErrorInfo = getToolRequestErrorMeta(e);
      const isFileInputError = isFileInputToolRequestError(e);
      const reason =
        e instanceof TypeError
          ? "network"
          : isFileInputError
            ? "file_input"
            : "server_or_parse";

      console[isFileInputError ? "warn" : "error"](
        "[tool_failed] activity_file_direction_converter.convert_file",
        {
          action: "convert_file",
          conversion: direction.slug,
          endpoint: url,
          reason,
          source_format: direction.source,
          target_format: direction.target,
          tool: "activity_file_direction_converter",
          ...fileAnalyticsProperties(file),
          ...errorInfo,
          ...requestErrorInfo,
        },
      );

      trackToolEvent("tool_failed", toolId, {
        action: "convert_file",
        duration_ms: elapsedMilliseconds(startedAt),
        error_code: isFileInputError
          ? "invalid_file"
          : e instanceof TypeError
            ? "request_failed"
            : "response_invalid",
        source_format: direction.source,
        output_format: direction.target,
        ...fileAnalyticsProperties(file),
      });
      const message =
        e instanceof TypeError
          ? ui.network
          : e instanceof Error
            ? e.message
            : ui.convertFailed;
      const ref =
        e instanceof ToolRequestError
          ? e.meta.clientTraceId || clientTraceId
          : clientTraceId;
      setError(appendErrorReference(message, ref, tQuality("reference")));
    } finally {
      if (isCurrent(conversionRequestId)) setIsSubmitting(false);
    }
  }, [
    direction,
    file,
    flatPaceSecPerKm,
    inspectionError,
    isCheckingTimeless,
    isInspecting,
    isTimelessGpxMode,
    lang,
    paceInvalid,
    timelessGpx,
    toolId,
    ui,
    noGps,
    resetDownload,
    acceptResponse,
    isCurrent,
    tQuality,
  ]);

  return (
    <ToolPageMain>
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-2 text-sm font-medium text-neutral-600 dark:text-neutral-300"
      >
        <Link
          href={withLocalePath(lang, "/tools")}
          className="hover:text-emerald-700 dark:hover:text-emerald-200"
        >
          {ui.tools}
        </Link>
        <span aria-hidden="true">/</span>
        <Link
          href={withLocalePath(lang, "/converter")}
          className="hover:text-emerald-700 dark:hover:text-emerald-200"
        >
          {ui.gpxConverter}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-neutral-950 dark:text-white">
          {direction.label}
        </span>
      </nav>

      <ToolHero
        badge={ui.badge}
        title={direction.title}
        subtitle={direction.subtitle}
        primary={{ href: "#converter", label: ui.primary }}
        secondary={{
          href: "#other-tools",
          label: ui.secondary,
        }}
        visual={
          <section id="converter" className={layout.form}>
            <div className="flex flex-col gap-2">
              <div>
                <h2 className={layout.formTitle}>{direction.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {ui.converterDescription}
                </p>
              </div>
              <div className={layout.conversionDirection}>
                <span>{sourceInfo.label}</span>
                <ArrowRight className="size-4" aria-hidden />
                <span>{targetInfo.label}</span>
              </div>
            </div>

            <div className="space-y-6">
              <ToolFileDropzone
                pickStrong={ui.pickStrong}
                pickRest={ui.pickRest}
                supported={ui.supported}
                file={file}
                accept={sourceInfo.accept}
                trackingTool={`activity_file_converter_${direction.slug}`}
                dropzoneAria={ui.uploadAria}
                supportedId={`${direction.slug}-upload-supported`}
                removeFileAria={
                  file
                    ? ui.removeFileAria.replace("{filename}", file.name)
                    : undefined
                }
                onFileChange={(nextFile) => {
                  const checkId = timelessCheckIdRef.current + 1;
                  timelessCheckIdRef.current = checkId;
                  resetDownload();
                  setIsSubmitting(false);
                  setFile(nextFile);
                  setError(null);
                  setDownloadName(null);
                  setTrainingPlanPromptOpen(false);
                  setTimelessGpx(null);
                  setPaceInvalid(false);
                  setFlatPaceSecPerKm(DEFAULT_FLAT_PACE_SEC_PER_KM);
                  if (isGpxToFit && nextFile) {
                    setIsCheckingTimeless(true);
                    void nextFile
                      .text()
                      .then((text) => {
                        if (timelessCheckIdRef.current !== checkId) return;
                        const parsed = parseGpxForTimelessFit(text);
                        setTimelessGpx(
                          parsed?.needsSyntheticTimestamps ? parsed : null,
                        );
                      })
                      .catch(() => {
                        if (timelessCheckIdRef.current !== checkId) return;
                        setTimelessGpx(null);
                      })
                      .finally(() => {
                        if (timelessCheckIdRef.current === checkId) {
                          setIsCheckingTimeless(false);
                        }
                      });
                  } else {
                    setIsCheckingTimeless(false);
                  }
                  void inspectFile(nextFile);
                }}
              />
              {ui.uploadNote ? (
                <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                  {ui.uploadNote}
                </p>
              ) : null}

              {isTimelessGpxMode &&
              timelessGpx &&
              (inspectionError || (!inspection && !isInspecting)) ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {tInspection("recognized", { format: "GPX" })}
                  </span>
                  <span className="font-mono text-neutral-500 dark:text-neutral-400">
                    {tInspection("activity", {
                      activities: 1,
                      laps: 1,
                      points: timelessGpx.pointCount,
                    })}
                  </span>
                </div>
              ) : (
                <TrackFileInspectionStatus
                  inspection={inspection}
                  isInspecting={isInspecting}
                  error={inspectionError}
                />
              )}

              {isTimelessGpxMode && timelessGpx && timelessGpxCopy ? (
                <TimelessGpxPacePanel
                  copy={timelessGpxCopy}
                  parsed={timelessGpx}
                  flatPaceSecPerKm={flatPaceSecPerKm}
                  onFlatPaceChange={setFlatPaceSecPerKm}
                  onPaceValidityChange={setPaceInvalid}
                />
              ) : null}

              {!report && !isTimelessGpxMode ? (
                <ConversionInputNotice
                  inspection={inspection}
                  targetFormat={direction.target}
                />
              ) : null}
              {report ? (
                <ConversionReviewNotice
                  report={report}
                  awaitingConfirmation={Boolean(pending)}
                  onDownload={downloadPending}
                  onCancel={() => {
                    resetDownload();
                  }}
                />
              ) : null}

              <div className="space-y-3 pt-2">
                {error ? (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="flex items-start gap-2 rounded-compact border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-300"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    {error}
                  </div>
                ) : null}
                <div className="flex justify-end">
                  <ToolActionButton
                    intent="primary"
                    fullWidth
                    type="button"
                    disabled={
                      isTimelessGpxMode
                        ? isSubmitting || paceInvalid
                        : isSubmitting ||
                          isInspecting ||
                          isCheckingTimeless ||
                          Boolean(inspectionError) ||
                          noGps ||
                          Boolean(pending)
                    }
                    ref={convertButtonRef}
                    onClick={onSubmit}
                    aria-label={ui.convertAria}
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 size-4 animate-spin" />
                        {ui.converting}
                      </>
                    ) : (
                      <>
                        <Download className="mr-2 size-4" />
                        {ui.convertTo}
                      </>
                    )}
                  </ToolActionButton>
                </div>
              </div>

              {downloadName && !report ? (
                <div
                  aria-live="polite"
                  className="rounded-compact border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300"
                >
                  {ui.success.replace("{filename}", downloadName)}
                </div>
              ) : null}
            </div>
            <p className="text-center text-xs leading-5 text-muted-foreground">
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
          </section>
        }
      >
        <ToolProductPreview lang={lang} kind="files" />
      </ToolHero>

      <ToolSection id="how-to" title={ui.howToTitle}>
        <div className="grid gap-3 md:grid-cols-3">
          {direction.howTo.map((step, index) => (
            <ToolCard key={step}>
              <div className="mb-3 grid size-8 place-items-center rounded-compact bg-neutral-950 font-mono text-sm font-black text-white dark:bg-white dark:text-neutral-950">
                {index + 1}
              </div>
              <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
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
            className="overflow-x-auto rounded-compact border border-neutral-200 dark:border-border"
          >
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-100 dark:border-border dark:bg-muted">
                  <th className="px-4 py-2.5 font-semibold text-neutral-900 dark:text-white">
                    {direction.preserved.fieldLabel}
                  </th>
                  <th className="px-4 py-2.5 font-semibold text-neutral-900 dark:text-white">
                    {direction.preserved.statusLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {direction.preserved.rows.map((row) => (
                  <tr
                    key={row.field}
                    className="border-b border-neutral-200 last:border-0 dark:border-border"
                  >
                    <th className="px-4 py-3 font-medium text-neutral-900 dark:text-white">
                      {row.field}
                    </th>
                    <td className="px-4 py-3 text-neutral-700 dark:text-neutral-300">
                      {row.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableRegion>
          {direction.preserved.footnote ? (
            <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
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
                <h3 className="text-sm font-semibold text-neutral-950 dark:text-white">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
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
            <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {direction.comparison.body}
            </p>
            {direction.comparison.courseNote ? (
              <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {direction.comparison.courseNote}{" "}
                <Link
                  href={withLocalePath(lang, "/fit-course-converter")}
                  className="font-semibold text-emerald-800 underline-offset-2 hover:underline dark:text-emerald-200"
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
            <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {sourceInfo.description}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {direction.sourceDescription}
            </p>
          </ToolCard>
        </ToolSection>

        <ToolSection id="target-file" title={ui.targetTitle}>
          <ToolCard>
            <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {targetInfo.description}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {direction.targetDescription}
            </p>
          </ToolCard>
        </ToolSection>
      </div>

      <ToolFaqSection id="faq" title={ui.faqTitle} items={direction.faq} />

      <div className={layout.bleed}>
        <CalculatorPromo
          lang={lang}
          toolId={toolId}
          namespace="toolExperience.files.promo"
        />
      </div>

      <TrainingPlanAfterConvertDialog
        invokerRef={convertButtonRef}
        appHref={trainingPlanPromptHref}
        copy={ui.trainingPlanPrompt}
        lang={lang}
        open={trainingPlanPromptOpen}
        onClose={() => setTrainingPlanPromptOpen(false)}
        toolId={toolId}
        eventProperties={{
          conversion: direction.slug,
          source_format: direction.source,
          target_format: direction.target,
          tool: "activity_file_direction_converter",
          ...fileAnalyticsProperties(file),
        }}
      />
    </ToolPageMain>
  );
}
