import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";

const mockUseStrengthSummary = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

vi.mock("@/api/charts", () => ({
  useStrengthHistory: () => [],
  useStrengthSummary: (...args: unknown[]) => mockUseStrengthSummary(...args),
}));

beforeEach(() => {
  mockUseStrengthSummary.mockReturnValue({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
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
  });
});

describe("StrengthSummaryWidget", () => {
  it("renders stacked totalSets SVG series for warmup, working, and failure sets", () => {
    const { container } = render(
      <StrengthSummaryWidget metricKey="totalSets" />,
    );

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
    expect(
      container.querySelector(".rounded-surface.bg-surface"),
    ).not.toBeNull();
  });

  it("HOME-27: renders error state with retry instead of empty/zero state when initial strength fetch fails", () => {
    const refetch = vi.fn();
    mockUseStrengthSummary.mockReturnValue({
      isLoading: false,
      isError: true,
      data: undefined,
      refetch,
    });
    render(<StrengthSummaryWidget metricKey="totalVolumeKg" />);
    expect(screen.queryByText(/暂无力量训练/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /retry|重试/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
