"use client";

import React, { useState, useCallback } from "react";
import { encode } from "@mapbox/polyline";
import { useTranslations } from "next-intl";
import MapBoxMap from "@/components/MapBoxMap/MapBoxMap";
import { Button } from "@/components/ui/button";
import {
  SquareLock02Icon,
  SquareUnlock02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import ThemeLogo from "@/components/ui/ThemeLogo";
import { useActivityId } from "@/hooks/useActivityId";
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
  const [isMapLocked, setIsMapLocked] = useState(true); // 默认锁定

  // 优化地图锁定切换函数
  const toggleMapLock = useCallback(() => {
    setIsMapLocked(!isMapLocked);
  }, [isMapLocked]);

  const activityId = useActivityId();
  const mapContainerId = React.useId().replaceAll(":", "");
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
        className="h-[clamp(220px,22vw,310px)] min-h-0 aspect-auto lg:min-h-0"
      />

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
    </section>
  );
});

ActivityMap.displayName = "ActivityMap";

export default ActivityMap;
