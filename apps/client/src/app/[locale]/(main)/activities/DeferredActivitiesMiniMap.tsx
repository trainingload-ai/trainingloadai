"use client";

import * as React from "react";
import dynamic from "next/dynamic";

export function ActivitiesMiniMapFallback() {
  return (
    <div
      aria-hidden="true"
      data-testid="activities-minimap-placeholder"
      className="h-full w-full animate-pulse rounded-control bg-muted/70"
    />
  );
}

const ActivitiesMiniMap = dynamic(
  () =>
    import("./ActivitiesMiniMap").then((module) => module.ActivitiesMiniMap),
  {
    ssr: false,
    loading: ActivitiesMiniMapFallback,
  },
);

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout?: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/**
 * Defers mounting the mini-map chunk and its `/activities/layer?take=5` query
 * until the container is near the viewport and the browser is idle, keeping
 * first-paint list rendering unblocked while preserving a fixed slot height
 * (zero CLS).
 */
export function DeferredActivitiesMiniMap({
  ready = true,
  idleTimeoutMs = 300,
}: {
  ready?: boolean;
  idleTimeoutMs?: number;
}) {
  const slotRef = React.useRef<HTMLDivElement>(null);
  const [isNearViewport, setIsNearViewport] = React.useState(false);
  const [shouldMountMap, setShouldMountMap] = React.useState(false);

  React.useEffect(() => {
    if (isNearViewport) return;
    const node = slotRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isNearViewport]);

  React.useEffect(() => {
    if (!ready || !isNearViewport || shouldMountMap) return;
    const idleWindow = window as IdleWindow;
    if (typeof idleWindow.requestIdleCallback === "function") {
      const handle = idleWindow.requestIdleCallback(
        () => setShouldMountMap(true),
        { timeout: idleTimeoutMs },
      );
      return () => idleWindow.cancelIdleCallback?.(handle);
    }
    const timer = window.setTimeout(
      () => setShouldMountMap(true),
      Math.min(120, idleTimeoutMs),
    );
    return () => window.clearTimeout(timer);
  }, [idleTimeoutMs, isNearViewport, ready, shouldMountMap]);

  return (
    <div
      ref={slotRef}
      className="relative h-[200px] overflow-hidden rounded-control bg-surface pc:h-[144px]"
    >
      {shouldMountMap ? <ActivitiesMiniMap /> : <ActivitiesMiniMapFallback />}
    </div>
  );
}
