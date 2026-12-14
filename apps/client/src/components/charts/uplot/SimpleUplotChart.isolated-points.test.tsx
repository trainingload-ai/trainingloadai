import React from "react";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type uPlot from "uplot";

let capturedOptions: uPlot.Options | null = null;

vi.mock("uplot-react", () => ({
  default: ({ options }: { options: uPlot.Options }) => {
    capturedOptions = options;
    return <div data-testid="mock-uplot" />;
  },
}));

import { SimpleUplotChart } from "./SimpleUplotChart";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe() {
        this.cb(
          [
            {
              contentRect: { width: 400, height: 220 } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  capturedOptions = null;
});

describe("SimpleUplotChart isolated points rendering (AD08)", () => {
  it("enables point markers for isolated non-null samples when spanGaps is false", () => {
    render(
      <SimpleUplotChart
        xValues={[40, 70, 110, 140, 180]}
        series={[
          {
            key: "pace",
            label: "Pace",
            color: "#00a",
            values: [80, null, 82, null, 79],
            spanGaps: false,
            spline: true,
          },
        ]}
      />,
    );

    expect(capturedOptions).not.toBeNull();
    const seriesConfig = capturedOptions?.series?.[1];
    expect(seriesConfig?.points?.show).toBe(true);
    const filter = seriesConfig?.points?.filter;
    expect(typeof filter).toBe("function");
    if (typeof filter !== "function") {
      throw new Error("Expected points.filter to be a function");
    }
    expect(filter({} as uPlot, 1, true)).toEqual([0, 2, 4]);
  });

  it("keeps points hidden when samples form continuous segments with no isolated points", () => {
    render(
      <SimpleUplotChart
        xValues={[40, 80, 120]}
        series={[
          {
            key: "pace",
            label: "Pace",
            color: "#00a",
            values: [80, 82, 79],
            spanGaps: false,
            spline: true,
          },
        ]}
      />,
    );

    expect(capturedOptions).not.toBeNull();
    const seriesConfig = capturedOptions?.series?.[1];
    expect(seriesConfig?.points?.show).toBe(false);
  });
});
