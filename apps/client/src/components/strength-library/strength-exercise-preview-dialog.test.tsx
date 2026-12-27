// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { StrengthExercisePreviewDialog } from "./strength-exercise-preview-dialog";

describe("StrengthExercisePreviewDialog", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a two-column preview with demo stage on the left and unified Front + Back anatomy on the right", () => {
    const onOpenChange = vi.fn();

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <StrengthExercisePreviewDialog
          exercise={{
            exerciseCode: "barbell-bench-press",
            name: "Barbell Bench Press",
            equipmentCode: "barbell",
          }}
          onOpenChange={onOpenChange}
        />
      </NextIntlClientProvider>,
    );

    const dialog = screen.getByRole("dialog", { name: "Barbell Bench Press" });
    expect(dialog).toHaveAttribute(
      "data-slot",
      "strength-exercise-preview-dialog",
    );
    expect(dialog).toHaveTextContent("Chest · Barbell");

    const demoCol = dialog.querySelector(
      '[data-slot="exercise-preview-demo-column"]',
    );
    const musclesCol = dialog.querySelector(
      '[data-slot="exercise-preview-muscles-column"]',
    );
    expect(demoCol).not.toBeNull();
    expect(musclesCol).not.toBeNull();
    expect(
      demoCol?.querySelector('[data-slot="exercise-illustration-stage"]'),
    ).not.toBeNull();
    expect(
      musclesCol?.querySelector('[data-slot="exercise-muscles-stage"]'),
    ).not.toBeNull();
    expect(screen.getByText("Front")).toBeInTheDocument();
    expect(screen.getByText("Back")).toBeInTheDocument();

    // Hovering a chip highlights the matching muscle region in the right column.
    const tricepsChip = dialog.querySelector(
      '[data-slot="muscle-legend-chip"][data-muscle-group="triceps"]',
    )!;
    const tricepsRegion = musclesCol!.querySelector(
      'g[data-muscle-group="triceps"]',
    )!;
    fireEvent.mouseEnter(tricepsChip);
    expect(tricepsRegion).toHaveAttribute("data-hovered", "true");

    // Clicking the dismiss button closes the preview dialog cleanly.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders nothing when exercise is null", () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <StrengthExercisePreviewDialog exercise={null} onOpenChange={vi.fn()} />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
