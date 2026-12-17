import { describe, expect, it } from "vitest";
import {
  changeRace,
  presets,
  presetSettings,
  defaults,
  parseBandSearch,
  bandSearch,
  evaluateBand,
} from "./settings";

describe("shared band settings", () => {
  it("round trips the complete form, including a percentage and literal plus sign", () => {
    const settings = {
      ...defaults,
      race: "custom",
      km: "16.09344",
      goal: "1:23:45",
      title: "A + B & 100% / 赛",
      interval: "both",
      split: "-1.5",
      cushion: "600",
    } as const;
    expect(parseBandSearch(bandSearch(settings))).toEqual(settings);
    expect(evaluateBand(settings).band?.effectiveGoalSec).toBe(4425);
  });
  it.each([
    "race=constructor",
    "race=__proto__",
    "race=custom&km=201",
    "interval=toString",
    "split=1e1",
    "split=-8.5",
    "cushion=601",
    "goal=3:60:02",
    "title=%00",
    "title=%3Cb%3E",
    "goal=1:00&goal=3:00:00",
    "title=" + "x".repeat(25),
    "title=bad%EF%BF%BD",
  ])("drops an invalid shared plan (%s)", (query) => {
    expect(parseBandSearch("?titleunused=x&" + query + "&interval=km")).toEqual(
      defaults,
    );
  });
  it("parses minutes without hours and validates the original time before the cushion", () => {
    const { band } = evaluateBand({
      ...defaults,
      race: "5k",
      goal: "12:30",
      cushion: "60",
    });
    expect(band?.effectiveGoalSec).toBe(690);
    expect(
      evaluateBand({ ...defaults, race: "5k", goal: "12:29" }).band,
    ).toBeNull();
  });
});

it("keeps every preset shareable, including the half-marathon distance", () => {
  for (const preset of presets) {
    const plan = presetSettings(preset);
    expect(parseBandSearch(bandSearch(plan))).toEqual(plan);
  }
});

  it("keeps race switches valid at the fastest and slowest allowed paces", () => {
    for (const goal of ["12:30", "1:15:00"]) {
      for (const race of [
        "10k",
        "15k",
        "10mi",
        "half",
        "marathon",
        "50k",
      ] as const) {
        const plan = changeRace({ ...defaults, race: "5k", km: "5", goal }, race);
        expect(evaluateBand(plan).band).not.toBeNull();
      }
    }
  });

  describe("standardized handoff query prefill (?distance, ?time, ?unit, ?strategy)", () => {
    it("prefills race presets, custom distances, clock or second times, units, and strategies", () => {
      expect(
        parseBandSearch("?distance=half&time=1:50:00&unit=km&strategy=-1.5"),
      ).toEqual({
        ...defaults,
        race: "half",
        km: "21.0975",
        goal: "1:50:00",
        interval: "km",
        split: "-1.5",
      });

      expect(
        parseBandSearch("?distance=marathon&time=12600&unit=5km&strategy=strong-negative"),
      ).toEqual({
        ...defaults,
        race: "marathon",
        km: "42.195",
        goal: "3:30:00",
        interval: "both",
        split: "-3",
      });

      expect(
        parseBandSearch("?distance=15k&time=1:15:00&unit=mi&strategy=even"),
      ).toEqual({
        ...defaults,
        race: "15k",
        km: "15",
        goal: "1:15:00",
        interval: "mi",
        split: "0",
      });

      expect(
        parseBandSearch("?distance=12.5&time=1:02:30&unit=km&strategy=-3"),
      ).toEqual({
        ...defaults,
        race: "custom",
        km: "12.5",
        goal: "1:02:30",
        interval: "km",
        split: "-3",
      });

      // Partial handoff (?distance=10k without time) projects a valid default goal.
      const partial = parseBandSearch("?distance=10k&unit=km");
      expect(partial.race).toBe("10k");
      expect(partial.interval).toBe("km");
      expect(evaluateBand(partial).band).not.toBeNull();
    });

    it.each([
      "?distance=constructor&time=1:50:00",
      "?distance=500&time=1:50:00",
      "?distance=half&time=not-a-time",
      "?distance=half&time=1:50:00&unit=invalid",
      "?distance=half&time=1:50:00&strategy=99",
      "?distance=half&distance=marathon&time=1:50:00",
    ])("falls back cleanly to defaults for invalid handoff params (%s)", (query) => {
      expect(parseBandSearch(query)).toEqual(defaults);
    });
  });
