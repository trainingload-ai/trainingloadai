import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Activity01Icon } from "@hugeicons/core-free-icons";
import { progressColorsByScheme } from "@trainingloadai/design-tokens/charts";
import type { FitnessStatusData } from "@/api/usePMC";
import { FitnessStatusCardSubContent } from "./FitnessStatusCardSubContent";
import type { FitnessStatCard } from "./SortableFitnessStatCard";

let mockScheme: "light" | "dark" = "dark";

vi.mock("next-intl", () => ({ useLocale: () => "en" }));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    scheme: mockScheme,
    progressColors: progressColorsByScheme[mockScheme],
  }),
}));

afterEach(() => {
  cleanup();
  mockScheme = "dark";
});

function makeStat(key: FitnessStatCard["key"]): FitnessStatCard {
  return {
    key,
    title: key.toUpperCase(),
    value: "42",
    unit: "",
    description: "",
    details: "",
    icon: Activity01Icon,
    color: "",
    bgColor: "",
  };
}

function makeFitnessData(
  overrides: Partial<FitnessStatusData> = {},
): FitnessStatusData {
  return {
    ctl: 33.7,
    atl: 81.6,
    tsb: -47.9,
    acRatio: 2.42,
    monotony: 1.5,
    intensity: 500,
    restDays: 0,
    ...overrides,
  };
}

describe("FitnessStatusCardSubContent progress bars", () => {
  it("renders CTL and ATL with original h-4 rounded-micro embedded percentage text and calibrated Scheme A colors", () => {
    for (const scheme of ["light", "dark"] as const) {
      mockScheme = scheme;
      const { container, unmount } = render(
        <FitnessStatusCardSubContent
          stat={makeStat("ctl")}
          t={(k) => k}
          weeklySummaryPair={null}
          formatWeeklyValue={() => "0"}
          fitnessData={undefined}
          atlPercent={75}
          ctlPercent={95}
          tsbZone="danger"
          acRatioZone="danger"
          monotonyZone="none"
        />,
      );

      const bar = screen.getByRole("progressbar", { name: "CTL 95%" });
      const fill = container.querySelector("[data-metric-bar-fill]");
      const label = screen.getByText("95%");

      expect(bar).toHaveAttribute(
        "data-metric-bar-track",
        progressColorsByScheme[scheme].fitness.track,
      );
      expect(bar.className).toContain("h-4");
      expect(bar.className).toContain("rounded-micro");
      expect(fill?.getAttribute("data-metric-bar-fill")).toBe(
        progressColorsByScheme[scheme].fitness.fill,
      );
      expect(fill?.className).toContain("h-4");
      expect(fill?.className).toContain("rounded-micro");
      expect(bar.contains(label)).toBe(true);
      unmount();
    }
  });

  it("renders TSB, ACWR, and Monotony segmented bars with original h-4 rounded-micro geometry and calibrated dark colors", () => {
    mockScheme = "dark";
    const { container, rerender } = render(
      <FitnessStatusCardSubContent
        stat={makeStat("tsb")}
        t={(k) => k}
        weeklySummaryPair={null}
        formatWeeklyValue={() => "0"}
        fitnessData={makeFitnessData({ tsb: -47.9 })}
        atlPercent={75}
        ctlPercent={95}
        tsbZone="danger"
        tsbFillPercent={8}
        acRatioZone="danger"
        acRatioFillPercent={92}
        monotonyZone="moderate"
        monotonyFillPercent={70}
      />,
    );

    const tsbBar = screen.getByRole("progressbar");
    const tsbFill = container.querySelector("[data-metric-bar-fill]");
    expect(tsbBar.className).toContain("h-4");
    expect(tsbBar.className).toContain("rounded-micro");
    expect(tsbFill?.className).toContain("h-4");
    expect(tsbFill?.className).toContain("rounded-micro");
    expect(tsbFill?.getAttribute("data-metric-bar-fill")).toBe(
      progressColorsByScheme.dark.danger.fill,
    );

    rerender(
      <FitnessStatusCardSubContent
        stat={makeStat("acRatio")}
        t={(k) => k}
        weeklySummaryPair={null}
        formatWeeklyValue={() => "0"}
        fitnessData={makeFitnessData({ acRatio: 2.42 })}
        atlPercent={75}
        ctlPercent={95}
        tsbZone="danger"
        tsbFillPercent={8}
        acRatioZone="danger"
        acRatioFillPercent={92}
        monotonyZone="moderate"
        monotonyFillPercent={70}
      />,
    );

    const acwrBar = screen.getByRole("progressbar");
    const acwrFill = container.querySelector("[data-metric-bar-fill]");
    expect(acwrBar.className).toContain("h-4");
    expect(acwrBar.className).toContain("rounded-micro");
    expect(acwrFill?.getAttribute("data-metric-bar-fill")).toBe(
      progressColorsByScheme.dark.danger.fill,
    );

    rerender(
      <FitnessStatusCardSubContent
        stat={makeStat("monotony")}
        t={(k) => k}
        weeklySummaryPair={null}
        formatWeeklyValue={() => "0"}
        fitnessData={makeFitnessData({ monotony: 1.8 })}
        atlPercent={75}
        ctlPercent={95}
        tsbZone="danger"
        tsbFillPercent={8}
        acRatioZone="danger"
        acRatioFillPercent={92}
        monotonyZone="moderate"
        monotonyFillPercent={70}
      />,
    );

    const monotonyBar = screen.getByRole("progressbar");
    const monotonyFill = container.querySelector("[data-metric-bar-fill]");
    expect(monotonyBar.className).toContain("h-4");
    expect(monotonyBar.className).toContain("rounded-micro");
    expect(monotonyFill?.getAttribute("data-metric-bar-fill")).toBe(
      progressColorsByScheme.dark.warning.fill,
    );
  });
});
