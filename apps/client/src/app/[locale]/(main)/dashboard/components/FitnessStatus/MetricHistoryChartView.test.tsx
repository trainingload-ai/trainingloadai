import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import type uPlot from "uplot";
import { describe, expect, it, vi } from "vitest";
import { MetricHistoryChartCanvas } from "./MetricHistoryChartCanvas";
import {
  MetricHistoryChartView,
  renderMetricHistoryTooltipDom,
} from "./MetricHistoryChartView";
import type { VdotForecastResult } from "@shared/vdot-forecast";

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/lib/store", () => ({ useStore: () => ({ systemUnit: "metric" }) }));
vi.mock("./MetricHistoryChartCanvas", () => ({
  MetricHistoryChartCanvas: vi.fn(() => null),
}));

it.each(["tp", "cs", "aetPace", "ftp"] as const)(
  "places faster pace at the top while retaining real values for %s",
  (metricKey) => {
    const view = render(
      <MetricHistoryChartView
        metricKey={metricKey}
        appearance="canvas"
        dataKey="value"
        color="#f00"
        dataMin={300}
        dataMax={315}
        isLoading={false}
        periodStart="2026-12-01"
        comparisonPeriodStart="2026-11-01"
        rangeDays="30"
        onRangeDaysChange={() => {}}
        history={[
          { date: "2026-12-05", value: 315 },
          { date: "2026-12-20", value: 300 },
        ]}
      />,
    );
    const { options, uplotData } = vi.mocked(MetricHistoryChartCanvas).mock.lastCall![0];
    expect(Array.from(uplotData[1])).toEqual([315, 300]);
    expect(options.scales?.y?.dir ?? 1).toBe(metricKey === "ftp" ? 1 : -1);
    const fillTo = options.series[1].fillTo;
    if (metricKey === "ftp") {
      expect(fillTo).toBeUndefined();
    } else {
      if (typeof fillTo !== "function") throw new Error("Missing pace baseline");
      const chart = { scales: { y: { max: 330 } } } as unknown as uPlot;
      expect(fillTo(chart, 1, 300, 315)).toBe(330);
    }
    view.unmount();
  },
);

it("changes VO2 history while keeping the same next seven days", () => {
  const forecast: VdotForecastResult = {
    forecastId: "example",
    status: "READY",
    timezone: "Asia/Shanghai",
    asOf: "2026-12-28T12:00:00Z",
    cutoffDate: "2026-12-28",
    source: "FACTOR",
    modelVersion: null,
    lastObservationAt: null,
    estimatedCurrentLevel: 54,
    history: [],
    forecasts: [],
    dailyForecasts: Array.from({ length: 31 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 11, 29 + i)).toISOString().slice(0, 10),
      point: 54,
      lower80: 53,
      upper80: 55,
    })),
  };
  const chart = (rangeDays: "7" | "14" | "30" | "60") => (
    <MetricHistoryChartView
      metricKey="vo2Max"
      appearance="canvas"
      dataKey="value"
      color="#f00"
      dataMin={54}
      dataMax={54}
      isLoading={false}
      forecast={forecast}
      periodStart={new Date(
        Date.UTC(2026, 11, 29 - Number(rangeDays)),
      ).toISOString()}
      comparisonPeriodStart="2026-09-01"
      rangeDays={rangeDays}
      onRangeDaysChange={() => {}}
      history={[
        { date: "2026-11-18T08:00:00+08:00", value: 49 },
        { date: "2026-12-28T08:00:00+08:00", value: 54 },
      ]}
    />
  );
  const view = render(chart("7"));
  for (const range of ["7", "14", "30", "60", "7"] as const) {
    view.rerender(chart(range));
    expect(
      view
        .getByTestId("metric-history-chart-view")
        .getAttribute("data-forecast-end"),
    ).toBe("2027-01-04");
    const { uplotData } = vi.mocked(MetricHistoryChartCanvas).mock.lastCall![0];
    const [, history, , , prediction] = uplotData;
    expect(Array.from(history).filter(Number.isFinite)).toEqual(
      range === "60" ? [49, 54] : [54],
    );
    expect(Array.from(prediction).filter(Number.isFinite)).toHaveLength(8); // Anchor + 7 days
    // Morning readings should touch the forecast, even on a short time axis.
    expect(Array.from(prediction).findIndex(Number.isFinite)).toBe(
      Array.from(history).lastIndexOf(54),
    );
  }
  view.unmount();
});

describe("MetricHistoryChartView pure-DOM tooltip (Item 231 B2)", () => {
  it("does not import react-dom/server in client bundle", () => {
    const source = readFileSync(
      resolve(__dirname, "MetricHistoryChartView.tsx"),
      "utf8",
    );
    expect(source).not.toContain("react-dom/server");
    expect(source).not.toContain("renderToStaticMarkup");
  });

  it("renders metric tooltip with primary, comparison, and activity rows safely without innerHTML XSS", () => {
    const container = document.createElement("div");
    const xssPayload = '<img src=x onerror="window.__xss=1">VO2Max';

    renderMetricHistoryTooltipDom(container, {
      kind: "metric",
      dateText: "2026-12-14",
      primary: {
        color: "#2563eb",
        valueText: "56.4",
        labelText: xssPayload,
      },
      comparison: {
        color: "#94a3b8",
        valueText: "54.2",
        labelText: "Comparison",
      },
      activity: {
        color: "#3b82f6",
        valueText: "57.0",
        labelText: "Activity VO2Max",
      },
    });

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("2026-12-14");
    expect(container.textContent).toContain("56.4");
    expect(container.textContent).toContain(xssPayload);
    expect(container.textContent).toContain("54.2");
    expect(container.textContent).toContain("57.0");
  });

  it("renders forecast prediction tooltip including optional interval text", () => {
    const container = document.createElement("div");

    renderMetricHistoryTooltipDom(container, {
      kind: "prediction",
      dateText: "2026-12-14 – 2026-12-20",
      estimateText: "Forecast 57.2",
      intervalText: "80% interval: 55.8 – 58.6",
    });

    expect(container.textContent).toContain("2026-12-14 – 2026-12-20");
    expect(container.textContent).toContain("Forecast 57.2");
    expect(container.textContent).toContain("80% interval: 55.8 – 58.6");
  });
});
