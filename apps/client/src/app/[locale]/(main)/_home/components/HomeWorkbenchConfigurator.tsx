"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  LayoutGrid,
  X,
} from "lucide-react";
import { useLocale } from "next-intl";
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

export function HomeWorkbenchConfigurator({
  workbench,
}: {
  workbench: WorkbenchHook;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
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
            size="sm"
            onClick={workbench.saveEditing}
            className="h-8 gap-1 rounded-control px-3 text-caption"
          >
            <Check className="size-3.5" aria-hidden />
            <span>{zh ? "完成" : "Done"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={workbench.cancelEditing}
            className="h-7 gap-1 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
            <span>{zh ? "取消" : "Cancel"}</span>
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={workbench.startEditing}
          className="h-8 gap-2 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
        >
          <LayoutGrid className="size-3.5" aria-hidden />
          <span>{zh ? "编辑仪表盘" : "Edit Dashboard"}</span>
        </Button>
      )}

      <div ref={menuRef} className="relative flex items-center">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="h-7 gap-1 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          <span>{zh ? "预设" : "Presets"}</span>
          <ChevronDown className="size-3" aria-hidden />
        </Button>

        {menuOpen ? (
          <div
            role="menu"
            className="absolute left-0 top-full z-50 mt-2 w-36 rounded-popover bg-popover p-1 shadow-popover"
          >
            {HOME_WORKBENCH_PRESET_IDS.map((presetId) => {
              const selected = workbench.config.presetId === presetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    workbench.previewPreset(presetId);
                    setMenuOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-control px-3 py-2 text-left text-caption transition-colors",
                    selected
                      ? "bg-muted font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span>
                    {zh
                      ? HOME_PRESET_LABELS[presetId].zh
                      : HOME_PRESET_LABELS[presetId].en}
                  </span>
                  {selected ? <Check className="size-3.5" aria-hidden /> : null}
                </button>
              );
            })}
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
