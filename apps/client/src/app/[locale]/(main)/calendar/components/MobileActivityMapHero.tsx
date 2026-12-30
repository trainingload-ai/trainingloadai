"use client";

import dynamic from "next/dynamic";
import React from "react";
import {
  Calendar03Icon,
  Location01Icon,
  PencilEdit02Icon,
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
import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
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
  return (
    <div className="flex min-h-[19px] items-center gap-3 text-caption text-muted-foreground">
      {leading ??
        (icon ? <HugeIcon icon={icon} aria-hidden className="size-3.5 shrink-0" /> : null)}
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

type HeroProps = {
  activity: Activity;
  activityId: string;
  metadata: ActivityHeroMetadata;
  sportLabel: string;
  distanceLabel?: string;
  showMap?: boolean;
  compact?: boolean;
  title: string;
  subtitle?: string | null;
  onEditTitle?: () => void;
  editTitleLabel?: string;
  editTitleButtonRef?: React.RefObject<HTMLButtonElement | null>;
};

export function MobileActivityMapHero(props: HeroProps) {
  return <ActivityHero key={props.activityId} {...props} />;
}

function ActivityHero({
  activity,
  activityId,
  metadata,
  sportLabel,
  distanceLabel,
  showMap = true,
  compact = false,
  title,
  subtitle,
  onEditTitle,
  editTitleLabel,
  editTitleButtonRef,
}: HeroProps) {
  const t = useTranslations("ErrorBoundary");
  const mapLabel = useTranslations("sidebar")("map");
  const noData = useTranslations("Overview")("noData");
  const [attempt, setAttempt] = React.useState(0);
  const [frame, setFrame] = React.useState<
    "loading" | "ready" | "error" | "unavailable"
  >("loading");
  const onRouteReady = React.useCallback(() => setFrame("ready"), []);
  const onMapUnavailable = React.useCallback(() => setFrame("unavailable"), []);

  const layer = useActivityLayer(activityId, showMap);
  const mapContainerId = React.useId().replaceAll(":", "");
  const hasRouteMap = Boolean(showMap && layer.data?.center && layer.data.maps?.length);
  const hasThumbnail = Boolean(
    showMap && (activity.mapThumbnailUrl || activity.mapThumbnailDarkUrl),
  );
  const state = !showMap
    ? "disabled"
    : hasRouteMap
      ? frame
      : layer.isLoading
        ? "loading"
        : layer.isError
          ? "error"
          : "empty";
  const hasMapVisual = state === "ready" || hasThumbnail || state === "loading";

  React.useEffect(() => {
    if (!hasRouteMap || frame !== "loading") return;
    // Allow the map manager's 8s route-only fallback to paint before offering retry.
    const timeout = setTimeout(() => setFrame("error"), 15_000);
    return () => clearTimeout(timeout);
  }, [hasRouteMap, frame, attempt]);

  const retry = () => {
    if (hasRouteMap) {
      setFrame("loading");
      setAttempt((value) => value + 1);
    } else {
      void layer.refetch();
    }
  };
  const retryButton = (
    <button
      type="button"
      className="absolute inset-x-0 top-1 z-10 mx-auto min-h-11 w-fit rounded-control bg-card px-3 text-mobile-control text-card-foreground active:bg-muted"
      onClick={retry}
    >
      {mapLabel} · {t("loadFailed")} · {t("retry")}
    </button>
  );
  const placeholder =
    state === "loading" ? (
      <Skeleton aria-hidden="true" className="h-full w-full rounded-none" />
    ) : null;

  return (
    <section
      data-testid="mobile-activity-map-hero"
      data-activity-map-hero
      data-map-state={state}
      aria-busy={state === "loading"}
      className={cn(
        "relative w-full overflow-hidden",
        compact ? "bg-transparent" : "bg-card",
        hasMapVisual ? "h-[clamp(360px,44dvh,410px)]" : compact ? "h-[156px]" : "h-[180px]",
      )}
    >
      {hasRouteMap && state !== "error" && state !== "unavailable" ? (
        <ErrorBoundary key={attempt} fallback={() => retryButton}>
          <MapBoxMap
            activityLayer={layer.data}
            containerId={`calendar-${mapContainerId}`}
            fitBoundsPadding={DETAIL_MAP_FIT_PADDING}
            lockedFitBoundsPadding={DETAIL_MAP_FIT_PADDING}
            fitBoundsMaxZoom={17}
            interactive={false}
            showInteractionOverlay={false}
            onRouteReady={onRouteReady}
            onMapUnavailable={onMapUnavailable}
            className="h-full min-h-0 w-full aspect-auto lg:min-h-0"
          />
        </ErrorBoundary>
      ) : null}
      {state !== "ready" && hasMapVisual ? (
        <div className="pointer-events-none absolute inset-0 bg-card">
          {hasThumbnail ? (
            <MapThumbnail
              lightUrl={activity.mapThumbnailUrl}
              darkUrl={activity.mapThumbnailDarkUrl}
              sizes="(min-width: 1024px) 390px, 100vw"
              className="h-full w-full rounded-none"
              fallback={placeholder}
            />
          ) : (
            placeholder
          )}
        </div>
      ) : null}
      {state === "error" ? retryButton : null}
      {state === "empty" && !hasThumbnail ? (
        <p className="absolute inset-x-5 top-3 truncate text-mobile-caption text-muted-foreground">
          {mapLabel} · {noData}
        </p>
      ) : null}
      {hasMapVisual ? (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-24"
            style={{
              background:
                "linear-gradient(to bottom, color-mix(in srgb, var(--card) 16%, transparent), transparent)",
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[max(192px,64%)]"
            style={{
              background:
                "linear-gradient(to bottom, transparent 0%, color-mix(in srgb, var(--card) 5%, transparent) 18%, color-mix(in srgb, var(--card) 28%, transparent) 38%, color-mix(in srgb, var(--card) 72%, transparent) 58%, color-mix(in srgb, var(--card) 94%, transparent) 80%, var(--card) 100%)",
            }}
          />
        </>
      ) : null}
      <div className="pointer-events-none absolute inset-x-5 bottom-6 flex items-end gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <MetadataRow icon={Calendar03Icon} text={metadata.date} />
          <MetadataRow icon={Location01Icon} text={metadata.location || "—"} />
          {metadata.workout ? <MetadataRow icon={Task01Icon} text={metadata.workout} /> : null}
          <MetadataRow
            icon={RefreshIcon}
            leading={
              metadata.sourceProvider && isThirdPartyProviderLogo(metadata.sourceProvider) ? (
                <ThirdPartyProviderLogo provider={metadata.sourceProvider} size="xs" />
              ) : undefined
            }
            text={metadata.source}
          />
        </div>
        <div className="w-[42%] shrink-0 text-right">
          <div className="flex items-start justify-end gap-1">
            <h2 className="min-w-0 line-clamp-2 break-words text-display text-foreground">
              {title}
            </h2>
            {onEditTitle ? (
              <button
                ref={editTitleButtonRef}
                type="button"
                aria-label={editTitleLabel}
                onClick={onEditTitle}
                className="pointer-events-auto mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <HugeIcon
                  icon={PencilEdit02Icon}
                  aria-hidden="true"
                  className="size-3.5"
                />
              </button>
            ) : null}
          </div>
          {subtitle ? (
            <p className="mt-1 truncate text-body text-muted-foreground" title={subtitle}>
              {subtitle}
            </p>
          ) : null}
          <p className="mt-1 truncate text-body font-medium text-muted-foreground">
            {[sportLabel, distanceLabel].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
    </section>
  );
}
