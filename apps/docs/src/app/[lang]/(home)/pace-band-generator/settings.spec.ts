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
