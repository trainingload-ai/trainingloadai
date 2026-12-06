import { describe, expect, it } from "vitest";
import { visibleCalendarTagCount } from "./mobile-calendar-session-tags";

describe("fixed-height agenda session overflow", () => {
  it("keeps three short sessions when they fit on two lines", () => {
    expect(visibleCalendarTagCount([102, 120, 73], 220, 30, 3)).toBe(3);
  });
  it("folds a third full-width translated label into a visible overflow count", () => {
    expect(visibleCalendarTagCount([300, 300, 300], 190, 30, 3)).toBe(1);
  });
  it("reserves overflow space for a busy narrow day", () => {
    expect(visibleCalendarTagCount([180, 180, 180], 190, 35, 17)).toBe(1);
    expect(visibleCalendarTagCount([100, 100, 100], 220, 35, 17)).toBe(3);
  });
});
