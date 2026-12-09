import { describe, expect, it } from "vitest";
import { calendarWeekLabel } from "./calendar-week-label";

describe("ISO calendar week labels", () => {
  it.each([
    ["2026-12-07", "W50"],
    ["2027-01-01", "W53"],
    ["2027-01-04", "W01"],
  ])("labels %s as %s", (date, label) => {
    expect(calendarWeekLabel(date)).toBe(label);
  });
});
