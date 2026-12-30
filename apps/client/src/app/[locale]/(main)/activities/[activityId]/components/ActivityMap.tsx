"use client";

import React, { useState, useCallback } from "react";
import { encode } from "@mapbox/polyline";
import { useTranslations } from "next-intl";
import MapBoxMap from "@/components/MapBoxMap/MapBoxMap";
import { MapWebGLUnavailable } from "@/components/MapBoxMap/MapWebGLUnavailable";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import { Button } from "@/components/ui/button";
import {
  SquareLock02Icon,
  SquareUnlock02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import ThemeLogo from "@/components/ui/ThemeLogo";
import { useActivityId } from "@/hooks/useActivityId";
import { useGetActivity } from "@/hooks/useActivities";
import { useActivityLayer } from "@/api/useActivityLayer";
import {
  useActivityAnalysisLink,
  useActivityMapFocusDistance,
  useTimelineMapFocus,
} from "./activity-analysis-link-context";

const DESKTOP_MAP_PADDING = {
  top: 32,
  bottom: 32,
  left: 64,
  right: 64,
} as const;

const ActivityMap = React.memo(({ showEmpty = false }: { showEmpty?: boolean }) => {
  const t = useTranslations("ActivityMap");
  const tDetail = useTranslations("ActivityDetail");
  const tOverview = useTranslations("Overview");
  const [isMapLocked, setIsMapLocked] = useState(true); // Locked by default
  const [isMapUnavailable, setIsMapUnavailable] = useState(false);

  const toggleMapLock = useCallback(() => {
    setIsMapLocked((locked) => !locked);
  }, []);

  const handleMapUnavailable = useCallback(() => {
    setIsMapUnavailable(true);
  }, []);

  const activityId = useActivityId();
  const mapContainerId = React.useId().replaceAll(":", "");
  const { data: activity } = useGetActivity(activityId || "");
  const { data: activityLayer, isLoading } = useActivityLayer(activityId || "");
  const focus = useTimelineMapFocus();
  const timeline = focus?.activityId === activityId ? focus : null;
  const segments = timeline?.segments;
  const layer = React.useMemo(() => {
    if (!activityLayer || !segments?.length) return activityLayer;
    return {
      ...activityLayer,
      maps: segments
        .filter((segment) => segment.length > 1)
        .map((segment) => ({
          hashId: activityId || "",
          polyline: encode(segment.map((point) => [point[2], point[1]])),
        })),
    };
  }, [activityLayer, segments, activityId]);
  const { selectedInterval } = useActivityAnalysisLink();
  const hoveredDistanceM = useActivityMapFocusDistance();
  const selectedRangeM = React.useMemo<readonly [number, number] | null>(() => {
    if (
      typeof selectedInterval?.startDistanceM !== "number" ||
      !Number.isFinite(selectedInterval.startDistanceM) ||
      typeof selectedInterval.endDistanceM !== "number" ||
      !Number.isFinite(selectedInterval.endDistanceM) ||
      selectedInterval.endDistanceM <= selectedInterval.startDistanceM
    ) {
      return null;
    }
    return [selectedInterval.startDistanceM, selectedInterval.endDistanceM];
  }, [selectedInterval]);

  const hasThumbnail = Boolean(
    activity?.mapThumbnailUrl || activity?.mapThumbnailDarkUrl,
  );
  const mapFallback = hasThumbnail ? (
    <MapThumbnail
      lightUrl={activity?.mapThumbnailUrl}
      darkUrl={activity?.mapThumbnailDarkUrl}
      sizes="(min-width: 1024px) 900px, 100vw"
      className="h-full w-full rounded-none"
      fallback={<MapWebGLUnavailable variant="card" className="rounded-none" />}
    />
  ) : (
    <MapWebGLUnavailable variant="card" className="rounded-none" />
  );

  const ErrorBoundaryFallback = useCallback(
    () => (
      <div className="h-[clamp(220px,22vw,310px)] w-full">
        {hasThumbnail ? (
          <MapThumbnail
            lightUrl={activity?.mapThumbnailUrl}
            darkUrl={activity?.mapThumbnailDarkUrl}
            sizes="(min-width: 1024px) 900px, 100vw"
            className="h-full w-full rounded-none"
            fallback={
              <MapWebGLUnavailable variant="card" className="rounded-none" />
            }
          />
        ) : (
          <MapWebGLUnavailable variant="card" className="rounded-none" />
        )}
      </div>
    ),
    [hasThumbnail, activity?.mapThumbnailUrl, activity?.mapThumbnailDarkUrl],
  );

  if (!activityLayer?.maps?.length) {
    if (!showEmpty) return null;
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {isLoading ? tDetail("loading") : tOverview("noData")}
      </p>
    );
  }

  return (
    <section className="relative overflow-hidden rounded-card bg-surface shadow-card">
      <ErrorBoundary fallback={ErrorBoundaryFallback}>
        <MapBoxMap
          activityLayer={layer}
          containerId={`activity-detail-${mapContainerId}`}
          isLoading={isLoading}
          interactive={!isMapLocked}
          fitBoundsPadding={DESKTOP_MAP_PADDING}
          fitBoundsMaxZoom={17}
          lockedFitBoundsPadding={DESKTOP_MAP_PADDING}
          showInteractionOverlay={false}
          focusDistanceM={hoveredDistanceM}
          focusRangeM={selectedRangeM}
          focusCoordinate={timeline ? timeline.coordinate : undefined}
          focusTracks={timeline ? timeline.tracks : undefined}
          autoFitFocus={!timeline}
          onMapUnavailable={handleMapUnavailable}
          fallback={mapFallback}
          className="h-[clamp(220px,22vw,310px)] min-h-0 aspect-auto lg:min-h-0"
        />

        {!isMapUnavailable ? (
          <>
            <div className="pointer-events-none absolute left-2 top-2 rounded-control bg-background/85 px-2 py-1">
              <ThemeLogo width={96} />
            </div>

            <Button
              variant="secondary"
              size="icon"
              onClick={toggleMapLock}
              className="absolute bottom-4 right-4 z-10 rounded-full bg-popover/90 text-popover-foreground shadow-popover backdrop-blur-md transition-transform duration-200 hover:scale-105 hover:bg-popover active:scale-95"
              title={isMapLocked ? t("locked") : t("unlocked")}
              aria-label={isMapLocked ? t("locked") : t("unlocked")}
            >
              {isMapLocked ? (
                <HugeIcon icon={SquareLock02Icon} className="h-4 w-4" />
              ) : (
                <HugeIcon icon={SquareUnlock02Icon} className="h-4 w-4" />
              )}
            </Button>
          </>
        ) : null}
      </ErrorBoundary>
    </section>
  );
});

ActivityMap.displayName = "ActivityMap";

export default ActivityMap;
