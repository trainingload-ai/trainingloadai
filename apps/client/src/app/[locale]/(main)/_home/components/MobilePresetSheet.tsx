"use client";

import { Check, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  HOME_WORKBENCH_PRESET_IDS,
  type HomeWorkbenchPresetId,
} from "@shared/home-workbench";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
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
  const isCurrentPresetCustomized =
    workbench.isCurrentPresetCustomized ?? true;

  const handleSelectPreset = (presetId: HomeWorkbenchPresetId) => {
    workbench.selectPreset(presetId);
    onOpenChange(false);
  };

  const handleResetCurrentPreset = () => {
    if (typeof workbench.resetCurrentPreset === "function") {
      workbench.resetCurrentPreset();
    } else {
      workbench.selectPreset(workbench.config.presetId);
    }
    toast.success(t("presetResetToast"));
    onOpenChange(false);
  };

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("presetSheetTitle")}
      className="h-auto max-h-[82dvh]"
      contentPadding="none"
    >
      <div className="flex flex-col px-4 pt-2 pb-4">
        <div
          role="listbox"
          aria-label={t("presetSheetTitle")}
          className="flex flex-col gap-1"
        >
          {HOME_WORKBENCH_PRESET_IDS.map((presetId) => {
            const selected = workbench.config.presetId === presetId;
            const isCustomized =
              workbench.customizedPresetIds?.has(presetId) ?? false;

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
                  <Check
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
            <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("resetCurrentPreset")}</span>
          </button>
        </div>
      </div>
    </MobileSheet>
  );
}
