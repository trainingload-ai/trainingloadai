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
    expect(screen.getByTestId("summary-metric-bar-chart")).toBeInTheDocument();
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
    expect(screen.getByTestId("summary-metric-bar-chart")).toBeInTheDocument();
  });

  it("renders an area comparison chart for non-additive metrics such as heartRate", () => {
    const { container } = render(
      <SummaryMetricComparisonChart
        metricKey="heartRate"
        sportType="RUN"
        primaryColor="#ef4444"
        comparisonColor="#94a3b8"
        data={[
          {
            time: "2026-12-03T00:00:00.000Z",
            previousTime: "2026-11-26T00:00:00.000Z",
            current: 148,
            previous: 144,
          },
          {
            time: "2026-12-04T00:00:00.000Z",
            previousTime: "2026-11-27T00:00:00.000Z",
            current: 152,
            previous: 146,
          },
        ]}
      />,
    );

    expect(screen.getByTestId("summary-metric-area-chart")).toBeInTheDocument();
    expect(container.querySelectorAll("svg path").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll("svg circle").length).toBe(2);
  });

  it.each([
    { seconds: 0, text: "0m", units: ["m"], accessible: /0.*分/ },
    { seconds: 1200, text: "20m", units: ["m"], accessible: /20.*分/ },
    { seconds: 7200, text: "2h", units: ["h"], accessible: /2.*小时/ },
    { seconds: 4800, text: "1h 20m", units: ["h", "m"], accessible: /1.*小时.*20.*分/ },
  ])(
    "splits duration ($text) into primary numbers and muted unit spans with accessible label",
    ({ seconds, text, units, accessible }) => {
      render(
        <SummaryMetricComparisonChart
          metricKey="duration"
          sportType="RUN"
          primaryColor="#6366f1"
          comparisonColor="#94a3b8"
          data={[
            {
              time: "2026-12-03T00:00:00.000Z",
              previousTime: "2026-11-26T00:00:00.000Z",
              current: seconds,
              previous: 600,
            },
          ]}
        />,
      );

      const primary = screen.getByTestId("summary-metric-primary-value");
      expect(primary.textContent).toBe(text);
      expect(primary).toHaveAttribute("aria-label", expect.stringMatching(accessible));
      const unitEls = screen.getAllByTestId("summary-metric-unit");
      expect(unitEls.map((el) => el.textContent)).toEqual(units);
      unitEls.forEach((el) => {
        expect(el).toHaveClass("text-xs", "text-muted-foreground");
      });
    },
  );
});
