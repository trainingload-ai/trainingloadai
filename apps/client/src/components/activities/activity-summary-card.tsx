"use client";

import * as React from "react";
import {
  Activity01Icon,
  ArrowRight01Icon,
  Bicycle01Icon,
  Dumbbell01Icon,
  HelpCircleIcon,
  MountainIcon,
  Orbit01Icon,
  RunningShoesIcon,
  ShipWheelIcon,
  StretchHorizontalIcon,
  SwimmingIcon,
  WorkoutStretchingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import {
  getActivitySportVisual,
  type ActivitySportVisual,
} from "@shared/activity-visual";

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

function SportIcon({ visual }: { visual: ActivitySportVisual }) {
  const className = "h-5 w-5";
  return (
    <span aria-hidden="true">
      {visual === "cycling" ? <HugeIcon icon={Bicycle01Icon} className={className} /> : null}
      {visual === "swim" ? <HugeIcon icon={SwimmingIcon} className={className} /> : null}
      {visual === "walking" || visual === "run" ? (
        <HugeIcon icon={RunningShoesIcon} className={className} />
      ) : null}
      {visual === "hiking" ? <HugeIcon icon={MountainIcon} className={className} /> : null}
      {visual === "strength" ? <HugeIcon icon={Dumbbell01Icon} className={className} /> : null}
      {visual === "stretching" ? (
        <HugeIcon icon={StretchHorizontalIcon} className={className} />
      ) : null}
      {visual === "hiit" || visual === "other" ? (
        <HugeIcon icon={Activity01Icon} className={className} />
      ) : null}
      {visual === "yoga" ? <HugeIcon icon={WorkoutStretchingIcon} className={className} /> : null}
      {visual === "rowing" ? <HugeIcon icon={ShipWheelIcon} className={className} /> : null}
      {visual === "elliptical" ? <HugeIcon icon={Orbit01Icon} className={className} /> : null}
      {visual === "unknown" ? <HugeIcon icon={HelpCircleIcon} className={className} /> : null}
    </span>
  );
}

export function getActivitySummarySportClassName(
  sportType: ActivitySummaryCardSport,
  subSportType?: string | null,
) {
  const visual = getActivitySportVisual(sportType, subSportType);
  if (visual === "cycling") {
    return "text-slate-500/80 dark:text-slate-300";
  }
  if (visual === "swim" || visual === "rowing") {
    return "text-cyan-700/55 dark:text-cyan-200/70";
  }
  if (visual === "strength" || visual === "hiit") {
    return "text-stone-500/80 dark:text-stone-300";
  }
  if (visual === "stretching" || visual === "yoga") {
    return "text-violet-700/50 dark:text-violet-200/70";
  }
  if (visual === "unknown") {
    return "text-zinc-400 dark:text-zinc-400";
  }
  return "text-success/70";
}

function ActivityThumbnail({
  sportType,
  subSportType,
  mapThumbnailDarkUrl,
  mapThumbnailUrl,
  priority = false,
}: {
  sportType: ActivitySummaryCardSport;
  subSportType?: string | null;
  mapThumbnailDarkUrl?: string | null;
  mapThumbnailUrl?: string | null;
  priority?: boolean;
}) {
  const sportVisual = getActivitySportVisual(sportType, subSportType);

  return (
    <MapThumbnail
      lightUrl={mapThumbnailUrl}
      darkUrl={mapThumbnailDarkUrl}
      priority={priority}
      sizes="96px"
      className="h-20 w-24"
      fallback={
        <div
          className={cn(
            "relative flex h-full w-full items-center justify-center overflow-hidden bg-secondary",
            getActivitySummarySportClassName(sportType, subSportType),
          )}
        >
          <span className="relative flex h-9 w-9 items-center justify-center rounded-control bg-card">
            <SportIcon visual={sportVisual} />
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
  const openContent = (
    <>
      <span className="block truncate">{title}</span>
      {showChevron ? (
        <HugeIcon
          icon={ArrowRight01Icon}
          aria-hidden
          className="absolute end-3 top-3 size-5 text-muted-foreground rtl:rotate-180"
        />
      ) : null}
    </>
  );

  return (
    <article
      className={cn(
        "relative rounded-card bg-card p-4 shadow-card transition-colors",
        clickable && "tap-feedback hover:bg-muted/60",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <ActivityThumbnail
          sportType={sportType}
          subSportType={subSportType}
          mapThumbnailDarkUrl={mapThumbnailDarkUrl}
          mapThumbnailUrl={mapThumbnailUrl}
          priority={thumbnailPriority}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className={cn("min-w-0 flex-1", showChevron && "pe-6")}>
              <h2 className="text-sm font-semibold text-foreground">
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
                <p className="mt-0.5 truncate text-mobile-caption text-muted-foreground pc:text-caption">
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
          {footer ? <footer className={cn("mt-3", clickable && secondaryActionClassName)}>{footer}</footer> : null}
        </div>
      </div>
    </article>
  );
}
