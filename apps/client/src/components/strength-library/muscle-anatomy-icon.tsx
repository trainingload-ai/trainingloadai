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
   * "detail": exercise demonstration illustration (when available) + front/back anatomical SVG.
   */
  mode?: "badge" | "detail";
  /** Optional progressive WebP illustration URL; falls back to SVG on error or when omitted. */
  imageUrl?: string | null;
  imageAlt?: string;
  /** Accessible label for standalone non-decorative usage (omit inside labeled rows). */
  ariaLabel?: string;
  frontLabel?: string;
  backLabel?: string;
  /** Labels for switching between the exercise illustration and dual anatomy SVG in detail mode. */
  illustrationLabel?: string;
  musclesLabel?: string;
  primaryBadgeLabel?: string;
  secondaryBadgeLabels?: readonly string[];
  /** When badge sits inside a gray `bg-surface` list group, elevate its circular backdrop for crisp contrast. */
  onSurface?: boolean;
  className?: string;
};

/**
 * Procedural 20-muscle anatomical highlighter SVG bound to @trainingloadai/design-tokens,
 * with progressive WebP exercise illustration support and automatic SVG fallback.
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
  illustrationLabel,
  musclesLabel,
  primaryBadgeLabel,
  secondaryBadgeLabels = [],
  onSurface = false,
  className,
}: MuscleAnatomyIconProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [detailView, setDetailView] = useState<"illustration" | "muscles">(
    "illustration",
  );
  const showImage = Boolean(imageUrl && failedImageUrl !== imageUrl);

  if (mode === "badge") {
    const side = resolveAnatomyBadgeSide(primaryMuscle);
    return (
      <span
        data-slot="muscle-anatomy-badge"
        data-visual-kind={showImage ? "illustration" : "anatomy-svg"}
        data-anatomy-side={side}
        data-primary-muscle={primaryMuscle ?? "none"}
        className={cn(
          "relative inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full p-1",
          showImage
            ? onSurface
              ? "bg-card dark:bg-palette-zinc-200"
              : "bg-palette-zinc-100 dark:bg-palette-zinc-200"
            : onSurface
              ? "bg-card"
              : "bg-surface",
          className,
        )}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl!}
            alt={imageAlt}
            width={160}
            height={160}
            loading="lazy"
            decoding="async"
            className="size-full object-contain"
            onError={() => setFailedImageUrl(imageUrl ?? null)}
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

  const activeDetailView = showImage ? detailView : "muscles";

  return (
    <div
      data-slot="muscle-anatomy-detail"
      data-visual-kind={
        activeDetailView === "illustration" ? "illustration" : "anatomy-svg"
      }
      data-primary-muscle={primaryMuscle ?? "none"}
      className={cn("flex flex-col gap-3 rounded-surface bg-card p-3", className)}
    >
      {showImage && illustrationLabel && musclesLabel ? (
        <div
          role="group"
          aria-label={illustrationLabel}
          className="grid grid-cols-2 gap-1 rounded-control bg-surface p-1"
        >
          <button
            type="button"
            aria-pressed={activeDetailView === "illustration"}
            onClick={() => setDetailView("illustration")}
            className={cn(
              "rounded-compact px-2 py-1 text-xs font-medium transition-colors",
              activeDetailView === "illustration"
                ? "bg-card text-foreground shadow-card"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {illustrationLabel}
          </button>
          <button
            type="button"
            aria-pressed={activeDetailView === "muscles"}
            onClick={() => setDetailView("muscles")}
            className={cn(
              "rounded-compact px-2 py-1 text-xs font-medium transition-colors",
              activeDetailView === "muscles"
                ? "bg-card text-foreground shadow-card"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {musclesLabel}
          </button>
        </div>
      ) : null}
      {activeDetailView === "illustration" ? (
        <div
          data-slot="exercise-illustration-stage"
          className="flex h-48 w-full items-center justify-center overflow-hidden rounded-control bg-palette-zinc-100 p-3 dark:bg-palette-zinc-200"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl!}
            alt={imageAlt}
            width={512}
            height={512}
            decoding="async"
            className="h-full w-full object-contain"
            onError={() => setFailedImageUrl(imageUrl ?? null)}
          />
        </div>
      ) : (
        <div
          data-slot="exercise-muscles-stage"
          className="grid h-48 w-full grid-cols-2 gap-2"
          role={ariaLabel ? "img" : undefined}
          aria-label={ariaLabel}
        >
          <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 rounded-control bg-surface p-2">
            <AnatomyFigureSvg
              side="front"
              primaryMuscle={primaryMuscle}
              secondaryMuscles={secondaryMuscles}
              className="min-h-0 w-auto max-w-full flex-1"
            />
            {frontLabel ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                {frontLabel}
              </span>
            ) : null}
          </div>
          <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 rounded-control bg-surface p-2">
            <AnatomyFigureSvg
              side="back"
              primaryMuscle={primaryMuscle}
              secondaryMuscles={secondaryMuscles}
              className="min-h-0 w-auto max-w-full flex-1"
            />
            {backLabel ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                {backLabel}
              </span>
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
