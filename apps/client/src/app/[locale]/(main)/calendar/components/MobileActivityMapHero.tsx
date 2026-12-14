"use client";

import dynamic from "next/dynamic";
import React from "react";
import {
  Calendar03Icon,
  Loading03Icon,
  Location01Icon,
  RefreshIcon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import type { Activity } from "@/api/activities";
import { useActivityLayer } from "@/api/useActivityLayer";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import {
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import { cn } from "@/lib/utils";

const MapBoxMap = dynamic(() => import("@/components/MapBoxMap/MapBoxMap"), { ssr: false });
// Mirror Mobile ActivityDetailMapHero's hero layout and map-safe text area.
const DETAIL_MAP_FIT_PADDING = { top: 94, right: 38, bottom: 142, left: 38 };

export type ActivityHeroMetadata = {
  date: string;
  location?: string;
  workout?: string;
  source: string;
  sourceProvider?: string;
};

function MetadataRow({
  icon,
  leading,
  text,
}: {
  icon?: HugeIconData;
  leading?: React.ReactNode;
  text: string;
}) {
  return <div className="flex min-h-[19px] items-center gap-3 text-caption text-muted-foreground">
    {leading ?? (icon ? <HugeIcon icon={icon} aria-hidden className="size-3.5 shrink-0" /> : null)}
    <span className="min-w-0 truncate">{text}</span>
  </div>;
}

export function MobileActivityMapHero({
  activity, activityId, metadata, sportLabel, distanceLabel,
  showMap = true, compact = false, title,
}: {
  activity: Activity;
  activityId: string;
  metadata: ActivityHeroMetadata;
  sportLabel: string;
  distanceLabel?: string;
  showMap?: boolean;
  compact?: boolean;
  title: string;
}) {
  const layer = useActivityLayer(activityId, showMap);
  const mapContainerId = React.useId().replaceAll(":", "");
  const hasRouteMap = Boolean(showMap && layer.data?.center && layer.data.maps?.length);
  const hasThumbnail = Boolean(showMap && (activity.mapThumbnailUrl || activity.mapThumbnailDarkUrl));
  const hasMapVisual = hasRouteMap || hasThumbnail || (showMap && layer.isLoading);

  return <section data-testid="mobile-activity-map-hero"
        data-activity-map-hero className={cn(
    "relative w-full overflow-hidden",
    compact ? "bg-transparent" : "bg-card",
    hasMapVisual ? "h-[clamp(360px,44dvh,410px)]" : compact ? "h-[156px]" : "h-[180px]",
  )}>
    {hasRouteMap ? <MapBoxMap
      activityLayer={layer.data} containerId={`calendar-${mapContainerId}`}
      fitBoundsPadding={DETAIL_MAP_FIT_PADDING} lockedFitBoundsPadding={DETAIL_MAP_FIT_PADDING}
      fitBoundsMaxZoom={17} interactive={false} showInteractionOverlay={false}
      className="h-full min-h-0 w-full aspect-auto lg:min-h-0"
    /> : hasThumbnail ? <MapThumbnail
      lightUrl={activity.mapThumbnailUrl} darkUrl={activity.mapThumbnailDarkUrl}
      sizes="(min-width: 1024px) 390px, 100vw" className="h-full w-full rounded-none" fallback={null}
    /> : <div className={cn("flex h-full items-center justify-center", compact ? "bg-transparent" : "bg-card")}>
      {layer.isLoading ? <HugeIcon icon={Loading03Icon} className="size-6 animate-spin text-muted-foreground" aria-hidden /> : null}
    </div>}
    {hasMapVisual ? <>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24" style={{ background: "linear-gradient(to bottom, color-mix(in srgb, var(--card) 16%, transparent), transparent)" }} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[max(192px,64%)]" style={{ background: "linear-gradient(to bottom, transparent 0%, color-mix(in srgb, var(--card) 5%, transparent) 18%, color-mix(in srgb, var(--card) 28%, transparent) 38%, color-mix(in srgb, var(--card) 72%, transparent) 58%, color-mix(in srgb, var(--card) 94%, transparent) 80%, var(--card) 100%)" }} />
    </> : null}
    <div className="pointer-events-none absolute inset-x-5 bottom-6 flex items-end gap-4">
      <div className="min-w-0 flex-1 space-y-1">
        <MetadataRow icon={Calendar03Icon} text={metadata.date} />
        <MetadataRow icon={Location01Icon} text={metadata.location || "—"} />
        {metadata.workout ? <MetadataRow icon={Task01Icon} text={metadata.workout} /> : null}
        <MetadataRow
          icon={RefreshIcon}
          leading={
            metadata.sourceProvider &&
            isThirdPartyProviderLogo(metadata.sourceProvider) ? (
              <ThirdPartyProviderLogo
                provider={metadata.sourceProvider}
                size="xs"
              />
            ) : undefined
          }
          text={metadata.source}
        />
      </div>
      <div className="w-[42%] shrink-0 text-right">
        <h2 className="line-clamp-2 break-words text-display text-foreground">{title}</h2>
        <p className="mt-1 truncate text-body font-medium text-muted-foreground">{[sportLabel, distanceLabel].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
  </section>;
}
