"use client";

import { Slot } from "@radix-ui/react-slot";
import * as React from "react";

import { cn } from "@/lib/utils";

type MobileTopBarPlacement = "screen" | "inline" | "sheet";
type MobileTopBarEdge = "leading" | "trailing";
type MobileTopBarTitleElement = "h1" | "h2" | "div";

/** Shared compact row for page, side-page, and sheet navigation. */
export const MOBILE_TOP_BAR_CONTENT_CLASS = "h-11";

export const mobileTopBarActionClassName =
  "tap-feedback relative grid size-11 shrink-0 place-items-center rounded-control text-foreground transition-colors hover:bg-brand-soft active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-[22px] [&_svg]:shrink-0";

export const mobileSheetCloseActionClassName =
  "rounded-full bg-white/70 text-zinc-900 shadow-sm ring-1 ring-black/5 backdrop-blur-xl hover:bg-white/90 active:bg-white/80 dark:bg-white/10 dark:text-zinc-50 dark:ring-white/10 dark:hover:bg-white/15 dark:active:bg-white/15";

export function MobileTopBar({
  title,
  subtitle,
  leading,
  trailing,
  placement = "screen",
  titleAs: Title = "h1",
  titleId,
  descriptionId,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  placement?: MobileTopBarPlacement;
  titleAs?: MobileTopBarTitleElement;
  titleId?: string;
  descriptionId?: string;
  className?: string;
}) {
  const screen = placement === "screen";

  return (
    <header
      data-mobile-top-bar
      data-placement={placement}
      className={cn(
        "isolate shrink-0 border-b border-divider bg-background/95 backdrop-blur-2xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/65 dark:bg-background/90 dark:supports-[backdrop-filter]:bg-background/55 tablet:hidden",
        screen
          ? "absolute inset-x-0 top-0 z-30 h-[calc(env(safe-area-inset-top,0px)+2.75rem)]"
          : "relative z-10",
        placement === "inline" && "pt-[env(safe-area-inset-top,0px)]",
        className,
      )}
    >
      <div
        className={cn(
          "mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-1",
          MOBILE_TOP_BAR_CONTENT_CLASS,
          screen && "absolute inset-x-0 top-[env(safe-area-inset-top,0px)]",
        )}
      >
        <div className="flex items-center justify-start">{leading}</div>
        <div className="min-w-0 px-2 text-center">
          <Title
            id={titleId}
            className="truncate text-mobile-headline font-semibold leading-tight flex justify-center items-center"
          >
            {title}
          </Title>
          {subtitle ? (
            <p
              id={descriptionId}
              className="truncate text-mobile-caption leading-tight text-muted-foreground"
            >
              {subtitle}
            </p>
          ) : descriptionId ? (
            <span id={descriptionId} className="sr-only">
              {title}
            </span>
          ) : null}
        </div>
        <div className="flex items-center justify-end">{trailing}</div>
      </div>
    </header>
  );
}

export const MobileTopBarContent = React.forwardRef<
  HTMLElement,
  React.ComponentPropsWithoutRef<"main">
>(function MobileTopBarContent({ className, ...props }, ref) {
  return (
    <main
      ref={ref}
      data-mobile-top-bar-content
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain pt-[calc(env(safe-area-inset-top,0px)+2.75rem)] scroll-pt-[calc(env(safe-area-inset-top,0px)+2.75rem)] outline-none tablet:pt-0 tablet:scroll-pt-0",
        className,
      )}
      {...props}
    />
  );
});

export function MobileTopBarAction({
  asChild = false,
  edge,
  className,
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  asChild?: boolean;
  edge?: MobileTopBarEdge;
}) {
  const Component = asChild ? Slot : "button";

  return (
    <Component
      data-mobile-top-bar-action
      type={asChild ? undefined : type}
      className={cn(
        mobileTopBarActionClassName,
        edge === "leading" && "-ml-1",
        edge === "trailing" && "-mr-1",
        className,
      )}
      {...props}
    />
  );
}
