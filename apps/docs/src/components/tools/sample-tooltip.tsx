import type { ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// The chart slider owns focus and aria-valuetext. Anchor the visual copy to
// the current sample without intercepting gestures or moving the plot.
export function SampleTooltip({
  percent,
  children,
  onDismiss,
  boundary,
  aboveScale = false,
}: {
  percent: number;
  children: ReactNode;
  onDismiss: () => void;
  boundary?: HTMLElement | null;
  aboveScale?: boolean;
}) {
  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipTrigger asChild>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 size-px"
            style={{
              // Radix also uses collision padding to detect a detached anchor.
              // Keep the anchor inside that boundary even on the final sample.
              left: `clamp(9px, ${percent}%, 100% - ${boundary ? 70 : 10}px)`,
            }}
          />
        </TooltipTrigger>
        <TooltipContent
          onEscapeKeyDown={onDismiss}
          side="top"
          sticky="always"
          collisionBoundary={boundary ?? undefined}
          sideOffset={aboveScale ? 52 : 8}
          collisionPadding={{
            left: 8,
            right: boundary ? 68 : 8,
            top: 8,
            bottom: 8,
          }}
          hideWhenDetached
          className="pointer-events-none z-20 max-w-[calc(100vw-1rem)] animate-none! bg-popover px-2 py-1 text-popover-foreground shadow-popover [&>span>svg]:bg-popover [&>span>svg]:fill-popover"
        >
          <div className="grid grid-cols-[auto_auto] items-center gap-x-3 gap-y-1 whitespace-nowrap font-medium tabular-nums sm:flex">
            {children}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
