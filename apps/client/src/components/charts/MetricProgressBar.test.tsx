import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { progressColorsByScheme } from "@trainingloadai/design-tokens/charts";
import { MetricProgressBar, resolveCssProgressColor } from "./MetricProgressBar";

afterEach(() => {
  cleanup();
});

describe("MetricProgressBar", () => {
  it("preserves original h-4 rounded-micro geometry with embedded right percentage labels", () => {
    for (const percent of [0, 50, 75, 85, 95, 100]) {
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
      const fill = container.querySelector("[data-metric-bar-fill]");
      const label = screen.getByText(`${percent}%`);

      expect(bar).toHaveAttribute("aria-valuenow", String(percent));
      expect(bar).toHaveAttribute(
        "data-metric-bar-track",
        progressColorsByScheme.dark.fitness.track,
      );
      expect(bar.className).toContain("h-4");
      expect(bar.className).toContain("rounded-micro");
      expect(bar.className).not.toContain("h-2");
      expect(bar.className).not.toContain("rounded-full");

      expect(fill?.getAttribute("data-metric-bar-fill")).toBe(
        progressColorsByScheme.dark.fitness.fill,
      );
      expect(fill?.className).toContain("h-4");
      expect(fill?.className).toContain("rounded-micro");

      expect(bar.contains(label)).toBe(true);
      expect(label.className).toContain("right-1");
      expect(label.className).toContain(
        percent >= 82 ? "text-foreground" : "text-foreground/85",
      );
      unmount();
    }
  });

  it("clamps out-of-range percentages and supports placeholder labels inside the bar", () => {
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
    expect(bar.contains(label)).toBe(true);
  });

  it("maps Scheme A hex tokens to theme-reactive CSS variables for SSR dark mode", () => {
    expect(
      resolveCssProgressColor(progressColorsByScheme.light.fitness.track),
    ).toBe(
      `var(--progress-fitness-track, ${progressColorsByScheme.light.fitness.track})`,
    );
    expect(
      resolveCssProgressColor(progressColorsByScheme.dark.optimal.fill),
    ).toBe(
      `var(--progress-optimal-fill, ${progressColorsByScheme.dark.optimal.fill})`,
    );
  });
});
