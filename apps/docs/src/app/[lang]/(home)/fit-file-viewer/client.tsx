"use client";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";

import Link from "next/link";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  CircleAlert,
  ExternalLink,
  X,
  Github,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { ClimbIcon } from "@/components/icons/client-icons";
import { useTranslations } from "next-intl";
import { downloadConversionBlob } from "@/lib/conversion-download";
import { createViewerWorker } from "./fit-worker-client";
import {
  FitDownloadFeedback,
  firstViewerDownload,
} from "./components/fit-download-feedback";
import { FitResultWorkbench } from "./components/fit-result-workbench";
import type { FitFileViewerPageMessages } from "./fit-view-copy";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import layout from "@/components/calculators/tool-page.module.css";
import { TopographicPageHero } from "@/components/TopographicPageHero";
import { TrackedLink } from "@/components/TrackedLink";
import { cn } from "@/lib/cn";
import { elapsedMilliseconds } from "@/lib/tool-analytics";
import {
  bucketDurationMs,
  bucketMessageGroupCount,
  bucketPointCount,
  bucketRecordCount,
  buildFitViewerAppUrl,
  classifyFitParseError,
  createIntentDeduper,
  safeFitFileProperties,
  sanitizeFitMessageGroup,
  sanitizeFitSport,
  toAnalyticsFitTab,
  trackFitViewerEvent,
  type FitEntrySource,
  type FitInputMethod,
} from "@/lib/fit-viewer-telemetry";
import { withLocalePath } from "@/lib/locale-url";
import {
  MAX_FIT_FILE_BYTES,
  type FitViewModel,
  type FitExportFormat,
  type ChartRange,
  type FitWorkerResponse,
} from "./fit-view-model";
import { createScenicSampleFitFile } from "./sample-fit-generator";
import {
  consumeFitViewerHandoff,
  FIT_VIEWER_HANDOFF_PARAM,
} from "@/lib/fit-viewer-handoff";

const SAMPLE_FIT_PUBLIC_PATH = "/samples/tour-du-mont-blanc-170k-sample.fit";
const SAMPLE_FIT_DISPLAY_NAME = "Tour-du-Mont-Blanc-170K-sample.fit";

type ViewerWorker = ReturnType<typeof createViewerWorker>;
type InputAction = "inspect_file" | "try_sample_fit" | "handoff_fit";

