import { describe, expect, it } from "vitest";
import {
  measurementAtOffset,
  measurementOffset,
  measurementRuler,
} from "./onboarding-picker-model";

describe("onboarding measurement choices", () => {
  it("opens sensible drafts without requiring a previously entered value", () => {
    expect(measurementRuler("weight", "", "metric").initial).toBe(75);
    expect(measurementRuler("height", "", "metric").initial).toBe(175);
    expect(measurementRuler("weight", "", "imperial").initial).toBe(165.3);
    expect(measurementRuler("height", "", "imperial").initial).toBe(68.9);
  });

  it("uses tenths for weight and inches, and whole centimeters", () => {
    const weight = measurementRuler("weight", "70", "metric");
    expect(
      measurementAtOffset(measurementOffset(70, weight) + 10, weight),
    ).toBe(70.1);
    const centimeters = measurementRuler("height", "175", "metric");
    expect(
      measurementAtOffset(measurementOffset(175, centimeters) + 8, centimeters),
    ).toBe(176);
    const inches = measurementRuler("height", "69", "imperial");
    expect(measurementAtOffset(measurementOffset(69, inches) + 8, inches)).toBe(
      69.1,
    );
  });

  it("clamps scrolling at both ends aligned with server body-metric bounds", () => {
    const heightMetric = measurementRuler("height", "175", "metric");
    expect(measurementAtOffset(-100, heightMetric)).toBe(80);
    expect(measurementAtOffset(1e9, heightMetric)).toBe(260);
    const weightMetric = measurementRuler("weight", "75", "metric");
    expect(measurementAtOffset(-100, weightMetric)).toBe(20);
    expect(measurementAtOffset(1e9, weightMetric)).toBe(300);
    const weightImperial = measurementRuler("weight", "165.3", "imperial");
    expect(measurementAtOffset(-100, weightImperial)).toBe(44.1);
    expect(measurementAtOffset(1e9, weightImperial)).toBe(661.4);
  });

  it("retains existing precision and unusual values when merely opening", () => {
    const ruler = measurementRuler("weight", "550.25", "metric");
    expect(ruler.initial).toBe(550.25);
    expect(ruler.min).toBeLessThan(550.25);
    expect(ruler.max).toBeGreaterThan(550.25);
    expect(ruler.max - ruler.min).toBeLessThanOrEqual(120);
  });
});
