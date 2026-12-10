import { describe, expect, it } from "vitest";
import {
  buildManualMetricSegments,
  getFitnessMetricType,
  isFitnessMetricKey,
  isSlowMovingTrendMetricKey,
} from "./metric-history-chart-model";
import {
  aggregateHistoryByDay,
  computeNonOverlappingZoneLabelPositions,
  computeUniqueDateAxisSplits,
  formatMetricRangeLabel,
  formatUniqueAxisTickLabels,
  getMetricYRange,
} from "./metric-history-chart-view-model";
import dayjs from "dayjs";

describe("metric history chart model", () => {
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
});
