"use client";

import * as React from "react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  ActivitySportIcon,
  getActivitySportTintClassName,
} from "@/components/icons/sport-icon";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import { getActivitySportVisual } from "@shared/activity-visual";

export type ActivitySummaryCardSport =
  | "RUN"
  | "CYCLING"
  | "SWIM"
  | "UNKNOWN"
  | string;

type ActivitySummaryCardProps = {
  title: string;
  subtitle?: string | null;
  sportType: ActivitySummaryCardSport;
  subSportType?: string | null;
  sportLabel?: string | null;
  startLabel?: string | null;
  distanceMeters?: number | null;
  durationSeconds?: number | null;
  load?: number | null;
  note?: string | null;
  mapThumbnailUrl?: string | null;
  mapThumbnailDarkUrl?: string | null;
  thumbnailPriority?: boolean;
  loadLabel?: string;
  headerAction?: React.ReactNode;
  footer?: React.ReactNode;
  compact?: boolean;
  className?: string;
} & ({ href: string; onOpen?: never } | { href?: never; onOpen?: () => void });

const openClassName =
  "block w-full text-start after:absolute after:inset-0 after:rounded-surface focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring";

const secondaryActionClassName =
  "[&_:is(a,button,[tabindex])]:relative [&_:is(a,button,[tabindex])]:z-10";

function formatDuration(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "--";
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const rest = String(rounded % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}

export function getActivitySummarySportClassName(
  sportType: ActivitySummaryCardSport,
  subSportType?: string | null,
) {
  return getActivitySportTintClassName(sportType, subSportType);
}

function ActivityThumbnail({
  sportType,
  subSportType,
  mapThumbnailDarkUrl,
  mapThumbnailUrl,
  priority = false,
  compact = false,
}: {
  sportType: ActivitySummaryCardSport;
  subSportType?: string | null;
  mapThumbnailDarkUrl?: string | null;
  mapThumbnailUrl?: string | null;
  priority?: boolean;
  compact?: boolean;
}) {
  const sportVisual = getActivitySportVisual(sportType, subSportType);
  const hasMapThumbnail = Boolean(mapThumbnailUrl || mapThumbnailDarkUrl);

  if (compact && !hasMapThumbnail) {
    return (
      <span
        data-activity-compact-icon=""
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-control bg-secondary",
          getActivitySummarySportClassName(sportType, subSportType),
        )}
      >
        <ActivitySportIcon visual={sportVisual} className="h-5 w-5" />
      </span>
    );
  }

  return (
    <MapThumbnail
      lightUrl={mapThumbnailUrl}
      darkUrl={mapThumbnailDarkUrl}
      priority={priority}
      sizes={compact ? "64px" : "96px"}
      className={compact ? "h-14 w-16" : "h-20 w-24"}
      fallback={
        <div
          className={cn(
            "relative flex h-full w-full items-center justify-center overflow-hidden bg-secondary",
            getActivitySummarySportClassName(sportType, subSportType),
          )}
        >
          <span className="relative flex h-9 w-9 items-center justify-center rounded-control bg-card">
            <ActivitySportIcon visual={sportVisual} className="h-5 w-5" />
          </span>
        </div>
      }
    />
  );
}

export function ActivitySummaryCard({
  title,
  subtitle,
  sportType,
  subSportType,
  sportLabel,
  startLabel,
  distanceMeters,
  durationSeconds,
  load,
  note,
  mapThumbnailDarkUrl,
  mapThumbnailUrl,
  thumbnailPriority = false,
  loadLabel = "load",
  href,
  onOpen,
  headerAction,
  footer,
  compact = false,
  className,
}: ActivitySummaryCardProps) {
  const distanceLabel =
    typeof distanceMeters === "number" && Number.isFinite(distanceMeters) && distanceMeters > 0
      ? `${(distanceMeters / 1000).toFixed(1)} km`
      : null;
  const meta = [
    sportLabel,
    startLabel,
    distanceLabel,
    durationSeconds === undefined ? null : formatDuration(durationSeconds),
    typeof load === "number" && Number.isFinite(load)
      ? `${loadLabel} ${load}`
      : null,
  ]
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);
  const clickable = Boolean(href || onOpen);
  const showChevron = clickable && !headerAction;
  const centerCompactRow = compact && !note && !footer;
  const openContent = (
    <>
      <span className="block truncate">{title}</span>
      {showChevron ? (
        <HugeIcon
          icon={ArrowRight01Icon}
          aria-hidden
          className={cn(
            "absolute end-3 size-5 text-muted-foreground rtl:rotate-180",
            centerCompactRow ? "top-1/2 -translate-y-1/2" : "top-3",
          )}
        />
      ) : null}
    </>
  );

  return (
    <article
      className={cn(
        "relative rounded-card bg-card shadow-card transition-colors",
        compact ? "p-3" : "p-4",
        clickable && "tap-feedback hover:bg-muted/60",
        className,
      )}
    >
      <div
        className={cn(
          "flex gap-3",
          centerCompactRow ? "items-center" : "items-start",
        )}
      >
        <ActivityThumbnail
          sportType={sportType}
          subSportType={subSportType}
          mapThumbnailDarkUrl={mapThumbnailDarkUrl}
          mapThumbnailUrl={mapThumbnailUrl}
          priority={thumbnailPriority}
          compact={compact}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className={cn("min-w-0 flex-1", showChevron && "pe-6")}>
              <h2 className="text-sm font-semibold leading-5 text-foreground">
                {/* Keep tap feedback on the card so the hit area stays positioned relative to it. */}
                {href ? (
                  <Link href={href} prefetch={false} data-tap-feedback="false" className={openClassName}>
                    {openContent}
                  </Link>
                ) : onOpen ? (
                  <button type="button" data-tap-feedback="false" className={openClassName} onClick={onOpen}>
                    {openContent}
                  </button>
                ) : (
                  <span className="block truncate">{title}</span>
                )}
              </h2>
              {subtitle ? (
                <p className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-caption">
                  {subtitle}
                </p>
              ) : null}
              {meta.length > 0 ? (
                <div className="mt-1 text-mobile-caption pc:text-caption tabular-nums text-muted-foreground">
                  {meta.join(" · ")}
                </div>
              ) : null}
            </div>
            {headerAction ? (
              <div className={cn("flex shrink-0 items-center justify-end", secondaryActionClassName)}>
                {headerAction}
              </div>
            ) : null}
          </div>
          {note ? (
            <p className="mt-2 text-sm leading-5 text-muted-foreground">
              {note}
            </p>
          ) : null}
          {footer ? (
            <footer
              className={cn(
                compact ? "mt-2" : "mt-3",
                clickable && secondaryActionClassName,
              )}
            >
              {footer}
            </footer>
          ) : null}
        </div>
      </div>
    </article>
  );
}
