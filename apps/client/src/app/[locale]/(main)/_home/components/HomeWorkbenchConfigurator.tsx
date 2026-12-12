"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown01Icon,
  Cancel01Icon,
  GridViewIcon,
  RotateLeft01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  HOME_WORKBENCH_PRESET_IDS,
  type HomeWorkbenchPresetId,
} from "@shared/home-workbench";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";

type WorkbenchHook = ReturnType<typeof useHomeWorkbenchConfig>;

export const HOME_PRESET_LABELS: Record<
  HomeWorkbenchPresetId,
  { zh: string; en: string }
> = {
  running: { zh: "跑步", en: "Running" },
  cycling: { zh: "骑行", en: "Cycling" },
  swimming: { zh: "游泳", en: "Swimming" },
  triathlon: { zh: "铁三", en: "Triathlon" },
  strength: { zh: "力量", en: "Strength" },
};

const TOOLBAR_BUTTON_CLASS_NAME =
  "h-7 gap-1 rounded-control px-2 text-caption font-medium [&_svg]:size-3.5";
const TOOLBAR_GHOST_BUTTON_CLASS_NAME = cn(
  TOOLBAR_BUTTON_CLASS_NAME,
  "text-muted-foreground hover:text-foreground",
);

export function HomeWorkbenchConfigurator({
  workbench,
}: {
  workbench: WorkbenchHook;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  const [menuOpen, setMenuOpen] = useState(false);
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const findSlot = () =>
      setSlotEl(document.getElementById("workspace-toolbar-slot"));
    findSlot();
    const timer = window.setTimeout(findSlot, 50);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const controls = (
    <div className="flex items-center gap-2">
      {workbench.isEditing ? (
        <>
          <Button
            type="button"
            variant="default"
            size="compact"
            onClick={workbench.saveEditing}
            className={TOOLBAR_BUTTON_CLASS_NAME}
          >
            <HugeIcon icon={Tick02Icon} className="size-3.5" aria-hidden="true" />
            <span>{t("done")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="compact"
            onClick={workbench.cancelEditing}
            className={TOOLBAR_GHOST_BUTTON_CLASS_NAME}
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden="true" />
            <span>{t("cancel")}</span>
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="compact"
          disabled={!workbench.isHydrated}
          onClick={workbench.startEditing}
          className={TOOLBAR_GHOST_BUTTON_CLASS_NAME}
        >
          <HugeIcon icon={GridViewIcon} className="size-3.5" aria-hidden="true" />
          <span>{t("editDashboard")}</span>
        </Button>
      )}

      <div ref={menuRef} className="relative flex items-center">
        <Button
          type="button"
          variant="ghost"
          size="compact"
          disabled={!workbench.isHydrated}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className={TOOLBAR_GHOST_BUTTON_CLASS_NAME}
        >
          <span>{t("presets")}</span>
          <HugeIcon icon={ArrowDown01Icon} className="size-3.5" aria-hidden="true" />
        </Button>

        {menuOpen ? (
          <div
            role="menu"
            className="absolute left-0 top-full z-50 mt-2 w-52 rounded-popover bg-popover p-1 shadow-popover"
          >
            {HOME_WORKBENCH_PRESET_IDS.map((presetId) => {
              const selected = workbench.config.presetId === presetId;
              const isCustomized = workbench.customizedPresetIds.has(presetId);
              return (
                <button
                  key={presetId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    workbench.selectPreset(presetId);
                    setMenuOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-caption transition-colors",
                    selected
                      ? "bg-muted font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">
                      {t(`presetNames.${presetId}`)}
                    </span>
                    {isCustomized ? (
                      <span
                        title={t("customized")}
                        className="shrink-0 rounded-badge bg-muted px-1 text-caption font-normal text-muted-foreground"
                      >
                        {t("customized")}
                      </span>
                    ) : null}
                  </span>
                  {selected ? (
                    <HugeIcon icon={Tick02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}

            <div className="mt-1 border-t border-divider pt-1">
              <button
                type="button"
                role="menuitem"
                disabled={!workbench.isCurrentPresetCustomized}
                onClick={() => {
                  workbench.resetCurrentPreset();
                  setMenuOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-caption transition-colors",
                  workbench.isCurrentPresetCustomized
                    ? "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    : "cursor-not-allowed text-muted-foreground/45",
                )}
              >
                <HugeIcon icon={RotateLeft01Icon} className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("resetCurrentPreset")}</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );

  if (slotEl) {
    return createPortal(controls, slotEl);
  }

  return null;
}
