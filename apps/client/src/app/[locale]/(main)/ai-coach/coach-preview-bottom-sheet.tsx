"use client";

import { useTranslations } from "next-intl";
import { ArrowUpRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { BELOW_PC_MEDIA_QUERY, useMobileOnlyOpen } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { PreviewTab } from "./coach-preview-panel";

export type CoachPreviewBottomSheetProps = {
  open: boolean;
  onClose: () => void;
  tab: PreviewTab | null;
};

export function CoachPreviewBottomSheetView({
  open,
  onClose,
  tab,
}: CoachPreviewBottomSheetProps) {
  const t = useTranslations();
  const sheetOpen = useMobileOnlyOpen(
    open && Boolean(tab),
    (next) => {
      if (!next) onClose();
    },
    BELOW_PC_MEDIA_QUERY,
  );
  const openFullPageLabel = t("AiCoachPage.workspace.openFullPage");
  const sheetTitle = tab?.label?.trim() || t("AiCoachPage.workspace.preview");

  return (
    <Drawer
      open={sheetOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      shouldScaleBackground={false}
    >
      <DrawerContent
        data-coach-preview-sheet=""
        className="mt-0 flex h-[88dvh] max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-background p-0 pb-safe text-foreground shadow-popover"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-1 mt-3 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25"
        />
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-1">
          <DrawerTitle className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
            {sheetTitle}
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            {sheetTitle}
          </DrawerDescription>
          <div className="flex shrink-0 items-center gap-1">
            {tab?.fullPageHref ? (
              <Button
                asChild
                type="button"
                variant="ghost"
                size="sm"
                data-vaul-no-drag
                className="h-8 shrink-0 gap-2 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
              >
                <Link
                  href={tab.fullPageHref}
                  title={openFullPageLabel}
                  aria-label={openFullPageLabel}
                  data-coach-preview-open-full-page=""
                  onClick={() => {
                    tab.onFullPageClick?.();
                    onClose();
                  }}
                >
                  <HugeIcon
                    icon={ArrowUpRight01Icon}
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{openFullPageLabel}</span>
                </Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-vaul-no-drag
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={t("AiCoachPage.workspace.closePreview")}
              title={t("AiCoachPage.workspace.closePreview")}
              onClick={onClose}
            >
              <HugeIcon
                icon={Cancel01Icon}
                className="size-4"
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>
        {tab ? (
          <>
            <div
              className={cn(
                "min-h-0 flex-1 overscroll-contain px-3 pb-3 pt-1",
                tab.fillHeight ? "flex flex-col" : "overflow-y-auto",
              )}
            >
              {tab.content}
            </div>
            {tab.footer}
          </>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}
