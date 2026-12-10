import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Activity } from "lucide-react";
import { progressColorsByScheme } from "@trainingloadai/design-tokens/charts";
import type { FitnessStatusData } from "@/api/usePMC";
import { FitnessStatusCardSubContent } from "./FitnessStatusCardSubContent";
import type { FitnessStatCard } from "./SortableFitnessStatCard";

let mockScheme: "light" | "dark" = "dark";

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
    icon: Activity,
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
  it("renders CTL and ATL percentage text outside the progressbar using calibrated Scheme A colors", () => {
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
      const label = screen.getByText("95%");

      expect(bar).toHaveAttribute(
        "data-metric-bar-track",
        progressColorsByScheme[scheme].fitness.track,
      );
      expect(
        container
          .querySelector("[data-metric-bar-fill]")
          ?.getAttribute("data-metric-bar-fill"),
      ).toBe(progressColorsByScheme[scheme].fitness.fill);
      expect(bar.contains(label)).toBe(false);
      unmount();
    }
  });

  it("renders TSB and ACWR segmented bars with calibrated dark danger fill", () => {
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
        monotonyZone="none"
      />,
    );

    expect(
      container
        .querySelector("[data-metric-bar-fill]")
        ?.getAttribute("data-metric-bar-fill"),
    ).toBe(progressColorsByScheme.dark.danger.fill);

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
        monotonyZone="none"
      />,
    );

    expect(
      container
        .querySelector("[data-metric-bar-fill]")
        ?.getAttribute("data-metric-bar-fill"),
    ).toBe(progressColorsByScheme.dark.danger.fill);
  });
});
