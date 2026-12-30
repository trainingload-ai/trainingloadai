"use client";
import type { ReactNode } from "react";
import CardLoader from "../ui/CardLoader";
import type { RouteCoordinate } from "./activity-route-focus";
import { cn } from "@/lib/utils";
import {
  ActivityLayer,
  type ActivityMapPadding,
  useActivityLayerManager,
} from "./hooks/userActivityMapLayerManager";
import { MapWebGLUnavailable } from "./MapWebGLUnavailable";

interface MapBoxMapProps {
  activityLayer?: ActivityLayer;
  className?: string;
  containerId?: string;
  fitBoundsPadding?: ActivityMapPadding;
  fitBoundsMaxZoom?: number;
  isLoading?: boolean;
  interactive?: boolean;
  lockedFitBoundsPadding?: ActivityMapPadding;
  showInteractionOverlay?: boolean;
  focusDistanceM?: number | null;
  focusRangeM?: readonly [number, number] | null;
  focusCoordinate?: RouteCoordinate | null;
  focusTracks?: RouteCoordinate[][] | null;
  autoFitFocus?: boolean;
  onRouteReady?: () => void;
  onMapUnavailable?: () => void;
  fallback?: ReactNode;
}

const MapBoxMap = ({
  activityLayer,
  className,
  containerId = "map-container",
  fitBoundsPadding = 100,
  fitBoundsMaxZoom = 15,
  isLoading = false,
  interactive = true,
  lockedFitBoundsPadding = 50,
  showInteractionOverlay = true,
  focusDistanceM = null,
  focusRangeM = null,
  focusCoordinate,
  focusTracks,
  autoFitFocus = true,
  onRouteReady,
  onMapUnavailable,
  fallback,
}: MapBoxMapProps) => {
  // Map instance and layer lifecycle are owned by the hook; this component renders container and fallbacks.
  const { isMapConfigLoading, isMapUnavailable } = useActivityLayerManager({
    activityLayer,
    containerId,
    fitBoundsPadding,
    fitBoundsMaxZoom,
    interactive,
    lockedFitBoundsPadding,
    focusDistanceM,
    focusRangeM,
    focusCoordinate,
    focusTracks,
    autoFitFocus,
    onRouteReady,
    onMapUnavailable,
  });

  if (isMapUnavailable) {
    return (
      <div
        data-testid="map-webgl-unavailable"
        className={cn(
          "relative aspect-[16/9] min-h-[220px] w-full lg:min-h-[340px]",
          className,
        )}
      >
        {fallback ?? <MapWebGLUnavailable variant="card" />}
      </div>
    );
  }

  return (
    <div
      id={containerId}
      className={cn(
        "relative aspect-[16/9] min-h-[220px] w-full lg:min-h-[340px]",
        className,
      )}
    >
      {/* Map resources loading */}
      {(isLoading || isMapConfigLoading) && <CardLoader />}
      {!interactive && showInteractionOverlay ? (
        <div className="absolute inset-0 bg-black/5 dark:bg-white/5 z-1 cursor-not-allowed backdrop-blur-[0.5px] transition-all duration-200">
          <div className="absolute inset-0 bg-linear-to-br from-transparent via-transparent to-black/10 dark:to-white/10" />
        </div>
      ) : null}
    </div>
  );
};
export default MapBoxMap;