function UploadWorkspace({
  copy,
  openFilePicker,
  onTrySample,
  feedback,
  isParsing,
}: {
  copy: FitFileViewerPageMessages;
  openFilePicker: () => void;
  onTrySample: () => void;
  feedback: ReactNode;
  isParsing: boolean;
}) {
  return (
    <div className="space-y-3 sm:space-y-5">
      <div
        data-slot="file-dropzone"
        className="bg-card px-3 py-6 text-center sm:rounded-surface sm:px-10 sm:py-12 sm:shadow-card"
      >
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-surface text-foreground dark:bg-surface-strong">
          <Upload aria-hidden="true" className="size-5" />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:mt-5 sm:gap-3">
          <Button
            type="button"
            aria-describedby="fit-file-viewer-supported"
            onClick={openFilePicker}
            className="inline-flex h-auto min-h-11 max-w-full whitespace-normal items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-body font-semibold text-primary-foreground hover:opacity-90 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 sm:px-5"
          >
            {copy.upload.pickStrong}
          </Button>
          <Button
            variant="secondary"
            type="button"
            disabled={isParsing}
            onClick={onTrySample}
            className="inline-flex h-auto min-h-11 max-w-full whitespace-normal items-center justify-center gap-2 rounded-control bg-muted px-4 py-2 text-body font-medium text-foreground hover:bg-surface-pressed focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 disabled:opacity-50 sm:px-4"
          >
            <ClimbIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            {copy.buttons.trySample}
          </Button>
        </div>
        {feedback}
        {!isParsing && (
          <p className="mt-4 text-body text-muted-foreground">
            {copy.upload.pickRest}
          </p>
        )}
        <p
          id="fit-file-viewer-supported"
          className="mt-2 text-caption text-muted-foreground"
        >
          {copy.upload.supported}
        </p>
      </div>
      {/* Two balanced borderless trust cards directly below the dropzone */}
      <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
        <div className="flex h-full items-start gap-3 bg-surface p-3 sm:gap-4 sm:rounded-surface sm:p-6">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-control bg-card text-foreground shadow-card dark:bg-surface-strong dark:shadow-none sm:size-9"
          >
            <ShieldCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-subheading text-foreground">
              {copy.privacy.title}
            </h2>
            <p className="mt-2 text-body leading-6 text-muted-foreground">
              {copy.privacy.body}
            </p>
          </div>
        </div>

        <div className="flex h-full items-start gap-3 bg-surface p-3 sm:gap-4 sm:rounded-surface sm:p-6">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-control bg-muted text-foreground sm:size-9"
          >
            <ClimbIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-subheading text-foreground">
              {copy.limitations.title}
            </h2>
            <p className="mt-2 text-body leading-6 text-muted-foreground">
              {copy.limitations.body}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ViewerInfoSection({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-6">
      <div className="space-y-2">
        <h2 className="font-display text-display font-semibold tracking-tight text-foreground sm:text-3xl sm:leading-9">
          {title}
        </h2>
        {description ? (
          <p className="max-w-3xl text-body leading-7 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function FitFileViewerClient({
  lang,
  expandLabel,
  collapseLabel,
}: {
  lang: string;
  expandLabel?: string;
  collapseLabel?: string;
}) {
  const t = useTranslations("fitFileViewer");
  const tCombineHub = useTranslations("combineFitFiles.hub");
  const tCombineGpxHub = useTranslations("combineGpxFiles.hub");
  const tRepairHub = useTranslations("fitFileRepair.hub");
  const copy = t.raw("page") as FitFileViewerPageMessages;
  const [result, setResult] = useState<{
    model: FitViewModel;
    tab: "map" | "overview";
    version: number;
    entrySource: FitEntrySource;
  } | null>(null);
  const [phase, setPhase] = useState<"reading" | "parsing" | null>(null);
  const [dragging, setDragging] = useState(false);
  const [failure, setFailure] = useState<{
    file?: File;
    message: string;
    action?: InputAction;
    inputMethod?: FitInputMethod;
    repair?: boolean;
    failureId: number;
  } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [download, setDownload] = useState<{
    message: string;
    invoker: HTMLElement | null;
    format: FitExportFormat;
    entrySource: FitEntrySource;
    dialogId: number;
  } | null>(null);
  const [notice, setNotice] = useState<{
    message: string;
    failed: boolean;
  } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<ViewerWorker | null>(null);
  const candidate = useRef<ViewerWorker | null>(null);
  const requestVersion = useRef(0);
  const sessionDeduperRef = useRef(createIntentDeduper());
  const claimOnce = useCallback(
    (key: string) => sessionDeduperRef.current.claim(key),
    [],
  );
  const resultRef = useRef(result);
  useEffect(() => {
    resultRef.current = result;
  }, [result]);
  const pickerContextRef = useRef<{
    hasExisting: boolean;
    triggerSource: "upload_button" | "workbench_reset";
  }>({ hasExisting: false, triggerSource: "upload_button" });
  const dialogIdRef = useRef(0);
  const failureIdRef = useRef(0);
  const model = result?.model;
  const openFilePicker = useCallback(
    (triggerSource: "upload_button" | "workbench_reset" = "upload_button") => {
      const hasExisting = Boolean(resultRef.current);
      pickerContextRef.current = { hasExisting, triggerSource };
      trackFitViewerEvent("tool_file_picker_opened", {
        lang,
        locale: lang,
        action: hasExisting ? "reselect_file" : "select_file",
        has_existing_file: hasExisting,
        trigger_source: triggerSource,
      });
      input.current?.click();
    },
    [lang],
  );
  useEffect(() => {
    const picker = input.current;
    if (!picker) return;
    const handleCancel = () => {
      const hasExisting = Boolean(resultRef.current);
      trackFitViewerEvent("tool_file_picker_canceled", {
        lang,
        locale: lang,
        action: hasExisting ? "reselect_file" : "select_file",
        reason_code: "picker_canceled",
        has_existing_file: hasExisting,
        preserved_previous_file: hasExisting,
        trigger_source: pickerContextRef.current.triggerSource,
      });
    };
    picker.addEventListener("cancel", handleCancel);
    return () => {
      picker.removeEventListener("cancel", handleCancel);
    };
  }, [lang]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const viewedKey = `viewed:${lang}:${window.location.pathname}`;
    if (!claimOnce(viewedKey)) return;
    const hasHandoffParam = new URL(window.location.href).searchParams.has(
      FIT_VIEWER_HANDOFF_PARAM,
    );
    trackFitViewerEvent("tool_viewed", {
      lang,
      locale: lang,
      has_handoff_param: hasHandoffParam,
    });
  }, [claimOnce, lang]);
  useEffect(() => {
    const picker = input.current;
    return () => {
      // Strict Mode can replay effects after a file change during hydration.
      // Passive cleanup runs after the picker is detached on actual unmount.
      if (picker?.isConnected) return;
      requestVersion.current += 1;
      current.current?.stop();
      current.current = null;
      candidate.current?.stop();
      candidate.current = null;
    };
  }, []);
  useEffect(() => {
    if (!notice || notice.failed) return;
    const timeout = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (!failure?.repair) return;
    if (!claimOnce(`failure-repair-alert:${failure.failureId}`)) return;
    trackFitViewerEvent("tool_ui_interacted", {
      lang,
      locale: lang,
      entry_source: failure.action ?? "inspect_file",
      interaction_type: "integrity_warning_shown",
      warning_source: "parse_failure_alert",
      preserved_previous_file: Boolean(resultRef.current),
    });
  }, [claimOnce, failure, lang]);

  const inspectTargetFile = useCallback(
    async (
      targetFile: File,
      action: InputAction = "inspect_file",
      options?: { inputMethod?: FitInputMethod; isRetry?: boolean },
    ) => {
      const version = ++requestVersion.current;
      const hasExisting = Boolean(resultRef.current);
      const inputMethod: FitInputMethod =
        options?.inputMethod ??
        (action === "try_sample_fit"
          ? "sample"
          : action === "handoff_fit"
            ? "handoff"
            : "picker");
      const isRetry = Boolean(options?.isRetry);
      const fileProps = safeFitFileProperties(targetFile) ?? undefined;
      candidate.current?.stop();
      candidate.current = null;
      setFailure(null);
      setPhase(null);
      setNotice(null);
      const wrongType = !targetFile.name.toLowerCase().endsWith(".fit");
      if (wrongType || targetFile.size > MAX_FIT_FILE_BYTES) {
        const failureId = ++failureIdRef.current;
        setFailure({
          file: targetFile,
          message: wrongType ? copy.errors.extension : copy.errors.tooLarge,
          failureId,
        });
        trackFitViewerEvent("tool_failed", {
          lang,
          locale: lang,
          action: "select_file",
          entry_source: action,
          input_method: inputMethod,
          stage: "selection",
          error_code: wrongType ? "file_type_unsupported" : "file_too_large",
          error_category: "validation",
          is_reselect: hasExisting,
          is_retry: isRetry,
          preserved_previous_file: hasExisting,
          ...fileProps,
        });
        return;
      }
      const startedAt = performance.now();
      let stage: "reading" | "parsing" = "reading";
      trackFitViewerEvent("tool_started", {
        lang,
        locale: lang,
        action,
        entry_source: action,
        input_method: inputMethod,
        is_reselect: hasExisting,
        is_retry: isRetry,
        ...fileProps,
      });
      setPhase("reading");
      try {
        const buffer = await targetFile.arrayBuffer();
        if (version !== requestVersion.current) return;
        stage = "parsing";
        setPhase("parsing");
        const next = createViewerWorker();
        candidate.current = next;
        const { model } = await next.request<
          Extract<FitWorkerResponse, { type: "parsed" }>
        >(
          {
            type: "parse",
            fileName: targetFile.name,
            fileSize: targetFile.size,
            buffer,
          },
          [buffer],
        );
        if (version !== requestVersion.current) return;
        current.current?.stop();
        current.current = next;
        candidate.current = null;
        const initialTab: "map" | "overview" =
          action !== "inspect_file" && model.visualization.route3d.length
            ? "map"
            : "overview";
        setResult({
          model,
          tab: initialTab,
          version,
          entrySource: action,
        });
        setIsExporting(false);
        const durationMs = elapsedMilliseconds(startedAt);
        const hasGps = model.visualization.route3d.some(
          (point) =>
            typeof point.lat === "number" &&
            Number.isFinite(point.lat) &&
            typeof point.lon === "number" &&
            Number.isFinite(point.lon),
        );
        const hasElevation = model.visualization.trends.some(
          (point) => point.altitudeM != null,
        );
        const hasUnknownData = model.groups.some(
          (group) =>
            !group.profileDefined ||
            group.fields.some((field) => field.source === "unknown"),
        );
        trackFitViewerEvent("tool_completed", {
          lang,
          locale: lang,
          action,
          entry_source: action,
          input_method: inputMethod,
          is_reselect: hasExisting,
          is_retry: isRetry,
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
          sport: sanitizeFitSport(model.identity.sport, model.identity.subSport),
          integrity_passed: model.diagnostics.integrityPassed,
          has_decoder_errors: model.diagnostics.decoderErrors.length > 0,
          has_gps: hasGps,
          has_elevation: hasElevation,
          has_charts: model.visualization.trends.length >= 2,
          has_unknown_data: hasUnknownData,
          initial_tab: toAnalyticsFitTab(initialTab),
          point_count_bucket: bucketPointCount(
            model.visualization.route3d.length,
          ),
          record_count_bucket: bucketRecordCount(model.summary.records),
          message_group_count_bucket: bucketMessageGroupCount(
            model.groups.length,
          ),
          ...fileProps,
        });
      } catch (cause) {
        if (version !== requestVersion.current) return;
        candidate.current?.stop();
        candidate.current = null;
        const code = cause instanceof Error ? cause.message : "";
        const invalid = code === "INVALID_FIT";
        const workerFailed =
          code === "WORKER_TERMINATED" || typeof Worker === "undefined";
        const failureId = ++failureIdRef.current;
        setFailure({
          file: targetFile,
          action,
          inputMethod,
          message: invalid
            ? copy.errors.invalid
            : workerFailed
              ? copy.errors.worker
              : copy.errors.parse,
          repair: !workerFailed,
          failureId,
        });
        const durationMs = elapsedMilliseconds(startedAt);
        const { error_code, error_category } = classifyFitParseError(
          cause,
          stage,
        );
        trackFitViewerEvent("tool_failed", {
          lang,
          locale: lang,
          action,
          entry_source: action,
          input_method: inputMethod,
          stage,
          is_reselect: hasExisting,
          is_retry: isRetry,
          preserved_previous_file: Boolean(resultRef.current),
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
          error_code,
          error_category,
          ...fileProps,
        });
      } finally {
        if (version === requestVersion.current) setPhase(null);
      }
    },
    [copy.errors, lang],
  );

  const pickFirstFile = (files: FileList | null, method: "drop" | "picker") => {
    const file = files?.[0];
    const hasExisting = Boolean(resultRef.current);
    if (!file) {
      trackFitViewerEvent("tool_input_rejected", {
        lang,
        locale: lang,
        entry_source: "inspect_file",
        input_method: method,
        reason_code: "empty_file_list",
        error_category: "validation",
        has_existing_file: hasExisting,
        preserved_previous_file: hasExisting,
      });
      return;
    }
    trackFitViewerEvent("tool_file_selected", {
      lang,
      locale: lang,
      entry_source: "inspect_file",
      input_method: method,
      action: hasExisting ? "reselect_file" : "select_file",
      has_existing_file: hasExisting,
      ...safeFitFileProperties(file),
    });
    void inspectTargetFile(file, "inspect_file", {
      inputMethod: method,
      isRetry: false,
    });
  };

  const trySampleFile = useCallback(
    async (options?: { isRetry?: boolean }) => {
      const version = ++requestVersion.current;
      const isRetry = Boolean(options?.isRetry);
      const hasExisting = Boolean(resultRef.current);
      if (!isRetry) {
        trackFitViewerEvent("tool_file_selected", {
          lang,
          locale: lang,
          entry_source: "try_sample_fit",
          input_method: "sample",
          action: "try_sample_fit",
          has_existing_file: hasExisting,
        });
      }
      setFailure(null);
      setPhase("reading");
      try {
        const response = await fetch(SAMPLE_FIT_PUBLIC_PATH);
        if (!response.ok) throw new Error("SAMPLE_UNAVAILABLE");
        const sample = new File(
          [await response.arrayBuffer()],
          SAMPLE_FIT_DISPLAY_NAME,
          { type: "application/octet-stream" },
        );
        if (version === requestVersion.current)
          void inspectTargetFile(sample, "try_sample_fit", {
            inputMethod: "sample",
            isRetry,
          });
      } catch (cause) {
        if (version !== requestVersion.current) return;
        try {
          void inspectTargetFile(createScenicSampleFitFile(), "try_sample_fit", {
            inputMethod: "sample",
            isRetry,
          });
        } catch {
          setPhase(null);
          const failureId = ++failureIdRef.current;
          setFailure({
            message: copy.errors.parse,
            action: "try_sample_fit",
            inputMethod: "sample",
            failureId,
          });
          const { error_code, error_category } = classifyFitParseError(
            cause,
            "sample_load",
          );
          trackFitViewerEvent("tool_failed", {
            lang,
            locale: lang,
            action: "try_sample_fit",
            entry_source: "try_sample_fit",
            input_method: "sample",
            stage: "sample_load",
            is_retry: isRetry,
            preserved_previous_file: Boolean(resultRef.current),
            error_code,
            error_category,
          });
        }
      }
    },
    [inspectTargetFile, copy.errors.parse, lang],
  );

  const handoffPromiseRef = useRef<Promise<File | null> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!handoffPromiseRef.current) {
      const url = new URL(window.location.href);
      const handoffId = url.searchParams.get(FIT_VIEWER_HANDOFF_PARAM);
      if (!handoffId) return;

      // Clean the one-time handoff query param from the address bar immediately.
      url.searchParams.delete(FIT_VIEWER_HANDOFF_PARAM);
      const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, "", cleanUrl);
      handoffPromiseRef.current = consumeFitViewerHandoff(handoffId);
    }

    let cancelled = false;
    const version = requestVersion.current;
    void handoffPromiseRef.current.then((file) => {
      if (cancelled || version !== requestVersion.current) return;
      handoffPromiseRef.current = null;
      const hasExisting = Boolean(resultRef.current);
      if (file) {
        trackFitViewerEvent("tool_file_selected", {
          lang,
          locale: lang,
          entry_source: "handoff_fit",
          input_method: "handoff",
          action: "handoff_fit",
          has_existing_file: hasExisting,
          ...safeFitFileProperties(file),
        });
        void inspectTargetFile(file, "handoff_fit", {
          inputMethod: "handoff",
          isRetry: false,
        });
      } else {
        const failureId = ++failureIdRef.current;
        setFailure({ message: copy.errors.noFile, failureId });
        trackFitViewerEvent("tool_failed", {
          lang,
          locale: lang,
          action: "handoff_fit",
          entry_source: "handoff_fit",
          input_method: "handoff",
          stage: "selection",
          error_code: "file_missing",
          error_category: "handoff",
          preserved_previous_file: hasExisting,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [inspectTargetFile, copy.errors.noFile, lang]);

  const loadChart = useCallback(async (range: ChartRange) => {
    if (!current.current) throw new Error("NO_FILE");
    const response = await current.current.request<
      Extract<FitWorkerResponse, { type: "chart" }>
    >({ type: "chart", range });
    return response.points;
  }, []);

  const loadMessageRows = useCallback(
    async (
      group: string,
      query: string,
      page: number,
      pageSize: number,
      includeUnknownData: boolean,
    ) => {
      if (!current.current) throw new Error("NO_FILE");
      const response = await current.current.request<
        Extract<FitWorkerResponse, { type: "page" }>
      >({
        type: "page",
        group,
        query,
        page,
        pageSize,
        includeUnknownData,
      });
      return response.result;
    },
    [],
  );

  const exportFile = useCallback(
    async (
      format: FitExportFormat,
      invoker: HTMLElement,
      group?: string,
      scope: "toolbar_menu" | "message_group_header" = "toolbar_menu",
    ) => {
      const startedAt = performance.now();
      const worker = current.current;
      if (!worker) return;
      const entrySource: FitEntrySource =
        resultRef.current?.entrySource ?? "inspect_file";
      const matchedGroup =
        format === "csv" && group
          ? resultRef.current?.model.groups.find((item) => item.key === group)
          : undefined;
      const messageGroup =
        format === "csv" && group
          ? sanitizeFitMessageGroup(group, matchedGroup?.profileDefined ?? false)
          : undefined;
      trackFitViewerEvent("tool_started", {
        lang,
        locale: lang,
        action: "export_result",
        entry_source: entrySource,
        export_format: format,
        export_scope: scope,
        message_group: messageGroup,
      });
      setIsExporting(true);
      setNotice(null);
      try {
        const response = await worker.request<
          Extract<FitWorkerResponse, { type: "export" }>
        >({
          type: "export",
          format,
          group: format === "csv" ? group : undefined,
        });
        if (worker !== current.current) return;
        downloadConversionBlob(response.blob, response.fileName);
        const message = copy.viewer.started.replace(
          "{format}",
          format.toUpperCase(),
        );
        const isFirstDownload = firstViewerDownload();
        if (isFirstDownload) {
          const dialogId = ++dialogIdRef.current;
          setDownload({
            message,
            invoker,
            format,
            entrySource,
            dialogId,
          });
        } else {
          setNotice({ message, failed: false });
        }
        const durationMs = elapsedMilliseconds(startedAt);
        trackFitViewerEvent("tool_exported", {
          lang,
          locale: lang,
          action: "export_result",
          entry_source: entrySource,
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
          export_format: format,
          export_scope: scope,
          message_group: messageGroup,
          is_first_download: isFirstDownload,
        });
      } catch {
        if (worker !== current.current) return;
        setNotice({ message: copy.viewer.failed, failed: true });
        const durationMs = elapsedMilliseconds(startedAt);
        trackFitViewerEvent("tool_failed", {
          lang,
          locale: lang,
          action: "export_result",
          entry_source: entrySource,
          stage: "export",
          duration_ms: durationMs,
          duration_bucket: bucketDurationMs(durationMs),
          error_code: "export_failed",
          error_category: "export",
          export_format: format,
          export_scope: scope,
          message_group: messageGroup,
        });
      } finally {
        if (worker === current.current) setIsExporting(false);
      }
    },
    [copy.viewer, lang],
  );

  const feedback = (
    <>
      <div
        role="status"
        aria-atomic="true"
        className="text-body text-muted-foreground"
      >
        {phase && (
          <div className="flex items-center justify-center gap-2 px-4 py-3 motion-safe:animate-in motion-safe:fade-in">
            <Loader2
              className="size-4 motion-safe:animate-spin"
              aria-hidden="true"
            />
            {phase === "reading"
              ? copy.buttons.inspecting
              : copy.viewer.parsing}
          </div>
        )}
      </div>
      {failure && (
        <Alert className="border-0 my-3 flex flex-wrap items-center gap-2 rounded-control bg-destructive-soft px-4 py-3 text-left text-body text-foreground">
          <CircleAlert
            aria-hidden="true"
            className="size-4 shrink-0 text-destructive"
          />
          {failure.file && (
            <strong className="break-all">{failure.file.name}</strong>
          )}
          <span>
            {failure.message} {model && copy.viewer.previous}
          </span>
          {failure.action && (
            <Button
              type="button"
              variant="link"
              className="min-h-9 font-medium underline underline-offset-4"
              onClick={() => {
                trackFitViewerEvent("tool_ui_interacted", {
                  lang,
                  locale: lang,
                  entry_source: failure.action,
                  interaction_type: "retry_parse",
                });
                if (failure.file) {
                  void inspectTargetFile(failure.file, failure.action, {
                    inputMethod: failure.inputMethod,
                    isRetry: true,
                  });
                } else {
                  void trySampleFile({ isRetry: true });
                }
              }}
            >
              {copy.viewer.retry}
            </Button>
          )}
          {failure.repair && (
            <Link
              prefetch={false}
              href="/fit-file-repair"
              hrefLang="en"
              className="font-medium underline underline-offset-4"
              onClick={() => {
                trackFitViewerEvent("tool_ui_interacted", {
                  lang,
                  locale: lang,
                  entry_source: failure.action ?? "inspect_file",
                  interaction_type: "repair_entry_clicked",
                  cta_source: "parse_failure_alert",
                });
              }}
            >
              {copy.viewer.repair}
            </Link>
          )}
        </Alert>
      )}
    </>
  );
  return (
    <div className={cn(layout.page, "!pt-0 !overflow-y-visible")}>
      <TopographicPageHero
        bleed
        badge={copy.badge}
        title={copy.title}
        subtitle={copy.subtitle}
        expandLabel={expandLabel}
        collapseLabel={collapseLabel}
      >
        <p className="mt-3 text-caption text-muted-foreground">
          Garmin · Coros · Wahoo · Suunto
        </p>
      </TopographicPageHero>

      <div className="relative z-10 mx-auto w-full max-w-[1132px] space-y-10 pt-2 sm:space-y-16 sm:pt-4">
        <section
          id="viewer"
          aria-label={copy.jump.viewer}
          className={cn(
            "scroll-mt-24 max-sm:-mx-4 sm:rounded-surface",
            dragging && "ring-2 ring-brand",
          )}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            pickFirstFile(event.dataTransfer.files, "drop");
          }}
        >
          <Input
            ref={input}
            type="file"
            className="hidden"
            accept=".fit,application/octet-stream"
            aria-label={copy.upload.aria}
            onChange={(event) => {
              pickFirstFile(event.target.files, "picker");
              event.target.value = "";
            }}
          />
          {result ? (
            <FitResultWorkbench
              key={result.version}
              model={result.model}
              lang={lang}
              copy={copy}
              isExporting={isExporting}
              loadChart={loadChart}
              loadRows={loadMessageRows}
              exportFile={exportFile}
              onChoose={() => openFilePicker("workbench_reset")}
              feedback={feedback}
              initialTab={result.tab}
              entrySource={result.entrySource}
              fileVersion={result.version}
              claimOnce={claimOnce}
            />
          ) : (
            <UploadWorkspace
              copy={copy}
              openFilePicker={() => openFilePicker("upload_button")}
              onTrySample={() => void trySampleFile()}
              feedback={feedback}
              isParsing={!!phase}
            />
          )}
          {download && (
            <FitDownloadFeedback
              copy={copy.viewer}
              lang={lang}
              {...download}
              claimOnce={claimOnce}
              onDismiss={() => setDownload(null)}
            />
          )}
          <div
            role="status"
            aria-atomic="true"
            className="fixed bottom-5 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2"
          >
            {notice && (
              <div className="flex items-center gap-3 rounded-control bg-primary px-4 py-3 text-body text-primary-foreground">
                {notice.message}
                <Button
                  type="button"
                  aria-label={copy.viewer.close}
                  variant="ghost"
                  size="icon"
                  className="pointer-coarse:size-11"
                  onClick={() => setNotice(null)}
                >
                  <X className="size-4" />
                </Button>
              </div>
            )}
          </div>
        </section>

        <ViewerInfoSection
          id="about"
          title={copy.about.title}
          description={copy.about.description}
        >
          <div className="grid gap-4 md:grid-cols-3">
            {copy.about.cards.map((card, index) => (
              <article
                key={card.title}
                className="rounded-surface bg-surface p-3 sm:p-6"
              >
                <div className="font-mono text-caption font-semibold tabular-nums text-brand-text">
                  0{index + 1}
                </div>
                <h3 className="mt-3 text-subheading text-foreground">
                  {card.title}
                </h3>
                <p className="mt-2 text-body leading-7 text-muted-foreground">
                  {card.body}
                </p>
              </article>
            ))}
          </div>
        </ViewerInfoSection>

        <ViewerInfoSection id="how-to" title={copy.howTo.title}>
          <ol className="divide-y divide-divider rounded-surface bg-surface px-3 py-1 sm:px-6">
            {copy.howTo.steps.map((step, index) => (
              <li
                key={step.title}
                className="grid gap-2 py-5 sm:grid-cols-[2.5rem_13rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
              >
                <span className="font-mono text-caption font-semibold tabular-nums text-brand-text">
                  0{index + 1}
                </span>
                <h3 className="text-subheading text-foreground">
                  {step.title}
                </h3>
                <p className="text-body leading-7 text-muted-foreground">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </ViewerInfoSection>

        <ViewerInfoSection id="faq" title={copy.faqTitle}>
          <Accordion type="multiple">
            {copy.faq.map((item, idx) => (
              <AccordionItem
                key={item.question}
                value={String(idx)}
                className="[&_[data-slot=accordion-content][data-state=closed]]:hidden"
              >
                <AccordionTrigger className="text-subheading">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent
                  forceMount
                  className="max-w-3xl text-body leading-7 text-muted-foreground"
                >
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </ViewerInfoSection>

        <ViewerInfoSection title={copy.source.title}>
          <div className="rounded-surface bg-surface p-3 sm:p-6">
            <p className="max-w-3xl text-body leading-7 text-muted-foreground">
              {copy.source.body}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                <a
                  href="https://github.com/garmin/fit-javascript-sdk"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 text-body font-semibold text-foreground underline decoration-divider underline-offset-4 transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Github aria-hidden="true" className="size-4" />
                  {copy.source.githubLink}
                  <ExternalLink
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                </a>
                <a
                  href="https://developer.garmin.com/fit/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 text-body font-semibold text-foreground underline decoration-divider underline-offset-4 transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copy.source.link}
                  <ExternalLink
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                  />
                </a>
              </div>
              <span className="text-caption text-muted-foreground">
                {copy.source.updated}
              </span>
            </div>
          </div>
        </ViewerInfoSection>

        {(() => {
          const relatedLinks = [
            ...(lang === "en"
              ? [
                  {
                    href: "/fit-to-csv",
                    label: copy.related.fitToCsv,
                  },
                  {
                    href: "/combine-fit-files",
                    label: tCombineHub("title"),
                  },
                  {
                    href: "/combine-gpx-files",
                    label: tCombineGpxHub("title"),
                  },
                  {
                    href: "/fit-file-repair",
                    label: tRepairHub("title"),
                  },
                ]
              : []),
            {
              href: withLocalePath(lang, "/converter"),
              label: copy.related.converter,
            },
            {
              href: withLocalePath(lang, "/fit-to-gpx"),
              label: copy.related.fitToGpx,
            },
            {
              href: withLocalePath(lang, "/gpx-to-fit"),
              label: copy.related.gpxToFit,
            },
            {
              href: withLocalePath(lang, "/fit-to-tcx"),
              label: copy.related.fitToTcx,
            },
            {
              href: withLocalePath(lang, "/tcx-to-fit"),
              label: copy.related.tcxToFit,
            },
            {
              href: withLocalePath(lang, "/tools"),
              label: copy.related.allTools,
            },
          ];
          return (
            <ViewerInfoSection title={copy.related.title}>
              <div
                className={cn(
                  "grid gap-3",
                  relatedLinks.length % 3 === 0
                    ? "sm:grid-cols-2 lg:grid-cols-3"
                    : "sm:grid-cols-2",
                )}
              >
                {relatedLinks.map((link) => (
                  <TrackedLink
                    key={link.href}
                    href={link.href}
                    eventName="related_tool_clicked"
                    eventProperties={{
                      href: link.href,
                      label: link.label,
                      location: "tool_related_links",
                    }}
                    className="group flex min-h-[4.25rem] items-center justify-between gap-4 rounded-card bg-surface px-3 py-3 text-body sm:px-5 sm:py-4 font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 leading-6">{link.label}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                    />
                  </TrackedLink>
                ))}
              </div>
            </ViewerInfoSection>
          );
        })()}

        <div className={layout.bleed}>
          <CalculatorPromo
            lang={lang}
            toolId="fit_file_viewer"
            namespace="toolExperience.files.promo"
            appHref={buildFitViewerAppUrl({
              lang,
              ctaSource: "footer_promo",
            })}
            suppressToolViewed
            ctaSource="footer_promo"
          />
        </div>
      </div>
    </div>
  );
}
