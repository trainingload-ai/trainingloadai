import { describe, expect, it } from "vitest";
import {
  DEFAULT_IRONMAN_TIER,
  DEFAULT_RACE_DATE_ISO,
  DEFAULT_REFERENCE_DATE_ISO,
  IRONMAN_PHASE_IDS,
  IRONMAN_TIER_CONFIGS,
  IRONMAN_TIER_IDS,
  IRONMAN_TOTAL_WEEKS,
  buildIronmanSchedule,
  createDefaultIronmanPlanState,
  formatCompactUtcDateRange,
  formatPhaseHoursRange,
  formatPhaseTssRange,
  formatShortUtcDate,
  getDefaultRaceDateIso,
  parseIronmanPlanQuery,
  parseIsoDateUtc,
  serializeIronmanPlanQuery,
  validateRaceDate,
} from "./ironman-plan";

describe("ironman-plan pure periodization & calendar engine", () => {
  it("computes the deterministic default Sunday 24 weeks ahead with exact Monday start", () => {
    expect(getDefaultRaceDateIso(DEFAULT_REFERENCE_DATE_ISO)).toBe(
      DEFAULT_RACE_DATE_ISO,
    );
    const raceDate = parseIsoDateUtc(DEFAULT_RACE_DATE_ISO)!;
    expect(raceDate.getUTCDay()).toBe(0); // Sunday

    const schedule = buildIronmanSchedule(
      DEFAULT_RACE_DATE_ISO,
      DEFAULT_IRONMAN_TIER,
      DEFAULT_REFERENCE_DATE_ISO,
    );
    expect(schedule).not.toBeNull();
    expect(schedule!.totalWeeks).toBe(IRONMAN_TOTAL_WEEKS);
    expect(schedule!.planStartDateIso).toBe("2026-12-14");
    expect(parseIsoDateUtc(schedule!.planStartDateIso)!.getUTCDay()).toBe(1); // Monday
    expect(schedule!.raceWeekMondayIso).toBe("2027-05-24");
    expect(schedule!.isCompressed).toBe(false);

    expect(schedule!.phases.map((p) => p.id)).toEqual(IRONMAN_PHASE_IDS);
    expect(
      schedule!.phases.map((p) => [p.startDateIso, p.endDateIso]),
    ).toEqual([
      ["2026-12-14", "2027-02-07"], // Base W1-8 (8 wks)
      ["2027-02-08", "2027-04-04"], // Build W9-16 (8 wks)
      ["2027-04-05", "2027-05-16"], // Peak W17-22 (6 wks)
      ["2027-05-17", "2027-05-30"], // Taper W23-24 (2 wks ending race Sunday)
    ]);
  });

  it("handles Saturday race dates by anchoring Week 24 to Monday of race week and ending Taper on Saturday", () => {
    const saturdayRace = "2027-10-09"; // Saturday
    expect(parseIsoDateUtc(saturdayRace)!.getUTCDay()).toBe(6);

    const schedule = buildIronmanSchedule(
      saturdayRace,
      "competitive",
      DEFAULT_REFERENCE_DATE_ISO,
    );
    expect(schedule).not.toBeNull();
    expect(schedule!.raceWeekMondayIso).toBe("2027-10-04");
    expect(schedule!.planStartDateIso).toBe("2027-04-26");
    expect(parseIsoDateUtc(schedule!.planStartDateIso)!.getUTCDay()).toBe(1);
    expect(schedule!.phases[3].startDateIso).toBe("2027-09-27");
    expect(schedule!.phases[3].endDateIso).toBe(saturdayRace);
  });

  it("matches exact brief periodization parameters across all 3 volume tiers", () => {
    const finisher = IRONMAN_TIER_CONFIGS.finisher;
    expect([finisher.weeklyHoursMin, finisher.weeklyHoursMax]).toEqual([
      12, 16,
    ]);
    expect(formatPhaseHoursRange(finisher.phases.base)).toBe("8–11");
    expect(formatPhaseTssRange(finisher.phases.base)).toBe("450–600");
    expect([finisher.phases.base.ctlMin, finisher.phases.base.ctlMax]).toEqual([
      55, 65,
    ]);

    expect(formatPhaseHoursRange(finisher.phases.build)).toBe("11–14");
    expect(formatPhaseTssRange(finisher.phases.build)).toBe("600–750");
    expect([
      finisher.phases.build.ctlMin,
      finisher.phases.build.ctlMax,
    ]).toEqual([70, 80]);

    expect(formatPhaseHoursRange(finisher.phases.peak)).toBe("14–17");
    expect(formatPhaseTssRange(finisher.phases.peak)).toBe("750–900");
    expect([finisher.phases.peak.ctlMin, finisher.phases.peak.ctlMax]).toEqual([
      80, 95,
    ]);

    expect(formatPhaseHoursRange(finisher.phases.taper)).toBe("10 → 5");
    expect(formatPhaseTssRange(finisher.phases.taper)).toBe("450 → 220");
    expect([
      finisher.phases.taper.tsbMin,
      finisher.phases.taper.tsbMax,
    ]).toEqual([5, 15]);

    const tc = IRONMAN_TIER_CONFIGS.time_crunched;
    expect([tc.weeklyHoursMin, tc.weeklyHoursMax]).toEqual([8, 12]);
    expect([tc.peakCtlMin, tc.peakCtlMax]).toEqual([55, 70]);

    const comp = IRONMAN_TIER_CONFIGS.competitive;
    expect([comp.weeklyHoursMin, comp.weeklyHoursMax]).toEqual([16, 20]);
    expect([comp.peakCtlMin, comp.peakCtlMax]).toEqual([95, 120]);

    for (const tierId of IRONMAN_TIER_IDS) {
      const tier = IRONMAN_TIER_CONFIGS[tierId];
      expect(tier.swimSharePct + tier.bikeSharePct + tier.runSharePct).toBe(
        100,
      );
      const totalDuration = IRONMAN_PHASE_IDS.reduce(
        (sum, id) => sum + tier.phases[id].durationWeeks,
        0,
      );
      expect(totalDuration).toBe(IRONMAN_TOTAL_WEEKS);
    }
  });

  it("flags compressed schedules when the race date is fewer than 24 weeks away", () => {
    const schedule = buildIronmanSchedule(
      "2027-03-07",
      "finisher",
      DEFAULT_REFERENCE_DATE_ISO,
    );
    expect(schedule).not.toBeNull();
    expect(schedule!.isCompressed).toBe(true);
    expect(schedule!.weeksUntilRace).toBeLessThan(24);
  });

  it("validates empty, malformed, rolled-over, past, and far-future race dates", () => {
    expect(validateRaceDate("", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "empty",
    });
    expect(validateRaceDate("not-a-date", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "invalid_format",
    });
    expect(validateRaceDate("2027-02-30", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "invalid_format",
    });
    expect(validateRaceDate("2026-12-12", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "past",
    });
    expect(validateRaceDate("2024-06-01", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "past",
    });
    expect(validateRaceDate("2040-01-01", DEFAULT_REFERENCE_DATE_ISO)).toEqual({
      valid: false,
      reason: "too_far",
    });
    expect(
      buildIronmanSchedule("2024-06-01", "finisher", DEFAULT_REFERENCE_DATE_ISO),
    ).toBeNull();
  });

  it("serializes untouched defaults to an empty query string and round-trips custom state", () => {
    const defaults = createDefaultIronmanPlanState();
    expect(serializeIronmanPlanQuery(defaults)).toBe("");

    const custom = { tier: "competitive" as const, raceDate: "2027-09-12" };
    const qs = serializeIronmanPlanQuery(custom);
    expect(qs).toBe("?tier=competitive&date=2027-09-12");
    expect(parseIronmanPlanQuery(qs)).toEqual(custom);

    expect(parseIronmanPlanQuery("?tier=bogus&date=2027-02-30")).toEqual(
      defaults,
    );
  });

  it("formats UTC dates deterministically across environments", () => {
    expect(formatShortUtcDate("2026-12-14")).toBe("Dec 14, 2026");
    expect(formatCompactUtcDateRange("2026-12-14", "2027-02-07")).toBe(
      "Dec 14, 2026 – Feb 7, 2027",
    );
    expect(formatCompactUtcDateRange("2027-04-05", "2027-05-16")).toBe(
      "Apr 5 – May 16, 2027",
    );
  });
});
