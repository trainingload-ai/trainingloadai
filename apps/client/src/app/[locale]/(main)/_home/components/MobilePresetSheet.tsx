"use client";

import { useId } from "react";
import {
  Cancel01Icon,
  RotateLeft01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  HOME_WORKBENCH_PRESET_IDS,
  type HomeWorkbenchPresetId,
} from "@shared/home-workbench";
import {
  AdaptiveDialog,
  AdaptiveDialogClose,
  AdaptiveDialogContent,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { MOBILE_MEDIA_QUERY, useMobileOnlyOpen } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

export function MobilePresetSheet({
  open,
  onOpenChange,
  workbench,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workbench: WorkbenchHook;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const tShared = useTranslations("SharedUI");
  const titleId = useId();
  const { isCurrentPresetCustomized } = workbench;
  const mobileOpen = useMobileOnlyOpen(open, onOpenChange, MOBILE_MEDIA_QUERY);

  const handleSelectPreset = (presetId: HomeWorkbenchPresetId) => {
    workbench.selectPreset(presetId);
    onOpenChange(false);
  };

  const handleResetCurrentPreset = () => {
    workbench.resetCurrentPreset(() => {
      toast.success(t("presetResetToast"));
    });
    onOpenChange(false);
  };

  return (
    <AdaptiveDialog
      variant="drawer"
      open={mobileOpen}
      onOpenChange={onOpenChange}
      shouldScaleBackground={false}
    >
      <AdaptiveDialogContent
        mobileVariant="compact-sheet"
        mobileClassName="max-h-[82dvh]"
        mobileProps={{
          "aria-labelledby": titleId,
          "aria-describedby": undefined,
        }}
      >
        <div
          data-slot="mobile-preset-sheet-header"
          className="flex shrink-0 items-center justify-between gap-2 px-5 pt-2 pb-1"
        >
          <AdaptiveDialogTitle
            id={titleId}
            className="truncate text-body font-medium text-muted-foreground"
          >
            {t("presetSheetTitle")}
          </AdaptiveDialogTitle>
          <AdaptiveDialogClose asChild>
            <button
              type="button"
              data-vaul-no-drag
              data-slot="mobile-preset-sheet-close"
              onPointerDown={(event) => event.stopPropagation()}
              aria-label={tShared("close")}
              className="grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
            </button>
          </AdaptiveDialogClose>
        </div>

        <div
          data-slot="mobile-preset-sheet-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-6"
        >
          <div
            role="listbox"
            aria-label={t("presetSheetTitle")}
            className="flex flex-col gap-1"
          >
            {HOME_WORKBENCH_PRESET_IDS.map((presetId) => {
              const selected = workbench.config.presetId === presetId;
              const isCustomized = workbench.customizedPresetIds.has(presetId);

              return (
                <button
                  key={presetId}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => handleSelectPreset(presetId)}
                  className={cn(
                    "tap-feedback flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-surface font-semibold text-foreground"
                      : "text-foreground hover:bg-surface/60 active:bg-surface",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">
                      {t(`presetNames.${presetId}`)}
                    </span>
                    {isCustomized ? (
                      <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption font-normal text-muted-foreground">
                        {t("customized")}
                      </span>
                    ) : null}
                  </span>
                  {selected ? (
                    <HugeIcon
                      icon={Tick02Icon}
                      className="size-4 shrink-0 text-foreground"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-divider pt-3">
            <button
              type="button"
              disabled={!isCurrentPresetCustomized}
              onClick={handleResetCurrentPreset}
              className={cn(
                "tap-feedback flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-surface px-3 py-2 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isCurrentPresetCustomized
                  ? "text-foreground hover:bg-muted active:bg-muted"
                  : "cursor-not-allowed text-muted-foreground/50",
              )}
            >
              <HugeIcon
                icon={RotateLeft01Icon}
                className="size-4 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">{t("resetCurrentPreset")}</span>
            </button>
          </div>
        </div>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
