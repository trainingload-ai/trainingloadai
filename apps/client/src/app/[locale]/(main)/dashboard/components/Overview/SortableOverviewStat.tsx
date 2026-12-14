"use client";

import React from "react";
import { Cancel01Icon, DragDropHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import type { DashboardOverviewMetricKey } from "@/hooks/useDashboardOverviewConfig";

export function SortableOverviewStat({
  metricKey,
  children,
  onRemove,
}: {
  metricKey: DashboardOverviewMetricKey;
  children: React.ReactNode;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: metricKey,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("relative", isDragging && "z-10")}
    >
      <div className="absolute top-1 right-1 z-20 flex items-center gap-1">
        <button
          type="button"
          className="flex items-center justify-center rounded-control bg-destructive-soft p-1 shadow-popover hover:bg-destructive/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
        >
          <HugeIcon icon={Cancel01Icon} className="h-3.5 w-3.5 text-destructive" />
        </button>
        <button
          type="button"
          className="flex cursor-grab items-center justify-center rounded-control bg-popover p-1 shadow-popover hover:bg-muted active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          {...attributes}
          {...listeners}
          onClick={(event) => event.stopPropagation()}
        >
          <HugeIcon icon={DragDropHorizontalIcon} className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </div>
      <div className={cn(isDragging && "opacity-60")}>{children}</div>
    </div>
  );
}
