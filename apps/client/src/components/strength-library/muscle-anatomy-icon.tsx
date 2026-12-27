"use client";

import { useState } from "react";
import { resolveAnatomyBadgeSide } from "@shared/strength-muscle-anatomy-paths";
import type { StrengthMuscleGroup } from "@shared/strength-exercise-taxonomy";
import { cn } from "@/lib/utils";
import {
  AnatomyFigureSvg,
  DualMuscleAnatomyCard,
  MuscleLegendChips,
  buildMuscleChipItems,
} from "./muscle-anatomy-figure";

export type MuscleAnatomyIconProps = {
  primaryMuscle?: StrengthMuscleGroup | null;
  secondaryMuscles?: readonly StrengthMuscleGroup[];
  /**
   * "badge": compact 40x40 thumbnail that automatically picks front or back view.
   * "detail": exercise demonstration illustration (when available) + front/back anatomical SVG.
   * "stage": borderless exercise demonstration stage (used in two-column preview dialogs).
   */
  mode?: "badge" | "detail" | "stage";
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
  const [hoveredMuscle, setHoveredMuscle] =
    useState<StrengthMuscleGroup | null>(null);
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

  if (mode === "stage") {
    const side = resolveAnatomyBadgeSide(primaryMuscle);
    return (
      <div
        data-slot="exercise-illustration-stage"
        data-visual-kind={showImage ? "illustration" : "anatomy-svg"}
        data-primary-muscle={primaryMuscle ?? "none"}
        className={cn(
          "relative flex h-64 w-full items-center justify-center overflow-hidden rounded-control p-4",
          showImage
            ? "bg-palette-zinc-100 dark:bg-palette-zinc-200"
            : "bg-surface",
          className,
        )}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl!}
            alt={imageAlt}
            width={512}
            height={512}
            decoding="async"
            className="h-full w-full object-contain"
            onError={() => setFailedImageUrl(imageUrl ?? null)}
          />
        ) : (
          <AnatomyFigureSvg
            side={side}
            detailed
            primaryMuscle={primaryMuscle}
            secondaryMuscles={secondaryMuscles}
            ariaLabel={ariaLabel || imageAlt || undefined}
            className="h-full w-auto max-w-full"
          />
        )}
      </div>
    );
  }

  const activeDetailView = showImage ? detailView : "muscles";
  const chips = buildMuscleChipItems({
    primaryMuscle,
    secondaryMuscles,
    primaryBadgeLabel,
    secondaryBadgeLabels,
  });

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
        <DualMuscleAnatomyCard
          primaryMuscle={primaryMuscle}
          secondaryMuscles={secondaryMuscles}
          frontLabel={frontLabel}
          backLabel={backLabel}
          ariaLabel={ariaLabel}
          hoveredMuscle={hoveredMuscle}
          onHoverMuscle={setHoveredMuscle}
          showChips={false}
        />
      )}
      <MuscleLegendChips
        chips={chips}
        hoveredMuscle={activeDetailView === "muscles" ? hoveredMuscle : null}
        onHoverMuscle={
          activeDetailView === "muscles" ? setHoveredMuscle : undefined
        }
      />
    </div>
  );
}
