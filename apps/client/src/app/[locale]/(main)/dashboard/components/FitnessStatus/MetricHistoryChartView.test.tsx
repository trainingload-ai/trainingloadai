import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderMetricHistoryTooltipDom } from "./MetricHistoryChartView";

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
