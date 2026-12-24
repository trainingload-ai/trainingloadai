import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  createExerciseIllustrationResolver,
  getStrengthExerciseIllustrationUrl,
  hasStrengthExerciseIllustration,
  ILLUSTRATED_STRENGTH_EXERCISE_IDS,
} from "@/deployment/exercise-illustrations";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";

describe("Self-host exercise illustration deployment adapter", () => {
  it("defaults to zero bundled illustrations in open-source builds to avoid 404 image requests", () => {
    expect(ILLUSTRATED_STRENGTH_EXERCISE_IDS).toEqual([]);
    expect(hasStrengthExerciseIllustration("barbell-bench-press")).toBe(false);
    expect(
      getStrengthExerciseIllustrationUrl("barbell-bench-press", "thumb"),
    ).toBeNull();
    expect(
      getStrengthExerciseIllustrationUrl("barbell-back-squat", "detail"),
    ).toBeNull();
    expect(getStrengthExerciseIllustrationUrl(null, "thumb")).toBeNull();
    expect(getStrengthExerciseIllustrationUrl(undefined, "detail")).toBeNull();
  });

  it("supports custom local or CDN base URLs with declared illustrated exercise IDs", () => {
    const localResolver = createExerciseIllustrationResolver({
      baseUrl: "/images/exercises/",
      illustratedIds: ["barbell-bench-press", "barbell-back-squat"],
    });
    expect(localResolver.hasIllustration("barbell-bench-press")).toBe(true);
    expect(
      localResolver.getIllustrationUrl("barbell-bench-press", "thumb"),
    ).toBe("/images/exercises/thumbs/barbell-bench-press.webp");
    expect(
      localResolver.getIllustrationUrl("barbell-back-squat", "detail"),
    ).toBe("/images/exercises/detail/barbell-back-squat.webp");
    expect(localResolver.hasIllustration("barbell-front-squat")).toBe(false);
    expect(
      localResolver.getIllustrationUrl("barbell-front-squat", "thumb"),
    ).toBeNull();
    expect(localResolver.getIllustrationUrl("custom_1234", "detail")).toBeNull();

    const cdnResolver = createExerciseIllustrationResolver({
      baseUrl: "https://cdn.trainingload.ai/exercises///",
      illustratedIds: ["barbell-bench-press"],
    });
    expect(
      cdnResolver.getIllustrationUrl("barbell-bench-press", "detail"),
    ).toBe("https://cdn.trainingload.ai/exercises/detail/barbell-bench-press.webp");

    const disabledResolver = createExerciseIllustrationResolver({
      baseUrl: "   ",
      illustratedIds: ["barbell-bench-press"],
    });
    expect(disabledResolver.hasIllustration("barbell-bench-press")).toBe(false);
    expect(
      disabledResolver.getIllustrationUrl("barbell-bench-press", "thumb"),
    ).toBeNull();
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
    expect(
      container.querySelector('[data-slot="exercise-illustration-stage"]'),
    ).toHaveClass("h-48");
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
    expect(
      container.querySelector('[data-slot="exercise-muscles-stage"]'),
    ).toHaveClass("h-48");
    expect(musclesBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Front")).toBeInTheDocument();
    expect(screen.getByText("Back")).toBeInTheDocument();

    fireEvent.click(demoBtn);
    expect(detail).toHaveAttribute("data-visual-kind", "illustration");
    expect(
      container.querySelector('[data-slot="exercise-illustration-stage"]'),
    ).toHaveClass("h-48");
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
