"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { MapsLocation01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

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

function StaticRoutePreviewSvg() {
  return (
    <svg
      viewBox="0 0 320 144"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="h-full w-full select-none"
    >
      {/* Subtle topographic grid using semantic divider tokens */}
      <g className="stroke-divider/60" strokeWidth="1" fill="none">
        <path d="M0 32 H320 M0 72 H320 M0 112 H320" />
        <path d="M64 0 V144 M160 0 V144 M256 0 V144" />
      </g>
      {/* Secondary terrain contour lines */}
      <g
        className="stroke-muted-foreground/20"
        strokeWidth="1.25"
        fill="none"
        strokeLinecap="round"
      >
        <path d="M-12 118 C 36 92, 74 106, 120 80 C 166 54, 212 72, 262 42 C 288 26, 308 24, 332 18" />
        <path d="M-10 46 C 34 38, 72 62, 118 50 C 162 38, 206 16, 258 28 C 284 34, 306 50, 330 56" />
      </g>
      {/* Primary vector route silhouette */}
      <path
        d="M36 108 C 58 88, 74 62, 108 66 C 142 70, 152 38, 190 42 C 224 46, 232 82, 266 72 C 280 68, 290 56, 296 44"
        fill="none"
        className="stroke-primary/80"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="36"
        cy="108"
        r="3.5"
        className="fill-background stroke-primary"
        strokeWidth="2"
      />
      <circle cx="296" cy="44" r="3.5" className="fill-primary" />
    </svg>
  );
}

/**
 * Renders a zero-WebGL static vector route preview by default so the activities
 * page avoids loading ~468KB gz Mapbox GL JS and blocking main-thread TBT on
 * initial load. The interactive Mapbox GL mini-map is dynamically imported and
 * mounted only when the user explicitly activates it.
 */
export function DeferredActivitiesMiniMap({
  ready = true,
  title,
  actionLabel = "Open interactive map",
  routeSummary,
}: {
  ready?: boolean;
  title?: string;
  actionLabel?: string;
  routeSummary?: string;
}) {
  const [interactiveRequested, setInteractiveRequested] = React.useState(false);
  const shouldMountMap = ready && interactiveRequested;

  return (
    <div className="relative h-[200px] overflow-hidden rounded-control bg-surface pc:h-[144px]">
      {shouldMountMap ? (
        <ActivitiesMiniMap />
      ) : (
        <div
          data-testid="activities-minimap-placeholder"
          className="relative h-full w-full overflow-hidden rounded-control bg-surface"
        >
          <StaticRoutePreviewSvg />
          {title ? (
            <div className="pointer-events-none absolute left-3 top-2 flex items-center gap-2 pc:hidden">
              <span className="rounded-control bg-card/90 px-2 py-1 text-caption font-medium text-foreground shadow-card">
                {title}
              </span>
            </div>
          ) : null}
          {routeSummary ? (
            <div className="pointer-events-none absolute bottom-2 left-3 hidden pc:block">
              <span className="rounded-control bg-card/90 px-2 py-1 text-caption text-muted-foreground shadow-card">
                {routeSummary}
              </span>
            </div>
          ) : null}
          <div className="absolute bottom-2 right-2">
            <button
              type="button"
              data-testid="activities-minimap-activate"
              aria-label={actionLabel}
              disabled={!ready}
              onClick={() => setInteractiveRequested(true)}
              className="inline-flex h-7 items-center gap-2 rounded-control bg-card/95 px-3 text-caption font-medium text-foreground shadow-card transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <HugeIcon
                icon={MapsLocation01Icon}
                className="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <span>{actionLabel}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
