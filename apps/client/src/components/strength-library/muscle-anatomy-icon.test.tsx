import { existsSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BUILT_IN_STRENGTH_EXERCISES } from "@shared/strength-exercise-catalog";
import {
  getStrengthExerciseIllustrationUrl,
  hasStrengthExerciseIllustration,
  ILLUSTRATED_STRENGTH_EXERCISE_IDS,
} from "@shared/strength-exercise-illustrations";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";

const publicExercisesRoot = path.resolve(
  process.cwd(),
  "public/images/exercises",
);

describe("strength exercise illustrations registry", () => {
  it("covers all Top 20 popular exercises with exact canonical CSV IDs and existing WebP files", () => {
    const byId = new Map(BUILT_IN_STRENGTH_EXERCISES.map((ex) => [ex.id, ex]));
    const top20 = BUILT_IN_STRENGTH_EXERCISES.filter(
      (ex) => ex.popularRank != null && ex.popularRank <= 20,
    ).sort((a, b) => (a.popularRank ?? 999) - (b.popularRank ?? 999));

    expect(top20).toHaveLength(20);
    expect(ILLUSTRATED_STRENGTH_EXERCISE_IDS.length).toBeGreaterThanOrEqual(20);

    for (const exercise of top20) {
      expect(hasStrengthExerciseIllustration(exercise.id)).toBe(true);
      expect(getStrengthExerciseIllustrationUrl(exercise.id, "thumb")).toBe(
        `/images/exercises/thumbs/${exercise.id}.webp`,
      );
      expect(getStrengthExerciseIllustrationUrl(exercise.id, "detail")).toBe(
        `/images/exercises/detail/${exercise.id}.webp`,
      );
    }

    for (const id of ILLUSTRATED_STRENGTH_EXERCISE_IDS) {
      expect(byId.has(id)).toBe(true);
      expect(existsSync(path.join(publicExercisesRoot, "thumbs", `${id}.webp`))).toBe(
        true,
      );
      expect(existsSync(path.join(publicExercisesRoot, "detail", `${id}.webp`))).toBe(
        true,
      );
    }
  });

  it("returns null for unillustrated or custom exercises to prevent 404 requests", () => {
    expect(hasStrengthExerciseIllustration("barbell-front-squat")).toBe(false);
    expect(getStrengthExerciseIllustrationUrl("barbell-front-squat", "thumb")).toBeNull();
    expect(getStrengthExerciseIllustrationUrl("custom_1234", "detail")).toBeNull();
    expect(getStrengthExerciseIllustrationUrl(null, "thumb")).toBeNull();
    expect(getStrengthExerciseIllustrationUrl(undefined, "detail")).toBeNull();
  });
});

