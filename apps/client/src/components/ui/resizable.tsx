"use client";

import type { ComponentProps } from "react";
import { DragDropVerticalIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Group, Panel, Separator } from "react-resizable-panels";
import { cn } from "@/lib/utils";

export const ResizablePanelGroup = Group;
export const ResizablePanel = Panel;

export function ResizableHandle({
  className,
  ...props
}: ComponentProps<typeof Separator>) {
  return (
    <Separator
      className={cn(
        "group/resize relative z-10 flex w-1.5 items-center justify-center bg-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-track/70 transition-colors group-hover/resize:bg-track group-active/resize:bg-brand" />
      <span className="relative flex h-6 w-3 items-center justify-center rounded-xs bg-surface opacity-70 transition-opacity group-hover/resize:opacity-100">
        <HugeIcon icon={DragDropVerticalIcon} className="size-3 text-muted-foreground" aria-hidden />
      </span>
    </Separator>
  );
}
