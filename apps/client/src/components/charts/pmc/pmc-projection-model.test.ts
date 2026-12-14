import { describe, expect, it } from "vitest";
import {
  formatUniquePmcAxisTicks,
  hasPlottablePmcMetric,
  projectionChartSeries,
} from "./pmc-projection-model";
import type { PmcProjectionResult } from "@shared/pmc-projection";

describe("PMC presentation model", () => {
  const point = (
    date: string,
    basis = "ACTUAL",
    load: number | null = 20,
    ctl: number | null = 40,
  ) => ({
    date,
    basis,
    load,
    ctl,
    atl: ctl === null ? null : 45,
    tsb: ctl === null ? null : -5,
    plannedLoad: basis === "PLAN" ? load : null,
    habitLoad: null,
  });
  it("keeps current actual values separate and does not draw through unknown future metrics", () => {
    const data = {
      today: "2026-11-11",
      history: [point("2026-11-10"), point("2026-11-11")],
      forecast: [
        point("2026-11-12", "PLAN", 30, 41),
        point("2026-11-13", "UNKNOWN", null, null),
        point("2026-11-14", "PLAN", 50, null),
      ],
    } as unknown as PmcProjectionResult;
    const series = projectionChartSeries(data, "ctl");
    expect(series.actual).toEqual([40, 40, null, null, null]);
    expect(series.future).toEqual([null, 40, 41, null, null]);
  });

  it("detects when all history and forecast metric points are null", () => {
    const allNull = {
      today: "2026-12-10",
      history: [point("2026-12-09", "ACTUAL", null, null), point("2026-12-10", "ACTUAL", null, null)],
      forecast: [point("2026-12-11", "UNKNOWN", null, null)],
    } as unknown as PmcProjectionResult;
    expect(hasPlottablePmcMetric(allNull, "ctl")).toBe(false);

    const withHistory = {
      today: "2026-12-10",
      history: [point("2026-12-09", "ACTUAL", 55, 34.5), point("2026-12-10", "ACTUAL", 0, 33.7)],
      forecast: [point("2026-12-11", "UNKNOWN", null, null)],
    } as unknown as PmcProjectionResult;
    expect(hasPlottablePmcMetric(withHistory, "ctl")).toBe(true);
  });

  it("never produces duplicate Y-axis integer ticks like 0 0 0 1 1 1", () => {
    const fmt = (value: number, opts: { maximumFractionDigits: number }) =>
      new Intl.NumberFormat("en", opts).format(value);
    const fractional = formatUniquePmcAxisTicks([0, 0.2, 0.4, 0.6, 0.8, 1], fmt);
    expect(fractional).toEqual(["0", "0.2", "0.4", "0.6", "0.8", "1"]);

    const collapsed = formatUniquePmcAxisTicks([0, 0.02, 0.04, 1, 1.02], fmt);
    const nonEmpty = collapsed.filter(Boolean);
    expect(new Set(nonEmpty).size).toBe(nonEmpty.length);
  });
});
