import { describe, expect, it } from "vitest";
import {
  classifyAcRatioZone,
  classifyIntensityZone,
  classifyMonotonyZone,
  classifyTsbZone,
  extractRecentPmcTrend,
  getVo2MaxDomain,
  stripStatusRangeSuffix,
} from "./fitness-thresholds";

describe("fitness status threshold classification (AS08 shared thresholds)", () => {
  it("uses unified inclusive boundaries for ACWR across Web, Mobile, and Coach", () => {
    expect(classifyAcRatioZone(0.79)).toBe("low");
    expect(classifyAcRatioZone(0.8)).toBe("optimal");
    expect(classifyAcRatioZone(1.3)).toBe("optimal");
    expect(classifyAcRatioZone(1.31)).toBe("high");
    expect(classifyAcRatioZone(1.5)).toBe("high");
    expect(classifyAcRatioZone(1.51)).toBe("danger");
  });

  it("classifies TSB zones consistently across negative and positive thresholds", () => {
    expect(classifyTsbZone(-30.1)).toBe("danger");
    expect(classifyTsbZone(-30)).toBe("optimal");
    expect(classifyTsbZone(-10)).toBe("optimal");
    expect(classifyTsbZone(-9.9)).toBe("neutral");
    expect(classifyTsbZone(5)).toBe("neutral");
    expect(classifyTsbZone(5.1)).toBe("fresh");
    expect(classifyTsbZone(15)).toBe("fresh");
    expect(classifyTsbZone(15.1)).toBe("peak");
    expect(classifyTsbZone(25)).toBe("peak");
    expect(classifyTsbZone(25.1)).toBe("transition");
  });

  it("classifies normalized 0-1 monotony and training strain thresholds", () => {
    expect(classifyMonotonyZone(undefined)).toBe("none");
    expect(classifyMonotonyZone(0.59)).toBe("low");
    expect(classifyMonotonyZone(0.6)).toBe("moderate");
    expect(classifyMonotonyZone(0.8)).toBe("moderate");
    expect(classifyMonotonyZone(0.81)).toBe("high");

    expect(classifyIntensityZone(599)).toBe("low");
    expect(classifyIntensityZone(600)).toBe("optimal");
    expect(classifyIntensityZone(1000)).toBe("optimal");
    expect(classifyIntensityZone(1001)).toBe("high");
  });

  it("uses an effective non-zero VO2max domain and extracts 14d trend + 7d delta", () => {
    const domain = getVo2MaxDomain({
      fair: 35,
      good: 41,
      veryGood: 47,
      excellent: 54,
    });
    expect(domain.min).toBeGreaterThanOrEqual(25);
    expect(domain.max).toBeGreaterThanOrEqual(64);

    const series = Array.from({ length: 14 }, (_, idx) => ({
      fitness: 60 + idx,
      fatigue: 70 + idx * 0.5,
    }));
    const trend = extractRecentPmcTrend(series, "fitness");
    expect(trend.points).toHaveLength(14);
    expect(trend.delta7d).toBe(7);
  });

  it("strips parenthetical range suffixes cleanly for compact status pills", () => {
    expect(stripStatusRangeSuffix("最佳训练 (-10 ~ -30)")).toBe("最佳训练");
    expect(stripStatusRangeSuffix("Healthy (<0.6)")).toBe("Healthy");
    expect(stripStatusRangeSuffix("低负荷")).toBe("低负荷");
  });
});
