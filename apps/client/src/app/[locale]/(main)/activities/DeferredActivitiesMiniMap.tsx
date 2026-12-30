"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import { MapWebGLUnavailable } from "@/components/MapBoxMap/MapWebGLUnavailable";

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions,
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

export const ACTIVITIES_MINIMAP_IDLE_DELAY_MS = 1_000;
export const ACTIVITIES_MINIMAP_IDLE_TIMEOUT_MS = 2_000;
export const ACTIVITIES_MINIMAP_IDLE_FALLBACK_MS = 200;

export function ActivitiesMiniMapFallback() {
  return (
    <Skeleton
      aria-hidden="true"
      data-testid="activities-minimap-placeholder"
      className="h-full w-full rounded-control bg-muted/40"
    />
  );
}

function ActivitiesMiniMapErrorFallback() {
  return <MapWebGLUnavailable variant="mini" />;
}

const ActivitiesMiniMap = dynamic(
  () =>
    import("./ActivitiesMiniMap").then((module) => module.ActivitiesMiniMap),
  {
    ssr: false,
    loading: ActivitiesMiniMapFallback,
  },
);

/**
 * Automatically mounts the interactive mini-map after the slot intersects the
 * viewport, an initial ~1000ms settle delay elapses, and the browser reaches
 * an idle period so Mapbox/MapLibre JS never competes with first-paint FCP/LCP
 * or initial page-load bandwidth. User intent (pointer enter, click, or focus)
 * activates mounting immediately, while a fixed-size slot prevents CLS.
 */
export function DeferredActivitiesMiniMap({
  ready = true,
  title,
  delayMs = ACTIVITIES_MINIMAP_IDLE_DELAY_MS,
  idleTimeoutMs = ACTIVITIES_MINIMAP_IDLE_TIMEOUT_MS,
}: {
  ready?: boolean;
  title?: string;
  delayMs?: number;
  idleTimeoutMs?: number;
}) {
  const slotRef = React.useRef<HTMLDivElement>(null);
  const [isInViewport, setIsInViewport] = React.useState(false);
  const [shouldMountMap, setShouldMountMap] = React.useState(false);

  const activateImmediately = React.useCallback(() => {
    if (!ready || shouldMountMap) return;
    setShouldMountMap(true);
  }, [ready, shouldMountMap]);

  React.useEffect(() => {
    if (shouldMountMap || isInViewport) return;
    const node = slotRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsInViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsInViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [isInViewport, shouldMountMap]);

  React.useEffect(() => {
    if (!ready || !isInViewport || shouldMountMap) return;

    const idleWindow = window as IdleWindow;
    let delayTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let idleHandle: number | null = null;

    const scheduleIdleMount = () => {
      if (typeof idleWindow.requestIdleCallback === "function") {
        idleHandle = idleWindow.requestIdleCallback(
          () => {
            idleHandle = null;
            setShouldMountMap(true);
          },
          { timeout: idleTimeoutMs },
        );
        return;
      }

      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        setShouldMountMap(true);
      }, ACTIVITIES_MINIMAP_IDLE_FALLBACK_MS);
    };

    delayTimer = window.setTimeout(() => {
      delayTimer = null;
      scheduleIdleMount();
    }, delayMs);

    return () => {
      if (delayTimer !== null) {
        window.clearTimeout(delayTimer);
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      if (idleHandle !== null) {
        idleWindow.cancelIdleCallback?.(idleHandle);
      }
    };
  }, [delayMs, idleTimeoutMs, isInViewport, ready, shouldMountMap]);

  return (
    <div
      ref={slotRef}
      data-testid="activities-minimap-slot"
      tabIndex={shouldMountMap ? undefined : 0}
      aria-label={!shouldMountMap ? title : undefined}
      onPointerEnter={activateImmediately}
      onClick={activateImmediately}
      onFocus={activateImmediately}
      style={{ contain: "layout style paint" }}
      className="relative h-[200px] overflow-hidden rounded-control bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pc:h-[144px]"
    >
      {shouldMountMap ? (
        <ErrorBoundary fallback={ActivitiesMiniMapErrorFallback}>
          <ActivitiesMiniMap />
        </ErrorBoundary>
      ) : (
        <ActivitiesMiniMapFallback />
      )}
    </div>
  );
}