describe("MuscleAnatomyIcon progressive illustration and fallback", () => {
  it("renders a lazy WebP thumbnail in badge mode and falls back to SVG on image error", () => {
    const { container, rerender } = render(
      <MuscleAnatomyIcon
        mode="badge"
        primaryMuscle="chest"
        secondaryMuscles={["triceps", "shoulders"]}
        imageUrl="/images/exercises/thumbs/barbell-bench-press.webp"
      />,
    );

    const badge = container.querySelector('[data-slot="muscle-anatomy-badge"]');
    expect(badge).toHaveAttribute("data-visual-kind", "illustration");
    expect(badge).toHaveClass("bg-palette-zinc-100", "dark:bg-palette-zinc-200");

    const img = badge?.querySelector("img");
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute(
      "src",
      "/images/exercises/thumbs/barbell-bench-press.webp",
    );
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("decoding", "async");

    fireEvent.error(img!);
    expect(badge).toHaveAttribute("data-visual-kind", "anatomy-svg");
    expect(badge?.querySelector("svg")).not.toBeNull();

    // Switching to another illustrated exercise resets the error state cleanly.
    rerender(
      <MuscleAnatomyIcon
        mode="badge"
        primaryMuscle="quadriceps"
        secondaryMuscles={["glutes"]}
        imageUrl="/images/exercises/thumbs/barbell-back-squat.webp"
      />,
    );
    expect(badge).toHaveAttribute("data-visual-kind", "illustration");
    expect(badge?.querySelector("img")).toHaveAttribute(
      "src",
      "/images/exercises/thumbs/barbell-back-squat.webp",
    );
  });

  it("renders SVG directly in badge mode when no illustration exists", () => {
    const { container } = render(
      <MuscleAnatomyIcon
        mode="badge"
        primaryMuscle="quadriceps"
        secondaryMuscles={["glutes"]}
        imageUrl={null}
      />,
    );

    const badge = container.querySelector('[data-slot="muscle-anatomy-badge"]');
    expect(badge).toHaveAttribute("data-visual-kind", "anatomy-svg");
    expect(badge?.querySelector("img")).toBeNull();
    expect(badge?.querySelector("svg")).not.toBeNull();
  });

  it("shows detail illustration by default with muscle legends and toggles to front/back SVG", () => {
    const { container } = render(
      <MuscleAnatomyIcon
        mode="detail"
        primaryMuscle="chest"
        secondaryMuscles={["triceps", "shoulders"]}
        imageUrl="/images/exercises/detail/barbell-bench-press.webp"
        imageAlt="Barbell Bench Press"
        illustrationLabel="Demo"
        musclesLabel="Muscles"
        frontLabel="Front"
        backLabel="Back"
        primaryBadgeLabel="Chest"
        secondaryBadgeLabels={["Triceps", "Shoulders"]}
      />,
    );

    const detail = container.querySelector('[data-slot="muscle-anatomy-detail"]');
    expect(detail).toHaveAttribute("data-visual-kind", "illustration");
    expect(screen.getByAltText("Barbell Bench Press")).toHaveAttribute(
      "src",
      "/images/exercises/detail/barbell-bench-press.webp",
    );
    expect(screen.getByText("Chest")).toBeInTheDocument();
    expect(screen.getByText("Triceps")).toBeInTheDocument();
    expect(screen.getByText("Shoulders")).toBeInTheDocument();

    const demoBtn = screen.getByRole("button", { name: "Demo" });
    const musclesBtn = screen.getByRole("button", { name: "Muscles" });
    expect(demoBtn).toHaveAttribute("aria-pressed", "true");
    expect(musclesBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(musclesBtn);
    expect(detail).toHaveAttribute("data-visual-kind", "anatomy-svg");
    expect(musclesBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Front")).toBeInTheDocument();
    expect(screen.getByText("Back")).toBeInTheDocument();

    fireEvent.click(demoBtn);
    expect(detail).toHaveAttribute("data-visual-kind", "illustration");
    expect(screen.getByAltText("Barbell Bench Press")).toBeInTheDocument();
  });

  it("renders front/back SVG without toggle in detail mode when unillustrated", () => {
    const { container } = render(
      <MuscleAnatomyIcon
        mode="detail"
        primaryMuscle="quadriceps"
        secondaryMuscles={["glutes"]}
        imageUrl={null}
        illustrationLabel="Demo"
        musclesLabel="Muscles"
        frontLabel="Front"
        backLabel="Back"
        primaryBadgeLabel="Quadriceps"
        secondaryBadgeLabels={["Glutes"]}
      />,
    );

    const detail = container.querySelector('[data-slot="muscle-anatomy-detail"]');
    expect(detail).toHaveAttribute("data-visual-kind", "anatomy-svg");
    expect(screen.queryByRole("button", { name: "Demo" })).not.toBeInTheDocument();
    expect(screen.getByText("Front")).toBeInTheDocument();
    expect(screen.getByText("Back")).toBeInTheDocument();
    expect(screen.getByText("Quadriceps")).toBeInTheDocument();
  });
});
