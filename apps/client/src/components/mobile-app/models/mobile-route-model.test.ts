import { describe, expect, it } from "vitest";
import { getActiveMobileTab, isMobileTabRoot } from "./mobile-route-model";

describe("mobile route model", () => {
  it.each([
    ["/", "today"],
    ["/plan", "today"],
    ["/plans", "calendar"],
    ["/ai-coach", "coach"],
    ["/calendar", "calendar"],
    ["/metrics/power", "today"],
    ["/activities", "me"],
    ["/exercise-library", "me"],
    ["/account", "me"],
  ] as const)("maps %s to %s", (pathname, expected) => {
    expect(getActiveMobileTab(pathname)).toBe(expected);
  });

  it("does not assign an independent day page to Calendar", () => {
    expect(getActiveMobileTab("/day/2026-12-05")).toBeNull();
  });

  it("only marks the four primary destinations as roots", () => {
    expect(isMobileTabRoot("/me")).toBe(true);
    expect(isMobileTabRoot("/plan")).toBe(false);
    expect(isMobileTabRoot("/notifications")).toBe(false);
  });
});
