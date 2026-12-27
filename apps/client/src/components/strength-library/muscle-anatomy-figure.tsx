"use client";

import { useState } from "react";
import {
  ANATOMY_CONTOUR_PATHS,
  ANATOMY_MUSCLE_PATHS,
  ANATOMY_SILHOUETTE_PATHS,
  ANATOMY_SVG_VIEWBOX,
  type AnatomySilhouetteSide,
} from "@shared/strength-muscle-anatomy-paths";
import type { StrengthMuscleGroup } from "@shared/strength-exercise-taxonomy";
import { cn } from "@/lib/utils";

export type AnatomyFigureProps = {
  side: AnatomySilhouetteSide;
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  /** Show fine internal anatomical linework (enabled in detail/preview views, omitted in 40px badges). */
  detailed?: boolean;
  /** Currently hovered muscle group for synchronized SVG <-> chip emphasis. */
  hoveredMuscle?: StrengthMuscleGroup | null;
  onHoverMuscle?: (muscle: StrengthMuscleGroup | null) => void;
  className?: string;
  ariaLabel?: string;
};

/**
 * Swiss-editorial anatomical vector silhouette highlighting primary and
 * secondary muscles from the canonical 20-muscle taxonomy.
 */
export function AnatomyFigureSvg({
  side,
  primaryMuscle,
  secondaryMuscles = [],
  detailed = false,
  hoveredMuscle = null,
  onHoverMuscle,
  className,
  ariaLabel,
}: AnatomyFigureProps) {
  const silhouette = ANATOMY_SILHOUETTE_PATHS[side];
  const contours = detailed ? ANATOMY_CONTOUR_PATHS[side] : [];
  const primaryPaths = primaryMuscle
    ? ANATOMY_MUSCLE_PATHS[primaryMuscle][side]
    : [];
  const secondaryList = secondaryMuscles.filter(
    (muscle) => muscle !== primaryMuscle,
  );
  const interactive = Boolean(onHoverMuscle);

  return (
    <svg
      viewBox={ANATOMY_SVG_VIEWBOX}
      fill="none"
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      className={cn("select-none overflow-visible", className)}
    >
      {/* Neutral athletic body base with crisp editorial slate outline */}
      <g className="fill-palette-zinc-200 stroke-palette-slate-700/75 dark:fill-palette-slate-800 dark:stroke-palette-slate-400/70">
        {silhouette.map((d, index) => (
          <path
            key={`body-${index}`}
            d={d}
            strokeWidth={detailed ? 1.15 : 1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>

      {/* Subtle internal anatomical contour linework in detail mode */}
      {contours.length > 0 ? (
        <g
          aria-hidden="true"
          data-slot="anatomy-contours"
          className="pointer-events-none stroke-palette-slate-500/35 dark:stroke-palette-slate-400/30"
        >
          {contours.map((d, index) => (
            <path
              key={`contour-${index}`}
              d={d}
              strokeWidth={0.65}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>
      ) : null}

      {/* Secondary muscle regions (soft coral-pink) */}
      {secondaryList.map((muscle) => {
        const paths = ANATOMY_MUSCLE_PATHS[muscle][side];
        if (!paths.length) return null;
        const isHovered = hoveredMuscle === muscle;
        const isDimmed = hoveredMuscle !== null && !isHovered;
        return (
          <g
            key={`secondary-${muscle}`}
            data-muscle-role="secondary"
            data-muscle-group={muscle}
            data-hovered={isHovered ? "true" : undefined}
            onMouseEnter={interactive ? () => onHoverMuscle?.(muscle) : undefined}
            onMouseLeave={interactive ? () => onHoverMuscle?.(null) : undefined}
            className={cn(
              "transition-opacity duration-150 motion-reduce:transition-none",
              interactive && "cursor-pointer",
              isHovered
                ? "fill-palette-red-500/60 stroke-palette-red-600/80 dark:fill-destructive/60 dark:stroke-palette-red-300/80"
                : "fill-palette-red-500/35 stroke-palette-red-500/50 dark:fill-destructive/35 dark:stroke-destructive/50",
              isDimmed ? "opacity-40" : "opacity-100",
            )}
          >
            {paths.map((d, index) => (
              <path
                key={index}
                d={d}
                strokeWidth={detailed ? (isHovered ? 0.85 : 0.45) : 0}
                strokeLinejoin="round"
              />
            ))}
          </g>
        );
      })}

      {/* Primary muscle region (vivid anatomical red) */}
      {primaryMuscle && primaryPaths.length > 0 ? (
        <g
          data-muscle-role="primary"
          data-muscle-group={primaryMuscle}
          data-hovered={hoveredMuscle === primaryMuscle ? "true" : undefined}
          onMouseEnter={
            interactive ? () => onHoverMuscle?.(primaryMuscle) : undefined
          }
          onMouseLeave={interactive ? () => onHoverMuscle?.(null) : undefined}
          className={cn(
            "transition-opacity duration-150 motion-reduce:transition-none",
            interactive && "cursor-pointer",
            hoveredMuscle === primaryMuscle
              ? "fill-palette-red-600 stroke-palette-red-700/90 dark:fill-destructive dark:stroke-palette-red-300"
              : "fill-palette-red-500 stroke-palette-red-700/45 dark:fill-destructive dark:stroke-destructive/80",
            hoveredMuscle !== null && hoveredMuscle !== primaryMuscle
              ? "opacity-40"
              : "opacity-100",
          )}
        >
          {primaryPaths.map((d, index) => (
            <path
              key={index}
              d={d}
              strokeWidth={
                detailed ? (hoveredMuscle === primaryMuscle ? 0.9 : 0.5) : 0
              }
              strokeLinejoin="round"
            />
          ))}
        </g>
      ) : null}
    </svg>
  );
}

export type MuscleChipItem = {
  muscle?: StrengthMuscleGroup;
  label: string;
  role: "primary" | "secondary";
};

export function buildMuscleChipItems({
  primaryMuscle,
  secondaryMuscles = [],
  primaryBadgeLabel,
  secondaryBadgeLabels = [],
}: {
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  primaryBadgeLabel?: string;
  secondaryBadgeLabels?: readonly string[];
}): MuscleChipItem[] {
  const chips: MuscleChipItem[] = [];
  if (primaryBadgeLabel) {
    chips.push({
      muscle: primaryMuscle ?? undefined,
      label: primaryBadgeLabel,
      role: "primary",
    });
  }
  const filteredSecondary = secondaryMuscles.filter(
    (muscle) => muscle !== primaryMuscle,
  );
  secondaryBadgeLabels.forEach((label, index) => {
    chips.push({
      muscle: filteredSecondary[index],
      label,
      role: "secondary",
    });
  });
  return chips;
}

export function MuscleLegendChips({
  chips,
  hoveredMuscle,
  onHoverMuscle,
  className,
}: {
  chips: readonly MuscleChipItem[];
  hoveredMuscle?: StrengthMuscleGroup | null;
  onHoverMuscle?: (muscle: StrengthMuscleGroup | null) => void;
  className?: string;
}) {
  if (chips.length === 0) return null;

  return (
    <div
      data-slot="muscle-legend-chips"
      className={cn("flex flex-wrap gap-1", className)}
    >
      {chips.map((chip) => {
        const isHovered = Boolean(chip.muscle && hoveredMuscle === chip.muscle);
        const isDimmed = Boolean(
          hoveredMuscle && chip.muscle && hoveredMuscle !== chip.muscle,
        );
        const interactive = Boolean(chip.muscle && onHoverMuscle);

        return (
          <span
            key={`${chip.role}-${chip.muscle ?? chip.label}`}
            data-slot="muscle-legend-chip"
            data-muscle-role={chip.role}
            data-muscle-group={chip.muscle ?? undefined}
            data-hovered={isHovered ? "true" : undefined}
            onMouseEnter={
              interactive && chip.muscle
                ? () => onHoverMuscle?.(chip.muscle!)
                : undefined
            }
            onMouseLeave={
              interactive ? () => onHoverMuscle?.(null) : undefined
            }
            className={cn(
              "inline-flex items-center gap-1 rounded-badge px-2 py-1 text-xs transition-[background-color,color,opacity,box-shadow] duration-150 motion-reduce:transition-none",
              interactive && "cursor-default",
              chip.role === "primary"
                ? isHovered
                  ? "bg-destructive-soft font-semibold text-destructive shadow-card"
                  : "bg-destructive-soft font-medium text-destructive"
                : isHovered
                  ? "bg-muted font-medium text-foreground shadow-card"
                  : "bg-surface text-muted-foreground",
              isDimmed && "opacity-55",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full transition-colors",
                chip.role === "primary"
                  ? "bg-palette-red-500 dark:bg-destructive"
                  : isHovered
                    ? "bg-palette-red-500/65 dark:bg-destructive/65"
                    : "bg-palette-red-500/35 dark:bg-destructive/35",
              )}
            />
            {chip.label}
          </span>
        );
      })}
    </div>
  );
}

export type DualMuscleAnatomyCardProps = {
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  frontLabel?: string;
  backLabel?: string;
  ariaLabel?: string;
  primaryBadgeLabel?: string;
  secondaryBadgeLabels?: readonly string[];
  /** Optional controlled hover state when synchronized with external chips. */
  hoveredMuscle?: StrengthMuscleGroup | null;
  onHoverMuscle?: (muscle: StrengthMuscleGroup | null) => void;
  /** Hide built-in chips when the parent renders MuscleLegendChips externally. */
  showChips?: boolean;
  stageClassName?: string;
  className?: string;
};

/**
 * Unified single borderless Front + Back anatomical distribution card with
 * subtle localized captions and bidirectional hover synchronization.
 */
export function DualMuscleAnatomyCard({
  primaryMuscle,
  secondaryMuscles = [],
  frontLabel,
  backLabel,
  ariaLabel,
  primaryBadgeLabel,
  secondaryBadgeLabels = [],
  hoveredMuscle: controlledHover,
  onHoverMuscle: controlledOnHover,
  showChips = true,
  stageClassName,
  className,
}: DualMuscleAnatomyCardProps) {
  const [internalHover, setInternalHover] =
    useState<StrengthMuscleGroup | null>(null);
  const hoveredMuscle =
    controlledHover !== undefined ? controlledHover : internalHover;
  const setHoveredMuscle = controlledOnHover ?? setInternalHover;

  const chips = buildMuscleChipItems({
    primaryMuscle,
    secondaryMuscles,
    primaryBadgeLabel,
    secondaryBadgeLabels,
  });

  return (
    <div
      data-slot="dual-muscle-anatomy-card"
      className={cn("flex flex-col gap-3", className)}
    >
      <div
        data-slot="exercise-muscles-stage"
        className={cn(
          "grid h-48 w-full grid-cols-2 gap-3 rounded-control bg-surface px-3 py-3",
          stageClassName,
        )}
        role={ariaLabel ? "img" : undefined}
        aria-label={ariaLabel}
      >
        <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1">
          <AnatomyFigureSvg
            side="front"
            detailed
            primaryMuscle={primaryMuscle}
            secondaryMuscles={secondaryMuscles}
            hoveredMuscle={hoveredMuscle}
            onHoverMuscle={setHoveredMuscle}
            className="min-h-0 w-auto max-w-full flex-1"
          />
          {frontLabel ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              {frontLabel}
            </span>
          ) : null}
        </div>
        <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1">
          <AnatomyFigureSvg
            side="back"
            detailed
            primaryMuscle={primaryMuscle}
            secondaryMuscles={secondaryMuscles}
            hoveredMuscle={hoveredMuscle}
            onHoverMuscle={setHoveredMuscle}
            className="min-h-0 w-auto max-w-full flex-1"
          />
          {backLabel ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              {backLabel}
            </span>
          ) : null}
        </div>
      </div>
      {showChips ? (
        <MuscleLegendChips
          chips={chips}
          hoveredMuscle={hoveredMuscle}
          onHoverMuscle={setHoveredMuscle}
        />
      ) : null}
    </div>
  );
}
