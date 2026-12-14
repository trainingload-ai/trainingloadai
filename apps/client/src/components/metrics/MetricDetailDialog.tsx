"use client";

import * as React from "react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  AdaptiveDialog,
  AdaptiveDialogClose,
  AdaptiveDialogContent,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

export interface MetricDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  bodyClassName?: string;
}

/**
 * Shared metric detail dialog shell:
 * - Mobile (< 768px): auto-height seamless compact bottom sheet on `bg-popover`
 *   with a subtle drag pill, muted inline title, minimal ghost close button,
 *   and comfortable bottom safe-area breathing room.
 * - Desktop (>= 768px): preserves the existing centered workspace modal chrome.
 */
export function MetricDetailDialog({
  open,
  onOpenChange,
  title,
  children,
  bodyClassName,
}: MetricDetailDialogProps) {
  const isMobile = useIsMobile();
  const tShared = useTranslations("SharedUI");
  const desktopTitleId = React.useId();
  const mobileTitleId = React.useId();

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={onOpenChange}
      shouldScaleBackground={false}
    >
      <AdaptiveDialogContent
        desktopLayout="workspace"
        mobileVariant="compact-sheet"
        desktopProps={{
          "aria-labelledby": desktopTitleId,
          "aria-describedby": undefined,
        }}
        mobileProps={{
          "aria-labelledby": mobileTitleId,
          "aria-describedby": undefined,
        }}
        desktopClassName="sm:max-w-4xl max-h-[85dvh] overflow-y-auto flex flex-col p-0"
      >
        {isMobile ? (
          <>
            <div
              data-slot="metric-detail-sheet-header"
              className="flex shrink-0 items-center justify-between gap-2 px-5 pt-2 pb-1"
            >
              <AdaptiveDialogTitle
                id={mobileTitleId}
                className="truncate text-body font-medium text-muted-foreground"
              >
                {title}
              </AdaptiveDialogTitle>
              <AdaptiveDialogClose asChild>
                <button
                  type="button"
                  data-vaul-no-drag
                  data-slot="metric-detail-sheet-close"
                  onPointerDown={(event) => event.stopPropagation()}
                  aria-label={tShared("close")}
                  className="grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
                </button>
              </AdaptiveDialogClose>
            </div>
            <div
              data-slot="metric-detail-sheet-body"
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-6",
                bodyClassName,
              )}
            >
              {children}
            </div>
          </>
        ) : (
          <>
            <AdaptiveDialogHeader className="hidden pc:flex">
              <AdaptiveDialogTitle id={desktopTitleId}>
                {title}
              </AdaptiveDialogTitle>
            </AdaptiveDialogHeader>
            <AdaptiveDialogTitle className="sr-only pc:hidden">
              {title}
            </AdaptiveDialogTitle>
            <div
              className={cn(
                "min-h-0 overflow-y-auto p-5 md:p-6 pc:p-5",
                bodyClassName,
              )}
            >
              {children}
            </div>
          </>
        )}
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
