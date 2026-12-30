import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import {
  buildAreaPath,
  buildMonotonePath,
  buildRoundedRectPath,
  computeNiceTicks,
  selectTickIndices,
} from "./svg/SvgChartPrimitives";
import { SimpleUplotChart } from "./uplot/SimpleUplotChart";
import { LoadComparisonChart } from "./load-comparison-chart";
import { ReviewPeriodComparisonChart } from "./review-period-comparison-chart";

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}));

afterEach(cleanup);

describe("SvgChartPrimitives", () => {
  it("computes clean nice ticks for zero, positive, and diverging ranges", () => {
    const pos = computeNiceTicks(0, 87, 4);
    expect(pos.min).toBe(0);
    expect(pos.max).toBeGreaterThanOrEqual(87);
    expect(pos.ticks.length).toBeGreaterThanOrEqual(3);

    const flat = computeNiceTicks(0, 0, 4);
    expect(flat.max).toBeGreaterThan(flat.min);

    const neg = computeNiceTicks(-18, 22, 5);
    expect(neg.ticks).toContain(0);
  });

  it("splits monotone and area paths cleanly across null gaps", () => {
    const lineD = buildMonotonePath([
      { x: 0, y: 10 },
      { x: 10, y: 20 },
      null,
      { x: 30, y: 15 },
      { x: 40, y: 5 },
    ]);
    expect(lineD.match(/M/g)?.length).toBe(2);

    const areaD = buildAreaPath(
      [
        { x: 0, y: 10 },
        { x: 10, y: 20 },
      ],
      100,
    );
    expect(areaD).toContain("Z");

    expect(buildRoundedRectPath(0, 0, 10, 20, [4, 4, 0, 0])).toContain("Q");
    expect(buildRoundedRectPath(0, 0, 0, 20)).toBe("");
    expect(selectTickIndices(10, 200, 50, true).at(-1)).toBe(9);
  });
});

describe("SimpleUplotChart", () => {
  it("renders accessible wrapper safely in jsdom without crashing on canvas", () => {
    render(
      <SimpleUplotChart
        testId="simple-uplot"
        ariaLabel="Weekly Power"
        xValues={[0, 1, 2]}
        xLabels={["W1", "W2", "W3"]}
        series={[
          {
            key: "power",
            values: [250, 265, 270],
            type: "line",
            color: "var(--load)",
          },
        ]}
      />,
    );

    const node = screen.getByTestId("simple-uplot");
    expect(node).toHaveAttribute("data-uplot-chart", "true");
    expect(node).toHaveAttribute("role", "img");
    expect(node).toHaveAttribute("aria-label", "Weekly Power");
  });
});

describe("LoadComparisonChart (SVG)", () => {
  it("keeps planned bars without inventing zero loads for unavailable observations", () => {
    const props = { ariaLabel: "Weekly Load", actualLabel: "Actual", plannedLabel: "Planned" };
    const day = { key: "2026-12-01", label: "Mon", planned: 55 };
    const { container, rerender } = render(
      <LoadComparisonChart {...props} data={[{ ...day, actual: null }]} />,
    );
    expect(container.querySelector('path[stroke="var(--color-planned)"]')).not.toBeNull();
    expect(container.querySelector('path[stroke="var(--color-actual)"]')).toBeNull();
    expect(container.querySelector("circle")).toBeNull();
    fireEvent.mouseEnter(container.querySelector('rect[fill="transparent"]')!);
    expect(container.querySelector("[data-chart-tooltip]")).toHaveTextContent("Actual—");
    rerender(<LoadComparisonChart {...props} data={[{ ...day, actual: 0 }]} />);
    expect(container.querySelector("circle")).not.toBeNull();
    expect(container.querySelector("[data-chart-tooltip]")).toHaveTextContent("Actual0");
  });

  it("renders hatched planned bars, actual line, hover tooltip, and supports click selection", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <LoadComparisonChart
        ariaLabel="Weekly Load"
        actualLabel="Actual"
        plannedLabel="Planned"
        selectedKey="2026-12-02"
        onPointSelect={onSelect}
        activityCountLabel={(count) => `${count} sessions`}
        data={[
          {
            key: "2026-12-01",
            label: "Mon",
            actual: 60,
            planned: 55,
            activityCount: 1,
          },
          {
            key: "2026-12-02",
            label: "Tue",
            actual: 80,
            planned: 75,
            activityCount: 2,
          },
        ]}
      />,
    );

    const grid = container.querySelector("svg g line")!;
    const label = grid.nextElementSibling!;
    expect(Number(label.getAttribute("x"))).toBeLessThan(Number(grid.getAttribute("x2")));
    expect(label.getAttribute("text-anchor")).toBe("end");
    expect(container.querySelector("pattern")).not.toBeNull();
    const hitRects = container.querySelectorAll('rect[fill="transparent"]');
    expect(hitRects.length).toBe(2);

    fireEvent.mouseEnter(hitRects[1]!);
    const tooltip = container.querySelector("[data-chart-tooltip]");
    expect(tooltip).toBeInTheDocument();
    expect(tooltip?.textContent).toContain("2026-12-02");
    expect(tooltip?.textContent).toContain("2 sessions");

    fireEvent.click(hitRects[0]!);
    expect(onSelect).toHaveBeenCalledWith("2026-12-01");
  });
});

describe("ReviewPeriodComparisonChart (SVG)", () => {
  it("renders horizontal diverging bars and tooltip on hover", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ReviewPeriodComparisonChart
          title="Change"
          currentLabel="Current"
          previousLabel="Previous"
          points={[
            {
              metric: "distance",
              label: "Distance",
              value: 0.15,
              change: "+15%",
              current: "52 km",
              previous: "45 km",
            },
            {
              metric: "load",
              label: "Load",
              value: -0.08,
              change: "-8%",
              current: "320",
              previous: "348",
            },
          ]}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("img", { name: "Change" })).toBeInTheDocument();
    const rowHit = container.querySelector('rect[fill="transparent"]');
    expect(rowHit).not.toBeNull();
    fireEvent.mouseEnter(rowHit!);
    const tooltip = container.querySelector("[data-chart-tooltip]");
    expect(tooltip).toBeInTheDocument();
    expect(tooltip?.textContent).toContain("52 km");
    expect(tooltip?.textContent).toContain("+15%");
  });
});
