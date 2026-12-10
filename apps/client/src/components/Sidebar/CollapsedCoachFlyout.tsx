"use client";

import React from "react";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export const COACH_FLYOUT_OPEN_DELAY_MS = 100;
export const COACH_FLYOUT_CLOSE_DELAY_MS = 200;

const NESTED_OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="context-menu-content"]',
].join(", ");

function isTextInputElement(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  return (
    element.matches('input, textarea, [contenteditable="true"]') ||
    element.getAttribute("role") === "textbox"
  );
}

function isTargetInNestedOverlay(
  target: EventTarget | null,
  contentEl: HTMLElement | null,
): boolean {
  if (!(target instanceof Element)) return false;
  if (contentEl?.contains(target)) return false;
  return Boolean(target.closest(NESTED_OVERLAY_SELECTOR));
}

export function CollapsedCoachFlyout({
  active,
  collapsed,
  label,
  renderContent,
}: {
  active: boolean;
  collapsed: boolean;
  label: string;
  renderContent: (controls: {
    closeFlyout: () => void;
    onNestedOverlayOpenChange: (open: boolean) => void;
  }) => React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const openRef = React.useRef(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const openTimerRef = React.useRef<number | null>(null);
  const closeTimerRef = React.useRef<number | null>(null);
  const triggerHoveredRef = React.useRef(false);
  const contentHoveredRef = React.useRef(false);
  const openedByClickRef = React.useRef(false);
  const hasNestedOverlayRef = React.useRef(false);
  const lastPointerTypeRef = React.useRef<string>("");

  openRef.current = open;

  const clearOpenTimer = React.useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearTimers = React.useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
  }, [clearCloseTimer, clearOpenTimer]);

  const closeFlyout = React.useCallback(() => {
    clearTimers();
    triggerHoveredRef.current = false;
    contentHoveredRef.current = false;
    openedByClickRef.current = false;
    hasNestedOverlayRef.current = false;
    setOpen(false);
  }, [clearTimers]);

  const hasActiveTextInputFocus = React.useCallback(() => {
    const content = contentRef.current;
    const activeEl = document.activeElement;
    return Boolean(
      content &&
        activeEl &&
        content.contains(activeEl) &&
        isTextInputElement(activeEl),
    );
  }, []);

  const scheduleHoverClose = React.useCallback(() => {
    clearCloseTimer();
    if (openedByClickRef.current) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (
        triggerHoveredRef.current ||
        contentHoveredRef.current ||
        openedByClickRef.current ||
        hasNestedOverlayRef.current ||
        hasActiveTextInputFocus()
      ) {
        return;
      }
      setOpen(false);
    }, COACH_FLYOUT_CLOSE_DELAY_MS);
  }, [clearCloseTimer, hasActiveTextInputFocus]);

  const handleNestedOverlayOpenChange = React.useCallback(
    (nestedOpen: boolean) => {
      hasNestedOverlayRef.current = nestedOpen;
      if (nestedOpen) {
        clearCloseTimer();
      }
    },
    [clearCloseTimer],
  );

  React.useEffect(() => {
    if (!collapsed && openRef.current) {
      closeFlyout();
    }
  }, [collapsed, closeFlyout]);

  React.useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const handleTriggerHoverEnter = () => {
    triggerHoveredRef.current = true;
    clearCloseTimer();
    if (openRef.current || openTimerRef.current !== null) return;
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (triggerHoveredRef.current && !openRef.current) {
        openedByClickRef.current = false;
        setOpen(true);
      }
    }, COACH_FLYOUT_OPEN_DELAY_MS);
  };

  const handleTriggerHoverLeave = () => {
    triggerHoveredRef.current = false;
    clearOpenTimer();
    scheduleHoverClose();
  };

  const handleContentHoverEnter = () => {
    contentHoveredRef.current = true;
    clearCloseTimer();
  };

  const handleContentHoverLeave = () => {
    contentHoveredRef.current = false;
    scheduleHoverClose();
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && hasNestedOverlayRef.current) {
      return;
    }
    clearTimers();
    if (nextOpen) {
      openedByClickRef.current = true;
      setOpen(true);
    } else {
      openedByClickRef.current = false;
      triggerHoveredRef.current = false;
      contentHoveredRef.current = false;
      setOpen(false);
    }
  };

  const preventIfNestedOverlay = (event: {
    target: EventTarget | null;
    preventDefault: () => void;
  }) => {
    if (
      hasNestedOverlayRef.current ||
      isTargetInNestedOverlay(event.target, contentRef.current)
    ) {
      event.preventDefault();
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-current={active ? "page" : undefined}
          data-coach-flyout-trigger
          className={cn(
            "relative flex h-8 w-8 shrink-0 touch-manipulation items-center justify-center overflow-hidden rounded-control text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
            active
              ? "bg-nav-active font-semibold text-nav-active-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
              : "text-muted-foreground hover:bg-muted hover:text-sidebar-foreground data-[state=open]:bg-muted data-[state=open]:text-sidebar-foreground",
          )}
          onPointerDown={(event) => {
            lastPointerTypeRef.current = event.pointerType;
            clearOpenTimer();
          }}
          onPointerEnter={(event) => {
            lastPointerTypeRef.current = event.pointerType;
            if (event.pointerType === "touch") return;
            handleTriggerHoverEnter();
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "touch") return;
            handleTriggerHoverLeave();
          }}
          onMouseEnter={() => {
            if (lastPointerTypeRef.current === "touch") return;
            handleTriggerHoverEnter();
          }}
          onMouseLeave={() => {
            if (lastPointerTypeRef.current === "touch") return;
            handleTriggerHoverLeave();
          }}
        >
          <HugeIcon
            icon={BubbleChatIcon}
            className="size-4 shrink-0"
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      {open ? (
        <PopoverContent
          ref={contentRef}
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label={label}
          data-coach-flyout-content
          className={cn(
            "relative flex max-h-[min(72vh,560px)] min-h-0 w-[272px] flex-col p-0 py-2 motion-reduce:animate-none",
            "before:absolute before:inset-y-0 before:w-3 before:content-[''] data-[side=right]:before:-left-3 data-[side=left]:before:-right-3",
          )}
          onOpenAutoFocus={(event) => {
            // Do not steal focus when opened by hover alone (WCAG 3.2.1).
            if (!openedByClickRef.current) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (!openedByClickRef.current) {
              event.preventDefault();
            }
          }}
          onInteractOutside={preventIfNestedOverlay}
          onFocusOutside={preventIfNestedOverlay}
          onEscapeKeyDown={(event) => {
            if (hasNestedOverlayRef.current) {
              event.preventDefault();
            }
          }}
          onPointerEnter={(event) => {
            lastPointerTypeRef.current = event.pointerType;
            if (event.pointerType === "touch") return;
            handleContentHoverEnter();
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "touch") return;
            handleContentHoverLeave();
          }}
          onMouseEnter={() => {
            if (lastPointerTypeRef.current === "touch") return;
            handleContentHoverEnter();
          }}
          onMouseLeave={() => {
            if (lastPointerTypeRef.current === "touch") return;
            handleContentHoverLeave();
          }}
          onBlurCapture={() => {
            if (
              !triggerHoveredRef.current &&
              !contentHoveredRef.current &&
              !openedByClickRef.current &&
              !hasNestedOverlayRef.current
            ) {
              scheduleHoverClose();
            }
          }}
        >
          <div className="flex min-h-0 flex-auto flex-col overflow-hidden">
            {renderContent({
              closeFlyout,
              onNestedOverlayOpenChange: handleNestedOverlayOpenChange,
            })}
          </div>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
