import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("@/api/charts", () => ({
  useStrengthSummary: () => ({
    isLoading: false,
    data: {
      current: {
        sessions: 3,
        totalSets: 90,
        warmupSets: 20,
        workingSets: 66,
        failureSets: 4,
        totalReps: 720,
        totalVolumeKg: 12500,
        durationSeconds: 7200,
      },
      previous: {
        sessions: 2,
        totalSets: 70,
        warmupSets: 14,
        workingSets: 52,
        failureSets: 4,
        totalReps: 580,
        totalVolumeKg: 10000,
        durationSeconds: 5400,
      },
      daily: [
        {
          date: "2026-12-07",
          sessions: 1,
          totalSets: 30,
          warmupSets: 6,
          workingSets: 22,
          failureSets: 2,
          totalReps: 240,
          totalVolumeKg: 4200,
          durationSeconds: 2400,
        },
      ],
    },
  }),
}));

describe("StrengthSummaryWidget", () => {
  it("renders stacked totalSets SVG series for warmup, working, and failure sets", () => {
    const { container } = render(<StrengthSummaryWidget metricKey="totalSets" />);

    const stackedGroups = Array.from(
      container.querySelectorAll('[data-chart-bar-series="stacked"]'),
    );

    expect(
      stackedGroups.map((group) => group.getAttribute("data-series-key")),
    ).toEqual(["warmupSets", "workingSets", "failureSets"]);

    for (const group of stackedGroups) {
      expect(group.getAttribute("data-series-fill")).toMatch(
        /^#[0-9a-fA-F]{6}$/,
      );
      expect(group.querySelectorAll("path").length).toBeGreaterThan(0);
    }
  });

  it("renders TSB Plan A canvas layout without outer card border or duplicate title when appearance is canvas", () => {
    const { container } = render(
      <StrengthSummaryWidget metricKey="totalVolumeKg" appearance="canvas" />,
    );

    const root = container.querySelector('[data-appearance="canvas"]');
    expect(root).not.toBeNull();
    expect(root?.className).not.toContain("shadow-card");
    expect(root?.className).not.toContain("rounded-card");
    expect(container.textContent).not.toContain("力量总容量");
    expect(container.querySelector(".rounded-surface.bg-surface")).not.toBeNull();
  });
});
