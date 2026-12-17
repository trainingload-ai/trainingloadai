import { describe, expect, it } from "vitest";
import {
  DEFAULT_RACE_TIME_SHARE,
  EXAMPLE_RACE_TIME_SHARE,
} from "@/lib/race-time-predictor";
import { hasRaceTimeShareParams, readRaceTimeShare } from "./share-inputs";

describe("race time share inputs", () => {
  it("prefills the realistic default on a blank URL for zero empty state", () => {
    expect(hasRaceTimeShareParams({})).toBe(false);
    expect(readRaceTimeShare({})).toEqual(DEFAULT_RACE_TIME_SHARE);
    expect(DEFAULT_RACE_TIME_SHARE.preset).toBe("10k");
    expect(DEFAULT_RACE_TIME_SHARE.minutes).toBe("50");
    expect(DEFAULT_RACE_TIME_SHARE.endurance).toBe("standard");
  });

  it("restores explicit shared parameters including endurance tier", () => {
    expect(readRaceTimeShare({ example: "1" })).toEqual(EXAMPLE_RACE_TIME_SHARE);
    expect(
      hasRaceTimeShareParams({
        race: "half",
        h: "1",
        m: "45",
        s: "00",
        endurance: "light",
        unit: "mi",
      }),
    ).toBe(true);
    expect(
      readRaceTimeShare({
        race: "half",
        h: "1",
        m: "45",
        s: "00",
        endurance: "light",
        unit: "mi",
      }),
    ).toMatchObject({
      preset: "half",
      hours: "1",
      minutes: "45",
      seconds: "00",
      endurance: "light",
      unit: "mi",
    });
  });
});
