import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { progressColorsByScheme } from "@trainingloadai/design-tokens/charts";
import { MetricProgressBar } from "./MetricProgressBar";

afterEach(() => {
  cleanup();
});

describe("MetricProgressBar", () => {
  it("renders percentage labels outside the progress bar to prevent text/fill collisions", () => {
    for (const percent of [0, 50, 85, 95, 100]) {
      const { container, unmount } = render(
        <MetricProgressBar
          percent={percent}
          fillColor={progressColorsByScheme.dark.fitness.fill}
          trackColor={progressColorsByScheme.dark.fitness.track}
          ariaLabel={`CTL ${percent}%`}
          valueLabel={`${percent}%`}
        />,
      );

      const bar = screen.getByRole("progressbar", { name: `CTL ${percent}%` });
      const label = screen.getByText(`${percent}%`);

      expect(bar).toHaveAttribute("aria-valuenow", String(percent));
      expect(bar).toHaveAttribute(
        "data-metric-bar-track",
        progressColorsByScheme.dark.fitness.track,
      );
      expect(
        container
          .querySelector("[data-metric-bar-fill]")
          ?.getAttribute("data-metric-bar-fill"),
      ).toBe(progressColorsByScheme.dark.fitness.fill);
      expect(bar.contains(label)).toBe(false);
      unmount();
    }
  });

  it("clamps out-of-range percentages and supports placeholder labels", () => {
    const { container } = render(
      <MetricProgressBar
        percent={140}
        fillColor={progressColorsByScheme.light.fatigue.fill}
        trackColor={progressColorsByScheme.light.fatigue.track}
        ariaLabel="FTP"
        ariaValueNow={0}
        valueLabel="—"
      />,
    );

    const bar = screen.getByRole("progressbar", { name: "FTP" });
    const fill = container.querySelector(
      "[data-metric-bar-fill]",
    ) as HTMLElement | null;
    const label = screen.getByText("—");

    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(fill?.style.width).toBe("100%");
    expect(bar.contains(label)).toBe(false);
  });
});
