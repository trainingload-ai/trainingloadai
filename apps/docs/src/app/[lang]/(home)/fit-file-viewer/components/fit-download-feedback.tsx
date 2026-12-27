"use client";

import { useEffect, useRef } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { ArrowUpRight, X } from "lucide-react";
import {
  buildFitViewerAppUrl,
  trackFitViewerEvent,
  trackFitViewerFirstDownloadPrompt,
  type FitEntrySource,
  type FitPromptDismissReason,
} from "@/lib/fit-viewer-telemetry";
import type { FitFileViewerPageMessages } from "../fit-view-copy";
import type { FitExportFormat } from "../fit-view-model";

const key = "fit-viewer-download-seen";
let seen = false;

export function firstViewerDownload() {
  if (seen) return false;
  seen = true;
  try {
    if (sessionStorage.getItem(key) || history.state?.[key]) return false;
    sessionStorage.setItem(key, "1");
  } catch {
    // The current history entry also survives reloads in many private contexts.
    try {
      if (history.state?.[key]) return false;
      history.replaceState({ ...history.state, [key]: true }, "");
    } catch {
      // Memory is sufficient for repeated downloads on this page.
    }
  }
  return true;
}

export function __resetFirstViewerDownloadForTest() {
  seen = false;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors in tests
  }
}

export function FitDownloadFeedback({
  message,
  lang,
  copy,
  onDismiss,
  invoker,
  format = "json",
  entrySource = "inspect_file",
  dialogId = 1,
  claimOnce,
}: {
  message: string;
  lang: string;
  copy: FitFileViewerPageMessages["viewer"];
  onDismiss: () => void;
  invoker: HTMLElement | null;
  format?: FitExportFormat;
  entrySource?: FitEntrySource;
  dialogId?: number;
  claimOnce?: (key: string) => boolean;
}) {
  const dismissReasonRef = useRef<FitPromptDismissReason>("outside_click");
  const dismissedReportedRef = useRef(false);
  const shownLocalRef = useRef(false);
  const appHref = buildFitViewerAppUrl({
    lang,
    ctaSource: "first_download_dialog",
  });

  useEffect(() => {
    const shouldEmit = claimOnce
      ? claimOnce(`first-dialog-shown:${dialogId}`)
      : !shownLocalRef.current;
    if (!shouldEmit) return;
    shownLocalRef.current = true;
    trackFitViewerFirstDownloadPrompt("fit_viewer_first_download_prompt_shown", {
      lang,
      locale: lang,
      cta_placement: "post_conversion_prompt",
      cta_source: "first_download_dialog",
      export_format: format,
      entry_source: entrySource,
    });
  }, [claimOnce, dialogId, entrySource, format, lang]);

  const handleClose = () => {
    if (!dismissedReportedRef.current) {
      dismissedReportedRef.current = true;
      const reason = dismissReasonRef.current;
      trackFitViewerFirstDownloadPrompt(
        "fit_viewer_first_download_prompt_dismissed",
        {
          lang,
          locale: lang,
          cta_placement: "post_conversion_prompt",
          cta_source: "first_download_dialog",
          reason,
          dismiss_reason: reason,
          export_format: format,
          entry_source: entrySource,
        },
      );
    }
    onDismiss();
  };

  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="border-0 sm:max-w-md"
        onEscapeKeyDown={() => {
          dismissReasonRef.current = "escape";
        }}
        onPointerDownOutside={() => {
          dismissReasonRef.current = "outside_click";
        }}
        onInteractOutside={() => {
          dismissReasonRef.current = "outside_click";
        }}
        onCloseAutoFocus={(event) => {
          // The export finishes asynchronously, after its menu item unmounts.
          if (invoker?.isConnected) {
            event.preventDefault();
            invoker.focus({ preventScroll: true });
          }
        }}
      >
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon-lg"
            className="absolute top-3 right-3 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35 pointer-coarse:size-11"
            aria-label={copy.close}
            onClick={() => {
              dismissReasonRef.current = "close_button";
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </DialogClose>
        <DialogTitle className="pr-9 text-title font-semibold">
          {message}
        </DialogTitle>
        <DialogDescription className="text-body leading-relaxed">
          {copy.benefit}
        </DialogDescription>
        <DialogClose asChild>
          <a
            href={appHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              dismissReasonRef.current = "cta_click";
              trackFitViewerEvent("tool_app_cta_clicked", {
                lang,
                locale: lang,
                cta_placement: "post_conversion_prompt",
                action: "first_download_dialog",
                cta_source: "first_download_dialog",
                destination: "app_home",
                export_format: format,
                entry_source: entrySource,
              });
            }}
            className={buttonVariants({
              className:
                "h-auto min-h-11 w-fit whitespace-normal focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-foreground/35",
            })}
          >
            {copy.openApp}
            <ArrowUpRight aria-hidden="true" />
          </a>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
