"use client";

import { ArrowRight01Icon, Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { MobileGroupedList } from "@/components/mobile-app/components/MobileGroupedList";
import {
  thirdPartyProviderLogoFrameClassName,
  thirdPartyProviderLogoSizeClassName,
  thirdPartyProviderIconClassName,
  type ThirdPartyConnectionItem,
} from "@/components/third-party/third-party-connection-card";
import { cn } from "@/lib/utils";

/** The same grouped authorization rows used by the mobile data-source settings. */
export function OnboardingProviderList({
  items,
}: {
  items: ThirdPartyConnectionItem[];
}) {
  return (
    <MobileGroupedList>
      {items.map((item) => (
        <button
          key={item.provider}
          type="button"
          onClick={item.onAction}
          disabled={item.disabled || item.isLoading}
          className="flex min-h-16 w-full items-center gap-3 rounded-control px-4 py-3 text-left transition-colors hover:bg-muted active:bg-muted/65 disabled:cursor-default"
        >
          <span
            className={cn(
              "relative flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-control bg-muted",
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
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {item.name}
          </span>
          <span className="shrink-0 text-sm text-muted-foreground">
            {item.connected ? item.connectedLabel : item.actionLabel}
          </span>
          {item.isLoading ? (
            <HugeIcon icon={Loading03Icon}
              className="size-4 shrink-0 animate-spin"
              aria-hidden="true"
            />
          ) : (
            <HugeIcon icon={ArrowRight01Icon}
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          )}
        </button>
      ))}
    </MobileGroupedList>
  );
}
