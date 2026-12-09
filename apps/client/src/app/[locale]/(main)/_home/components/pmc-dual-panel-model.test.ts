import { chartColorsByScheme } from "@trainingloadai/design-tokens/charts";
import { describe, expect, it } from "vitest";
import {
  computePmcLoadBarAxisMax,
  computeTsbPanelDomain,
  resolveTsbBarColor,
} from "./pmc-dual-panel-model";

describe("PMC dual-panel model", () => {
  it("frames zero and the -30..-10 optimal zone in the independent TSB axis", () => {
    const [min, max] = computeTsbPanelDomain([-12, -8, -4, 2]);
    expect(min).toBeLessThanOrEqual(-30);
    expect(max).toBeGreaterThanOrEqual(10);
  });

  it("expands the TSB domain cleanly when values exceed typical bounds", () => {
    const [min, max] = computeTsbPanelDomain([-44, 28]);
    expect(min).toBeLessThanOrEqual(-45);
    expect(max).toBeGreaterThanOrEqual(30);
  });

  it("scales daily load bars below the CTL/ATL curve region", () => {
    expect(computePmcLoadBarAxisMax([0, 0])).toBe(100);
    expect(computePmcLoadBarAxisMax([40, 120, 85])).toBeGreaterThanOrEqual(260);
  });

  it("colors TSB bars semantically using the active chart palette", () => {
    const dark = chartColorsByScheme.dark;
    expect(resolveTsbBarColor(-35, dark)).toBe(dark.danger);
    expect(resolveTsbBarColor(-18, dark)).toBe(dark.recovery);
    expect(resolveTsbBarColor(0, dark)).toBe(dark.form);
    expect(resolveTsbBarColor(12, dark)).toBe(dark.fitness);
  });
});
