import { describe, expect, it } from "vitest";
import { buildSleepTimelineLayout } from "./health-overview-model";
import { sleepLabelPosition } from "./sleep-row-labels";

describe("labels inside the single-night plot", () => {
  const { segments: [segment] } = buildSleepTimelineLayout([
    { time: "2026-12-03T00:00Z", endTime: "2026-12-03T01:00Z", value: 3600, stage: "core", sessionId: "main" },
  ]);
  it("keeps the common leading edge on solid spans and does not cross short spans", () => {
    expect(sleepLabelPosition([segment], 256, 45, 10)).toEqual({ left: 5, stage: "core" });
    expect(sleepLabelPosition([{ ...segment, x: 0, width: 25 }], 256, 45, 10)).toEqual({ left: 10.4 });
  });
  it("keeps a readable strip above dense transitions without moving their times", () => {
    const dense = Array.from({ length: 10 }, (_, index) => ({ ...segment, x: index * 100, width: 95 }));
    expect(sleepLabelPosition(dense, 256, 45, 10)).toEqual({ left: 5, inset: 10 });
    expect(dense[1].x).toBe(100);
  });
});
