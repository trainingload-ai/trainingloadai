"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CircleAlert,
  ExternalLink,
  FileText,
  Github,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { ClimbIcon } from "@/components/icons/client-icons";
import { useTranslations } from "next-intl";
import { FitResultWorkbench } from "./components/fit-result-workbench";
import type { FitFileViewerPageMessages } from "./fit-view-copy";
import { CalculatorPromo } from "@/components/calculators/app-promo";
import layout from "@/components/calculators/tool-page.module.css";
import { TrackedLink } from "@/components/TrackedLink";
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
import {
  consumeFitViewerHandoff,
  FIT_VIEWER_HANDOFF_PARAM,
} from "@/lib/fit-viewer-handoff";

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
        {/* Subtle brand radial accent keeping neutral zinc dominant */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 58% 68% at 50% 18%, color-mix(in srgb, var(--brand) 7%, transparent), transparent 72%)",
          }}
        />

        {/* Delicate topographic contour-line SVG background texture on left & right flanks */}
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 size-full text-foreground/[0.045]"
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

      <div className="relative z-10 mx-auto max-w-[1132px] px-4 pt-8 pb-6 text-center sm:px-6 sm:pt-12 sm:pb-8">
        <div className="inline-flex items-center gap-2 rounded-badge bg-brand-soft px-3 py-1 text-caption font-semibold text-brand-text">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-brand"
          />
          {badge}
        </div>

        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
          {title}
        </h1>

        <p className="mx-auto mt-3.5 max-w-2xl text-[15px] leading-7 text-muted-foreground sm:text-base">
          {subtitle}
        </p>

        <p className="mt-3 text-caption text-muted-foreground">
          Garmin · Coros · Wahoo · Suunto
        </p>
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openFilePicker = useCallback(() => {
    if (isParsing) return;
    trackToolEvent("tool_file_picker_opened", "fit_file_viewer");
    fileInputRef.current?.click();
  }, [isParsing]);

  const pickFirstFile = useCallback(
    (files: FileList | File[], method: "drop" | "picker") => {
      const [nextFile] = Array.from(files);
      if (!nextFile) return;
      trackToolEvent("tool_file_selected", "fit_file_viewer", {
        input_method: method,
        ...fileAnalyticsProperties(nextFile),
      });
      onFileChange(nextFile);
    },
    [onFileChange],
  );

  return (
    <div className="space-y-5">
      <div
        data-slot="file-dropzone"
        data-has-file={file ? "true" : "false"}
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
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (!isParsing) {
            pickFirstFile(event.dataTransfer.files || [], "drop");
          }
        }}
        className={cn(
          "relative overflow-hidden rounded-surface transition-colors duration-200",
          isDragging
            ? "bg-brand-soft ring-2 ring-brand"
            : "bg-card shadow-card",
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".fit,application/octet-stream"
          aria-label={copy.upload.aria}
          className="hidden"
          onChange={(event) => {
            if (event.target.files) {
              pickFirstFile(event.target.files, "picker");
            }
            event.target.value = "";
          }}
        />

        <div className="flex flex-col items-center justify-center px-5 py-9 text-center sm:px-10 sm:py-12">
          <div className="grid size-12 place-items-center rounded-full bg-brand-soft text-brand-text">
            {isParsing ? (
              <Loader2
                aria-hidden="true"
                className="size-5 animate-spin motion-reduce:animate-none"
              />
            ) : file ? (
              <FileText aria-hidden="true" className="size-5" />
            ) : (
              <Upload aria-hidden="true" className="size-5" />
            )}
          </div>

          {isParsing ? (
            <p
              aria-live="polite"
              className="mt-4 text-subheading text-foreground"
            >
              {copy.buttons.inspecting}
            </p>
          ) : file ? (
            <div className="mt-4 space-y-1">
              <p className="max-w-full break-all text-subheading text-foreground">
                {file.name}
              </p>
              <p className="font-mono text-caption tabular-nums text-muted-foreground">
                {(file.size / 1024 / 1024).toFixed(2)} MB
              </p>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isParsing}
              aria-describedby="fit-file-viewer-supported"
              onClick={openFilePicker}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-primary px-5 text-body font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-50"
            >
              <Upload aria-hidden="true" className="size-4" />
              {copy.upload.pickStrong}
            </button>

            <button
              type="button"
              disabled={isParsing}
              onClick={onTrySample}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-muted px-4 text-body font-medium text-foreground transition-colors hover:bg-surface-pressed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-50"
            >
              <ClimbIcon aria-hidden="true" className="size-4 text-muted-foreground" />
              {copy.buttons.trySample}
            </button>

            {file || error ? (
              <button
                type="button"
                disabled={isParsing}
                onClick={onReset}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-control px-3 text-body font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                {copy.buttons.reset}
              </button>
            ) : null}
          </div>

          {!isParsing && !file ? (
            <p className="mt-4 text-body text-muted-foreground">
              {copy.upload.pickRest}
            </p>
          ) : null}

          <p
            id="fit-file-viewer-supported"
            className="mt-1.5 text-caption text-muted-foreground"
          >
            {copy.upload.supported}
          </p>

          {error ? (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-5 flex w-full max-w-lg items-start gap-2.5 rounded-card bg-destructive-soft px-4 py-3 text-left text-body text-destructive"
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <span>{error}</span>
            </div>
          ) : null}
        </div>

        {isParsing ? (
          <div aria-hidden="true" className="bg-surface px-6 py-2.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-track">
              <div className="h-full w-2/5 animate-pulse rounded-full bg-brand motion-reduce:animate-none" />
            </div>
          </div>
        ) : null}
      </div>

      {/* Two balanced borderless trust cards directly below the dropzone */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex h-full items-start gap-3.5 rounded-surface bg-surface p-5 sm:p-6">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-control bg-brand-soft text-brand-text"
          >
            <ShieldCheck className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-subheading text-foreground">
              {copy.privacy.title}
            </h2>
            <p className="mt-1.5 text-body leading-6 text-muted-foreground">
              {copy.privacy.body}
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
            <h2 className="text-subheading text-foreground">
              {copy.limitations.title}
            </h2>
            <p className="mt-1.5 text-body leading-6 text-muted-foreground">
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
      <div className="space-y-2.5">
        <h2 className="font-display text-display font-semibold tracking-tight text-foreground sm:text-[1.75rem] sm:leading-9">
          {title}
        </h2>
        {description ? (
          <p className="max-w-3xl text-[15px] leading-7 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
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
        const resolvedTab =
          options.defaultTab === "map" &&
          response.model.visualization.route3d.length === 0
            ? "overview"
            : (options.defaultTab ?? "overview");
        setInitialTab(resolvedTab);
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
    void handoffPromiseRef.current.then((handoffFile) => {
      if (cancelled || !handoffFile) return;
      handoffPromiseRef.current = null;
      setFile(handoffFile);
      void inspectTargetFile(handoffFile, {
        action: "handoff_fit",
        defaultTab: "map",
      });
    });

    return () => {
      cancelled = true;
    };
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

        <ViewerInfoSection
          id="about"
          title={copy.about.title}
          description={copy.about.description}
        >
          <div className="grid gap-4 md:grid-cols-3">
            {copy.about.cards.map((card, index) => (
              <article
                key={card.title}
                className="rounded-surface bg-surface p-6"
              >
                <div className="font-mono text-caption font-semibold tabular-nums text-brand-text">
                  0{index + 1}
                </div>
                <h3 className="mt-3 text-subheading text-foreground">
                  {card.title}
                </h3>
                <p className="mt-2 text-[15px] leading-7 text-muted-foreground">
                  {card.body}
                </p>
              </article>
            ))}
          </div>
        </ViewerInfoSection>

        <ViewerInfoSection id="how-to" title={copy.howTo.title}>
          <ol className="divide-y divide-divider rounded-surface bg-surface px-6 py-1">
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
                <p className="text-[15px] leading-7 text-muted-foreground">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </ViewerInfoSection>

        <ViewerInfoSection id="faq" title={copy.faqTitle}>
          <div className="divide-y divide-divider border-y border-divider">
            {copy.faq.map((item, idx) => (
              <details key={`${idx}-${item.question}`} className="group py-4 sm:py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-control text-subheading text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">{item.question}</span>
                  <Plus
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45 group-open:text-foreground"
                  />
                </summary>
                <p className="mt-3 max-w-3xl text-[15px] leading-7 text-muted-foreground">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </ViewerInfoSection>

        <ViewerInfoSection title={copy.source.title}>
          <div className="rounded-surface bg-surface p-6">
            <p className="max-w-3xl text-[15px] leading-7 text-muted-foreground">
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
                    className="group flex min-h-[4.25rem] items-center justify-between gap-4 rounded-card bg-surface px-5 py-4 text-body font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          />
        </div>
      </div>
    </div>
  );
}
