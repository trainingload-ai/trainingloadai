"use client";

import { Upload01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type {
  V2ActivityListItem,
  V2ActivityThirdPartyMapping,
} from "@/api/v2-activities";
import {
  isThirdPartyProviderBrand,
  ProviderFavicon,
  thirdPartyProviderName,
  type ThirdPartyProviderBrand,
} from "@/components/third-party/provider-favicon";
import { cn } from "@/lib/utils";

function ProviderBadge({
  provider,
  variant,
  manualLabel,
}: {
  provider: ThirdPartyProviderBrand | "manual";
  variant: "inbound" | "outbound";
  manualLabel: string;
}) {
  const isManual = provider === "manual";
  const label = isManual ? manualLabel : thirdPartyProviderName(provider);

  return (
    <span
      aria-label={label}
      className={cn(
        "inline-flex h-7 max-w-full items-center gap-2 rounded-control px-2 text-mobile-caption font-medium pc:text-caption",
        variant === "inbound"
          ? "bg-secondary text-secondary-foreground"
          : "bg-surface text-muted-foreground",
      )}
    >
      {isManual ? (
        <HugeIcon
          icon={Upload01Icon}
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
      ) : (
        <ProviderFavicon provider={provider} size="sm" />
      )}
      <span translate={isManual ? undefined : "no"} className="truncate">
        {label}
      </span>
    </span>
  );
}

function ThirdPartyMappingBadges({
  mappings,
  side,
  excludeProvider,
  manualLabel,
}: {
  mappings: V2ActivityThirdPartyMapping[];
  side: "inbound" | "outbound";
  excludeProvider?: V2ActivityListItem["primaryProvider"];
  manualLabel: string;
}) {
  const seen = new Set<string>();
  const providers: ThirdPartyProviderBrand[] = [];

  for (const mapping of mappings) {
    const direction = mapping.syncDirection ?? "IMPORT";
    const belongsOnSide =
      side === "inbound"
        ? direction === "IMPORT" || direction === "BIDIRECTIONAL"
        : direction === "EXPORT" || direction === "BIDIRECTIONAL";
    if (
      !belongsOnSide ||
      mapping.provider === excludeProvider ||
      !isThirdPartyProviderBrand(mapping.provider) ||
      seen.has(mapping.provider)
    ) {
      continue;
    }
    seen.add(mapping.provider);
    providers.push(mapping.provider);
  }

  if (providers.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {providers.map((provider) => (
        <ProviderBadge
          key={`${side}:${provider}`}
          provider={provider}
          variant={side}
          manualLabel={manualLabel}
        />
      ))}
    </div>
  );
}

export function ActivityCardFooter({
  activity,
  onLinkedPlanWorkoutChange,
}: {
  activity: Pick<V2ActivityListItem, "hashId" | "status" | "primaryProvider" |
    "thirdPartyMappings" | "planLinkUiVisible" | "linkedPlanWorkout">;
  onLinkedPlanWorkoutChange?: (linked: V2ActivityListItem["linkedPlanWorkout"]) => void;
}) {
  const t = useTranslations("V2ActivitiesPage");
  const manualLabel = t("provider.manual");
  const statusKey = {
    PROCESSING: "status.processing",
    PARTIAL_FAILED: "status.partialFailed",
    FAILED: "status.failed",
    READY: null,
    UNKNOWN: null,
  } as const;
  const key = statusKey[activity.status];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {key ? (
          <span
            className={cn(
              "rounded-badge px-2 py-1 text-mobile-caption pc:text-caption font-medium",
              activity.status === "FAILED"
                ? "bg-destructive-soft text-destructive"
                : activity.status === "PARTIAL_FAILED"
                  ? "bg-warning-soft text-warning"
                  : "bg-info-soft text-info",
            )}
          >
            {t(key)}
          </span>
        ) : null}
        <ProviderBadge
          provider={
            isThirdPartyProviderBrand(activity.primaryProvider)
              ? activity.primaryProvider
              : "manual"
          }
          variant="inbound"
          manualLabel={manualLabel}
        />
        <ThirdPartyMappingBadges
          mappings={activity.thirdPartyMappings}
          side="inbound"
          excludeProvider={activity.primaryProvider}
          manualLabel={manualLabel}
        />
      </div>
      <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        <ThirdPartyMappingBadges
          mappings={activity.thirdPartyMappings}
          side="outbound"
          manualLabel={manualLabel}
        />

      </div>
    </div>
  );
}
