import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SummaryMetricComparisonChart } from "./SummaryMetricComparisonChart";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) =>
    key === "comparison" ? "历史" : key === "current" ? "当前" : key,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="recharts-container">{children}</div>
  ),
  BarChart: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="recharts-bar-chart">{children}</div>
  ),
  ComposedChart: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="recharts-composed-chart">{children}</div>
  ),
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  ReferenceLine: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

describe("SummaryMetricComparisonChart KPI header", () => {
  it("never truncates the primary value and allows secondary comparison text to wrap", () => {
    render(
      <SummaryMetricComparisonChart
        metricKey="duration"
        sportType="CYCLING"
        primaryColor="#6366f1"
        comparisonColor="#94a3b8"
        data={[
          {
            time: "2026-12-03T00:00:00.000Z",
            previousTime: "2026-11-26T00:00:00.000Z",
            current: 12_600,
            previous: 10_800,
          },
          {
            time: "2026-12-04T00:00:00.000Z",
            previousTime: "2026-11-27T00:00:00.000Z",
            current: 10_500,
            previous: 9_720,
          },
        ]}
      />,
    );

    const header = screen.getByTestId("summary-metric-kpi-header");
    const primary = screen.getByTestId("summary-metric-primary-value");
    const comparison = screen.getByTestId("summary-metric-comparison-value");

    expect(header.className).toContain("flex-wrap");
    expect(primary.textContent).toBe("6h 25m");
    expect(primary.className).not.toContain("truncate");
    expect(primary.className).toContain("shrink-0");
    expect(primary.className).toContain("whitespace-nowrap");
    expect(comparison.textContent).toContain("历史");
    expect(comparison.textContent).toContain("5h 42m");
  });

  it("hides the inner KPI header when hideHeader is enabled for TSB Plan A canvas dialogs", () => {
    render(
      <SummaryMetricComparisonChart
        metricKey="distance"
        sportType="RUN"
        primaryColor="#3b82f6"
        comparisonColor="#94a3b8"
        hideHeader
        data={[
          {
            time: "2026-12-03T00:00:00.000Z",
            previousTime: "2026-11-26T00:00:00.000Z",
            current: 12_000,
            previous: 10_000,
          },
        ]}
      />,
    );

    expect(screen.queryByTestId("summary-metric-kpi-header")).toBeNull();
    expect(screen.getByTestId("recharts-bar-chart")).toBeInTheDocument();
  });
});
