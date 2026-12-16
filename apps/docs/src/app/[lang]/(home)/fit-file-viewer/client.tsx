"use client";

import { ToolActionButton } from "@/components/ToolActionButton";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CircleAlert,
  ExternalLink,
  Github,
  Loader2,
  Mountain,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { FitResultWorkbench } from "./components/fit-result-workbench";
import type { FitFileViewerPageMessages } from "./fit-view-copy";
import {
  ToolFaqSection,
  ToolRelatedLinks,
  ToolSection,
} from "@/components/ToolPageLayout";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import layout from "@/components/calculators/tool-page.module.css";
import { ToolFileDropzone } from "@/components/ToolClientControls";
import { cn } from "@/lib/cn";
import { fileAnalyticsProperties } from "@/lib/analytics";
import { elapsedMilliseconds, trackToolEvent } from "@/lib/tool-analytics";
import { withLocalePath } from "@/lib/locale-url";
import {
  MAX_FIT_FILE_BYTES,
  type FitViewModel,
  type FitWorkerRequest,
  type FitWorkerRequestPayload,
  type FitWorkerResponse,
} from "./fit-view-model";
import { createScenicSampleFitFile } from "./sample-fit-generator";

const SAMPLE_FIT_PUBLIC_PATH = "/samples/tour-du-mont-blanc-170k-sample.fit";
const SAMPLE_FIT_DISPLAY_NAME = "Tour-du-Mont-Blanc-170K-sample.fit";

type PendingWorkerRequest = {
  resolve: (response: FitWorkerResponse) => void;
  reject: (error: Error) => void;
};

function downloadText(content: string, mimeType: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function TopographicToolBanner({
  badge,
  title,
  subtitle,
}: {
  badge: string;
  title: string;
  subtitle: string;
}) {
  const atmosphereMask = {
    maskImage:
      "linear-gradient(to bottom, transparent 0%, black 16%, black 54%, transparent 100%)",
    WebkitMaskImage:
      "linear-gradient(to bottom, transparent 0%, black 16%, black 54%, transparent 100%)",
  } as const;

  return (
    <header className={cn(layout.bleed, "relative overflow-visible")}>
      {/* Seamless atmospheric backdrop layer extending smoothly past the banner with zero hard seam */}
      <div
        aria-hidden="true"
        style={atmosphereMask}
        className="pointer-events-none absolute -top-6 right-0 -bottom-24 left-0 overflow-hidden"
      >
        {/* Whisper-soft emerald radial ambient glow */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_62%_72%_at_50%_18%,rgba(16,185,129,0.085),transparent_72%)] dark:bg-[radial-gradient(ellipse_62%_72%_at_50%_18%,rgba(16,185,129,0.14),transparent_72%)]" />

        {/* Delicate topographic contour-line SVG background texture on left & right flanks */}
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 size-full text-neutral-900/[0.055] dark:text-white/[0.055]"
        >
          <g fill="none" stroke="currentColor" strokeWidth="1.25">
            {/* Left alpine contour rings */}
            <path d="M-80 310 C 30 245, 85 138, 175 90 C 260 44, 330 78, 365 152 C 400 226, 345 322, 250 370" />
            <path d="M-100 278 C 5 208, 65 104, 165 54 C 265 4, 355 46, 398 134 C 440 222, 380 332, 275 390" />
            <path d="M-60 338 C 52 280, 108 178, 188 132 C 258 92, 308 122, 332 180 C 355 238, 312 316, 225 356" />
            <path d="M-30 362 C 75 312, 134 218, 200 178 C 255 146, 286 168, 300 214 C 314 258, 276 314, 200 345" />
            <path d="M12 378 C 98 340, 158 258, 212 226 C 250 204, 266 220, 270 250 C 274 282, 244 318, 184 342" />
            {/* Right alpine contour rings */}
            <path d="M1070 382 C 1020 288, 1065 166, 1155 104 C 1245 42, 1365 66, 1490 144" />
            <path d="M1030 398 C 975 290, 1025 152, 1130 78 C 1235 4, 1375 32, 1515 120" />
            <path d="M1112 368 C 1068 286, 1106 186, 1184 134 C 1262 84, 1365 104, 1475 174" />
            <path d="M1156 356 C 1118 288, 1148 210, 1212 168 C 1276 126, 1362 142, 1456 202" />
            <path d="M1204 346 C 1172 294, 1196 234, 1244 202 C 1292 170, 1358 184, 1435 232" />
          </g>
        </svg>
      </div>

      <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-8 pb-6 text-center sm:px-6 sm:pt-11 sm:pb-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/[0.08] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400"
          />
          {badge}
        </div>

        <h1 className="mt-3.5 font-display text-3xl font-bold tracking-tight text-neutral-950 sm:text-5xl dark:text-white">
          {title}
        </h1>

        <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-neutral-600 sm:text-base dark:text-neutral-300">
          {subtitle}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
          <span>Garmin · Coros · Wahoo · Suunto</span>
          <span aria-hidden="true" className="opacity-40">
            /
          </span>
          <span>.fit</span>
          <span aria-hidden="true" className="opacity-40">
            /
          </span>
          <span>≤ 25 MB</span>
        </div>
      </div>
    </header>
  );
}

