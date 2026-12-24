"use client";

import { useState } from "react";
import {
  ANATOMY_MUSCLE_PATHS,
  ANATOMY_SILHOUETTE_PATHS,
  ANATOMY_SVG_VIEWBOX,
  resolveAnatomyBadgeSide,
  type AnatomySilhouetteSide,
} from "@shared/strength-muscle-anatomy-paths";
import type { StrengthMuscleGroup } from "@shared/strength-exercise-taxonomy";
import { cn } from "@/lib/utils";

type AnatomyFigureProps = {
  side: AnatomySilhouetteSide;
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  className?: string;
  ariaLabel?: string;
};

function AnatomyFigureSvg({
  side,
  primaryMuscle,
  secondaryMuscles = [],
  className,
  ariaLabel,
}: AnatomyFigureProps) {
  const silhouette = ANATOMY_SILHOUETTE_PATHS[side];
  const primaryPaths = primaryMuscle
    ? ANATOMY_MUSCLE_PATHS[primaryMuscle][side]
    : [];
  const secondaryList = secondaryMuscles.filter(
    (muscle) => muscle !== primaryMuscle,
  );

  return (
    <svg
      viewBox={ANATOMY_SVG_VIEWBOX}
      fill="none"
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      className={cn("select-none", className)}
    >
      <g className="fill-muted-foreground/25 stroke-muted-foreground/35">
        {silhouette.map((d, index) => (
          <path key={`body-${index}`} d={d} strokeWidth="1.2" />
        ))}
      </g>
      {secondaryList.map((muscle) => {
        const paths = ANATOMY_MUSCLE_PATHS[muscle][side];
        if (!paths.length) return null;
        return (
          <g
            key={`secondary-${muscle}`}
            data-muscle-role="secondary"
            data-muscle-group={muscle}
            className="fill-palette-red-500/35 dark:fill-destructive/35"
          >
            {paths.map((d, index) => (
              <path key={index} d={d} />
            ))}
          </g>
        );
      })}
      {primaryMuscle && primaryPaths.length > 0 ? (
        <g
          data-muscle-role="primary"
          data-muscle-group={primaryMuscle}
          className="fill-palette-red-500 dark:fill-destructive"
        >
          {primaryPaths.map((d, index) => (
            <path key={index} d={d} />
          ))}
        </g>
      ) : null}
    </svg>
  );
}

export type MuscleAnatomyIconProps = {
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  /**
   * "badge": compact 40x40 thumbnail that automatically picks front or back view.
   * "detail": front + back dual anatomical figure with optional muscle legend pills.
   */
  mode?: "badge" | "detail";
  /** Optional Phase 2 progressive illustration slot; falls back to SVG on error. */
  imageUrl?: string | null;
  imageAlt?: string;
  /** Accessible label for standalone non-decorative usage (omit inside labeled rows). */
  ariaLabel?: string;
  frontLabel?: string;
  backLabel?: string;
  primaryBadgeLabel?: string;
  secondaryBadgeLabels?: readonly string[];
  className?: string;
};

/**
 * Procedural 20-muscle anatomical highlighter SVG bound to @trainingloadai/design-tokens.
 * Uses classic anatomical coral red (primary) and soft translucent red (secondary)
 * over a neutral silhouette that adapts cleanly to light and dark themes.
 */
export function MuscleAnatomyIcon({
  primaryMuscle,
  secondaryMuscles = [],
  mode = "badge",
  imageUrl,
  imageAlt = "",
  ariaLabel,
  frontLabel,
  backLabel,
  primaryBadgeLabel,
  secondaryBadgeLabels = [],
  className,
}: MuscleAnatomyIconProps) {
  const [imageFailed, setImageFailed] = useState(false);

  if (mode === "badge") {
    const side = resolveAnatomyBadgeSide(primaryMuscle);
    const showImage = Boolean(imageUrl && !imageFailed);
    return (
      <span
        data-slot="muscle-anatomy-badge"
        data-anatomy-side={side}
        data-primary-muscle={primaryMuscle ?? "none"}
        className={cn(
          "relative inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface p-1",
          className,
        )}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl!}
            alt={imageAlt}
            loading="lazy"
            className="size-full object-contain"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <AnatomyFigureSvg
            side={side}
            primaryMuscle={primaryMuscle}
            secondaryMuscles={secondaryMuscles}
            ariaLabel={ariaLabel}
            className="h-full w-auto"
          />
        )}
      </span>
    );
  }

  const showImage = Boolean(imageUrl && !imageFailed);

  return (
    <div
      data-slot="muscle-anatomy-detail"
      data-primary-muscle={primaryMuscle ?? "none"}
      className={cn("flex flex-col gap-3 rounded-surface bg-card p-3", className)}
    >
      {showImage ? (
        <div className="flex h-36 items-center justify-center overflow-hidden rounded-control bg-surface p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl!}
            alt={imageAlt}
            loading="lazy"
            className="h-full w-auto object-contain"
            onError={() => setImageFailed(true)}
          />
        </div>
      ) : (
        <div
          className="grid grid-cols-2 gap-2"
          role={ariaLabel ? "img" : undefined}
          aria-label={ariaLabel}
        >
          <div className="flex flex-col items-center gap-1 rounded-control bg-surface p-2">
            <AnatomyFigureSvg
              side="front"
              primaryMuscle={primaryMuscle}
              secondaryMuscles={secondaryMuscles}
              className="h-28 w-auto"
            />
            {frontLabel ? (
              <span className="text-xs text-muted-foreground">{frontLabel}</span>
            ) : null}
          </div>
          <div className="flex flex-col items-center gap-1 rounded-control bg-surface p-2">
            <AnatomyFigureSvg
              side="back"
              primaryMuscle={primaryMuscle}
              secondaryMuscles={secondaryMuscles}
              className="h-28 w-auto"
            />
            {backLabel ? (
              <span className="text-xs text-muted-foreground">{backLabel}</span>
            ) : null}
          </div>
        </div>
      )}
      {primaryBadgeLabel || secondaryBadgeLabels.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {primaryBadgeLabel ? (
            <span className="inline-flex items-center gap-1 rounded-badge bg-destructive-soft px-2 py-1 text-xs font-medium text-destructive">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-palette-red-500 dark:bg-destructive"
              />
              {primaryBadgeLabel}
            </span>
          ) : null}
          {secondaryBadgeLabels.map((label) => (
            <span
              key={label}
              className="inline-flex items-center gap-1 rounded-badge bg-surface px-2 py-1 text-xs text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-palette-red-500/35 dark:bg-destructive/35"
              />
              {label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
