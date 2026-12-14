import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRIATHLON_MATCHER_STATE,
  MAX_WEEKLY_HOURS,
  MIN_WEEKLY_HOURS,
  TRIATHLON_DISTANCE_IDS,
  TRIATHLON_LIMITER_IDS,
  buildTriathlonMatcherSearch,
  calculateTriathlonPlanMatch,
  clampWeeklyHours,
  isValidWeeklyHours,
  parseTriathlonMatcherQuery,
} from "./triathlon-plan-hub";

describe("triathlon-plan-hub pure calculations", () => {
  it("computes the default Olympic 7 hrs/wk balanced plan cleanly", () => {
    const res = calculateTriathlonPlanMatch(DEFAULT_TRIATHLON_MATCHER_STATE);
    expect(res).not.toBeNull();
    expect(res!.distance).toBe("olympic");
    expect(res!.readiness).toBe("on_target");
    expect(res!.planWeeksMin).toBe(12);
    expect(res!.planWeeksMax).toBe(16);
    expect(res!.swim.hours).toBe(1.4);
    expect(res!.bike.hours).toBe(3.4);
    expect(res!.run.hours).toBe(2.2);
    expect(res!.swim.hours + res!.bike.hours + res!.run.hours).toBeCloseTo(
      7,
      5,
    );
    expect(res!.swim.pct + res!.bike.pct + res!.run.pct).toBe(100);
    expect(res!.estimatedWeeklyTssMin).toBe(350);
    expect(res!.estimatedWeeklyTssMax).toBe(460);
    expect(res!.estimatedPeakCtl).toBe(58);
    expect(res!.deepPlanHref).toBe("/olympic-triathlon-training-plan");
  });

  it("preserves exact weekly hour and percentage sums across all distances, limiters, and valid hours", () => {
    for (const distance of TRIATHLON_DISTANCE_IDS) {
      for (const limiter of TRIATHLON_LIMITER_IDS) {
        for (let hours = MIN_WEEKLY_HOURS; hours <= MAX_WEEKLY_HOURS; hours += 0.5) {
          const res = calculateTriathlonPlanMatch({
            distance,
            weeklyHours: hours,
            limiter,
          });
          expect(res).not.toBeNull();
          const sumHours =
            Math.round((res!.swim.hours + res!.bike.hours + res!.run.hours) * 10) /
            10;
          expect(sumHours).toBe(hours);
          expect(res!.swim.pct + res!.bike.pct + res!.run.pct).toBe(100);
          expect(res!.swim.sessions).toBeGreaterThanOrEqual(2);
          expect(res!.bike.sessions).toBeGreaterThanOrEqual(2);
          expect(res!.run.sessions).toBeGreaterThanOrEqual(2);
          expect(res!.totalSessions).toBe(
            res!.swim.sessions + res!.bike.sessions + res!.run.sessions,
          );
        }
      }
    }
  });

  it("shifts volume subtly toward the selected limiter while preserving balanced physiology", () => {
    const balanced = calculateTriathlonPlanMatch({
      distance: "half_70_3",
      weeklyHours: 10,
      limiter: "balanced",
    })!;
    const swimFocus = calculateTriathlonPlanMatch({
      distance: "half_70_3",
      weeklyHours: 10,
      limiter: "swim",
    })!;
    const bikeFocus = calculateTriathlonPlanMatch({
      distance: "half_70_3",
      weeklyHours: 10,
      limiter: "bike",
    })!;
    const runFocus = calculateTriathlonPlanMatch({
      distance: "half_70_3",
      weeklyHours: 10,
      limiter: "run",
    })!;

    expect(swimFocus.swim.hours).toBeGreaterThan(balanced.swim.hours);
    expect(bikeFocus.bike.hours).toBeGreaterThan(balanced.bike.hours);
    expect(runFocus.run.hours).toBeGreaterThan(balanced.run.hours);
  });

  it("flags stretch readiness below each distance minimum floor (including <10h for 140.6)", () => {
    expect(
      calculateTriathlonPlanMatch({
        distance: "sprint",
        weeklyHours: 3.5,
        limiter: "balanced",
      })?.readiness,
    ).toBe("stretch");
    expect(
      calculateTriathlonPlanMatch({
        distance: "sprint",
        weeklyHours: 4,
        limiter: "balanced",
      })?.readiness,
    ).toBe("on_target");

    expect(
      calculateTriathlonPlanMatch({
        distance: "olympic",
        weeklyHours: 5.5,
        limiter: "balanced",
      })?.readiness,
    ).toBe("stretch");
    expect(
      calculateTriathlonPlanMatch({
        distance: "olympic",
        weeklyHours: 6,
        limiter: "balanced",
      })?.readiness,
    ).toBe("on_target");

    expect(
      calculateTriathlonPlanMatch({
        distance: "half_70_3",
        weeklyHours: 7.5,
        limiter: "balanced",
      })?.readiness,
    ).toBe("stretch");
    expect(
      calculateTriathlonPlanMatch({
        distance: "half_70_3",
        weeklyHours: 8,
        limiter: "balanced",
      })?.readiness,
    ).toBe("on_target");

    expect(
      calculateTriathlonPlanMatch({
        distance: "full_140_6",
        weeklyHours: 9.5,
        limiter: "balanced",
      })?.readiness,
    ).toBe("stretch");
    expect(
      calculateTriathlonPlanMatch({
        distance: "full_140_6",
        weeklyHours: 10,
        limiter: "balanced",
      })?.readiness,
    ).toBe("on_target");
  });

  it("rejects out-of-range hours and clamps slider inputs safely", () => {
    expect(isValidWeeklyHours(2.5)).toBe(false);
    expect(isValidWeeklyHours(22.5)).toBe(false);
    expect(isValidWeeklyHours(null)).toBe(false);
    expect(
      calculateTriathlonPlanMatch({
        distance: "olympic",
        weeklyHours: 1,
        limiter: "balanced",
      }),
    ).toBeNull();
    expect(clampWeeklyHours(0)).toBe(MIN_WEEKLY_HOURS);
    expect(clampWeeklyHours(40)).toBe(MAX_WEEKLY_HOURS);
    expect(clampWeeklyHours(NaN)).toBe(
      DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours,
    );
  });

  it("keeps default query string empty and round-trips custom URL params safely", () => {
    expect(buildTriathlonMatcherSearch(DEFAULT_TRIATHLON_MATCHER_STATE)).toBe(
      "",
    );

    const search = buildTriathlonMatcherSearch({
      distance: "half_70_3",
      weeklyHours: 10.5,
      limiter: "swim",
    });
    expect(search).toBe("?dist=half_70_3&hrs=10.5&lim=swim");

    const parsed = parseTriathlonMatcherQuery(new URLSearchParams(search));
    expect(parsed).toEqual({
      distance: "half_70_3",
      weeklyHours: 10.5,
      limiter: "swim",
    });

    const fallback = parseTriathlonMatcherQuery(
      new URLSearchParams("?dist=bogus&hrs=999&lim=unknown"),
    );
    expect(fallback).toEqual(DEFAULT_TRIATHLON_MATCHER_STATE);
  });
});
