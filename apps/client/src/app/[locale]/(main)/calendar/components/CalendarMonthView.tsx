"use client";

import { useLayoutEffect, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import CalendarHeader from "./CalendarHeader";
import { CalendarStage } from "./CalendarStage";

export function CalendarMonthView({
  header,
  grid,
  compact,
  className,
  inert,
  portalHeaderToToolbar = false,
}: {
  header: ComponentProps<typeof CalendarHeader>;
  grid: ComponentProps<typeof CalendarStage>;
  compact?: ReactNode;
  className?: string;
  inert?: boolean;
  portalHeaderToToolbar?: boolean;
}) {
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const [checkedSlot, setCheckedSlot] = useState(false);

  useLayoutEffect(() => {
    if (!portalHeaderToToolbar) return;
    const find = () => {
      const el = document.getElementById("workspace-toolbar-slot");
      setSlotEl(el);
      setCheckedSlot(true);
    };
    find();
    const timer = window.setTimeout(find, 50);
    return () => window.clearTimeout(timer);
  }, [portalHeaderToToolbar]);

  return (
    <div
      inert={inert}
      className={cn(
        "@container flex min-h-0 min-w-0 flex-1 flex-col",
        !portalHeaderToToolbar && "gap-2",
        className,
      )}
    >
      {portalHeaderToToolbar ? (
        slotEl ? (
          createPortal(<CalendarHeader {...header} variant="toolbar" />, slotEl)
        ) : checkedSlot ? (
          <CalendarHeader {...header} />
        ) : null
      ) : (
        <CalendarHeader {...header} />
      )}
      {compact ? (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain @min-[35rem]:hidden">
          {compact}
        </div>
      ) : null}
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", compact && "hidden @min-[35rem]:flex")}>
        <CalendarStage {...grid} />
      </div>
    </div>
  );
}
