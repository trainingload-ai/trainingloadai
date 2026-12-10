import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

const capturedBarChartChildren: React.ReactNode[] = [];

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

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement<{ width?: number; height?: number }> }) =>
      React.cloneElement(children, { width: 320, height: 200 }),
    BarChart: (props: React.ComponentProps<typeof actual.BarChart>) => {
      capturedBarChartChildren.length = 0;
      React.Children.forEach(props.children, (child) => {
        if (child != null) capturedBarChartChildren.push(child);
      });
      return <actual.BarChart {...props} />;
    },
  };
});

describe("StrengthSummaryWidget", () => {
  it("renders stacked totalSets Bar elements directly under BarChart so Recharts renders all three series", () => {
    const { container } = render(<StrengthSummaryWidget metricKey="totalSets" />);

    const barChildren = capturedBarChartChildren.filter(
      (child): child is React.ReactElement<{ dataKey?: string; fill?: string }> =>
        React.isValidElement(child) &&
        typeof child.props === "object" &&
        child.props !== null &&
        "dataKey" in child.props &&
        "stackId" in child.props,
    );

    expect(barChildren.map((child) => child.props.dataKey)).toEqual([
      "warmupSets",
      "workingSets",
      "failureSets",
    ]);
    for (const bar of barChildren) {
      expect(bar.props.fill).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
    expect(container.querySelectorAll(".recharts-bar").length).toBe(3);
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
