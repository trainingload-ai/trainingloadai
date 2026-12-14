import { describe, expect, it } from "vitest";
import { HeartRateZoneModel } from "@/api/settings";
import {
  ORDERED_LOAD_SOURCES,
  getCurrentHeartRateZoneModel,
  getHeartRateZoneModelOptions,
  getLoadSourceOptions,
  orderLoadSourceOptions,
} from "./user-profile-sport-fields-model";

describe("heart rate model selection", () => {
  it("defaults to MHR while preserving existing choices", () => {
    expect(getCurrentHeartRateZoneModel(undefined)).toBe(
      HeartRateZoneModel.MHR,
    );
    for (const model of Object.values(HeartRateZoneModel))
      expect(getCurrentHeartRateZoneModel(model)).toBe(model);
  });
  it("offers all three models with localized labels", () => {
    const options = getHeartRateZoneModelOptions((key) => key);
    expect(options.map((option) => option.value)).toEqual([
      HeartRateZoneModel.MHR,
      HeartRateZoneModel.KARVONEN,
      HeartRateZoneModel.FRIEL,
    ]);
    expect(options[0].label).toBe("fields.heartRateZoneModel.options.mhr");
  });
});

describe("load source priority ordering", () => {
  it("defaults to HEART_RATE, POWER, PACE, SESSIONRPE", () => {
    expect(ORDERED_LOAD_SOURCES).toEqual([
      "HEART_RATE",
      "POWER",
      "PACE",
      "SESSIONRPE",
    ]);
    const options = getLoadSourceOptions((key) => key);
    expect(options.map((option) => option.value)).toEqual([
      "HEART_RATE",
      "POWER",
      "PACE",
      "SESSIONRPE",
    ]);
  });

  it("pins selected load sources on top in priority order and keeps unselected below in default order", () => {
    const options = getLoadSourceOptions((key) => key);

    expect(
      orderLoadSourceOptions(options, ["PACE", "HEART_RATE"]).map(
        (option) => option.value,
      ),
    ).toEqual(["PACE", "HEART_RATE", "POWER", "SESSIONRPE"]);

    expect(
      orderLoadSourceOptions(options, ["SESSIONRPE", "PACE"]).map(
        (option) => option.value,
      ),
    ).toEqual(["SESSIONRPE", "PACE", "HEART_RATE", "POWER"]);

    expect(
      orderLoadSourceOptions(options, []).map((option) => option.value),
    ).toEqual(["HEART_RATE", "POWER", "PACE", "SESSIONRPE"]);
  });
});