function UploadWorkspace({
  file,
  error,
  isParsing,
  copy,
  onFileChange,
  onTrySample,
  onReset,
}: {
  file: File | null;
  error: string | null;
  isParsing: boolean;
  copy: FitFileViewerPageMessages;
  onFileChange: (file: File | null) => void;
  onTrySample: () => void;
  onReset: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-surface border border-neutral-200/80 bg-secondary dark:border-border">
        <div className="p-5 sm:p-6">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h2
              id="fit-upload-title"
              className="text-base font-bold text-neutral-950 dark:text-white"
            >
              {copy.upload.label}
            </h2>
            {isParsing ? (
              <span
                aria-live="polite"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
              >
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
                {copy.buttons.inspecting}
              </span>
            ) : null}
          </div>

          <ToolFileDropzone
            pickStrong={copy.upload.pickStrong}
            pickRest={copy.upload.pickRest}
            supported={copy.upload.supported}
            file={file}
            accept=".fit,application/octet-stream"
            dropzoneAria={copy.upload.aria}
            removeFileAria={copy.upload.remove}
            supportedId="fit-file-viewer-supported"
            trackingTool="fit_file_viewer"
            selectedLayout="inside"
            onFileChange={onFileChange}
          />

          {error ? (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-4 flex items-start gap-2 rounded-compact border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              {error}
            </div>
          ) : null}

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
            <ToolActionButton
              intent="quiet"
              type="button"
              onClick={onTrySample}
              disabled={isParsing}
            >
              <Mountain aria-hidden="true" className="size-3.5" />
              {copy.buttons.trySample}
            </ToolActionButton>
            {file || error ? (
              <ToolActionButton
                intent="quiet"
                type="button"
                onClick={onReset}
                disabled={isParsing}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                {copy.buttons.reset}
              </ToolActionButton>
            ) : null}
          </div>
        </div>

        {isParsing ? (
          <div
            aria-hidden="true"
            className="border-t border-neutral-200 bg-neutral-50 px-5 py-2.5 dark:border-border dark:bg-white/[0.02]"
          >
            <div className="h-1.5 overflow-hidden rounded-xs bg-neutral-200 dark:bg-white/[0.08]">
              <div className="h-full w-2/5 animate-pulse rounded-xs bg-emerald-500 motion-reduce:animate-none dark:bg-emerald-400" />
            </div>
          </div>
        ) : null}
      </div>

      {/* Two clean horizontal trust cards directly below the upload box */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex gap-3 rounded-surface border border-neutral-200/80 bg-secondary/70 p-4 sm:p-5 dark:border-border dark:bg-secondary/60">
          <ShieldCheck
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-emerald-700 dark:text-emerald-300"
          />
          <div>
            <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
              {copy.privacy.title}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              {copy.privacy.body}
            </p>
          </div>
        </div>

        <div className="flex gap-3 rounded-surface border border-neutral-200/80 bg-secondary/70 p-4 sm:p-5 dark:border-border dark:bg-secondary/60">
          <Mountain
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-neutral-600 dark:text-neutral-300"
          />
          <div>
            <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
              {copy.limitations.title}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              {copy.limitations.body}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FitFileViewerClient({ lang }: { lang: string }) {
  const t = useTranslations("fitFileViewer");
  const tCombineHub = useTranslations("combineFitFiles.hub");
  const tCombineGpxHub = useTranslations("combineGpxFiles.hub");
  const tRepairHub = useTranslations("fitFileRepair.hub");
  const copy = t.raw("page") as FitFileViewerPageMessages;
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState<FitViewModel | null>(null);
  const [initialTab, setInitialTab] = useState<"overview" | "map">("overview");
  const [isParsing, setIsParsing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const nextRequestId = useRef(1);
  const requestVersion = useRef(0);
  const pending = useRef(new Map<number, PendingWorkerRequest>());

  const rejectPending = useCallback((message: string) => {
    for (const request of pending.current.values()) {
      request.reject(new Error(message));
    }
    pending.current.clear();
  }, []);

  const stopWorker = useCallback(
    (message: string) => {
      workerRef.current?.terminate();
      workerRef.current = null;
      rejectPending(message);
    },
    [rejectPending],
  );

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const nextWorker = new Worker(
      new URL("./fit-view-worker.ts", import.meta.url),
      {
        type: "module",
        name: "fit-file-viewer",
      },
    );
    nextWorker.onmessage = (event: MessageEvent<FitWorkerResponse>) => {
      const request = pending.current.get(event.data.id);
      if (!request) return;
      pending.current.delete(event.data.id);
      if (event.data.type === "error") {
        request.reject(new Error(event.data.message));
      } else {
        request.resolve(event.data);
      }
    };
    nextWorker.onerror = () => {
      if (workerRef.current !== nextWorker) return;
      requestVersion.current += 1;
      rejectPending(copy.errors.worker);
      nextWorker.terminate();
      workerRef.current = null;
      setModel(null);
      setError(copy.errors.worker);
      setIsParsing(false);
      setIsExporting(false);
    };
    workerRef.current = nextWorker;
    return nextWorker;
  }, [copy.errors.worker, rejectPending]);

  useEffect(() => {
    const requests = pending.current;
    return () => {
      requestVersion.current += 1;
      workerRef.current?.terminate();
      workerRef.current = null;
      for (const request of requests.values()) {
        request.reject(new Error("WORKER_TERMINATED"));
      }
      requests.clear();
    };
  }, []);

  const requestWorker = useCallback(
    <T extends FitWorkerResponse>(
      request: FitWorkerRequestPayload,
      transfer: Transferable[] = [],
    ) => {
      const id = nextRequestId.current++;
      return new Promise<T>((resolve, reject) => {
        pending.current.set(id, {
          resolve: (response) => resolve(response as T),
          reject,
        });
        try {
          ensureWorker().postMessage(
            { ...request, id } as FitWorkerRequest,
            transfer,
          );
        } catch (cause) {
          pending.current.delete(id);
          reject(
            cause instanceof Error ? cause : new Error("WORKER_POST_FAILED"),
          );
        }
      });
    },
    [ensureWorker],
  );

  const reset = useCallback(() => {
    requestVersion.current += 1;
    setFile(null);
    setModel(null);
    setInitialTab("overview");
    setError(null);
    setIsParsing(false);
    setIsExporting(false);
    stopWorker("RESET");
  }, [stopWorker]);

  const inspectTargetFile = useCallback(
    async (
      targetFile: File | null,
      options: { action?: string; defaultTab?: "overview" | "map" } = {},
    ) => {
      const action = options.action ?? "inspect_file";
      const startedAt = performance.now();
      const version = requestVersion.current + 1;
      requestVersion.current = version;
      trackToolEvent("tool_started", "fit_file_viewer", {
        action,
        ...fileAnalyticsProperties(targetFile),
      });
      if (!targetFile) {
        setError(copy.errors.noFile);
        trackToolEvent("tool_failed", "fit_file_viewer", {
          action,
          error_code: "file_missing",
        });
        return;
      }
      setError(null);
      setIsParsing(true);
      setModel(null);
      setInitialTab(options.defaultTab ?? "overview");
      try {
        const buffer = await targetFile.arrayBuffer();
        if (requestVersion.current !== version) return;
        const response = await requestWorker<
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
        if (requestVersion.current !== version) return;
        setModel(response.model);
        trackToolEvent("tool_completed", "fit_file_viewer", {
          action,
          duration_ms: elapsedMilliseconds(startedAt),
          ...fileAnalyticsProperties(targetFile),
        });
      } catch (cause) {
        if (requestVersion.current !== version) return;
        const message = cause instanceof Error ? cause.message : "";
        const errorCode =
          message === "INVALID_FIT" ? "invalid_file" : "parse_failed";
        setError(
          message === "INVALID_FIT" ? copy.errors.invalid : copy.errors.parse,
        );
        trackToolEvent("tool_failed", "fit_file_viewer", {
          action,
          duration_ms: elapsedMilliseconds(startedAt),
          error_code: errorCode,
          ...fileAnalyticsProperties(targetFile),
        });
      } finally {
        if (requestVersion.current === version) setIsParsing(false);
      }
    },
    [copy.errors, requestWorker],
  );

  const onFileChange = useCallback(
    (nextFile: File | null) => {
      requestVersion.current += 1;
      setModel(null);
      setError(null);
      setIsParsing(false);
      setIsExporting(false);
      stopWorker("FILE_CHANGED");
      if (!nextFile) {
        setFile(null);
        return;
      }
      if (!nextFile.name.toLocaleLowerCase().endsWith(".fit")) {
        setFile(null);
        setError(copy.errors.extension);
        trackToolEvent("tool_failed", "fit_file_viewer", {
          action: "select_file",
          error_code: "file_type_unsupported",
          ...fileAnalyticsProperties(nextFile),
        });
        return;
      }
      if (nextFile.size > MAX_FIT_FILE_BYTES) {
        setFile(null);
        setError(copy.errors.tooLarge);
        trackToolEvent("tool_failed", "fit_file_viewer", {
          action: "select_file",
          error_code: "file_too_large",
          ...fileAnalyticsProperties(nextFile),
        });
        return;
      }
      setFile(nextFile);
      // Immediately decode and open the selected/dropped FIT file — zero extra button click!
      void inspectTargetFile(nextFile, {
        action: "inspect_file",
        defaultTab: "overview",
      });
    },
    [copy.errors.extension, copy.errors.tooLarge, inspectTargetFile, stopWorker],
  );

  const trySampleFile = useCallback(async () => {
    const loadVersion = ++requestVersion.current;
    setError(null);
    setModel(null);
    setIsParsing(true);
    let sample: File;
    try {
      const response = await fetch(SAMPLE_FIT_PUBLIC_PATH);
      if (!response.ok) {
        throw new Error(`HTTP_${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      sample = new File([buffer], SAMPLE_FIT_DISPLAY_NAME, {
        type: "application/octet-stream",
      });
    } catch {
      sample = createScenicSampleFitFile();
    }
    if (requestVersion.current !== loadVersion) return;
    setFile(sample);
    await inspectTargetFile(sample, {
      action: "try_sample_fit",
      defaultTab: "map",
    });
  }, [inspectTargetFile]);

  const loadMessageRows = useCallback(
    async (
      group: string,
      query: string,
      page: number,
      pageSize: number,
      includeUnknownData: boolean,
    ) => {
      const response = await requestWorker<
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
    [requestWorker],
  );

  const exportFile = useCallback(
    async (format: "csv" | "json", group?: string) => {
      const startedAt = performance.now();
      const version = requestVersion.current;
      trackToolEvent("tool_started", "fit_file_viewer", {
        action: "export_result",
        export_format: format,
      });
      setIsExporting(true);
      setError(null);
      try {
        const response = await requestWorker<
          Extract<FitWorkerResponse, { type: "export" }>
        >({
          type: "export",
          format,
          group: format === "csv" ? group : undefined,
        });
        if (requestVersion.current !== version) return;
        downloadText(response.content, response.mimeType, response.fileName);
        trackToolEvent("tool_exported", "fit_file_viewer", {
          action: "export_result",
          duration_ms: elapsedMilliseconds(startedAt),
          export_format: format,
        });
      } catch {
        if (requestVersion.current !== version) return;
        setError(copy.errors.parse);
        trackToolEvent("tool_failed", "fit_file_viewer", {
          action: "export_result",
          duration_ms: elapsedMilliseconds(startedAt),
          error_code: "export_failed",
          export_format: format,
        });
      } finally {
        if (requestVersion.current === version) setIsExporting(false);
      }
    },
    [copy.errors.parse, requestWorker],
  );

  return (
    <div className={cn(layout.page, "!pt-0")}>
      <TopographicToolBanner
        badge={copy.badge}
        title={copy.title}
        subtitle={copy.subtitle}
      />

      <div className="relative z-10 mx-auto w-full max-w-[1132px] space-y-16 pt-2 sm:pt-4">
        <section
          id="viewer"
          aria-label={copy.jump.viewer}
          className="scroll-mt-24"
          onDragOver={(event) => {
            if (model) event.preventDefault();
          }}
          onDrop={(event) => {
            if (!model) return;
            event.preventDefault();
            const dropped = event.dataTransfer.files?.[0];
            if (dropped) onFileChange(dropped);
          }}
        >
          {model ? (
            <FitResultWorkbench
              key={`${model.fileName}-${model.fileSize}-${initialTab}`}
              model={model}
              lang={lang}
              copy={copy}
              isExporting={isExporting}
              loadRows={loadMessageRows}
              exportFile={exportFile}
              onReset={reset}
              error={error}
              initialTab={initialTab}
            />
          ) : (
            <UploadWorkspace
              file={file}
              error={error}
              isParsing={isParsing}
              copy={copy}
              onFileChange={onFileChange}
              onTrySample={trySampleFile}
              onReset={reset}
            />
          )}
        </section>

        <ToolSection
          id="about"
          title={copy.about.title}
          description={copy.about.description}
        >
          <div className="grid border-y border-neutral-200 dark:border-border md:grid-cols-3">
            {copy.about.cards.map((card, index) => (
              <article
                key={card.title}
                className={cn(
                  "py-5 md:px-5",
                  index > 0 &&
                    "border-t border-neutral-200 dark:border-border md:border-t-0 md:border-l",
                  index === 0 && "md:pl-0",
                  index === copy.about.cards.length - 1 && "md:pr-0",
                )}
              >
                <div className="font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                  0{index + 1}
                </div>
                <h3 className="mt-3 text-base font-bold text-neutral-950 dark:text-white">
                  {card.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {card.body}
                </p>
              </article>
            ))}
          </div>
        </ToolSection>

        <ToolSection id="how-to" title={copy.howTo.title}>
          <ol className="divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-border dark:border-border">
            {copy.howTo.steps.map((step, index) => (
              <li
                key={step.title}
                className="grid gap-3 py-5 sm:grid-cols-[3rem_14rem_minmax(0,1fr)] sm:items-baseline sm:gap-5"
              >
                <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  0{index + 1}
                </span>
                <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </ToolSection>

        <ToolFaqSection title={copy.faqTitle} items={[...copy.faq]} />

        <ToolSection title={copy.source.title}>
          <div className="border-y border-neutral-200 py-5 dark:border-border">
            <p className="text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              {copy.source.body}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-sm">
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <a
                  href="https://github.com/garmin/fit-javascript-sdk"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 font-semibold text-neutral-800 underline decoration-neutral-300 underline-offset-4 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:text-neutral-100 dark:decoration-neutral-600 dark:hover:text-emerald-300"
                >
                  <Github aria-hidden="true" className="size-4" />
                  {copy.source.githubLink}
                  <ExternalLink
                    aria-hidden="true"
                    className="size-3.5 opacity-60"
                  />
                </a>
                <a
                  href="https://developer.garmin.com/fit/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-2 font-semibold text-neutral-800 underline decoration-neutral-300 underline-offset-4 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:text-neutral-100 dark:decoration-neutral-600 dark:hover:text-emerald-300"
                >
                  {copy.source.link}
                  <ExternalLink
                    aria-hidden="true"
                    className="size-3.5 opacity-60"
                  />
                </a>
              </div>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {copy.source.updated}
              </span>
            </div>
          </div>
        </ToolSection>

        <ToolRelatedLinks
          title={copy.related.title}
          links={[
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
          ]}
        />

        <div className={layout.bleed}>
          <CalculatorPromo
            lang={lang}
            toolId="fit_file_viewer"
            namespace="toolExperience.files.promo"
          />
        </div>
      </div>
    </div>
  );
}
