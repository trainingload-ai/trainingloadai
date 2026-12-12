import { describe, expect, it } from "vitest";
import {
  getTrainingSection,
  getWorkspaceBreadcrumb,
} from "./training-navigation";

describe("training navigation parent section matching", () => {
  it.each([
    ["/", "home"],
    ["", "home"],
    ["/health", "home"],
    ["/notifications", "home"],
    ["/dashboard/fitness-metric", "home"],
    ["/metrics/pmc", "home"],
    ["/metrics/power", "home"],
    ["/metrics/hr", "home"],
    ["/metrics/pace", "home"],
    ["/metrics/pace/best-distance", "home"],
    ["/pmc", "home"],
    ["/power", "home"],
    ["/heart-rate", "home"],
    ["/pace", "home"],
    ["/pace/best-distance", "home"],
    ["/calendar", "calendar"],
    ["/competitions", "calendar"],
    ["/plans", "calendar"],
    ["/plans/plan-1", "calendar"],
    ["/plans/templates/5k", "calendar"],
    ["/day/2026-12-12", "calendar"],
    ["/exercise-library", "calendar"],
    ["/activities", "activities"],
    ["/activities/stats", "activities"],
    ["/activities/search", "activities"],
    ["/activities/act-123", "activities"],
    ["/map", "activities"],
    ["/routes", "activities"],
    ["/ai-coach", undefined],
    ["/settings", undefined],
    ["/account", undefined],
    ["/sign-in", undefined],
  ] as const)("maps %s to parent section %s", (route, expected) => {
    expect(getTrainingSection(route)).toBe(expected);
  });
});

describe("workspace secondary route breadcrumbs", () => {
  it.each([
    "/",
    "/calendar",
    "/activities",
    "/ai-coach",
    "/settings",
    "/account",
  ])("returns null for primary root route %s", (pathname) => {
    expect(getWorkspaceBreadcrumb(pathname)).toBeNull();
  });

  it.each([
    [
      "/competitions",
      {
        parentKey: "calendar",
        parentHref: "/calendar",
        current: { namespace: "sidebar", key: "competitions" },
      },
    ],
    [
      "/health",
      {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "desktopChrome", key: "breadcrumbs.health" },
      },
    ],
    [
      "/notifications",
      {
        parentKey: "home",
        parentHref: "/",
        current: {
          namespace: "desktopChrome",
          key: "breadcrumbs.notifications",
        },
      },
    ],
    [
      "/activities/stats",
      {
        parentKey: "activities",
        parentHref: "/activities",
        current: { namespace: "desktopChrome", key: "breadcrumbs.stats" },
      },
    ],
    [
      "/activities/abc123",
      {
        parentKey: "activities",
        parentHref: "/activities",
        current: {
          namespace: "desktopChrome",
          key: "breadcrumbs.activityDetail",
        },
      },
    ],
    [
      "/dashboard/fitness-metric",
      {
        parentKey: "home",
        parentHref: "/",
        current: {
          namespace: "desktopChrome",
          key: "breadcrumbs.fitnessMetric",
        },
      },
    ],
    [
      "/metrics/pmc",
      {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "pmc" },
      },
    ],
    [
      "/metrics/pace/best-distance",
      {
        parentKey: "home",
        parentHref: "/",
        current: { namespace: "sidebar", key: "bestDistance" },
      },
    ],
    [
      "/plans/templates/half-marathon",
      {
        parentKey: "calendar",
        parentHref: "/calendar",
        current: { namespace: "desktopChrome", key: "breadcrumbs.templates" },
      },
    ],
  ])("resolves breadcrumb for %s", (pathname, expected) => {
    expect(getWorkspaceBreadcrumb(pathname)).toEqual(expected);
  });
});
