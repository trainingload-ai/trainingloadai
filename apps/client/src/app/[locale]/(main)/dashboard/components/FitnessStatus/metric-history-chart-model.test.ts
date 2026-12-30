import { describe, expect, it } from "vitest";
import {
  buildManualMetricSegments,
  getFitnessMetricType,
  isFitnessMetricKey,
  metricHistoryWindows,
  isSlowMovingTrendMetricKey,
} from "./metric-history-chart-model";
import {
  METRIC_HISTORY_CANVAS_Y_AXIS_SIZE,
  aggregateHistoryByDay,
  computeNonOverlappingZoneLabelPositions,
  computeUniqueDateAxisSplits,
  vo2TimeAxis,
  formatMetricRangeLabel,
  formatUniqueAxisTickLabels,
  formatWeeklyMetricValue,
  getMetricYRange,
  resolveMetricHistoryChartPadding,
} from "./metric-history-chart-view-model";
import dayjs from "dayjs";

describe("metric history chart model", () => {
  it("requests two distinct sets of seven ISO weeks across New Year", () => {
    const range = metricHistoryWindows("weekDistance", 7, "2027-01-01");
    expect(range.startDate.format("YYYY-MM-DD")).toBe("2026-11-16");
    expect(range.endDate.format("YYYY-MM-DD")).toBe("2027-01-03");
    expect(range.comparisonStartDate.format("YYYY-MM-DD")).toBe("2026-09-28");
    expect(range.comparisonEndDate.format("YYYY-MM-DD")).toBe("2026-11-15");
    expect(range.comparisonEndDate.valueOf() + 1).toBe(range.startDate.valueOf());
  });

  it.each(["ctl", "weekPressure"] as const)("keeps %s on daily windows", metric => {
    const range = metricHistoryWindows(metric, 7, "2027-01-01");
    expect(range.startDate.format("YYYY-MM-DD")).toBe("2026-12-26");
    expect(range.endDate.format("YYYY-MM-DD")).toBe("2027-01-01");
    expect(range.comparisonEndDate.format("YYYY-MM-DD")).toBe("2026-12-25");
  });

  it("routes VO2max, W', D', and AeT through fitness metric timeline mappings", () => {
    expect(isFitnessMetricKey("vo2Max")).toBe(true);
    expect(getFitnessMetricType("vo2Max")).toBe("VO2_MAX");
    expect(isFitnessMetricKey("wPrime")).toBe(true);
    expect(getFitnessMetricType("wPrime")).toBe("W_PRIME");
    expect(isFitnessMetricKey("dPrime")).toBe(true);
    expect(getFitnessMetricType("dPrime")).toBe("CS");
    expect(isFitnessMetricKey("aetPace")).toBe(true);
    expect(getFitnessMetricType("aetPace")).toBe("AET_PACE");
    expect(isSlowMovingTrendMetricKey("weight")).toBe(true);
    expect(isSlowMovingTrendMetricKey("wPrime")).toBe(true);
    expect(isSlowMovingTrendMetricKey("acRatio")).toBe(false);
  });

  it("renders manual values as bounded effective intervals", () => {
    expect(
      buildManualMetricSegments({
        startDate: dayjs("2026-01-01T00:00:00.000Z"),
        endDate: dayjs("2026-01-31T00:00:00.000Z"),
        manualRows: [
          { recordedAt: "2026-01-05T00:00:00.000Z", value: 40 },
          { recordedAt: "2026-01-20T00:00:00.000Z", value: 42 },
        ],
      }),
    ).toHaveLength(2);
  });

  it("aggregates multiple same-day threshold records to the latest daily value", () => {
    const points = aggregateHistoryByDay(
      [
        { date: "2026-12-08T06:00:00.000Z", value: 210 },
        { date: "2026-12-08T18:30:00.000Z", value: 189 },
        { date: "2026-12-08T12:00:00.000Z", value: 198 },
      ],
      "value",
    );

    expect(points).toHaveLength(1);
    expect(points[0]?.dayKey).toBe("2026-12-08");
    expect(points[0]?.value).toBe(189);
  });

  it("computes unique daily X-axis splits and suppresses duplicate formatted tick labels", () => {
    const singleDay = [Date.parse("2026-12-08T00:00:00Z") / 1000];
    expect(computeUniqueDateAxisSplits(singleDay, 5)).toEqual(singleDay);

    const twoDays = [
      Date.parse("2026-12-01T00:00:00Z") / 1000,
      Date.parse("2026-12-08T00:00:00Z") / 1000,
    ];
    expect(computeUniqueDateAxisSplits(twoDays, 5)).toEqual(twoDays);

    const eightDays = Array.from({ length: 8 }, (_, idx) =>
      Date.parse(`2026-12-0${idx + 1}T00:00:00Z`) / 1000,
    );
    const splits = computeUniqueDateAxisSplits(eightDays, 5);
    expect(splits).toHaveLength(5);
    expect(new Set(splits).size).toBe(5);
    expect(splits[0]).toBe(eightDays[0]);
    expect(splits[splits.length - 1]).toBe(eightDays[7]);

    const deduped = formatUniqueAxisTickLabels(
      [singleDay[0], singleDay[0] + 3600, singleDay[0] + 7200],
      () => "12月8日",
    );
    expect(deduped).toEqual(["12月8日", "", ""]);
  });

  it("uses the selected VO2 window even when the readings cluster near its end", () => {
    const start = dayjs("2026-10-31").valueOf() / 1000;
    const end = dayjs("2027-01-26").endOf("day").valueOf() / 1000;
    const axis = vo2TimeAxis(start, end, 5);
    expect(axis[0]).toBe(start);
    expect(axis.at(-1)).toBe(end);
    expect(axis).toHaveLength(5);
    for (let i = 1; i < axis.length; i++) {
      expect(axis[i] - axis[i - 1]).toBeCloseTo((end - start) / 4);
    }
  });

  it("keeps four distinct one-decimal VO2 ticks for a small change without predictions", () => {
    const [low, high] = getMetricYRange({ metricKey: "vo2Max", min: 54.5, max: 54.6 });
    const labels = [0, 1, 2, 3].map(i => (low + (i * (high - low)) / 3).toFixed(1));
    expect(new Set(labels).size).toBe(4);
  });

  it("prevents narrow ACWR zone band labels from overlapping vertically", () => {
    const placed = computeNonOverlappingZoneLabelPositions(
      [
        { id: "danger", yTop: 0, yBottom: 120, preferred: "insideTopRight" },
        { id: "high", yTop: 120, yBottom: 132, preferred: "insideTopRight" },
        { id: "optimal", yTop: 132, yBottom: 175, preferred: "insideBottomRight" },
        { id: "low", yTop: 175, yBottom: 220, preferred: "insideBottomRight" },
      ],
      { minBandHeightPx: 14, minLabelGapPx: 16, paddingPx: 4 },
    );

    expect(placed.map((item) => item.id)).toEqual(["danger", "optimal", "low"]);
    for (let i = 1; i < placed.length; i += 1) {
      expect(Math.abs(placed[i].y - placed[i - 1].y)).toBeGreaterThanOrEqual(16);
    }
  });

  it("plots normalized monotony against 0–1 independently of ACWR", () => {
    expect(getMetricYRange({ metricKey: "monotony", min: 0.52, max: 0.69 })).toEqual([0, 1]);
    expect(getMetricYRange({ metricKey: "acRatio", min: 1, max: 1.1 })).toEqual([0, 2]);
  });

  it("adds balanced Y-axis padding for flat weight/W' series and formats 1-year range label", () => {
    const [wMin, wMax] = getMetricYRange({ metricKey: "weight", min: 67.2, max: 67.2 });
    expect(wMin).toBeLessThan(67.2);
    expect(wMax).toBeGreaterThan(67.2);

    const [wpMin, wpMax] = getMetricYRange({ metricKey: "wPrime", min: 4.9, max: 4.9 });
    expect(wpMin).toBeLessThan(4.9);
    expect(wpMax).toBeGreaterThan(4.9);

    expect(
      formatMetricRangeLabel({
        days: "365",
        isWeeklyMetric: false,
        locale: "zh",
        t: (key) => (key === "rangeYear" ? "1年" : "天"),
      }),
    ).toBe("1年");
    expect(
      formatMetricRangeLabel({
        days: "365",
        isWeeklyMetric: false,
        locale: "en",
        t: (key) => (key === "rangeYear" ? "1y" : "d"),
      }),
    ).toBe("1y");
  });

  it("keeps endpoint dates readable without an additional axis gutter", () => {
    const [top, right, bottom, left] = resolveMetricHistoryChartPadding(true);
    expect(top).toBeGreaterThanOrEqual(10);
    expect(right).toBeGreaterThanOrEqual(28);
    expect(bottom).toBeGreaterThanOrEqual(6);
    expect(left).toBeGreaterThanOrEqual(24);
    expect(METRIC_HISTORY_CANVAS_Y_AXIS_SIZE).toBe(0);

    const [, softRight, , softLeft] = resolveMetricHistoryChartPadding(false);
    expect(softRight).toBeGreaterThanOrEqual(24);
    expect(softLeft).toBeGreaterThanOrEqual(20);
  });

  it("formats sport-specific weekly pace/speed and swim distance across metric and imperial units", () => {
    const intFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
    expect(
      formatWeeklyMetricValue({
        integerFormatter: intFmt,
        metricKey: "weekSpeed",
        systemUnit: "metric",
        sportType: "RUN",
        value: 1000 / 300,
      }),
    ).toBe("5:00");
    expect(
      formatWeeklyMetricValue({
        integerFormatter: intFmt,
        metricKey: "weekSpeed",
        systemUnit: "metric",
        sportType: "SWIM",
        value: 1,
      }),
    ).toBe("1:40");
    expect(
      formatWeeklyMetricValue({
        integerFormatter: intFmt,
        metricKey: "weekSpeed",
        systemUnit: "imperial",
        sportType: "SWIM",
        value: 1,
      }),
    ).toBe("1:31");
    expect(
      formatWeeklyMetricValue({
        integerFormatter: intFmt,
        metricKey: "weekSpeed",
        systemUnit: "metric",
        sportType: "CYCLING",
        value: 10,
      }),
    ).toBe("36.0");
    expect(
      formatWeeklyMetricValue({
        integerFormatter: intFmt,
        metricKey: "weekDistance",
        systemUnit: "metric",
        sportType: "SWIM",
        value: 1500,
      }),
    ).toBe("1,500");
  });
});
