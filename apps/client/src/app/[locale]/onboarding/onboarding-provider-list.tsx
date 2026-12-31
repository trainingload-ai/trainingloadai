"use client";

import {
  ArrowRight01Icon,
  Loading03Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  thirdPartyProviderLogoFrameClassName,
  thirdPartyProviderLogoSizeClassName,
  thirdPartyProviderIconClassName,
  type ThirdPartyConnectionItem,
} from "@/components/third-party/third-party-connection-card";
import { cn } from "@/lib/utils";

/**
 * Unified borderless full-row clickable provider list for Step 1 Onboarding.
 * - Desktop (`sm+`): 2-column grid (3x2 for 6 platforms, zero clipping) inside a muted/45 sub-module.
 * - Mobile (`<sm`): grouped list inside a single bg-card shadow-card container (max 2 surface layers).
 */
export function OnboardingProviderList({
  items,
}: {
  items: ThirdPartyConnectionItem[];
}) {
  return (
    <div
      data-testid="onboarding-provider-grid"
      className="grid min-w-0 grid-cols-1 gap-1 overflow-hidden rounded-card bg-card p-1 shadow-card sm:grid-cols-2 sm:gap-2 sm:overflow-visible sm:rounded-none sm:bg-transparent sm:p-0 sm:shadow-none"
    >
      {items.map((item) => (
        <button
          key={item.provider}
          type="button"
          data-testid={`provider-${item.provider}`}
          onClick={item.onAction}
          disabled={item.disabled || item.isLoading}
          className="flex min-h-16 w-full min-w-0 items-center gap-3 overflow-hidden rounded-control-lg px-3 py-3 text-left transition-colors hover:bg-muted/60 active:bg-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default sm:hover:bg-card"
        >
          <span
            className={cn(
              "relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-control bg-muted/60",
              thirdPartyProviderLogoFrameClassName(
                item.provider,
                Boolean(item.connected),
                "grid",
              ),
            )}
          >
            <item.icon
              className={cn(
                thirdPartyProviderLogoSizeClassName(item.provider, "grid"),
                thirdPartyProviderIconClassName(
                  item.provider,
                  Boolean(item.connected),
                ),
              )}
            />
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium text-foreground">
              {item.name}
            </span>
            {item.description ? (
              <span className="block truncate text-caption text-muted-foreground">
                {item.description}
              </span>
            ) : null}
          </span>

          {item.connected ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-control bg-success-soft px-2 py-1 text-caption font-medium text-success">
              <span>{item.connectedLabel}</span>
              <HugeIcon
                icon={Tick02Icon}
                className="size-3 shrink-0"
                aria-hidden="true"
              />
            </span>
          ) : item.isLoading ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
              <HugeIcon
                icon={Loading03Icon}
                className="size-4 shrink-0 animate-spin"
                aria-hidden="true"
              />
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
              <span>{item.actionLabel}</span>
              <HugeIcon
                icon={ArrowRight01Icon}
                className="size-4 shrink-0"
                aria-hidden="true"
              />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
