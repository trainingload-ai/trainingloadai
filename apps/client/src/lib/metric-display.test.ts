import { describe, expect, it } from "vitest";
import {
  EMPTY_METRIC_VALUE,
  formatLoadWithUnit,
  formatMetricValue,
  formatPositivePaceSeconds,
  formatRestEstimate,
  formatSignedMetricValue,
  getMetricDisplayName,
  getMetricDisplayUnit,
  normalizeLoadUnitLabel,
} from "./metric-display";

describe("unified metric display formatting", () => {
  it("formats fitness metrics with standardized decimal places and sign rules", () => {
    expect(formatMetricValue("ctl", 68.42)).toBe("68.4");
    expect(formatMetricValue("atl", 79.18)).toBe("79.2");
    expect(formatMetricValue("tsb", -10.84)).toBe("-10.8");
    expect(formatMetricValue("tsb", 6.21)).toBe("+6.2");
    expect(formatMetricValue("tsb", 0.02)).toBe("0.0");
    expect(formatMetricValue("acRatio", 1.164)).toBe("1.16");
    expect(formatMetricValue("monotony", 0.684)).toBe("0.68");
    expect(formatMetricValue("vo2Max", 52.44)).toBe("52.4");
    expect(formatMetricValue("intensity", 1286.4)).toBe("1,286");
    expect(formatMetricValue("tss", 96.4)).toBe("96");
    expect(formatMetricValue("wkg", 4.356)).toBe("4.36");
  });

  it("uses em-dash consistently for null, undefined, and NaN values", () => {
    expect(formatMetricValue("ctl", undefined)).toBe(EMPTY_METRIC_VALUE);
    expect(formatMetricValue("tsb", null)).toBe(EMPTY_METRIC_VALUE);
    expect(formatMetricValue("acRatio", Number.NaN)).toBe(EMPTY_METRIC_VALUE);
    expect(formatSignedMetricValue(undefined)).toBe(EMPTY_METRIC_VALUE);
    expect(formatPositivePaceSeconds(0)).toBe(EMPTY_METRIC_VALUE);
    expect(formatPositivePaceSeconds(undefined)).toBe(EMPTY_METRIC_VALUE);
    expect(formatPositivePaceSeconds(285)).toBe("4:45");
  });

  it("exposes standardized Chinese/English metric names and units", () => {
    expect(getMetricDisplayName("ctl", "zh")).toBe("体能 CTL");
    expect(getMetricDisplayName("atl", "zh")).toBe("疲劳 ATL");
    expect(getMetricDisplayName("tsb", "zh")).toBe("状态 TSB");
    expect(getMetricDisplayName("acRatio", "zh")).toBe("急慢性负荷比 ACWR");
    expect(getMetricDisplayName("ctl", "en")).toBe("Fitness CTL");
    expect(getMetricDisplayUnit("load")).toBe("Load");
    expect(getMetricDisplayUnit("load", "en")).toBe("Load");
    expect(getMetricDisplayUnit("load", "zh")).toBe("负荷");
    expect(getMetricDisplayUnit("load", "zh-hant")).toBe("负荷");
    expect(getMetricDisplayUnit("tss")).toBe("TSS");
    expect(getMetricDisplayUnit("tss", "en")).toBe("TSS");
    expect(getMetricDisplayUnit("tss", "zh")).toBe("TSS");
    expect(getMetricDisplayUnit("wkg")).toBe("W/kg");
    expect(formatLoadWithUnit(335.4, "zh")).toBe("335 负荷");
    expect(formatLoadWithUnit(335.4, "en")).toBe("335 Load");
    expect(formatLoadWithUnit(null, "zh")).toBe(EMPTY_METRIC_VALUE);
    expect(normalizeLoadUnitLabel("TSS", "zh")).toBe("负荷");
    expect(normalizeLoadUnitLabel("TSS", "en")).toBe("Load");
  });
});

describe("rest estimate", () => {
  const t = (key: string) => (key === "restDays.hourUnit" ? "h" : "d");
  it.each([
    [0.4, "10", "h"],
    [0.01, "1", "h"],
    [0, "0", "d"],
    [1, "1", "d"],
    [1.6, "1.6", "d"],
    [-1, EMPTY_METRIC_VALUE, ""],
    [null, EMPTY_METRIC_VALUE, ""],
    [NaN, EMPTY_METRIC_VALUE, ""],
  ] as const)(
    "displays %s days without losing precision or inventing zero",
    (days, value, unit) => {
      expect(formatRestEstimate(days, t)).toEqual({ value, unit });
    },
  );
});
