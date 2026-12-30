import { describe, expect, it } from "vitest";
import { insetPlotRange, placeBandLabel } from "./plot-labels";

describe("in-plot label clearance", () => {
  it("keeps the last FTP point out of the inner tick column", () => {
    const [lo, hi] = insetPlotRange([100, 200], 210, 32, "right");
    expect(lo).toBe(100);
    expect((200 - lo) * 210 / (hi - lo)).toBeCloseTo(178);
  });

  it("reserves the same width before both PMC panels including edge bars", () => {
    const [lo, hi] = insetPlotRange([-0.5, 29.5], 266, 30, "left");
    expect(hi).toBe(29.5);
    expect((-0.5 - lo) * 266 / (hi - lo)).toBeCloseTo(30);
  });
});

describe("zone text in time-series plots", () => {
  it("moves a TSB label away from the projected segment without leaving its band", () => {
    const label = placeBandLabel(
      { left: 42, right: 244, top: 133, bottom: 178 },
      { width: 109, height: 11, gap: 4 },
      [{ left: 148, right: 203, top: 117, bottom: 155 }],
      "top",
    );
    expect(label.x).toBeGreaterThanOrEqual(42);
    expect(label.x + 109).toBeLessThanOrEqual(244);
    expect(label.y).toBeGreaterThan(155);
    expect(label.y + 11).toBeLessThanOrEqual(178);
  });
  it("fits a narrow risk band beside a steep line and outside the tick column", () => {
    const label = placeBandLabel(
      { left: 26, right: 220, top: 56, bottom: 74 },
      { width: 100, height: 11, gap: 3 },
      [{ left: 170, right: 210, top: 30, bottom: 90 }],
      "bottom",
    );
    expect(label.x).toBeGreaterThanOrEqual(26);
    expect(label.x + 100).toBeLessThan(170);
    expect(label.y).toBeGreaterThanOrEqual(56);
    expect(label.y + 11).toBeLessThanOrEqual(74);
  });
});
