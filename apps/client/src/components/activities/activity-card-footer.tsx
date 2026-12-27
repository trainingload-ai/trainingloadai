"use client";

import { PenLineIcon, Upload01Icon } from "@hugeicons/core-free-icons";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

function ProviderBadge({
  provider,
  variant,
  manualLabel,
  uploadLabel,
}: {
  provider: ThirdPartyProviderBrand | "manual" | "upload";
  variant: "inbound" | "outbound";
  manualLabel: string;
  uploadLabel: string;
}) {
  const isManual = provider === "manual";
  const isUpload = provider === "upload";
  const isLocalSource = isManual || isUpload;
  const label = isManual
    ? manualLabel
    : isUpload
      ? uploadLabel
      : thirdPartyProviderName(provider);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          tabIndex={0}
          aria-label={label}
          title={label}
          data-activity-source-badge={isLocalSource ? provider : undefined}
          className={cn(
            "inline-flex size-5 shrink-0 cursor-default items-center justify-center rounded-xs transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isLocalSource &&
              "bg-secondary text-muted-foreground ring-1 ring-inset ring-foreground/10",
            variant === "outbound" &&
              "opacity-80 hover:opacity-100 focus-visible:opacity-100",
          )}
        >
          {isManual ? (
            <HugeIcon
              icon={PenLineIcon}
              className="size-3 shrink-0"
              aria-hidden
            />
          ) : isUpload ? (
            <HugeIcon
              icon={Upload01Icon}
              className="size-3 shrink-0"
              aria-hidden
            />
          ) : (
            <ProviderFavicon provider={provider} size="md" />
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        <span translate={isLocalSource ? undefined : "no"}>{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function ThirdPartyMappingBadges({
  mappings,
  side,
  excludeProvider,
  manualLabel,
  uploadLabel,
}: {
  mappings: V2ActivityThirdPartyMapping[];
  side: "inbound" | "outbound";
  excludeProvider?: V2ActivityListItem["primaryProvider"];
  manualLabel: string;
  uploadLabel: string;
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
          uploadLabel={uploadLabel}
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
  const uploadLabel = t("provider.upload");
  const primaryBadgeProvider: ThirdPartyProviderBrand | "manual" | "upload" =
    isThirdPartyProviderBrand(activity.primaryProvider)
      ? activity.primaryProvider
      : activity.primaryProvider === "upload"
        ? "upload"
        : "manual";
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
      <div className="flex min-w-0 flex-wrap items-center gap-1">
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
          provider={primaryBadgeProvider}
          variant="inbound"
          manualLabel={manualLabel}
          uploadLabel={uploadLabel}
        />
        <ThirdPartyMappingBadges
          mappings={activity.thirdPartyMappings}
          side="inbound"
          excludeProvider={activity.primaryProvider}
          manualLabel={manualLabel}
          uploadLabel={uploadLabel}
        />
      </div>
      <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
        <ThirdPartyMappingBadges
          mappings={activity.thirdPartyMappings}
          side="outbound"
          manualLabel={manualLabel}
          uploadLabel={uploadLabel}
        />

      </div>
    </div>
  );
}
