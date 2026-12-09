import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActivityLaps, formatStrideLength, getLapColumnGroup } from "./ActivityLaps";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/lib/store", () => ({ useStore: () => ({ systemUnit: "metric" }) }));

describe("activity lap column groups", () => {
  it.each([
    ["RUN", 10 / 3, "5:00 min/km"],
    ["CYCLING", 10 / 3, "12.0 km/h"],
    ["SWIM", 100 / 115, "1:55"],
  ])("formats both the %s lap and summary using the sport's unit", (sportType, avgSpeed, expected) => {
    render(createElement(ActivityLaps, {
      sportType,
      laps: [{ id: 1, index: 1, timerTime: 1000 / Number(avgSpeed), distance: 1000, avgSpeed: Number(avgSpeed) }],
    }));
    expect(screen.getAllByText(String(expected), { exact: true })).toHaveLength(2);
  });
  it("groups related metrics for visual scanning", () => {
    expect(getLapColumnGroup("duration")).toBe("lap");
    expect(getLapColumnGroup("gap")).toBe("pace");
    expect(getLapColumnGroup("avgHeartRate")).toBe("heartRate");
    expect(getLapColumnGroup("maxPower")).toBe("power");
    expect(getLapColumnGroup("elevation")).toBe("terrain");
    expect(getLapColumnGroup("verticalRatio")).toBe("dynamics");
    expect(getLapColumnGroup("temperature")).toBe("other");
  });

  it("converts FIT step length from millimeters to meters", () => {
    expect(formatStrideLength(958.3)).toBe("0.96 m");
    expect(formatStrideLength(undefined)).toBe("-");
  });
});
