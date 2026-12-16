"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { fileAnalyticsProperties } from "@/lib/analytics";
import { trackToolEvent, type ToolId } from "@/lib/tool-analytics";

export function ToolFileDropzone({
  label,
  pickStrong,
  pickRest,
  supported,
  file,
  accept,
  onFileChange,
  dropzoneAria,
  supportedId,
  removeFileAria,
  trackingTool,
  selectedLayout = "below",
  replaceFileLabel,
}: {
  label?: string;
  pickStrong: string;
  pickRest: string;
  supported: string;
  file: File | null;
  accept: string;
  onFileChange: (file: File | null) => void;
  dropzoneAria?: string;
  supportedId?: string;
  removeFileAria?: string;
  trackingTool?: ToolId;
  selectedLayout?: "below" | "inside";
  replaceFileLabel?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const onPickFiles = useCallback(() => {
    if (trackingTool) {
      trackToolEvent("tool_file_picker_opened", trackingTool);
    }
    fileInputRef.current?.click();
  }, [trackingTool]);

  const pickFirstFile = useCallback(
    (files: FileList | File[], method: "drop" | "picker") => {
      const [nextFile] = Array.from(files);
      if (nextFile) {
        if (trackingTool) {
          trackToolEvent("tool_file_selected", trackingTool, {
            input_method: method,
            ...fileAnalyticsProperties(nextFile),
          });
        }
        onFileChange(nextFile);
      }
    },
    [onFileChange, trackingTool],
  );

  return (
    <div className="space-y-3">
      {label ? (
        <div className="text-sm font-medium text-foreground">{label}</div>
      ) : null}
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          if (event.target.files) {
            pickFirstFile(event.target.files, "picker");
          }
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={onPickFiles}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          pickFirstFile(event.dataTransfer.files || [], "drop");
        }}
        onDragEnter={() => setIsDragging(true)}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        data-slot="file-dropzone"
        data-has-file={file ? "true" : "false"}
        aria-label={dropzoneAria ?? label ?? pickStrong}
        aria-describedby={supportedId}
        className={cn(
          "flex w-full cursor-pointer flex-col items-center justify-center gap-3.5 rounded-surface border-0 p-6 text-center transition-[background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
          isDragging
            ? "bg-brand-soft ring-2 ring-brand/60"
            : "bg-surface hover:bg-muted",
        )}
        data-dragging={isDragging}
      >
        {file && selectedLayout === "inside" ? (
          <span
            data-slot="dropzone-selected"
            id={supportedId}
            className="flex min-w-0 flex-col items-center gap-2"
          >
            <span
              data-slot="dropzone-icon"
              className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand-text"
            >
              <FileText className="size-5" />
            </span>
            <span className="max-w-full break-all text-sm font-semibold text-foreground">
              {file.name}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {(file.size / 1024 / 1024).toFixed(2)} MB
            </span>
            <span
              data-slot="dropzone-action"
              className="inline-flex min-h-9 items-center justify-center rounded-control bg-card px-3.5 text-sm font-medium text-foreground shadow-card"
            >
              {replaceFileLabel ?? pickStrong}
            </span>
          </span>
        ) : (
          <>
            <span
              data-slot="dropzone-icon"
              className={cn(
                "grid size-11 place-items-center rounded-full transition-colors duration-150",
                isDragging
                  ? "bg-brand-soft text-brand-text"
                  : "bg-card text-foreground shadow-card",
              )}
            >
              <Upload className="size-5" />
            </span>
            <span className="flex flex-col items-center gap-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:justify-center">
              <span
                data-slot="dropzone-action"
                className="inline-flex min-h-9 items-center justify-center rounded-control bg-primary px-3.5 text-sm font-medium text-primary-foreground shadow-card"
              >
                {pickStrong}
              </span>
              <span>{pickRest}</span>
            </span>
            <span
              id={supportedId}
              className="block text-xs text-muted-foreground"
            >
              {supported}
            </span>
          </>
        )}
      </button>

      {file && selectedLayout === "below" ? (
        <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2">
          <div className="flex items-center justify-between gap-3 rounded-card bg-card px-4 py-3 shadow-card">
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="break-all text-sm font-medium text-foreground">
                  {file.name}
                </div>
                <div className="text-xs tabular-nums text-muted-foreground">
                  {(file.size / 1024 / 1024).toFixed(2)} MB
                </div>
              </div>
            </div>
            <button
              type="button"
              className={cn(
                buttonVariants({
                  variant: "ghost",
                  size: "sm",
                  className:
                    "h-9 w-9 shrink-0 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive pointer-coarse:min-h-11 pointer-coarse:min-w-11",
                }),
              )}
              onClick={(event) => {
                event.stopPropagation();
                if (trackingTool) {
                  trackToolEvent("tool_file_removed", trackingTool, {
                    ...fileAnalyticsProperties(file),
                  });
                }
                onFileChange(null);
              }}
              aria-label={removeFileAria ?? file.name}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
