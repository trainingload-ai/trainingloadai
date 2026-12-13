import { describe, expect, it } from "vitest";
import { buildActivityMetricChartRows } from "./ActivitiesMetricLineChart";
import {
  aggregateActivityMetricBucket,
  parseActivityCalendarDateKey,
} from "../components/ActivitiesStats/activities-stats-model";

describe("buildActivityMetricChartRows", () => {
  it("groups periods and averages only positive average-metric samples", () => {
    const rows = buildActivityMetricChartRows({
      rows: [
        { time: "2026-01-01T00:00:00.000Z", value: 100 },
        { time: "2026-01-02T00:00:00.000Z", value: 200 },
        { time: "2026-01-03T00:00:00.000Z", value: 0 },
      ],
      granularity: "month",
      metricKey: "heartRate",
      systemUnit: "metric",
      locale: "zh",
    });

    expect(rows).toEqual([{ period: "1月", heartRate: 150 }]);
  });

  it("AC01: preserves YYYY-MM-DD calendar date keys without timezone re-shifting", () => {
    expect(parseActivityCalendarDateKey("2026-01-01")).toBe("2026-01-01");
    expect(parseActivityCalendarDateKey("2026-01-31")).toBe("2026-01-31");

    const rows = buildActivityMetricChartRows({
      rows: [
        { time: "2026-01-01", value: 5000, samples: 1 },
        { time: "2026-01-31", value: 8000, samples: 1 },
      ],
      granularity: "month",
      metricKey: "distance",
      systemUnit: "metric",
      locale: "zh",
    });
    expect(rows).toEqual([{ period: "1月", distance: 13 }]);
  });

  it("AC02: aggregates average metrics weighted by samples instead of unweighted mean or meaningless sum", () => {
    // Day 1: 2 activities avg 120 bpm (samples=2), Day 2: 1 activity avg 180 bpm (samples=1), Day 3: null (samples=0)
    // Weighted mean = (120*2 + 180*1) / 3 = 140 (NOT (120+180)/2 = 150 and NOT sum=420)
    const agg = aggregateActivityMetricBucket(
      [
        { time: "2026-05-01", value: 120, samples: 2 },
        { time: "2026-05-02", value: 180, samples: 1 },
        { time: "2026-05-03", value: null, samples: 0 },
      ],
      "heartRate",
    );
    expect(agg).toEqual({ value: 140, samples: 3 });

    const chartRows = buildActivityMetricChartRows({
      rows: [
        { time: "2026-05-01", value: 120, samples: 2 },
        { time: "2026-05-02", value: 180, samples: 1 },
        { time: "2026-05-03", value: null, samples: 0 },
      ],
      granularity: "month",
      metricKey: "heartRate",
      systemUnit: "metric",
      locale: "zh",
    });
    expect(chartRows).toEqual([{ period: "5月", heartRate: 140 }]);
  });
});
